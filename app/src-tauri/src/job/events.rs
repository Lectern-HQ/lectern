//! What a job tells the window while it runs. The step names and event shapes match the
//! interface's job model and events (`app/src/job/model.ts`, `app/src/job/events.ts`).

use serde::Serialize;

use crate::steps::audio::{Silence, break_minutes};

/// The steps of a job, in order.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum StepId {
    /// Finding the browser profile logged in to the site and writing its cookie file.
    Login,
    /// Downloading the recording with yt-dlp.
    Download,
    /// Turning the recording into 16 kHz mono audio with ffmpeg.
    Audio,
    /// Finding the long silences, such as the break.
    Silence,
    /// Transcribing with whisper.cpp.
    Transcribe,
    /// Writing the transcript files.
    Save,
}

/// One event sent to the window while a job runs, tagged by `kind` in JSON.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum JobEvent {
    /// A step began.
    StepStarted {
        /// The step that began.
        step: StepId,
    },
    /// `done` and `total` are bytes for the download, seconds of audio for the audio step,
    /// and a share from 0 to 1 for the transcription.
    Progress {
        /// The step that reports progress.
        step: StepId,
        /// How much is done, in the step's unit.
        done: f64,
        /// The total in the same unit, or `None` when it is not known yet.
        total: Option<f64>,
    },
    /// A step finished successfully.
    StepDone {
        /// The step that finished.
        step: StepId,
    },
    /// The long silences found, and the break among them, for the silence step's line.
    Silences {
        /// Each silence, in seconds from the start of the recording.
        silences: Vec<Silence>,
        /// The break's length in minutes, or `None` when there is no break.
        break_minutes: Option<u32>,
    },
}

/// What delivers a job's events: the window's channel, or a test's list. Cloned for steps
/// whose tool reports progress on another thread.
pub trait Sink: FnMut(JobEvent) + Send + Clone + 'static {}

impl<T: FnMut(JobEvent) + Send + Clone + 'static> Sink for T {}

/// Sends a job's events. Cloned for steps whose tool reports progress on another thread.
#[derive(Clone)]
pub struct Events<F>(F);

impl<F: Sink> Events<F> {
    /// Wraps the function that delivers each event (the window's channel, or a test's list).
    pub fn new(send: F) -> Self {
        Self(send)
    }

    /// Reports that `step` began.
    pub fn started(&mut self, step: StepId) {
        (self.0)(JobEvent::StepStarted { step });
    }

    /// Reports how far `step` is: `done` out of `total`, in the step's unit.
    pub fn progress(&mut self, step: StepId, done: f64, total: Option<f64>) {
        (self.0)(JobEvent::Progress { step, done, total });
    }

    /// Reports that `step` finished successfully.
    pub fn done(&mut self, step: StepId) {
        (self.0)(JobEvent::StepDone { step });
    }

    /// Reports the long silences the silence step found.
    pub fn silences(&mut self, silences: &[Silence]) {
        (self.0)(JobEvent::Silences {
            silences: silences.to_vec(),
            break_minutes: break_minutes(silences),
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};

    #[test]
    fn events_are_sent_in_the_shape_the_interface_reads() {
        let sent = Arc::new(Mutex::new(Vec::new()));
        let sink = sent.clone();
        let mut events = Events::new(move |e| sink.lock().unwrap().push(e));
        events.started(StepId::Transcribe);
        events.progress(StepId::Download, 5.0, None);
        events.silences(&[Silence {
            start: 1.0,
            end: None,
        }]);
        events.done(StepId::Save);
        let json: Vec<serde_json::Value> = sent
            .lock()
            .unwrap()
            .iter()
            .map(|e| serde_json::to_value(e).unwrap())
            .collect();
        assert_eq!(
            json,
            [
                serde_json::json!({"kind": "stepStarted", "step": "transcribe"}),
                serde_json::json!({"kind": "progress", "step": "download", "done": 5.0, "total": null}),
                serde_json::json!({"kind": "silences", "silences": [{"start": 1.0, "end": null}], "breakMinutes": null}),
                serde_json::json!({"kind": "stepDone", "step": "save"}),
            ]
        );
    }
}
