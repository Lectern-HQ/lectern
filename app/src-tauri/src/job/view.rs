//! The job's state as the window draws it: where each step is and what it measured. Rust
//! keeps it and sends all of it whenever it changes; the window works nothing out itself.
//! The step names match `app/shared/steps.json`.

use std::time::Instant;

use serde::Serialize;

use super::JobFailure;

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

impl StepId {
    /// Every step, in the order a job runs them.
    pub const ALL: [StepId; 6] = [
        StepId::Login,
        StepId::Download,
        StepId::Audio,
        StepId::Silence,
        StepId::Transcribe,
        StepId::Save,
    ];
}

/// Where a step is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum StepState {
    /// Not started yet.
    Waiting,
    /// Running now.
    Running,
    /// Finished successfully.
    Done,
    /// Stopped by an error.
    Failed,
    /// Stopped because the user cancelled.
    Cancelled,
}

/// Where the whole job is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum JobState {
    /// A step is running or about to.
    Running,
    /// Every step finished.
    Done,
    /// A step failed.
    Failed,
    /// The user cancelled.
    Cancelled,
}

/// What a running step last measured, for the line under it.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Measure {
    /// `done` out of `total`: bytes for the download, seconds of audio for the audio step,
    /// a share from 0 to 1 for the transcription. `total` is `None` while unknown.
    Progress {
        /// How much is done.
        done: f64,
        /// The total, if known.
        total: Option<f64>,
        /// The minutes left, for the transcription once they can be told.
        #[serde(skip_serializing_if = "Option::is_none")]
        minutes_left: Option<u32>,
    },
    /// The silence step's result: the break's length in minutes, or `None` without a break.
    Break {
        /// The break's length in minutes.
        minutes: Option<u32>,
    },
    /// The login step reads the login of `browser` for `host`, or the login made inside
    /// Lectern when `inside`. Only the site's name, never the link or a cookie.
    Login {
        /// The browser's name, for example `Dia`; `None` for the login made inside Lectern.
        browser: Option<String>,
        /// The lecture's site, for example `mediaserver.unige.ch`.
        host: String,
        /// Whether the login was made inside Lectern; sent only when it was.
        #[serde(skip_serializing_if = "std::ops::Not::not")]
        inside: bool,
    },
    /// The transcription has started but reports no share yet: whisper.cpp loads the model
    /// and finds the speech in the whole recording first, which can take minutes.
    FindingSpeech,
    /// The download waits for `browser` to save a new login, for up to `seconds`.
    WaitingForLogin {
        /// The browser's name, for example `Arc`.
        browser: String,
        /// How long it waits at most, in whole seconds.
        seconds: u64,
    },
}

/// One step as the window draws it.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StepView {
    /// Which step this is.
    pub id: StepId,
    /// Where it is.
    pub state: StepState,
    /// What it last measured, if anything.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub measure: Option<Measure>,
    /// How long the step took, in seconds, once it is done.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub took_seconds: Option<f64>,
    /// When the step started, to tell how long it took.
    #[serde(skip)]
    started: Option<Instant>,
}

/// The whole job as the window draws it.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JobView {
    /// Where the job is.
    pub state: JobState,
    /// The lecture's title from the site, once the download has it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    /// Every step, in order.
    pub steps: Vec<StepView>,
}

impl Default for JobView {
    /// A job that has not started a step yet.
    fn default() -> Self {
        Self {
            state: JobState::Running,
            title: None,
            steps: StepId::ALL
                .iter()
                .map(|&id| StepView {
                    id,
                    state: StepState::Waiting,
                    measure: None,
                    took_seconds: None,
                    started: None,
                })
                .collect(),
        }
    }
}

impl JobView {
    /// Starts `step`, if the job runs, the step has not run yet and every step before it
    /// is done: steps run in order, one at a time. `at` is now, to time the step.
    pub fn start(&mut self, step: StepId, at: Instant) {
        let earlier_done = self
            .steps
            .iter()
            .take_while(|s| s.id != step)
            .all(|s| s.state == StepState::Done);
        if self.state == JobState::Running && earlier_done {
            self.change(step, StepState::Waiting, |s| {
                s.state = StepState::Running;
                s.started = Some(at);
            });
        }
    }

    /// Records what the running `step` measured. Ignored for a step that is not running,
    /// so a late report from a tool's thread never changes a finished step.
    pub fn measure(&mut self, step: StepId, measure: Measure) {
        self.change(step, StepState::Running, |s| s.measure = Some(measure));
    }

    /// Marks the running `step` done at `at`, keeping its measure and saying how long it
    /// took; after the last step the job is done.
    pub fn finish(&mut self, step: StepId, at: Instant) {
        self.change(step, StepState::Running, |s| {
            s.state = StepState::Done;
            s.took_seconds = s
                .started
                .map(|started| at.saturating_duration_since(started).as_secs_f64());
        });
        if self.steps.iter().all(|s| s.state == StepState::Done) {
            self.state = JobState::Done;
        }
    }

    /// Stops a running job because of `failure`: the running step, if any, is marked
    /// cancelled or failed, and so is the job. A job that already ended is left as it is.
    pub fn stop(&mut self, failure: &JobFailure) {
        if self.state != JobState::Running {
            return;
        }
        let (step, job) = match failure {
            JobFailure::Cancelled { .. } => (StepState::Cancelled, JobState::Cancelled),
            _ => (StepState::Failed, JobState::Failed),
        };
        for s in self
            .steps
            .iter_mut()
            .filter(|s| s.state == StepState::Running)
        {
            s.state = step;
        }
        self.state = job;
    }

    /// Applies `apply` to `step` if it is in state `from`.
    fn change(&mut self, step: StepId, from: StepState, apply: impl FnOnce(&mut StepView)) {
        if let Some(s) = self
            .steps
            .iter_mut()
            .find(|s| s.id == step && s.state == from)
        {
            apply(s);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    /// The state of `step` in `view`.
    fn state(view: &JobView, step: StepId) -> StepState {
        view.steps.iter().find(|s| s.id == step).unwrap().state
    }

    /// A view where every step before `step` is done and `step` runs.
    fn running(step: StepId) -> JobView {
        let mut view = JobView::default();
        for id in StepId::ALL {
            view.start(id, Instant::now());
            if id == step {
                break;
            }
            view.finish(id, Instant::now());
        }
        view
    }

    #[test]
    fn a_new_job_runs_with_every_step_waiting() {
        let view = JobView::default();
        assert_eq!(view.state, JobState::Running);
        assert_eq!(
            view.steps.iter().map(|s| s.id).collect::<Vec<_>>(),
            StepId::ALL
        );
        assert!(view.steps.iter().all(|s| s.state == StepState::Waiting));
    }

    #[test]
    fn steps_run_in_turn_and_the_last_one_ends_the_job() {
        let mut view = running(StepId::Save);
        assert_eq!(state(&view, StepId::Transcribe), StepState::Done);
        assert_eq!(view.state, JobState::Running);
        view.finish(StepId::Save, Instant::now());
        assert_eq!(view.state, JobState::Done);
    }

    #[test]
    fn a_measure_counts_only_for_the_running_step() {
        let mut view = running(StepId::Download);
        let progress = Measure::Progress {
            done: 5.0,
            total: Some(10.0),
            minutes_left: None,
        };
        view.measure(StepId::Download, progress.clone());
        view.measure(StepId::Audio, progress.clone());
        assert_eq!(view.steps[1].measure, Some(progress.clone()));
        assert_eq!(view.steps[2].measure, None);
        view.finish(StepId::Download, Instant::now());
        view.measure(
            StepId::Download,
            Measure::Progress {
                done: 9.0,
                total: None,
                minutes_left: None,
            },
        );
        assert_eq!(view.steps[1].measure, Some(progress), "kept once done");
    }

    #[test]
    fn a_done_step_says_how_long_it_took_and_a_running_one_nothing() {
        let mut view = JobView::default();
        let started = Instant::now();
        view.start(StepId::Login, started);
        view.finish(StepId::Login, started + Duration::from_secs(2));
        view.start(StepId::Download, started + Duration::from_secs(2));
        assert_eq!(view.steps[1].took_seconds, None, "still running");
        view.finish(StepId::Download, started + Duration::from_secs(40));
        assert_eq!(view.steps[0].took_seconds, Some(2.0));
        assert_eq!(view.steps[1].took_seconds, Some(38.0));
        assert_eq!(view.steps[2].took_seconds, None);
        let sent = serde_json::to_value(&view).unwrap();
        assert_eq!(sent["steps"][1]["tookSeconds"], 38.0);
        assert!(sent["steps"][1].get("started").is_none(), "{sent}");
    }

    #[test]
    fn a_step_starts_only_after_every_step_before_it() {
        let mut view = JobView::default();
        view.start(StepId::Audio, Instant::now());
        assert_eq!(state(&view, StepId::Audio), StepState::Waiting);
        let mut view = running(StepId::Download);
        view.start(StepId::Audio, Instant::now());
        assert_eq!(state(&view, StepId::Audio), StepState::Waiting);
    }

    #[test]
    fn a_done_step_is_not_started_or_finished_again() {
        let mut view = running(StepId::Audio);
        view.start(StepId::Download, Instant::now());
        view.finish(StepId::Silence, Instant::now());
        assert_eq!(state(&view, StepId::Download), StepState::Done);
        assert_eq!(state(&view, StepId::Silence), StepState::Waiting);
    }

    #[test]
    fn a_failure_marks_the_running_step_and_the_job() {
        let mut view = running(StepId::Transcribe);
        view.stop(&JobFailure::DiskFull);
        assert_eq!(state(&view, StepId::Transcribe), StepState::Failed);
        assert_eq!(state(&view, StepId::Save), StepState::Waiting);
        assert_eq!(view.state, JobState::Failed);
        view.start(StepId::Save, Instant::now());
        assert_eq!(state(&view, StepId::Save), StepState::Waiting);
    }

    #[test]
    fn a_cancel_marks_the_running_step_and_the_job_cancelled() {
        let mut view = running(StepId::Download);
        view.stop(&JobFailure::cancelled());
        assert_eq!(state(&view, StepId::Download), StepState::Cancelled);
        assert_eq!(view.state, JobState::Cancelled);
    }

    #[test]
    fn a_failure_before_any_step_or_after_the_end_changes_no_step() {
        let mut view = JobView::default();
        view.stop(&JobFailure::DiskFull);
        assert_eq!(view.state, JobState::Failed);
        assert!(view.steps.iter().all(|s| s.state == StepState::Waiting));
        let mut done = running(StepId::Save);
        done.finish(StepId::Save, Instant::now());
        done.stop(&JobFailure::DiskFull);
        assert_eq!(done.state, JobState::Done);
    }
}
