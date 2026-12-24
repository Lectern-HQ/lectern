//! The commands the window may call. They are the only way the interface reaches the
//! browser session, the tools and the disk (docs/decisions/0002-tools-run-from-rust.md).
//! Each command is thin: the work is in `job`, `steps` and `system`. One file per area;
//! `lib.rs` registers each command by its file's path.

pub mod browsers;
pub mod feedback;
pub mod history;
pub mod in_app_login;
pub mod job;
pub mod licence;
pub mod models;
pub mod platform;
pub mod queue;
pub mod quit;
pub mod settings;
pub mod system_settings;
pub mod transcript;
pub mod updates;

use tauri::{AppHandle, Runtime};

use crate::job::JobFailure;
use crate::jobs::Jobs;
use crate::places::Places;
use crate::system::process::Cancel;
use crate::system::work::KeepAwake;

/// Runs `work` as the one job allowed at a time (a transcription or the model download):
/// takes the job slot, keeps the computer awake, runs on a worker thread, and frees the
/// slot at the end whatever the result, then asks about a key a link opened meanwhile.
/// `cancel_job` stops it.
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
    crate::links::ask_after_job(app);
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

/// Runs `work`, which reads the settings, with the app on a worker thread, not the
/// window's: a read of the disk or the Keychain never holds up the window there.
#[cfg(not(test))]
async fn off_main<R: Runtime, T: Send + 'static>(
    app: &AppHandle<R>,
    work: impl FnOnce(&AppHandle<R>) -> T + Send + 'static,
) -> Result<T, String> {
    let app = app.clone();
    in_background(move || work(&app)).await
}

/// Runs `work` on the test's own thread, whose settings file it reads (`settings::file`).
#[cfg(test)]
async fn off_main<R: Runtime, T>(
    app: &AppHandle<R>,
    work: impl FnOnce(&AppHandle<R>) -> T,
) -> Result<T, String> {
    Ok(work(app))
}
