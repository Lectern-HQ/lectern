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
    use crate::testing::server::Server;
    use serde_json::json;
    use tauri::test::MockRuntime;
    use tauri_plugin_updater::Error;

    // A stand-in archive signed with a throwaway key (`tauri signer sign`), once with
    // `--app-version 99.0.0` and once without a version. Only the public key is kept.
    /// The throwaway key's public half, as `plugins.updater.pubkey` holds it.
    const TEST_KEY: &str = include_str!("../testing/updates/key.pub");
    /// The stand-in archive (any bytes: the download is checked, never unpacked).
    const ARCHIVE: &[u8] = include_bytes!("../testing/updates/archive");
    /// The archive's signature made with `--app-version 99.0.0`.
    const SIGNED_FOR_99: &str = include_str!("../testing/updates/signed-99.0.0.sig");
    /// The archive's signature made without a version, as the 0.1.0 update was.
    const SIGNED_WITHOUT_VERSION: &str = include_str!("../testing/updates/unversioned.sig");

    #[test]
    fn nothing_is_asked_online_while_updates_are_not_set_up() {
        let app = crate::settings::tests::app();
        let status = tauri::async_runtime::block_on(check_update(app.handle().clone()));
        assert_eq!(status, Ok(UpdateStatus::NotSetUp));
    }

    /// An app with the shipped updater settings, except that it trusts the test key and reads
    /// its feed over plain http from `feed`.
    fn app_reading(feed: &Server) -> tauri::App<MockRuntime> {
        let shipped: serde_json::Value =
            serde_json::from_str(include_str!("../../tauri.conf.json")).unwrap();
        let mut updater = shipped["plugins"]["updater"].clone();
        updater["pubkey"] = json!(TEST_KEY.trim());
        updater["endpoints"] = json!([feed.url()]);
        updater["dangerousInsecureTransportProtocol"] = json!(true);
        let mut context = tauri::test::mock_context(tauri::test::noop_assets());
        context
            .config_mut()
            .plugins
            .0
            .insert("updater".into(), updater);
        tauri::test::mock_builder()
            .plugin(tauri_plugin_updater::Builder::new().build())
            .build(context)
            .unwrap()
    }

    /// Runs the plugin's own check and download (which verifies the signature) for a feed
    /// that announces `version` with the test archive and `signature`.
    fn download_offered(version: &str, signature: &str) -> Result<(), Error> {
        let archive = Server::serving(ARCHIVE.to_vec());
        let feed = json!({
            "version": version,
            "platforms": {"test": {"url": archive.url(), "signature": signature.trim()}}
        });
        let feed = Server::serving(serde_json::to_vec(&feed).unwrap());
        let app = app_reading(&feed);
        tauri::async_runtime::block_on(async {
            let updater = app.updater_builder().target("test").build()?;
            let update = updater
                .check()
                .await?
                .expect("the feed offers a newer version");
            update.download(|_, _| {}, || {}).await.map(drop)
        })
    }

    #[test]
    fn an_update_is_accepted_only_when_its_signature_names_the_announced_version() {
        assert!(download_offered("99.0.0", SIGNED_FOR_99).is_ok());
        assert!(matches!(
            download_offered("100.0.0", SIGNED_FOR_99),
            Err(Error::SignedVersionMismatch { .. })
        ));
        assert!(matches!(
            download_offered("99.0.0", SIGNED_WITHOUT_VERSION),
            Err(Error::MissingSignedVersion)
        ));
    }
}
