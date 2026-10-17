//! Running a transcription job and stopping it.

use std::path::Path;

use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, Runtime, State};

use super::exclusive;
use crate::drops::Drops;
use crate::finished::Finished;
use crate::history::History;
use crate::job::{self, Events, JobFailure, JobView, Request, Session, Sink, Tools, Transcript};
use crate::jobs::Jobs;
use crate::places::{self, Places};
use crate::settings;
use crate::steps::transcribe::Whisper;
use crate::steps::{cookies_txt, session};
use crate::system::models;
use crate::system::process::Cancel;
use crate::system::tools::{self, Tool};
use crate::system::work;

/// Runs the job for the lecture at `link`, transcribed in `language` (a code from
/// `app/shared/languages.json`). The job's whole state goes to `on_event` each time it
/// changes, ending failed or cancelled if the job did; `cancel_job` stops it. The window
/// never passes file paths: every file stays in the work folder.
#[tauri::command]
pub async fn start_job<R: Runtime>(
    app: AppHandle<R>,
    jobs: State<'_, Jobs>,
    link: String,
    language: String,
    on_event: Channel<JobView>,
) -> Result<Transcript, JobFailure> {
    let chosen = settings::chosen_browser(&app);
    let keep_media = settings::keep_media(&app);
    let dropped = app.state::<Drops>().file();
    let job_dropped = dropped.clone();
    // Only for the login line in Settings: a site that cannot be remembered changes nothing
    // for the job, which checks the link itself.
    drop(settings::remember_site(&app, &link));
    // The window may have closed; the job goes on until it ends or is cancelled.
    let mut events = Events::new(move |view| drop(on_event.send(view)));
    let in_job = events.clone();
    let result = exclusive(&app, &jobs, move |places, cancel| {
        let mut events = in_job;
        let request = JobRequest {
            link: &link,
            language: &language,
            chosen,
            keep_media,
            dropped: job_dropped.as_deref(),
        };
        let result = run_job(&places, &request, &cancel, &mut events);
        // The transcript is saved elsewhere; nothing in the work folder is kept.
        let cleaned = work::empty(&places.work)
            .map_err(|e| JobFailure::other(format!("the work folder could not be emptied: {e}")));
        let result = result.and_then(|transcript| cleaned.map(|()| transcript));
        job::settle(result, &cancel, &mut events)
    })
    .await;
    // A job that could not start (another one runs, a folder is missing) ends its state
    // here; one that ran has ended it already, and this changes nothing.
    events.end(&result);
    let transcript = remember(&app, result?);
    if let Some(file) = dropped {
        super::drops::delete_dropped_if_asked(&app, &file);
    }
    Ok(transcript)
}

/// Keeps a finished transcript as the last job's and adds it to History. The files are
/// saved either way; the returned transcript says if History could not take it.
fn remember<R: Runtime>(app: &AppHandle<R>, transcript: Transcript) -> Transcript {
    app.state::<Finished>().set(transcript.files.clone());
    let (history_id, history_error) = match app.state::<History>().add(&transcript) {
        Ok(id) => (Some(id), None),
        Err(reason) => (None, Some(reason)),
    };
    Transcript {
        history_id,
        history_error,
        ..transcript
    }
}

/// Stops the running job or model download, if any.
#[tauri::command]
pub fn cancel_job(jobs: State<'_, Jobs>) {
    jobs.cancel();
}

/// What the user asked a job to do.
struct JobRequest<'a> {
    /// The lecture's link.
    link: &'a str,
    /// The transcript's language code.
    language: &'a str,
    /// The browser the user chose, whose login is tried first.
    chosen: Option<lectern_cookie_reader::Browser>,
    /// Whether to keep the downloaded recording next to the transcript.
    keep_media: bool,
    /// The `cookies.txt` the user dropped, used instead of a browser's login.
    dropped: Option<&'a Path>,
}

/// Finds the bundled tools and the models, then runs the job's steps.
fn run_job<F: Sink>(
    places: &Places,
    asked: &JobRequest,
    cancel: &Cancel,
    events: &mut Events<F>,
) -> Result<Transcript, JobFailure> {
    let tools = Tools {
        yt_dlp: tools::locate(Tool::YT_DLP)?,
        ffmpeg: tools::locate(Tool::FFMPEG)?,
        whisper: Whisper {
            program: tools::locate(Tool::WHISPER)?,
            models: models::locate_in(&places.models)?,
        },
    };
    let date = places::today();
    let request = Request {
        link: asked.link,
        language: asked.language,
        work_dir: &places.work,
        output_dir: &places.output,
        output_shown: &places.output_shown,
        date: &date,
        keep_media: asked.keep_media,
    };
    let session = Session {
        login: |link: &str| match asked.dropped {
            Some(file) => cookies_txt::login_from(file, link),
            None => session::cookie_file_for(link, asked.chosen),
        },
        poll: job::SESSION_POLL,
        patience: job::SESSION_PATIENCE,
    };
    job::run(&request, &tools, cancel, session, events)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri::Manager;

    #[test]
    fn the_job_command_refuses_a_second_job_and_frees_the_slot_after_a_failure() {
        let app = crate::settings::tests::app();
        app.manage(Jobs::default());
        app.manage(Drops::default());
        let handle = app.handle().clone();
        let jobs = app.state::<Jobs>();
        let states = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let sink = states.clone();
        let channel = Channel::new(move |body| {
            if let tauri::ipc::InvokeResponseBody::Json(json) = body {
                let view: serde_json::Value = serde_json::from_str(&json).unwrap();
                sink.lock().unwrap().push(view["state"].clone());
            }
            Ok(())
        });

        let running = jobs.begin().unwrap();
        let refused = tauri::async_runtime::block_on(start_job(
            handle.clone(),
            jobs.clone(),
            "https://no-such-site.invalid/x".into(),
            "en".into(),
            channel.clone(),
        ));
        assert_eq!(
            refused.unwrap_err(),
            JobFailure::other("a job is already running")
        );
        assert_eq!(
            *states.lock().unwrap(),
            ["failed"],
            "the window is told the job ended"
        );
        cancel_job(jobs.clone());
        assert!(running.is_cancelled());
        jobs.end();

        let failed = tauri::async_runtime::block_on(start_job(
            handle,
            jobs.clone(),
            "http://not-https.example".into(),
            "en".into(),
            channel,
        ));
        assert!(failed.is_err());
        assert!(
            jobs.begin().is_ok(),
            "the slot is free again after a failure"
        );
    }

    #[test]
    fn a_finished_transcript_is_the_last_jobs_and_in_history_or_says_why_not() {
        let dir = crate::testing::TempFolder::new("remember");
        let app = crate::settings::tests::app();
        app.manage(Finished::default());
        app.manage(History::at(dir.join("history.json")));
        let made = crate::history::tests::saved(&dir, "Algebra");
        let kept = remember(app.handle(), made.clone());
        assert!(kept.history_id.is_some() && kept.history_error.is_none());
        assert_eq!(app.state::<Finished>().file("txt").unwrap(), made.files.txt);

        let blocked = crate::settings::tests::app();
        std::fs::write(dir.join("blocked"), b"a file").unwrap();
        blocked.manage(Finished::default());
        blocked.manage(History::at(dir.join("blocked/history.json")));
        let refused = remember(blocked.handle(), made);
        assert_eq!(refused.history_id, None);
        assert!(
            refused
                .history_error
                .unwrap()
                .starts_with("History could not be read")
        );
    }
}
