//! Updates of the app: checking the feed, and installing a newer version, then restarting.

use tauri::ipc::Channel;
use tauri::{AppHandle, Runtime, State};
use tauri_plugin_updater::{Update, UpdaterExt};

use super::exclusive;
use crate::job::JobFailure;
use crate::jobs::Jobs;
use crate::system::install::{Progress, Reporter};
use crate::updates::{self, UpdateStatus};

/// Whether a newer version is published. Asks nothing online while updates are not set up.
#[tauri::command]
pub async fn check_update<R: Runtime>(app: AppHandle<R>) -> Result<UpdateStatus, String> {
    if !updates::is_set_up(app.config().plugins.0.get("updater")) {
        return Ok(UpdateStatus::NotSetUp);
    }
    Ok(match newer(&app).await? {
        Some(update) => UpdateStatus::Available {
            version: update.version,
        },
        None => UpdateStatus::UpToDate,
    })
}

/// Downloads the newer version, checks its signature, installs it and restarts the app,
/// sending the download's progress to `on_progress`. It takes the job's place, so it never
/// runs during a transcription or the model download.
#[tauri::command]
pub async fn install_update<R: Runtime>(
    app: AppHandle<R>,
    jobs: State<'_, Jobs>,
    on_progress: Channel<Progress>,
) -> Result<(), JobFailure> {
    let update = newer(&app)
        .await
        .map_err(JobFailure::other)?
        .ok_or_else(|| JobFailure::other("no newer version is available"))?;
    exclusive(&app, &jobs, move |_, _| {
        tauri::async_runtime::block_on(download(&update, &on_progress))
            .map_err(|e| JobFailure::other(format!("the update could not be installed: {e}")))
    })
    .await?;
    app.restart()
}

/// The newer version the feed publishes, if any.
async fn newer<R: Runtime>(app: &AppHandle<R>) -> Result<Option<Update>, String> {
    let updater = app
        .updater()
        .map_err(|e| format!("updates are not available: {e}"))?;
    updater
        .check()
        .await
        .map_err(|e| format!("the update check failed: {e}"))
}

/// Downloads and installs `update`, reporting the bytes so far.
async fn download(
    update: &Update,
    on_progress: &Channel<Progress>,
) -> Result<(), tauri_plugin_updater::Error> {
    let mut done = 0u64;
    let mut reporter = None;
    update
        .download_and_install(
            |chunk, total| {
                done += chunk as u64;
                reporter
                    .get_or_insert_with(|| {
                        Reporter::new(total.unwrap_or(0), |p| drop(on_progress.send(p)))
                    })
                    .report(done);
            },
            || {},
        )
        .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nothing_is_asked_online_while_updates_are_not_set_up() {
        let app = crate::settings::tests::app();
        let status = tauri::async_runtime::block_on(check_update(app.handle().clone()));
        assert_eq!(status, Ok(UpdateStatus::NotSetUp));
    }
}
