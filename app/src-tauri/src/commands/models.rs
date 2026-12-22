//! The speech models: whether they are installed, and downloading them.

use tauri::ipc::Channel;
use tauri::{AppHandle, Runtime, State};

use super::{exclusive, in_background};
use crate::job::JobFailure;
use crate::jobs::Jobs;
use crate::places::Places;
use crate::settings;
use crate::steps::transcribe::check_processor;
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
    /// Why missing models are not downloaded here, if they are not: this computer could not
    /// run them. None once they are installed, as the job then says it.
    refusal: Option<JobFailure>,
}

impl ModelStatus {
    /// What the window is told about `models`.
    fn of(models: Status, welcome: bool) -> Self {
        let refusal = if models.installed {
            None
        } else {
            check_processor().err().map(JobFailure::from)
        };
        Self {
            welcome,
            models,
            refusal,
        }
    }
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
    Ok(ModelStatus::of(status, !settings::was_welcomed(&app)))
}

/// Downloads the missing speech models, sending progress to `on_progress`, and returns
/// whether they are now installed, so the window shows Rust's answer. It takes the job's
/// place, so a job and a download never run together; `cancel_job` stops it and keeps
/// what was downloaded for the next try. Starting it ends the welcome for good. Refused
/// before anything else on a computer that could not run the models: every download of
/// them, first, resumed or repeated, starts here.
#[tauri::command]
pub async fn install_models<R: Runtime>(
    app: AppHandle<R>,
    jobs: State<'_, Jobs>,
    on_progress: Channel<Progress>,
) -> Result<ModelStatus, JobFailure> {
    check_processor()?;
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
    Ok(ModelStatus::of(models, false))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::steps::transcribe::tests::on_an_old_processor;
    use tauri::Manager;

    /// Rust's answer about models that are `installed` or still to download.
    fn answer(installed: bool) -> ModelStatus {
        let models = Status {
            installed,
            download_bytes: if installed { 0 } else { 1_000 },
            part_bytes: 0,
            total_bytes: 1_000,
            free_bytes: None,
        };
        ModelStatus::of(models, true)
    }

    #[test]
    fn an_old_processor_starts_no_download_and_keeps_the_welcome() {
        let app = crate::settings::tests::app();
        app.manage(Jobs::default());
        let jobs = app.state::<Jobs>();
        // The slot is taken, so a download that is not refused first still never starts.
        let _running = jobs.begin().unwrap();
        let refused = on_an_old_processor(|| {
            tauri::async_runtime::block_on(install_models(
                app.handle().clone(),
                jobs.clone(),
                Channel::new(|_| panic!("nothing is downloaded")),
            ))
        });
        jobs.end();
        assert_eq!(refused.err().unwrap(), JobFailure::ProcessorTooOld);
        assert!(!settings::was_welcomed(app.handle()));
    }

    #[test]
    fn the_status_says_when_the_models_would_be_of_no_use_here() {
        let sent = |status| serde_json::to_value(status).unwrap()["refusal"].clone();
        let old = |installed| on_an_old_processor(|| sent(answer(installed)));
        assert_eq!(old(false), serde_json::json!({"kind": "processorTooOld"}));
        assert!(old(true).is_null(), "with the models, the job says it");
        assert!(sent(answer(false)).is_null());
    }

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
