//! The list as it stands, and as the window draws it. Only [`super::Queue`] changes it, under
//! its lock.

use serde::Serialize;

use super::fate::Fate;
use super::lecture::Lecture;
use super::store::Store;
use crate::job::{JobFailure, JobView, Transcript};
use crate::system::process::Cancel;

/// Why the list cannot be saved before the app has found its data folder.
const NO_FOLDER: &str = "the app has no folder to save the list of lectures in";

/// A lecture of the list, with the number the window names it by.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Entry {
    /// Its number, given when it was added or read back; never used twice while the app runs.
    pub id: u64,
    /// The lecture.
    #[serde(flatten)]
    pub lecture: Lecture,
}

/// The lecture being transcribed.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Current {
    /// Its number in the list.
    pub id: u64,
    /// Its job, as a job alone is drawn.
    pub job: JobView,
}

/// A lecture that was skipped. Kept in memory only: its link is no longer on disk.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Skipped {
    /// The lecture.
    #[serde(flatten)]
    pub entry: Entry,
    /// Why it did not work.
    pub failure: JobFailure,
}

/// A lecture whose transcript is saved, without its link.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Done {
    /// Its number in the list.
    pub id: u64,
    /// The lecture's title from the site.
    pub title: String,
    /// The transcript's id in History, to open it.
    pub history_id: u64,
    /// What did not work after the transcript was saved, in words for the window.
    pub warnings: Vec<String>,
}

/// The whole list as the window draws it, sent each time it changes (`QueueView` in
/// `api/tauri.ts`).
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QueueView {
    /// Whether the list runs.
    pub running: bool,
    /// The lectures not done yet, in order; the one being transcribed is the first.
    pub waiting: Vec<Entry>,
    /// The lecture being transcribed.
    pub current: Option<Current>,
    /// Why the list paused on its first lecture; none when the user stopped it, or when it was
    /// not started since Lectern opened.
    pub paused_by: Option<JobFailure>,
    /// The lectures skipped since Lectern opened, or since the list was cleared.
    pub did_not_work: Vec<Skipped>,
    /// The lectures done since Lectern opened, or since the list was cleared.
    pub done: Vec<Done>,
    /// Why the list on disk is not as it is here, until a later save works.
    pub save_error: Option<String>,
}

/// The list, and what the window is not sent.
#[derive(Default)]
pub struct State {
    /// The list as the window draws it.
    pub view: QueueView,
    /// The running lecture's Cancel, which stops that lecture alone.
    pub cancel: Option<Cancel>,
    /// The lecture whose transcript is saved while its job still ends: no longer on disk.
    pub saved: Option<u64>,
    /// The last number given to a lecture.
    pub last_id: u64,
    /// Where the lectures are saved, once the app has started.
    pub store: Option<Store>,
}

impl State {
    /// `lecture` with a number of its own.
    pub fn numbered(&mut self, lecture: Lecture) -> Entry {
        self.last_id += 1;
        Entry {
            id: self.last_id,
            lecture,
        }
    }

    /// Makes `waiting` the list, once it is saved; when it cannot be, nothing changes.
    pub fn replace(&mut self, waiting: Vec<Entry>) -> Result<(), String> {
        self.save(&waiting)?;
        self.view.waiting = waiting;
        self.view.save_error = None;
        Ok(())
    }

    /// The list without the lecture `id`.
    pub fn without(&self, id: u64) -> Vec<Entry> {
        let others = self.view.waiting.iter().filter(|entry| entry.id != id);
        others.cloned().collect()
    }

    /// Takes the lecture `id` off the disk once its transcript is saved, while its job ends.
    pub fn transcript_saved(&mut self, id: u64) {
        self.saved = Some(id);
        self.view.save_error = self.save(&self.view.waiting).err();
    }

    /// Changes the list for how the lecture of `entry` ended: `stopped` when the whole list
    /// was stopped, which keeps the lecture.
    pub fn settle(&mut self, entry: Entry, result: Result<Transcript, JobFailure>, stopped: bool) {
        self.idle();
        let id = entry.id;
        let failure = match result {
            Ok(transcript) => {
                self.view.done.push(done(id, transcript));
                return self.forget(id);
            }
            Err(failure) => failure,
        };
        match Fate::of(&failure) {
            Fate::Stopped if stopped => self.view.running = false,
            Fate::Stopped => self.forget(id),
            Fate::Skip => {
                self.view.did_not_work.push(Skipped { entry, failure });
                self.forget(id);
            }
            Fate::Pause => {
                self.view.running = false;
                self.view.paused_by = Some(failure);
            }
        }
    }

    /// No lecture is being transcribed any more.
    pub fn idle(&mut self) {
        self.view.current = None;
        self.cancel = None;
    }

    /// Drops the lecture `id`, done, skipped or stopped, from the list and the disk. The list
    /// goes on if the disk refuses: the window is told, and each later save tries again.
    fn forget(&mut self, id: u64) {
        self.view.waiting = self.without(id);
        self.view.save_error = self.save(&self.view.waiting).err();
    }

    /// Saves `waiting`, without the lecture whose transcript is saved already.
    fn save(&self, waiting: &[Entry]) -> Result<(), String> {
        let store = self.store.as_ref().ok_or(NO_FOLDER)?;
        let lectures: Vec<&Lecture> = waiting
            .iter()
            .filter(|entry| self.saved != Some(entry.id))
            .map(|entry| &entry.lecture)
            .collect();
        store
            .save(&lectures)
            .map_err(|e| format!("the list of lectures could not be saved: {e}"))
    }
}

/// The lecture `id` as done, with its `transcript`'s warnings.
fn done(id: u64, transcript: Transcript) -> Done {
    let warnings = transcript.warnings.into_iter();
    Done {
        id,
        title: transcript.title,
        history_id: transcript.history_id,
        warnings: warnings.chain(transcript.history_error).collect(),
    }
}
