//! Updates of the app: checking the feed, and installing a newer version, then restarting.
//! The requests themselves are in `updates/download.rs`.

use tauri::ipc::Channel;
use tauri::{AppHandle, Runtime, State};

use super::exclusive;
use crate::job::JobFailure;
use crate::jobs::Jobs;
use crate::system::install::Progress;
use crate::updates::download::{UpdateError, download, newer};
use crate::updates::{self, UpdateFailure, UpdateProblem, UpdateStatus};

/// Whether a newer version is published, or why the check failed (its detail is logged).
/// Asks nothing online while updates are not set up.
#[tauri::command]
pub async fn check_update<R: Runtime>(app: AppHandle<R>) -> UpdateStatus {
    if !updates::is_set_up(app.config().plugins.0.get("updater")) {
        return UpdateStatus::NotSetUp;
    }
    match newer(&app).await {
        Ok(Some(update)) => UpdateStatus::Available {
            version: update.version,
        },
        Ok(None) => UpdateStatus::UpToDate,
        Err(failure) => UpdateStatus::Failed {
            problem: failure.logged(),
        },
    }
}

/// Downloads the newer version, checks its signature, installs it and restarts the app,
/// sending the download's progress to `on_progress`. It takes the job's place, so it never
/// runs during a transcription or the model download, and `cancel_job` stops the download.
/// Once downloaded, the install itself is not interrupted. On macOS, Lectern installs it
/// itself (`updates::bundle`): only when this account can replace the app without an
/// administrator, and only an app signed with this build's Developer ID, swapped in at once.
#[tauri::command]
pub async fn install_update<R: Runtime>(
    app: AppHandle<R>,
    jobs: State<'_, Jobs>,
    on_progress: Channel<Progress>,
) -> Result<(), JobFailure> {
    #[cfg(target_os = "macos")]
    let installed = updates::bundle::Installed::running(&app.config().identifier)?;
    let update = newer(&app)
        .await?
        .ok_or_else(|| UpdateFailure::new(UpdateProblem::Other, "no newer version is available"))?;
    exclusive(&app, &jobs, move |_, cancel| {
        let send = |p| drop(on_progress.send(p));
        let archive = tauri::async_runtime::block_on(download(&update, &cancel, send))?;
        // A Cancel pressed as the download ended still counts: nothing is installed.
        if cancel.is_cancelled() {
            return Err(UpdateError::Cancelled.into());
        }
        #[cfg(target_os = "macos")]
        let placed = installed.install(&archive);
        #[cfg(not(target_os = "macos"))]
        let placed = update.install(archive).map_err(UpdateFailure::from);
        placed.map_err(JobFailure::from)
    })
    .await?;
    app.restart()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nothing_is_asked_online_while_updates_are_not_set_up() {
        let app = crate::settings::tests::app();
        let status = tauri::async_runtime::block_on(check_update(app.handle().clone()));
        assert_eq!(status, UpdateStatus::NotSetUp);
    }
}
