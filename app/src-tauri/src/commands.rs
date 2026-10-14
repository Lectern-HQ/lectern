//! The commands the window may call. They are the only way the interface reaches the
//! browser session, the tools and the disk (docs/decisions/0002-tools-run-from-rust.md).

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, Runtime, State};

use crate::download::{self, Cancel, Progress};
use crate::session;
use crate::tools::{self, Tool};

/// The download that is running, if any: one job at a time.
#[derive(Default)]
pub struct Downloads(Mutex<Option<Cancel>>);

impl Downloads {
    /// Registers a new download, or refuses if one is already running.
    fn begin(&self) -> Result<Cancel, String> {
        let mut running = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if running.is_some() {
            return Err("a download is already running".into());
        }
        let cancel = Cancel::default();
        *running = Some(cancel.clone());
        Ok(cancel)
    }

    /// Makes room for the next download.
    fn end(&self) {
        *self.0.lock().unwrap_or_else(|e| e.into_inner()) = None;
    }

    /// Stops the running download, if any.
    fn cancel(&self) {
        if let Some(cancel) = self.0.lock().unwrap_or_else(|e| e.into_inner()).as_ref() {
            cancel.cancel();
        }
    }
}

/// Downloads the lecture at `link` into the app's work folder and returns the file's path.
/// Progress is sent on `on_progress`; `cancel_download` stops it.
#[tauri::command]
pub async fn download<R: Runtime>(
    app: AppHandle<R>,
    downloads: State<'_, Downloads>,
    link: String,
    on_progress: Channel<Progress>,
) -> Result<PathBuf, String> {
    let cancel = downloads.begin()?;
    let work_dir = work_dir(&app);
    let result = tauri::async_runtime::spawn_blocking(move || {
        let work_dir = work_dir?;
        download_lecture(&link, &work_dir, &cancel, |progress| {
            // The window may have closed; the download goes on until it ends or is cancelled.
            let _ = on_progress.send(progress);
        })
    })
    .await
    .unwrap_or_else(|e| Err(format!("the download stopped unexpectedly: {e}")));
    downloads.end();
    result
}

/// Stops the running download, if any.
#[tauri::command]
pub fn cancel_download(downloads: State<'_, Downloads>) {
    downloads.cancel();
}

/// The steps of one download: cookie file, yt-dlp, and the cookie file deleted again as
/// soon as yt-dlp has ended, whatever the result.
fn download_lecture(
    link: &str,
    work_dir: &Path,
    cancel: &Cancel,
    on_progress: impl FnMut(Progress),
) -> Result<PathBuf, String> {
    let yt_dlp = tools::locate(Tool::YtDlp).map_err(|e| e.to_string())?;
    let cookie_file = session::cookie_file_for(link).map_err(|e| e.to_string())?;
    let args = download::arguments(link, cookie_file.path(), work_dir);
    let result = download::run(&yt_dlp, &args, cancel, on_progress);
    drop(cookie_file);
    result.map_err(|e| e.to_string())
}

/// The app's private work folder for downloads, created readable only by the user.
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
    fn only_one_download_runs_at_a_time() {
        let downloads = Downloads::default();
        let first = downloads.begin().unwrap();
        assert_eq!(
            downloads.begin().unwrap_err(),
            "a download is already running"
        );
        downloads.cancel();
        assert!(first.is_cancelled());
        downloads.end();
        assert!(!downloads.begin().unwrap().is_cancelled());
    }

    #[test]
    fn the_work_folder_is_in_the_apps_cache_folder() {
        let app = tauri::test::mock_app();
        let dir = work_dir(app.handle()).unwrap();
        assert!(dir.ends_with("work"));
        assert!(dir.is_dir());
    }

    #[test]
    fn the_download_command_refuses_a_second_download_and_reports_errors() {
        let app = tauri::test::mock_builder()
            .manage(Downloads::default())
            .build(tauri::test::mock_context(tauri::test::noop_assets()))
            .unwrap();
        let handle = app.handle().clone();
        let state = app.state::<Downloads>();
        let channel = Channel::new(|_| Ok(()));

        let running = state.begin().unwrap();
        let refused = tauri::async_runtime::block_on(download(
            handle.clone(),
            state.clone(),
            "https://no-such-site.invalid/x".into(),
            channel.clone(),
        ));
        assert_eq!(refused.unwrap_err(), "a download is already running");
        cancel_download(state.clone());
        assert!(running.is_cancelled());
        state.end();

        let failed = tauri::async_runtime::block_on(download(
            handle,
            state.clone(),
            "http://not-https.example".into(),
            channel,
        ));
        assert!(failed.is_err());
        assert!(
            state.begin().is_ok(),
            "the slot is free again after a failure"
        );
    }

    #[test]
    fn cancelling_with_no_download_does_nothing() {
        Downloads::default().cancel();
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

    #[test]
    fn a_link_nobody_is_logged_in_to_stops_before_any_download() {
        let err = download_lecture(
            "https://no-such-site.invalid/x",
            Path::new("/unused"),
            &Cancel::default(),
            |_| panic!("no progress expected"),
        )
        .unwrap_err();
        assert!(
            err.contains("yt-dlp")
                || err.contains("no browser is logged in")
                || err.contains("login"),
            "{err}"
        );
    }
}
