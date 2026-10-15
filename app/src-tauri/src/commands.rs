//! The commands the window may call. They are the only way the interface reaches the
//! browser session, the tools and the disk (docs/decisions/0002-tools-run-from-rust.md).
//! Each command is thin: the work is in `job`, `steps` and `system`.

use tauri::ipc::Channel;
use tauri::{AppHandle, Runtime, State};

use crate::job::{self, Events, JobEvent, JobFailure, Request, Session, Sink, Tools, Transcript};
use crate::jobs::Jobs;
use crate::places::{self, Places};
use crate::steps::session;
use crate::steps::transcribe::Whisper;
use crate::system::http::Client;
use crate::system::install::{self, Progress, Status};
use crate::system::models::{self, catalog};
use crate::system::process::Cancel;
use crate::system::tools::{self, Tool};
use crate::system::work::{self, KeepAwake};

/// Runs the job for the lecture at `link`, transcribed in `language` (`en`, `fr`, `de`,
/// `it` or `auto`). Step events go to `on_event`; `cancel_job` stops it. The window never
/// passes file paths: every file stays in the work folder.
#[tauri::command]
pub async fn start_job<R: Runtime>(
    app: AppHandle<R>,
    jobs: State<'_, Jobs>,
    link: String,
    language: String,
    on_event: Channel<JobEvent>,
) -> Result<Transcript, JobFailure> {
    exclusive(&app, &jobs, move |places, cancel| {
        // The window may have closed; the job goes on until it ends or is cancelled.
        let mut events = Events::new(move |event| drop(on_event.send(event)));
        let result = run_job(&places, &link, &language, &cancel, &mut events);
        // The transcript is saved elsewhere; nothing in the work folder is kept.
        let cleaned = work::empty(&places.work)
            .map_err(|e| JobFailure::other(format!("the work folder could not be emptied: {e}")));
        result.and_then(|transcript| cleaned.map(|()| transcript))
    })
    .await
}

/// Whether the speech models are installed, and if not, the download's size and the free
/// space, for the first run screen.
#[tauri::command]
pub async fn model_status<R: Runtime>(app: AppHandle<R>) -> Result<Status, JobFailure> {
    let places = Places::of(&app).map_err(JobFailure::other)?;
    in_background(move || install::status(&places.models, catalog()))
        .await
        .map_err(JobFailure::other)?
        .map_err(JobFailure::from)
}

/// Downloads the missing speech models, sending progress to `on_progress`. It takes the
/// job's place, so a job and a download never run together; `cancel_job` stops it and
/// keeps what was downloaded for the next try.
#[tauri::command]
pub async fn install_models<R: Runtime>(
    app: AppHandle<R>,
    jobs: State<'_, Jobs>,
    on_progress: Channel<Progress>,
) -> Result<(), JobFailure> {
    exclusive(&app, &jobs, move |places, cancel| {
        let mut send = |progress| drop(on_progress.send(progress));
        install::install(
            &Client::secure(),
            &places.models,
            catalog(),
            &cancel,
            &mut send,
        )
        .map_err(JobFailure::from)
    })
    .await
}

/// Stops the running job or model download, if any.
#[tauri::command]
pub fn cancel_job(jobs: State<'_, Jobs>) {
    jobs.cancel();
}

/// Whether `link` can be used and which browser is logged in to its site. Reads no cookie
/// values and shows no permission dialog, so the window can call it while the user types.
#[tauri::command]
pub async fn check_link(link: String) -> Result<session::LinkCheck, String> {
    in_background(move || session::check_link(&link))
        .await?
        .map_err(|e| e.to_string())
}

/// Runs `work` as the one job allowed at a time (a transcription or the model download):
/// takes the job slot, keeps the computer awake, runs on a worker thread, and frees the
/// slot at the end whatever the result. `cancel_job` stops it.
async fn exclusive<R: Runtime, T: Send + 'static>(
    app: &AppHandle<R>,
    jobs: &Jobs,
    work: impl FnOnce(Places, Cancel) -> Result<T, JobFailure> + Send + 'static,
) -> Result<T, JobFailure> {
    // Before the slot is taken, so an early error never leaves it taken.
    let places = Places::of(app).map_err(JobFailure::other)?;
    let cancel = jobs.begin().map_err(JobFailure::other)?;
    let result = in_background(move || {
        let _awake = KeepAwake::start();
        work(places, cancel)
    })
    .await
    .unwrap_or_else(|e| Err(JobFailure::other(e)));
    jobs.end();
    result
}

/// Runs `work` on a worker thread, so the window stays responsive while it reads the disk
/// or runs a tool. Fails only if the thread stopped unexpectedly.
async fn in_background<T: Send + 'static>(
    work: impl FnOnce() -> T + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| format!("the work stopped unexpectedly: {e}"))
}

/// Finds the bundled tools and the models, then runs the job's steps.
fn run_job<F: Sink>(
    places: &Places,
    link: &str,
    language: &str,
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
        link,
        language,
        work_dir: &places.work,
        output_dir: &places.output,
        date: &date,
    };
    let session = Session {
        login: session::cookie_file_for,
        settle: job::SESSION_SETTLE,
    };
    job::run(&request, &tools, cancel, session, events)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri::Manager;

    #[test]
    fn the_link_check_command_says_why_a_link_is_unusable() {
        let result = tauri::async_runtime::block_on(check_link("ftp://x".into()));
        assert_eq!(
            result.unwrap(),
            session::LinkCheck::Unusable {
                problem: "only https links are accepted".into()
            }
        );
    }

    #[test]
    fn the_job_command_refuses_a_second_job_and_frees_the_slot_after_a_failure() {
        let app = tauri::test::mock_builder()
            .manage(Jobs::default())
            .build(tauri::test::mock_context(tauri::test::noop_assets()))
            .unwrap();
        let handle = app.handle().clone();
        let jobs = app.state::<Jobs>();
        let channel = Channel::new(|_| Ok(()));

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
    fn the_model_commands_report_status_and_share_the_job_slot() {
        let app = tauri::test::mock_builder()
            .manage(Jobs::default())
            .build(tauri::test::mock_context(tauri::test::noop_assets()))
            .unwrap();
        let handle = app.handle().clone();
        let jobs = app.state::<Jobs>();

        let status = tauri::async_runtime::block_on(model_status(handle.clone())).unwrap();
        assert_eq!(status.installed, status.download_bytes == 0);

        let _running = jobs.begin().unwrap();
        let refused = tauri::async_runtime::block_on(install_models(
            handle,
            jobs.clone(),
            Channel::new(|_| Ok(())),
        ));
        assert_eq!(
            refused.unwrap_err(),
            JobFailure::other("a job is already running")
        );
        jobs.end();
    }
}
