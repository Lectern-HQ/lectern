//! What a job tells the window while it runs: the whole [`JobView`], sent each time it
//! changes. The shape matches the interface's types (`app/src/job/view.ts`).

use std::sync::Arc;
use std::time::Duration;

use parking_lot::Mutex;

use super::JobFailure;
use super::view::{JobView, Measure, StepId};
use crate::steps::audio::{Silence, break_minutes};

/// What delivers each new state of the job: the window's channel, or a test's list.
pub trait Sink: FnMut(JobView) + Send + 'static {}

impl<T: FnMut(JobView) + Send + 'static> Sink for T {}

/// Keeps the job's state and sends it after each change. Clones share the state, so a
/// tool reporting progress on another thread changes the same job.
pub struct Events<F>(Arc<Mutex<(JobView, F)>>);

impl<F> Clone for Events<F> {
    /// Another handle on the same job.
    fn clone(&self) -> Self {
        Self(self.0.clone())
    }
}

impl<F: Sink> Events<F> {
    /// Starts a job with every step waiting; `send` delivers each new state.
    pub fn new(send: F) -> Self {
        Self(Arc::new(Mutex::new((JobView::default(), send))))
    }

    /// Reports that `step` began.
    pub fn started(&mut self, step: StepId) {
        self.change(|view| view.start(step));
    }

    /// Reports how far `step` is: `done` out of `total`, in the step's unit.
    pub fn progress(&mut self, step: StepId, done: f64, total: Option<f64>) {
        let measure = Measure::Progress {
            done,
            total,
            minutes_left: None,
        };
        self.change(|view| view.measure(step, measure));
    }

    /// Reports the transcription's `share` (0 to 1) and, once it can be told, the minutes
    /// left.
    pub fn transcribing(&mut self, share: f64, minutes_left: Option<u32>) {
        let measure = Measure::Progress {
            done: share,
            total: Some(1.0),
            minutes_left,
        };
        self.change(|view| view.measure(StepId::Transcribe, measure));
    }

    /// Reports that `step` finished successfully.
    pub fn done(&mut self, step: StepId) {
        self.change(|view| view.finish(step));
    }

    /// Reports the long silences the silence step found, as the break's length.
    pub fn silences(&mut self, silences: &[Silence]) {
        let minutes = break_minutes(silences);
        self.change(|view| view.measure(StepId::Silence, Measure::Break { minutes }));
    }

    /// Reports that the download waits for `browser` to save a new login, for up to `patience`.
    pub fn waiting_for_login(&mut self, browser: &str, patience: Duration) {
        let browser = browser.to_owned();
        let seconds = patience.as_secs();
        self.change(|view| {
            view.measure(
                StepId::Download,
                Measure::WaitingForLogin { browser, seconds },
            )
        });
    }

    /// Reports how the job ended: a failure stops the running step.
    pub fn end<T>(&mut self, result: &Result<T, JobFailure>) {
        if let Err(failure) = result {
            self.change(|view| view.stop(failure));
        }
    }

    /// Applies `apply` and sends the new state if it changed. It is sent while the state
    /// is locked, so states arrive in the order they were made.
    fn change(&mut self, apply: impl FnOnce(&mut JobView)) {
        let mut guard = self.0.lock();
        let (view, send) = &mut *guard;
        let before = view.clone();
        apply(view);
        if *view != before {
            send(view.clone());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Events whose states go to the returned list.
    fn recorded() -> (Events<impl Sink>, Arc<Mutex<Vec<JobView>>>) {
        let sent = Arc::new(Mutex::new(Vec::new()));
        let sink = sent.clone();
        (Events::new(move |v| sink.lock().push(v)), sent)
    }

    #[test]
    fn states_are_sent_in_the_shape_the_interface_reads() {
        let (mut events, sent) = recorded();
        events.started(StepId::Login);
        events.done(StepId::Login);
        events.started(StepId::Download);
        events.waiting_for_login("Arc", Duration::from_secs(35));
        events.progress(StepId::Download, 5.0, None);
        let last = serde_json::to_value(sent.lock().last().unwrap()).unwrap();
        assert_eq!(
            last,
            serde_json::json!({
                "state": "running",
                "steps": [
                    {"id": "login", "state": "done"},
                    {"id": "download", "state": "running", "measure": {"kind": "progress", "done": 5.0, "total": null}},
                    {"id": "audio", "state": "waiting"},
                    {"id": "silence", "state": "waiting"},
                    {"id": "transcribe", "state": "waiting"},
                    {"id": "save", "state": "waiting"}
                ]
            })
        );
        let waiting = serde_json::to_value(&sent.lock()[3]).unwrap();
        assert_eq!(
            waiting["steps"][1]["measure"],
            serde_json::json!({"kind": "waitingForLogin", "browser": "Arc", "seconds": 35})
        );
    }

    #[test]
    fn the_break_and_the_end_are_part_of_the_state() {
        let (mut events, sent) = recorded();
        for step in [StepId::Login, StepId::Download, StepId::Audio] {
            events.started(step);
            events.done(step);
        }
        events.started(StepId::Silence);
        events.silences(&[Silence {
            start: 1.0,
            end: None,
        }]);
        events.end(&Ok::<(), JobFailure>(()));
        events.end(&Err::<(), _>(JobFailure::Cancelled));
        let last = serde_json::to_value(sent.lock().last().unwrap()).unwrap();
        assert_eq!(last["state"], "cancelled");
        assert_eq!(last["steps"][3]["state"], "cancelled");
        assert_eq!(
            last["steps"][3]["measure"],
            serde_json::json!({"kind": "break", "minutes": null})
        );
    }

    #[test]
    fn the_transcription_sends_its_share_and_the_minutes_left() {
        let (mut events, sent) = recorded();
        for step in [
            StepId::Login,
            StepId::Download,
            StepId::Audio,
            StepId::Silence,
        ] {
            events.started(step);
            events.done(step);
        }
        events.started(StepId::Transcribe);
        events.transcribing(0.62, Some(2));
        let last = serde_json::to_value(sent.lock().last().unwrap()).unwrap();
        assert_eq!(
            last["steps"][4]["measure"],
            serde_json::json!({"kind": "progress", "done": 0.62, "total": 1.0, "minutesLeft": 2})
        );
    }

    #[test]
    fn nothing_is_sent_when_nothing_changed() {
        let (mut events, sent) = recorded();
        events.started(StepId::Download);
        events.progress(StepId::Download, 1.0, None);
        events.done(StepId::Save);
        events.progress(StepId::Audio, 1.0, None);
        assert!(sent.lock().is_empty(), "download cannot start first");
    }

    #[test]
    fn clones_on_other_threads_change_the_same_job_in_order() {
        let (mut events, sent) = recorded();
        events.started(StepId::Login);
        let mut other = events.clone();
        std::thread::spawn(move || {
            for done in 0..50 {
                other.progress(StepId::Login, f64::from(done), Some(50.0));
            }
        })
        .join()
        .unwrap();
        events.done(StepId::Login);
        let sent = sent.lock();
        assert_eq!(sent.len(), 52);
        assert_eq!(
            sent.last().unwrap().steps[0].state,
            super::super::view::StepState::Done
        );
    }
}
