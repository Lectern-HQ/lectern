//! The list of lectures transcribed one after another. Rust owns it: the window adds, removes,
//! starts and stops, and draws the one state it is sent ([`state::QueueView`]). The list holds
//! the job slot while it runs, so no other job, model download or update runs meanwhile.
//!
//! Each lecture stays in the list, and on disk (`store.rs`), until it is done, skipped
//! (`fate.rs`), stopped or removed. After Lectern opens again nothing starts by itself.

mod fate;
mod lecture;
mod state;
mod store;

use std::sync::Arc;

use parking_lot::Mutex;
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, Runtime};

use crate::job::{JobFailure, JobView, Sink, Transcript};
use crate::listener::Listener;
use crate::places;
use crate::system::process::Cancel;
pub use lecture::Lecture;
pub use state::QueueView;
use state::{Current, Entry, State};
use store::Store;

/// The folder of the saved list, in the app's data folder.
const FOLDER: &str = "queue";
/// Why the list is not cleared while it runs.
const STOP_FIRST: &str = "stop the list before clearing it";
/// Why the running lecture is not removed.
const STOP_LECTURE_FIRST: &str = "this lecture is being transcribed: stop it instead";

/// The list of lectures. Clones share it, so a job's thread changes the same list.
#[derive(Clone, Default)]
pub struct Queue(Arc<Shared>);

/// What every [`Queue`] clone shares.
#[derive(Default)]
struct Shared {
    /// The list as it stands.
    state: Mutex<State>,
    /// Where each new state goes, once the window listens.
    window: Listener<QueueView>,
}

/// One lecture's turn: what its job needs, and what it tells the list meanwhile.
pub struct Turn {
    /// The lecture to transcribe.
    pub lecture: Lecture,
    /// Stops this lecture, and is stopped with the whole list.
    pub cancel: Cancel,
    /// Its number in the list.
    id: u64,
    /// The list it is in.
    queue: Queue,
}

impl Turn {
    /// What shows each state of the lecture's job in the list.
    pub fn show(&self) -> impl Sink + use<> {
        let (queue, id) = (self.queue.clone(), self.id);
        move |job: JobView| {
            queue.change(|state| state.view.current = Some(Current { id, job }));
        }
    }

    /// The transcript is saved: the lecture leaves the disk at once, so a quit while its job
    /// ends never has it transcribed and counted again.
    pub fn saved(&self) {
        self.queue.change(|state| state.transcript_saved(self.id));
    }
}

/// At start: opens the list saved before. Nothing starts by itself. Without a data folder the
/// app still opens, and a lecture cannot be added.
pub fn open_at_start<R: Runtime>(app: &AppHandle<R>) {
    match places::data_dir(app) {
        Ok(data) => app.state::<Queue>().open(Store::new(data.join(FOLDER))),
        Err(reason) => eprintln!("The list of lectures could not be opened: {reason}"),
    }
}

impl Queue {
    /// Takes the lectures saved in `store`, and saves there from now on.
    fn open(&self, store: Store) {
        self.change(|state| {
            let saved = store.load();
            state.view.waiting = saved.into_iter().map(|l| state.numbered(l)).collect();
            state.view.reopened = !state.view.waiting.is_empty();
            state.store = Some(store);
        });
    }

    /// Sends the list to `window` now and each time it changes (the window calls this once).
    pub fn watch(&self, window: Channel<QueueView>) {
        self.0.window.watch(window);
        self.tell();
    }

    /// Sends the list as it stands.
    pub fn tell(&self) {
        self.change(|_| ());
    }

    /// Adds `lecture` at the end, once it is saved. True if the list is to be started for it:
    /// one that runs goes on to it, and one that waits for the user goes on only when they say so.
    pub fn add(&self, lecture: Lecture) -> Result<bool, String> {
        self.change(|state| {
            let starts = !state.view.running && state.view.waiting.is_empty();
            let added = state.numbered(lecture);
            let waiting = state.view.waiting.iter().cloned();
            let all = waiting.chain(std::iter::once(added)).collect();
            state.replace(all).map(|()| starts)
        })
    }

    /// Removes the lecture `id`, waiting or skipped, and its link. The one being transcribed is
    /// refused. A lecture already gone is fine.
    pub fn remove(&self, id: u64) -> Result<(), String> {
        self.change(|state| {
            if state.view.current.as_ref().is_some_and(|c| c.id == id) {
                return Err(STOP_LECTURE_FIRST.into());
            }
            let first = state.view.waiting.first().map(|entry| entry.id);
            state.replace(state.without(id))?;
            state.view.did_not_work.retain(|s| s.entry.id != id);
            // Not while it runs: it stops for that reason once it ends.
            if first == Some(id) && !state.view.running {
                // The list paused on that lecture; the next one is tried afresh.
                state.view.paused_by = None;
            }
            Ok(())
        })
    }

    /// Empties the list, the skipped and the done lectures, and deletes every link from the
    /// disk. Refused while the list runs.
    pub fn clear(&self) -> Result<(), String> {
        self.change(|state| {
            if state.view.running {
                return Err(STOP_FIRST.into());
            }
            state.replace(Vec::new())?;
            state.view = QueueView::default();
            Ok(())
        })
    }

    /// Stops the lecture `id` if it is the one being transcribed: it leaves the list and the disk,
    /// and the rest go on. A stop that arrives after it ended never stops the next one.
    pub fn stop(&self, id: u64) {
        let state = self.0.state.lock();
        if state.view.current.as_ref().is_some_and(|c| c.id == id)
            && let Some(cancel) = &state.cancel
        {
            cancel.cancel();
        }
    }

    /// Says that the list runs, from here until [`Queue::end`]. False if it does already: it goes
    /// on to a lecture added meanwhile.
    pub fn begin(&self) -> bool {
        self.change(|state| {
            let starts = !state.view.running;
            if starts {
                state.view.running = true;
                state.view.reopened = false;
                state.view.paused_by = None;
            }
            starts
        })
    }

    /// Transcribes the lectures in order with `transcribe` until none waits, one pauses the
    /// list, or `whole` is cancelled, which keeps every lecture not done yet.
    pub fn run(
        &self,
        whole: &Cancel,
        mut transcribe: impl FnMut(&Turn) -> Result<Transcript, JobFailure>,
    ) {
        while let Some(turn) = self.next(whole) {
            let result = transcribe(&turn);
            let entry = Entry {
                id: turn.id,
                lecture: turn.lecture,
            };
            let mut state = self.0.state.lock();
            state.settle(entry, result, whole.is_cancelled());
        }
    }

    /// Ends a run once the job slot is free; `failure` is why it could not start, or broke off.
    /// True if the list goes on instead: a lecture was added after the last one ended.
    pub fn end(&self, failure: Option<JobFailure>) -> bool {
        self.change(|state| {
            state.idle();
            let waits = !state.view.waiting.is_empty();
            let why = failure.or(state.view.paused_by.take());
            state.view.paused_by = why.filter(|_| waits);
            state.view.running = waits && state.view.paused_by.is_none();
            state.view.running
        })
    }

    /// The first lecture's turn, or none once the list paused, was stopped or nothing waits.
    fn next(&self, whole: &Cancel) -> Option<Turn> {
        let mut state = self.0.state.lock();
        let Entry { id, lecture } = state.view.waiting.first()?.clone();
        if whole.is_cancelled() {
            // Between two lectures, so none of them said it.
            state
                .view
                .paused_by
                .get_or_insert_with(JobFailure::cancelled);
        }
        if state.view.paused_by.is_some() {
            return None;
        }
        let cancel = whole.part();
        state.cancel = Some(cancel.clone());
        let job = JobView::default();
        state.view.current = Some(Current { id, job });
        self.0.window.send(state.view.clone());
        Some(Turn {
            lecture,
            cancel,
            id,
            queue: self.clone(),
        })
    }

    /// Changes the list with `apply` and sends it, still locked, so states arrive in the order
    /// they were made.
    fn change<T>(&self, apply: impl FnOnce(&mut State) -> T) -> T {
        let mut state = self.0.state.lock();
        let result = apply(&mut state);
        // The window may be closed; the list goes on.
        self.0.window.send(state.view.clone());
        result
    }
}

#[cfg(test)]
pub mod tests;
