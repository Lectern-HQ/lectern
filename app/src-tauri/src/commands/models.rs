//! The speech models: whether they are installed, and downloading them.

use tauri::ipc::Channel;
use tauri::{AppHandle, Runtime, State};

use super::{exclusive, in_background};
use crate::job::JobFailure;
use crate::jobs::Jobs;
use crate::places::Places;
use crate::system::http::Client;
use crate::system::install::{self, Progress, Status};
use crate::system::models::catalog;

/// Whether the speech models are installed, and if not, the download's size and the free
/// space, for the first run screen. Answers without reading the models; their SHA-256 is
/// then checked in the background (`install::verify`), so a job finds them checked and a
/// model found wrong shows as missing the next time the window asks.
#[tauri::command]
pub async fn model_status<R: Runtime>(app: AppHandle<R>) -> Result<Status, JobFailure> {
    let places = Places::of(&app).map_err(JobFailure::other)?;
    let folders = places.models.clone();
    let status = in_background(move || install::status(&places.models, catalog()))
        .await
        .map_err(JobFailure::other)?
        .map_err(JobFailure::from)?;
    if status.installed {
        // Not waited for: the window has its answer already.
        drop(tauri::async_runtime::spawn_blocking(move || {
            install::verify(&folders, catalog());
        }));
    }
    Ok(status)
}

/// Downloads the missing speech models, sending progress to `on_progress`, and returns
/// whether they are now installed, so the window shows Rust's answer. It takes the job's
/// place, so a job and a download never run together; `cancel_job` stops it and keeps
/// what was downloaded for the next try.
#[tauri::command]
pub async fn install_models<R: Runtime>(
    app: AppHandle<R>,
    jobs: State<'_, Jobs>,
    on_progress: Channel<Progress>,
) -> Result<Status, JobFailure> {
    exclusive(&app, &jobs, move |places, cancel| {
        let mut send = |progress| drop(on_progress.send(progress));
        install::install(
            &Client::secure(),
            &places.models,
            catalog(),
            &cancel,
            &mut send,
        )?;
        Ok(install::status(&places.models, catalog())?)
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri::Manager;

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
