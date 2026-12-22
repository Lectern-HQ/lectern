//! The speech models: whether they are installed, and downloading them.

use tauri::ipc::Channel;
use tauri::{AppHandle, Runtime, State};

use super::{exclusive, in_background};
use crate::job::JobFailure;
use crate::jobs::Jobs;
use crate::places::Places;
use crate::settings;
use crate::system::http::Client;
use crate::system::install::{self, Progress, Status};
use crate::system::models::catalog;

/// What [`model_status`] and [`install_models`] send.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelStatus {
    /// Whether to welcome the user before the download: Lectern was never used here.
    welcome: bool,
    /// The models and what is left to download.
    #[serde(flatten)]
    models: Status,
}

/// Whether the speech models are installed, and if not, the download's size and the free
/// space, for the first run screen. Answers without reading the models; their SHA-256 is
/// then checked in the background (`install::verify`), so a job finds them checked and a
/// model found wrong shows as missing the next time the window asks.
#[tauri::command]
pub async fn model_status<R: Runtime>(app: AppHandle<R>) -> Result<ModelStatus, JobFailure> {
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
    Ok(ModelStatus {
        welcome: !settings::was_welcomed(&app),
        models: status,
    })
}

/// Downloads the missing speech models, sending progress to `on_progress`, and returns
/// whether they are now installed, so the window shows Rust's answer. It takes the job's
/// place, so a job and a download never run together; `cancel_job` stops it and keeps
/// what was downloaded for the next try. Starting it ends the welcome for good.
#[tauri::command]
pub async fn install_models<R: Runtime>(
    app: AppHandle<R>,
    jobs: State<'_, Jobs>,
    on_progress: Channel<Progress>,
) -> Result<ModelStatus, JobFailure> {
    // A failed save only shows the welcome once more, the next time the app opens.
    drop(settings::remember_welcomed(&app));
    let models = exclusive(&app, &jobs, move |places, cancel| {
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
    .await?;
    Ok(ModelStatus {
        welcome: false,
        models,
    })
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
        assert_eq!(status.models.installed, status.models.download_bytes == 0);
        assert!(status.welcome);
        let sent = serde_json::to_value(&status).unwrap();
        assert!(
            sent["installed"].is_boolean() && sent["partBytes"].is_u64(),
            "{sent}"
        );

        let _running = jobs.begin().unwrap();
        let refused = tauri::async_runtime::block_on(install_models(
            handle,
            jobs.clone(),
            Channel::new(|_| Ok(())),
        ));
        assert_eq!(
            refused.err().unwrap(),
            JobFailure::other("a job is already running")
        );
        jobs.end();
        let after = tauri::async_runtime::block_on(model_status(app.handle().clone())).unwrap();
        assert!(!after.welcome, "the download was asked for");
    }
}
