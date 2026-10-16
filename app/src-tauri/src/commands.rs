//! The commands the window may call. They are the only way the interface reaches the
//! browser session, the tools and the disk (docs/decisions/0002-tools-run-from-rust.md).
//! Each command is thin: the work is in `job`, `steps` and `system`.

use std::path::Path;

use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, Runtime, State};
use tauri_plugin_dialog::DialogExt;

use crate::browsers::{self, BrowserList};
use crate::drops::{self, DropEvent, Drops};
use crate::finished::Finished;
use crate::job::{self, Events, JobFailure, JobView, Request, Session, Sink, Tools, Transcript};
use crate::jobs::Jobs;
use crate::places::{self, Places};
use crate::quit::QuitWatch;
use crate::settings;
use crate::steps::transcribe::Whisper;
use crate::steps::{cookies_txt, session};
use crate::system::http::Client;
use crate::system::install::{self, Progress, Status};
use crate::system::models::{self, catalog};
use crate::system::process::Cancel;
use crate::system::tools::{self, Tool};
use crate::system::work::{self, KeepAwake};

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
    let transcript = exclusive(&app, &jobs, move |places, cancel| {
        // The window may have closed; the job goes on until it ends or is cancelled.
        let mut events = Events::new(move |view| drop(on_event.send(view)));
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
    .await?;
    app.state::<Finished>().set(transcript.files.clone());
    if let Some(file) = dropped {
        delete_dropped_if_asked(&app, &file);
    }
    Ok(transcript)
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

/// Sends `on_request` a message each time the user wants to quit while work runs, so the
/// window can ask first. The window calls it once, at start.
#[tauri::command]
pub fn watch_quit(watch: State<'_, QuitWatch>, on_request: Channel<()>) {
    watch.watch(on_request);
}

/// Quits the app; the quit stops the running work and removes its files.
#[tauri::command]
pub fn quit_app<R: Runtime>(app: AppHandle<R>) {
    app.exit(0);
}

/// Stops the running job or model download, if any.
#[tauri::command]
pub fn cancel_job(jobs: State<'_, Jobs>) {
    jobs.cancel();
}

/// Whether `link` can be used and which browser's login the job would use. Reads no cookie
/// values and shows no permission dialog, so the window can call it while the user types.
#[tauri::command]
pub async fn check_link<R: Runtime>(
    app: AppHandle<R>,
    link: String,
) -> Result<session::LinkCheck, String> {
    let chosen = settings::chosen_browser(&app);
    in_background(move || session::check_link(&link, chosen))
        .await?
        .map_err(|e| e.to_string())
}

/// The browser the user chose, if any, and the installed browsers to choose from, with the
/// best guess. Shows no permission dialog.
#[tauri::command]
pub async fn browsers<R: Runtime>(app: AppHandle<R>) -> Result<BrowserChoice, String> {
    let chosen = settings::chosen_browser(&app).map(|b| b.id().to_owned());
    let list = in_background(browsers::installed).await?;
    Ok(BrowserChoice { chosen, list })
}

/// Saves the browser the user chose, by its id from [`browsers`], and returns the choice as
/// it now stands, so the window shows what was saved.
#[tauri::command]
pub async fn choose_browser<R: Runtime>(
    app: AppHandle<R>,
    id: String,
) -> Result<BrowserChoice, String> {
    settings::choose_browser(&app, &id)?;
    browsers(app).await
}

/// The settings the Settings screen's General tab shows. Shows no permission dialog.
#[tauri::command]
pub fn general_settings<R: Runtime>(app: AppHandle<R>) -> Result<GeneralSettings, String> {
    Ok(GeneralSettings {
        language: settings::default_language(&app),
        output_folder: places::output_shown(&app)?,
        keep_media: settings::keep_media(&app),
        delete_dropped: settings::delete_dropped(&app),
    })
}

/// Saves `code` (from `app/shared/languages.json`) as the default transcript language, and
/// returns the settings as they now stand, so the window shows what was saved.
#[tauri::command]
pub fn choose_language<R: Runtime>(
    app: AppHandle<R>,
    code: String,
) -> Result<GeneralSettings, String> {
    settings::choose_language(&app, &code)?;
    general_settings(app)
}

/// Saves whether the downloaded recording is kept next to the transcript, and returns the
/// settings as they now stand.
#[tauri::command]
pub fn choose_keep_media<R: Runtime>(
    app: AppHandle<R>,
    keep: bool,
) -> Result<GeneralSettings, String> {
    settings::choose_keep_media(&app, keep)?;
    general_settings(app)
}

/// Exports the last transcript as `format` (`txt`, `srt` or `vtt`): Rust asks where with
/// the system's save dialog and copies the file there. Returns where it went, as the window
/// shows it, or nothing if the user closed the dialog. The window never passes a path.
#[tauri::command]
pub async fn export_transcript<R: Runtime>(
    app: AppHandle<R>,
    format: String,
) -> Result<Option<String>, String> {
    let source = app.state::<Finished>().file(&format)?;
    let name = source
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let dialog = app.clone();
    let picked = in_background(move || {
        dialog
            .dialog()
            .file()
            .set_title("Export the transcript")
            .set_file_name(name)
            .add_filter(format.clone(), &[format.as_str()])
            .blocking_save_file()
    })
    .await?;
    let Some(target) = picked else {
        return Ok(None);
    };
    let target = target
        .into_path()
        .map_err(|e| format!("this place cannot be used: {e}"))?;
    std::fs::copy(&source, &target).map_err(|e| format!("the file could not be saved: {e}"))?;
    Ok(Some(places::shown_path(&app, &target)))
}

/// After a successful job with a dropped `cookies.txt`: deletes the file for good if the
/// user said so, and stops using it. A file that cannot be deleted stays in use, so the
/// window still shows it.
fn delete_dropped_if_asked<R: Runtime>(app: &AppHandle<R>, file: &Path) {
    if settings::delete_dropped(app) == Some(true) && std::fs::remove_file(file).is_ok() {
        app.state::<Drops>().forget();
    }
}

/// Starts sending drop events (files dragged onto the window) to `on_drop`. The window
/// calls it once, at start.
#[tauri::command]
pub fn watch_drops(drops: State<'_, Drops>, on_drop: Channel<DropEvent>) {
    drops.watch(on_drop);
}

/// The dropped `cookies.txt` for `link`: its name, the site and how many cookies it has
/// for it, or nothing when no file was dropped. Keeps no cookie.
#[tauri::command]
pub async fn dropped_cookies<R: Runtime>(
    app: AppHandle<R>,
    link: String,
) -> Result<Option<DroppedCookies>, String> {
    let Some(file) = app.state::<Drops>().file() else {
        return Ok(None);
    };
    let counted = in_background(move || {
        cookies_txt::count_for(&file, &link).map(|(host, count)| DroppedCookies {
            file_name: drops::file_name(&file),
            host,
            count,
        })
    })
    .await?;
    counted.map(Some).map_err(|e| e.to_string())
}

/// What [`dropped_cookies`] sends.
#[derive(Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DroppedCookies {
    /// The file's name.
    file_name: String,
    /// The lecture's site.
    host: String,
    /// How many of its cookies are for that site.
    count: usize,
}

/// Stops using the dropped `cookies.txt`; the file is left alone.
#[tauri::command]
pub fn forget_dropped(drops: State<'_, Drops>) {
    drops.forget();
}

/// Saves whether a dropped `cookies.txt` is deleted for good after use, and returns the
/// settings as they now stand.
#[tauri::command]
pub fn choose_delete_dropped<R: Runtime>(
    app: AppHandle<R>,
    delete: bool,
) -> Result<GeneralSettings, String> {
    settings::choose_delete_dropped(&app, delete)?;
    general_settings(app)
}

/// Shows the last transcript's `.txt` selected in the Finder. Rust asks the system
/// directly (the opener crate's function, no plugin and no window permission); the window
/// never passes a path. A plain command, so it runs on the main thread as AppKit wants.
#[tauri::command]
pub fn show_transcript<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    let path = app.state::<Finished>().file("txt")?;
    tauri_plugin_opener::reveal_item_in_dir(path)
        .map_err(|e| format!("the folder could not be shown: {e}"))
}

/// Asks the user for a folder for transcripts with the system's folder dialog, opened by
/// Rust (the window has no dialog permission and never passes a path), and saves it if
/// Lectern can write there. Returns the settings as they now stand; unchanged if the user
/// closed the dialog.
#[tauri::command]
pub async fn choose_output_folder<R: Runtime>(
    app: AppHandle<R>,
) -> Result<GeneralSettings, String> {
    let dialog = app.clone();
    let start = places::output_dir(&app)?;
    let picked = in_background(move || {
        dialog
            .dialog()
            .file()
            .set_title("Folder for transcripts")
            .set_directory(start)
            .blocking_pick_folder()
    })
    .await?;
    if let Some(folder) = picked {
        let folder = folder
            .into_path()
            .map_err(|e| format!("the folder could not be used: {e}"))?;
        settings::choose_output_folder(&app, &folder)?;
    }
    general_settings(app)
}

/// The last lecture site and the ids of the browsers with a login for it, for Settings.
/// Decrypts nothing and shows no permission dialog.
#[tauri::command]
pub async fn site_logins<R: Runtime>(app: AppHandle<R>) -> Result<SiteLogins, String> {
    let Some(site) = settings::last_site(&app) else {
        return Ok(SiteLogins::default());
    };
    let host = site.clone();
    let logged_in = in_background(move || session::browsers_logged_in(&host))
        .await?
        .map_err(|e| e.to_string())?;
    Ok(SiteLogins {
        site: Some(site),
        logged_in,
    })
}

/// What [`site_logins`] sends.
#[derive(Debug, Default, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SiteLogins {
    /// The last lecture site's host name, or none before the first job.
    site: Option<String>,
    /// The ids of the browsers with a login for it, most recently used first.
    logged_in: Vec<String>,
}

/// What [`general_settings`] sends.
#[derive(Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GeneralSettings {
    /// The default transcript language's code, or none if the user never chose one.
    language: Option<String>,
    /// Where transcripts are saved, as the window shows it (`~/Documents/...`).
    output_folder: String,
    /// Whether the downloaded recording is kept next to the transcript.
    keep_media: bool,
    /// Whether a dropped `cookies.txt` is deleted after use; none until the user answered.
    delete_dropped: Option<bool>,
}

/// What [`browsers`] sends: the saved choice and the list to choose from.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserChoice {
    /// The id of the browser the user chose, or none on the first run.
    chosen: Option<String>,
    /// The installed browsers and the best guess.
    #[serde(flatten)]
    list: BrowserList,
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
    fn the_link_check_command_says_why_a_link_is_unusable() {
        let app = crate::settings::tests::app();
        let result =
            tauri::async_runtime::block_on(check_link(app.handle().clone(), "ftp://x".into()));
        assert_eq!(
            result.unwrap(),
            session::LinkCheck::Unusable {
                problem: "only https links are accepted".into()
            }
        );
    }

    #[test]
    fn the_browser_commands_list_the_browsers_and_save_the_choice() {
        let app = crate::settings::tests::app();
        let handle = app.handle().clone();
        let choice = tauri::async_runtime::block_on(browsers(handle.clone())).unwrap();
        let sent = serde_json::to_value(&choice).unwrap();
        assert!(sent["browsers"].is_array() && sent.get("guess").is_some());
        let choose =
            |id: &str| tauri::async_runtime::block_on(choose_browser(handle.clone(), id.into()));
        assert_eq!(choose("arc").unwrap().chosen.as_deref(), Some("arc"));
        let choice = tauri::async_runtime::block_on(browsers(handle.clone())).unwrap();
        assert_eq!(choice.chosen.as_deref(), Some("arc"));
        assert!(choose("netscape").is_err());
    }

    #[test]
    fn nothing_is_shown_before_a_transcript_exists() {
        let app = crate::settings::tests::app();
        app.manage(Finished::default());
        assert_eq!(
            show_transcript(app.handle().clone()).unwrap_err(),
            "no transcript has been made yet"
        );
    }

    #[test]
    fn a_dropped_file_is_counted_for_the_link_and_forgotten_on_request() {
        let app = crate::settings::tests::app();
        app.manage(Drops::default());
        let handle = app.handle().clone();
        let count = |link: &str| {
            tauri::async_runtime::block_on(dropped_cookies(handle.clone(), link.into()))
        };
        assert_eq!(count("https://a.ch/1"), Ok(None));
        let dir = crate::testing::TempFolder::new("commands-dropped");
        let path = dir.join("cookies.txt");
        std::fs::write(&path, "a.ch\tFALSE\t/\tTRUE\t0\tn\tv\n").unwrap();
        app.state::<Drops>()
            .on_drag_drop(&tauri::DragDropEvent::Drop {
                paths: vec![path.clone()],
                position: tauri::PhysicalPosition::new(0.0, 0.0),
            });
        let found = count("https://a.ch/1").unwrap().unwrap();
        assert_eq!(
            serde_json::to_value(found).unwrap(),
            serde_json::json!({"fileName": "cookies.txt", "host": "a.ch", "count": 1})
        );
        assert!(count("ftp://x").is_err());
        delete_dropped_if_asked(&handle, &path);
        assert!(path.exists(), "not deleted before the user said so");
        choose_delete_dropped(handle.clone(), true).unwrap();
        delete_dropped_if_asked(&handle, &path);
        assert!(!path.exists());
        assert_eq!(app.state::<Drops>().file(), None);
        forget_dropped(app.state::<Drops>());
    }

    #[test]
    fn before_the_first_job_there_is_no_site_to_check() {
        let app = crate::settings::tests::app();
        let logins = tauri::async_runtime::block_on(site_logins(app.handle().clone())).unwrap();
        assert_eq!(logins, SiteLogins::default());
        let sent = serde_json::to_value(logins).unwrap();
        assert_eq!(sent, serde_json::json!({"site": null, "loggedIn": []}));
    }

    #[test]
    fn the_general_settings_give_the_language_and_the_output_folder() {
        let app = crate::settings::tests::app();
        let handle = app.handle().clone();
        let saved = choose_language(handle.clone(), "de".into()).unwrap();
        assert_eq!(saved, general_settings(handle.clone()).unwrap());
        let sent = serde_json::to_value(saved).unwrap();
        assert_eq!(sent["language"], "de");
        assert!(
            sent["outputFolder"]
                .as_str()
                .unwrap()
                .ends_with(" Transcripts")
        );
        assert!(choose_language(handle.clone(), "xx".into()).is_err());
        assert_eq!(sent["keepMedia"], false);
        assert!(choose_keep_media(handle, true).unwrap().keep_media);
    }

    #[test]
    fn the_job_command_refuses_a_second_job_and_frees_the_slot_after_a_failure() {
        let app = crate::settings::tests::app();
        app.manage(Jobs::default());
        app.manage(Drops::default());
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
        let app = crate::settings::tests::app();
        app.manage(Jobs::default());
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
