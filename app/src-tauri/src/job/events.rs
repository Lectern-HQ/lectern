//! What a job tells the window while it runs. The step names and event shapes match the
//! interface's job model and events (`app/src/job/model.ts`, `app/src/job/events.ts`).

use serde::Serialize;

use crate::steps::audio::Silence;

/// The steps of a job, in order.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum StepId {
    Login,
    Download,
    Audio,
    Silence,
    Transcribe,
    Save,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum JobEvent {
    StepStarted {
        step: StepId,
    },
    /// `done` and `total` are bytes for the download, seconds of audio for the audio step,
    /// and a share from 0 to 1 for the transcription.
    Progress {
        step: StepId,
        done: f64,
        total: Option<f64>,
    },
    StepDone {
        step: StepId,
    },
    /// The long silences found, for the "Break skipped" marker in the transcript.
    Silences {
        silences: Vec<Silence>,
    },
}

/// Sends a job's events. Cloned for steps whose tool reports progress on another thread.
#[derive(Clone)]
pub struct Events<F>(F);

impl<F: FnMut(JobEvent) + Send + Clone + 'static> Events<F> {
    pub fn new(send: F) -> Self {
        Self(send)
    }

    pub fn started(&mut self, step: StepId) {
        (self.0)(JobEvent::StepStarted { step });
    }

    pub fn progress(&mut self, step: StepId, done: f64, total: Option<f64>) {
        (self.0)(JobEvent::Progress { step, done, total });
    }

    pub fn done(&mut self, step: StepId) {
        (self.0)(JobEvent::StepDone { step });
    }

    pub fn silences(&mut self, silences: &[Silence]) {
        (self.0)(JobEvent::Silences {
            silences: silences.to_vec(),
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
                serde_json::json!({"kind": "silences", "silences": [{"start": 1.0, "end": null}]}),
                serde_json::json!({"kind": "stepDone", "step": "save"}),
            ]
        );
    }
}
