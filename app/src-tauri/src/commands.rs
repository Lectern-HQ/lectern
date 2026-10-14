//! The commands the window may call. They are the only way the interface reaches the
//! browser session, the tools and the disk (docs/decisions/0002-tools-run-from-rust.md).

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, Runtime, State};

use crate::job::{self, JobEvent, Output, Tools, Transcript};
use crate::models;
use crate::process::Cancel;
use crate::save;
use crate::session;
use crate::tools::{self, Tool};

/// The job that is running, if any: one job at a time.
#[derive(Default)]
pub struct Jobs(Mutex<Option<Cancel>>);

impl Jobs {
    /// Registers a new job, or refuses if one is already running.
    fn begin(&self) -> Result<Cancel, String> {
        let mut running = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if running.is_some() {
            return Err("a job is already running".into());
        }
        let cancel = Cancel::default();
        *running = Some(cancel.clone());
        Ok(cancel)
    }

    /// Makes room for the next job.
    fn end(&self) {
        *self.0.lock().unwrap_or_else(|e| e.into_inner()) = None;
    }

    /// Stops the running job, if any.
    fn cancel(&self) {
        if let Some(cancel) = self.0.lock().unwrap_or_else(|e| e.into_inner()).as_ref() {
            cancel.cancel();
        }
    }
}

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
) -> Result<Transcript, String> {
    let cancel = jobs.begin()?;
    let work_dir = work_dir(&app);
    let out_dir = output_dir(&app);
    let models_dirs = app
        .path()
        .app_data_dir()
        .map(|dir| {
            models::search_folders(
                &dir,
                std::env::var_os("LECTERN_MODELS_DIR").map(PathBuf::from),
            )
        })
        .map_err(|e| format!("no data folder for the app: {e}"));
    let result = tauri::async_runtime::spawn_blocking(move || {
        let tools = Tools {
            yt_dlp: tools::locate(Tool::YtDlp).map_err(|e| e.to_string())?,
            ffmpeg: tools::locate(Tool::Ffmpeg).map_err(|e| e.to_string())?,
            whisper: tools::locate(Tool::Whisper).map_err(|e| e.to_string())?,
            models: models::locate_in(&models_dirs?)?,
        };
        job::run(
            &link,
            &language,
            &work_dir?,
            &Output {
                folder: &out_dir?,
                date: &today(),
            },
            &tools,
            &cancel,
            |link| session::cookie_file_for(link).map_err(|e| e.to_string()),
            // The window may have closed; the job goes on until it ends or is cancelled.
            move |event| drop(on_event.send(event)),
        )
    })
    .await
    .unwrap_or_else(|e| Err(format!("the job stopped unexpectedly: {e}")));
    jobs.end();
    result
}

/// Stops the running job, if any.
#[tauri::command]
pub fn cancel_job(jobs: State<'_, Jobs>) {
    jobs.cancel();
}

/// Where transcripts are saved: `Lectern Transcripts` in the user's Documents folder.
fn output_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    app.path()
        .document_dir()
        .map(|dir| dir.join(OUTPUT_FOLDER))
        .map_err(|e| format!("no Documents folder: {e}"))
}

const OUTPUT_FOLDER: &str = "Lectern Transcripts";

/// Today's date (UTC) as `YYYY-MM-DD`.
fn today() -> String {
    let days = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_secs() / 86_400);
    save::date_from_days(days as i64)
}

/// The app's private work folder, created readable only by the user.
fn work_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("no cache folder for the app: {e}"))?
        .join("work");
    create_private_dir(&dir).map_err(|e| format!("cannot create {}: {e}", dir.display()))?;
    Ok(dir)
}

fn create_private_dir(dir: &Path) -> std::io::Result<()> {
    let mut builder = std::fs::DirBuilder::new();
    builder.recursive(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    builder.create(dir)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_one_job_runs_at_a_time() {
        let jobs = Jobs::default();
        let first = jobs.begin().unwrap();
        assert_eq!(jobs.begin().unwrap_err(), "a job is already running");
        jobs.cancel();
        assert!(first.is_cancelled());
        jobs.end();
        assert!(!jobs.begin().unwrap().is_cancelled());
    }

    #[test]
    fn transcripts_go_to_lectern_transcripts_in_documents() {
        let app = tauri::test::mock_app();
        let dir = output_dir(app.handle()).unwrap();
        assert!(dir.ends_with("Lectern Transcripts"));
        assert_eq!(today().len(), 10);
        assert!(today().starts_with("20"));
    }

    #[test]
    fn cancelling_with_no_job_does_nothing() {
        Jobs::default().cancel();
    }

    #[test]
    fn the_work_folder_is_in_the_apps_cache_folder() {
        let app = tauri::test::mock_app();
        let dir = work_dir(app.handle()).unwrap();
        assert!(dir.ends_with("work"));
        assert!(dir.is_dir());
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
        assert_eq!(refused.unwrap_err(), "a job is already running");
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

    #[cfg(unix)]
    #[test]
    fn the_work_folder_is_private() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("lectern-work-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        create_private_dir(&dir.join("work")).unwrap();
        let mode = std::fs::metadata(dir.join("work"))
            .unwrap()
            .permissions()
            .mode();
        assert_eq!(mode & 0o777, 0o700);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
