//! Running a transcription job and stopping it.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, Runtime, State};

use super::{exclusive, in_background};
use crate::drops::Drops;
use crate::in_app_login::{self, CookieStore};
use crate::job::{self, Events, JobFailure, JobView, Request, Session, Sink, Tools, Transcript};
use crate::jobs::Jobs;
use crate::licence::{self, Cover};
use crate::places::{self, Places};
use crate::settings;
use crate::steps::transcribe::Whisper;
use crate::steps::{cookies_txt, session};
use crate::system::models;
use crate::system::process::Cancel;
use crate::system::tools::{self, Tool};
use crate::system::work;
use crate::system::work_lock::{self, WorkLock};

/// Why a job cannot start while another copy of the app uses the work folder: for its own
/// job, or for a moment while it empties the folder at start.
const ANOTHER_COPY_RUNS_A_JOB: &str =
    "another copy of Lectern is using the work folder; try again once it is done";

/// Runs the job for the lecture at `link`, transcribed in `language` (a code from
/// `app/shared/languages.json`). The job's whole state goes to `on_event` each time it
/// changes, ending failed or cancelled if the job did; `cancel_job` stops it. The window
/// never passes file paths: every file stays in the work folder. Refused when no plan
/// covers the lecture and the free lectures are used.
#[tauri::command]
pub async fn start_job<R: Runtime>(
    app: AppHandle<R>,
    jobs: State<'_, Jobs>,
    link: String,
    language: String,
    on_event: Channel<JobView>,
) -> Result<Transcript, JobFailure> {
    let dropped = app.state::<Drops>().file();
    let asked = Asked {
        link,
        language,
        dropped: dropped.clone(),
        inside: inside_store(&app),
    };
    // The window may have closed; the job goes on until it ends or is cancelled.
    let mut events = Events::new(move |view| drop(on_event.send(view)));
    // Decided once here: a plan that ends while the job runs still covers this lecture.
    let result = match licence::cover(&app, licence::now(&app)) {
        Some(cover) => run_in_slot(&app, &jobs, asked, cover, events.clone()).await,
        None => Err(JobFailure::NoPlan),
    };
    // A job that could not start (no plan, another one runs, a folder is missing) ends its
    // state here; one that ran has ended it already, and this changes nothing.
    events.end(&result);
    let transcript = remember(&app, result?);
    if let Some(file) = dropped {
        super::drops::delete_dropped_if_asked(&app, &file);
    }
    Ok(transcript)
}

/// What the window asked a job to do, kept until the job's thread takes it.
struct Asked {
    /// The lecture's link.
    link: String,
    /// The transcript's language code.
    language: String,
    /// The `cookies.txt` the user dropped, if any.
    dropped: Option<PathBuf>,
    /// Lectern's own cookie store, where the login made inside is, where it is offered.
    inside: Option<Box<dyn CookieStore>>,
}

/// Lectern's own cookie store, read through its main window, where the login inside is
/// offered; `None` elsewhere, so a browser's refusal stays as it is there.
fn inside_store<R: Runtime>(app: &AppHandle<R>) -> Option<Box<dyn CookieStore>> {
    let main = app.get_webview_window(crate::window::MAIN)?;
    in_app_login::OFFERED.then(|| Box::new(main) as Box<dyn CookieStore>)
}

/// Runs the job in the one job slot with the user's settings, sending its state to `events`,
/// counts the lecture as `cover` says once its transcript is saved, and empties the work
/// folder after it.
async fn run_in_slot<R: Runtime, F: Sink>(
    app: &AppHandle<R>,
    jobs: &Jobs,
    asked: Asked,
    cover: Cover,
    mut events: Events<F>,
) -> Result<Transcript, JobFailure> {
    let chosen = settings::chosen_browser(app);
    let keep_media = settings::keep_media(app);
    // Only for the login line in Settings: a site that cannot be remembered changes nothing
    // for the job, which checks the link itself.
    drop(settings::remember_site(app, &asked.link));
    let (counted, count) = (app.clone(), Arc::new(Count::default()));
    let tried = count.clone();
    let result = exclusive(app, jobs, move |places, cancel| {
        // Held until the work folder is emptied below, so no other copy empties it first.
        let _held = hold_work_folder(&places.work)?;
        let count = || tried.now(|| licence::count_lecture(&counted, cover));
        let request = JobRequest {
            link: &asked.link,
            language: &asked.language,
            chosen,
            keep_media,
            dropped: asked.dropped.as_deref(),
            inside: asked.inside.as_deref(),
            on_saved: &count,
        };
        let result = run_job(&places, &request, &cancel, &mut events);
        // The transcript is saved elsewhere; nothing in the work folder is kept. After a
        // failure, the failure is what the user needs to know.
        let cleaned = work::empty(&places.work)
            .map_err(|e| format!("The work folder could not be emptied: {e}"));
        let result = result.map(|transcript| transcript.warned(cleaned.err()));
        job::settle(result, &cancel, &mut events)
    })
    .await;
    // Off the async runtime: counting reads and writes the Keychain.
    let recounted = app.clone();
    let retry = move || count.again_if_failed(|| licence::count_lecture(&recounted, cover));
    let uncounted = in_background(retry).await.unwrap_or_else(Some);
    result.map(|transcript| transcript.warned(uncounted))
}

/// Takes the work folder's lock for a job, or says that another copy of the app is using
/// that folder: it is the same for every copy.
fn hold_work_folder(dir: &Path) -> Result<WorkLock, JobFailure> {
    work_lock::try_hold(dir)
        .map_err(|e| JobFailure::other(format!("the work folder could not be locked: {e}")))?
        .ok_or_else(|| JobFailure::other(ANOTHER_COPY_RUNS_A_JOB))
}

/// A lecture's count: tried as soon as its transcript is saved and, if that failed, once
/// more after the job. A count that cannot be saved never fails the job (the transcript is
/// saved either way); why is printed.
#[derive(Default)]
struct Count {
    /// Whether the try after saving failed.
    failed: AtomicBool,
}

impl Count {
    /// Counts with `count`, remembering a failure.
    fn now(&self, count: impl FnOnce() -> Result<(), String>) {
        if let Err(reason) = count() {
            eprintln!("The lecture could not be counted, trying again after the job: {reason}");
            self.failed.store(true, Ordering::Relaxed);
        }
    }

    /// Counts with `count` once more if the first try failed. Returns a warning for the
    /// window if it failed again.
    fn again_if_failed(&self, count: impl FnOnce() -> Result<(), String>) -> Option<String> {
        if !self.failed.load(Ordering::Relaxed) {
            return None;
        }
        let reason = count().err()?;
        eprintln!("The lecture could not be counted: {reason}");
        Some(format!(
            "The free lectures left could not be updated: {reason}"
        ))
    }
}

/// Remembers the folder a finished transcript was saved in, so History still finds it after
/// the output folder changes. The files are saved either way; the returned transcript says
/// if the folder could not be remembered.
fn remember<R: Runtime>(app: &AppHandle<R>, transcript: Transcript) -> Transcript {
    let folder = transcript.files.json.parent().unwrap_or(Path::new(""));
    Transcript {
        history_error: settings::remember_history_folder(app, folder).err(),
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
    /// Lectern's own cookie store, used when the browser keeps its login to itself.
    inside: Option<&'a dyn CookieStore>,
    /// Counts the lecture, called once the transcript files are saved.
    on_saved: &'a dyn Fn(),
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
        on_saved: asked.on_saved,
    };
    let session = Session {
        login: |link: &str, reading: session::Reading| match asked.dropped {
            Some(file) => cookies_txt::login_from(file, link, reading),
            None => session::cookie_file_for(link, asked.chosen, reading)
                .or_else(|e| in_app_login::instead_of(e, link, asked.inside, reading)),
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
        let _alone = crate::testing::TEST_APP_WORK_FOLDER.lock();
        let app = crate::settings::tests::app();
        app.manage(Jobs::default());
        app.manage(Drops::default());
        let handle = app.handle().clone();
        let jobs = app.state::<Jobs>();
        let states = std::sync::Arc::new(parking_lot::Mutex::new(Vec::new()));
        let sink = states.clone();
        let channel = Channel::new(move |body| {
            if let tauri::ipc::InvokeResponseBody::Json(json) = body {
                let view: serde_json::Value = serde_json::from_str(&json).unwrap();
                sink.lock().push(view["state"].clone());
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
            *states.lock(),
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
    fn a_job_is_refused_while_another_copy_of_the_app_runs_one() {
        let dir = crate::testing::TempFolder::new("job-held");
        let work = dir.join("work");
        let held = hold_work_folder(&work).unwrap();
        assert_eq!(
            hold_work_folder(&work).unwrap_err(),
            JobFailure::other(ANOTHER_COPY_RUNS_A_JOB)
        );
        drop(held);
        assert!(hold_work_folder(&work).is_ok());
    }

    #[test]
    fn a_job_is_refused_without_a_plan_once_the_free_lectures_are_used() {
        let app = crate::settings::tests::app();
        app.manage(Jobs::default());
        app.manage(Drops::default());
        licence::use_up_free_lectures(app.handle());
        let channel = Channel::new(|_| Ok(()));
        let refused = tauri::async_runtime::block_on(start_job(
            app.handle().clone(),
            app.state::<Jobs>(),
            "https://mediaserver.unige.ch/play/1".into(),
            "en".into(),
            channel,
        ));
        assert_eq!(refused.unwrap_err(), JobFailure::NoPlan);
        assert!(
            app.state::<Jobs>().begin().is_ok(),
            "the slot was never taken"
        );
        assert_eq!(
            crate::settings::last_site(app.handle()),
            None,
            "nothing was remembered"
        );
    }

    #[test]
    fn a_count_that_failed_is_tried_once_more_after_the_job() {
        let tries = std::cell::Cell::new(0);
        let failing = || {
            tries.set(tries.get() + 1);
            Err("the Keychain is locked".to_owned())
        };
        let count = Count::default();
        count.now(failing);
        let warning = count.again_if_failed(failing).unwrap();
        assert_eq!(
            tries.get(),
            2,
            "tried after saving, then once after the job"
        );
        assert!(warning.ends_with("the Keychain is locked"));
        let late = Count::default();
        late.now(failing);
        assert_eq!(late.again_if_failed(|| Ok(())), None);
        let counted = Count::default();
        counted.now(|| Ok(()));
        let untried = counted.again_if_failed(|| panic!("a saved count is not tried again"));
        assert_eq!(untried, None);
    }

    #[test]
    fn a_finished_transcripts_folder_is_remembered_for_history_or_says_why_not() {
        let dir = crate::testing::TempFolder::new("remember");
        let app = crate::settings::tests::app();
        let made = crate::history::tests::saved(&dir, 1, "Algebra");
        let kept = remember(app.handle(), made.clone());
        assert_eq!(kept.history_error, None);
        assert_eq!(crate::settings::history_folders(app.handle()), [&*dir]);
        let mut nowhere = made;
        nowhere.files.json = std::path::PathBuf::from("relative.json");
        let refused = remember(app.handle(), nowhere);
        assert!(refused.history_error.is_some());
    }
}
