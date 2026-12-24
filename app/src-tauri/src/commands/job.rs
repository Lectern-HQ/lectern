//! Transcribing one lecture of the list (`commands/queue.rs`), and stopping the job that runs.

use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};

use lectern_cookie_reader::Browser;
use tauri::{AppHandle, Runtime, State};

use crate::browsers;
use crate::in_app_login::{self, CookieStore};
use crate::job::{self, Events, JobFailure, Request, Session, Sink, Tools, Transcript};
use crate::jobs::Jobs;
use crate::licence::{self, Cover};
use crate::places::{self, Places};
use crate::settings;
use crate::steps::session::{self, LoginSource, SiteLogin};
use crate::steps::transcribe::Whisper;
use crate::system::models;
use crate::system::process::Cancel;
use crate::system::tools::{self, Tool};
use crate::system::work;
use crate::system::work_lock::{self, WorkLock};

/// Why a job cannot start while another copy of the app uses the work folder: for its own
/// job, or for a moment while it empties the folder at start.
const ANOTHER_COPY_RUNS_A_JOB: &str =
    "another copy of Lectern is using the work folder; try again once it is done";

/// One lecture to transcribe, for [`run_lecture`].
pub(super) struct Asked<'a> {
    /// The lecture's link.
    pub link: &'a str,
    /// The transcript's language code.
    pub language: &'a str,
    /// What covers the lecture, decided when it started.
    pub cover: Cover,
    /// Called once the transcript files are saved, before the lecture is counted.
    pub on_saved: &'a dyn Fn(),
}

/// Transcribes one lecture with the user's settings, sending its state to `events`, and
/// counts it as its cover says once its transcript is saved. The one way a lecture is
/// transcribed; the caller holds the job slot.
pub(super) fn run_lecture<R: Runtime, F: Sink>(
    app: &AppHandle<R>,
    places: &Places,
    cancel: &Cancel,
    asked: &Asked,
    events: &mut Events<F>,
) -> Result<Transcript, JobFailure> {
    // Only for the login line in Settings: a site that cannot be remembered changes nothing
    // for the job, which checks the link itself.
    drop(settings::remember_site(app, asked.link));
    let count = Count::default();
    let counting = || licence::count_lecture(app, asked.cover);
    let on_saved = || {
        // First: counting can wait for the user to answer the Keychain.
        (asked.on_saved)();
        count.now(counting);
    };
    // Lectern's own cookie store, where the login made inside is.
    let inside = super::in_app_login::store(app);
    let browser = settings::browser_to_read(app);
    let request = JobRequest {
        link: asked.link,
        language: asked.language,
        browser,
        keep_media: settings::keep_media(app),
        inside: inside.as_deref(),
        on_saved: &on_saved,
        on_browser_read: &|| match browser {
            Some(b) if browsers::asks_for_key(b.engine()) => remember_key(app, browser),
            _ => {}
        },
    };
    let result = run_in_work_folder(&places.work, cancel, events, |events| {
        #[cfg(test)]
        if let Some(job) = tauri::Manager::try_state::<tests::StandIn>(app) {
            return (job.0)(request.link, request.on_saved);
        }
        run_job(places, &request, cancel, events)
    });
    if matches!(result, Err(JobFailure::KeychainDenied { .. })) {
        remember_key(app, None);
    }
    let uncounted = count.again_if_failed(counting);
    result.map(|transcript| remember(app, transcript.warned(uncounted)))
}

/// Remembers that the key of `browser` was read, or with none that it was refused, so the link
/// check says whether macOS may ask for it. The job goes on if that cannot be saved.
fn remember_key<R: Runtime>(app: &AppHandle<R>, browser: Option<Browser>) {
    if let Err(reason) = settings::remember_key_read(app, browser) {
        eprintln!("Whether the browser's key was read could not be saved: {reason}");
    }
}

/// Runs `job` in the work `folder`, which no other copy of the app may use meanwhile, and
/// empties the folder after it.
fn run_in_work_folder<F: Sink>(
    folder: &Path,
    cancel: &Cancel,
    events: &mut Events<F>,
    job: impl FnOnce(&mut Events<F>) -> Result<Transcript, JobFailure>,
) -> Result<Transcript, JobFailure> {
    // Held until the work folder is emptied below, so no other copy empties it first.
    let _held = hold_work_folder(folder)?;
    let result = job(events);
    // The transcript is saved elsewhere; nothing in the work folder is kept. After a
    // failure, the failure is what the user needs to know.
    let cleaned =
        work::empty(folder).map_err(|e| format!("The work folder could not be emptied: {e}"));
    end_job(job::settle(result, cancel, events), cleaned)
}

/// The `result` of a job whose work folder was emptied or not, as `cleaned` says: only then are
/// its files known to be deleted.
fn end_job(
    result: Result<Transcript, JobFailure>,
    cleaned: Result<(), String>,
) -> Result<Transcript, JobFailure> {
    match (result, cleaned) {
        (Ok(transcript), cleaned) => Ok(transcript.warned(cleaned.err())),
        (Err(failure), Ok(())) => Err(failure.with_files_deleted()),
        (Err(failure), Err(reason)) => {
            eprintln!("{reason}");
            Err(failure)
        }
    }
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
    Transcript {
        history_error: settings::remember_history_folder(app, transcript.files.folder()).err(),
        ..transcript
    }
}

/// Stops the running job or model download, if any. While the list of lectures runs, stops
/// all of it; every lecture not done yet stays in the list.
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
    /// The browser whose login is read first; none unless the user has Lectern read one.
    browser: Option<Browser>,
    /// Whether to keep the downloaded recording next to the transcript.
    keep_media: bool,
    /// Lectern's own cookie store, where the login made inside is ([`in_app_login`]).
    inside: Option<&'a dyn CookieStore>,
    /// Counts the lecture, called once the transcript files are saved.
    on_saved: &'a dyn Fn(),
    /// Called each time the browser's login was read.
    on_browser_read: &'a dyn Fn(),
}

impl JobRequest<'_> {
    /// The login for the job, `refused` once the site refused the one given before.
    fn login(
        &self,
        refused: bool,
        reading: session::Reading,
    ) -> Result<SiteLogin, session::SessionError> {
        let find = if refused {
            in_app_login::login_after_refusal
        } else {
            in_app_login::job_login
        };
        let login = find(self.link, self.browser, self.inside, reading)?;
        if login.source != LoginSource::Inside {
            (self.on_browser_read)();
        }
        Ok(login)
    }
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
        spare_dir: &places.spare,
        spare_shown: &places.spare_shown,
        date: &date,
        keep_media: asked.keep_media,
        on_saved: asked.on_saved,
    };
    // The job asks for a login again only after the site refused the first one.
    let mut refused = false;
    let session = Session {
        login: |_: &str, reading: session::Reading| {
            asked.login(std::mem::replace(&mut refused, true), reading)
        },
        poll: job::SESSION_POLL,
        patience: job::SESSION_PATIENCE,
    };
    job::run(&request, &tools, cancel, session, events)
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;

    /// How a job ends for its link, given what to call once its transcript is saved.
    type Job = dyn Fn(&str, &dyn Fn()) -> Result<Transcript, JobFailure> + Send + Sync;

    /// Managed by a test's app, takes the place of the tools' work in each job: the job slot, the
    /// licence, the count and the work folder are the real ones.
    pub struct StandIn(pub Box<Job>);

    /// A login request for a site no browser is logged in to, from the store `inside`, reading
    /// `browser` first. No other field matters to it.
    fn asked<'a>(browser: Option<Browser>, inside: &'a dyn CookieStore) -> JobRequest<'a> {
        JobRequest {
            link: "https://no-such-site.invalid/1",
            language: "en",
            browser,
            keep_media: false,
            inside: Some(inside),
            on_saved: &|| {},
            on_browser_read: &|| panic!("no browser's login is found"),
        }
    }

    /// A store with one cookie for any link.
    struct OneCookie;

    impl CookieStore for OneCookie {
        fn cookies_for(
            &self,
            _: tauri::Url,
        ) -> Result<Vec<tauri::webview::Cookie<'static>>, String> {
            Ok(vec![tauri::webview::Cookie::new("session", "fake")])
        }
    }

    #[test]
    fn a_job_looks_at_no_browser_while_the_setting_is_off() {
        let app = crate::settings::tests::app();
        let handle = app.handle();
        settings::choose_browser(handle, "firefox").unwrap();
        let before = crate::testing::browsers_touched();
        let off = asked(settings::browser_to_read(handle), &OneCookie);
        for refused in [false, true] {
            let login = off.login(refused, &mut |_, _| {}).unwrap();
            assert_eq!(login.source, LoginSource::Inside);
        }
        assert_eq!(crate::testing::browsers_touched(), before);
        settings::choose_use_browser(handle, true).unwrap();
        let on = asked(settings::browser_to_read(handle), &OneCookie);
        on.login(false, &mut |_, _| {}).unwrap();
        assert!(crate::testing::browsers_touched() > before);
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
    fn a_stopped_job_says_its_files_are_deleted_only_when_they_are() {
        let stopped = |cleaned| end_job(Err(JobFailure::cancelled()), cleaned).unwrap_err();
        assert_eq!(
            stopped(Ok(())),
            JobFailure::Cancelled {
                files_deleted: true
            }
        );
        let kept = stopped(Err("the folder is busy".into()));
        assert_eq!(kept, JobFailure::cancelled());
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
