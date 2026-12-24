//! Updates of the app: checking the feed, and installing a newer version, then restarting.
//! Every request has time limits, the archive has a maximum size, and Cancel (or Quit) stops
//! its download (#247).

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use tauri::ipc::Channel;
use tauri::{AppHandle, Runtime, State};
use tauri_plugin_updater::{Error, Update, UpdaterBuilder, UpdaterExt};

use super::exclusive;
use crate::job::JobFailure;
use crate::jobs::Jobs;
use crate::system::install::{Progress, Reporter};
use crate::system::process::Cancel;
use crate::updates::{self, UpdateFailure, UpdateProblem, UpdateStatus};

/// A feed check that has not ended after this long has failed.
const FEED_TIME_LIMIT: Duration = if cfg!(test) {
    Duration::from_secs(1)
} else {
    Duration::from_secs(30)
};
/// Connecting to the feed's or the archive's server takes at most this long.
const CONNECT_LIMIT: Duration = FEED_TIME_LIMIT;
/// A request that receives nothing for this long has stalled. There is no total limit for the
/// archive, so a slow but working connection still finishes.
const IDLE_LIMIT: Duration = if cfg!(test) {
    Duration::from_secs(1)
} else {
    Duration::from_secs(60)
};
/// The largest update archive Lectern downloads, well above the app's real size (about a
/// hundred MB); the plugin keeps the whole archive in memory.
const MAX_ARCHIVE_BYTES: u64 = if cfg!(test) { 1024 } else { 512 * 1024 * 1024 };
/// How often a download checks whether its archive grew too large.
const SIZE_CHECK: Duration = Duration::from_millis(100);

/// Why an update was not downloaded.
#[derive(Debug, PartialEq, Eq)]
enum UpdateError {
    /// The user pressed Cancel, or the app is quitting.
    Cancelled,
    /// The archive is larger than [`MAX_ARCHIVE_BYTES`].
    TooLarge,
    /// The plugin's own error (network, time limit, signature), with its problem.
    Failed(UpdateFailure),
}

impl std::fmt::Display for UpdateError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            UpdateError::Cancelled => write!(f, "the update was cancelled"),
            UpdateError::TooLarge => write!(
                f,
                "the update is larger than {} MB",
                MAX_ARCHIVE_BYTES / 1_000_000
            ),
            UpdateError::Failed(why) => write!(f, "{}", why.detail),
        }
    }
}

impl From<UpdateError> for JobFailure {
    fn from(error: UpdateError) -> Self {
        match error {
            UpdateError::Cancelled => JobFailure::cancelled(),
            UpdateError::Failed(failure) => failure.into(),
            UpdateError::TooLarge => UpdateFailure::new(UpdateProblem::Other, error).into(),
        }
    }
}

impl From<UpdateFailure> for JobFailure {
    fn from(failure: UpdateFailure) -> Self {
        JobFailure::UpdateFailed {
            problem: failure.logged(),
        }
    }
}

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

/// The newer version the feed publishes, if any.
async fn newer<R: Runtime>(app: &AppHandle<R>) -> Result<Option<Update>, UpdateFailure> {
    let updater = limited(app.updater_builder()).build()?;
    found(updater.check().await)
}

/// What a check found: a feed with no entry for this system (Windows before its first
/// release) has no update for it, which is not a failure (#340).
fn found(checked: Result<Option<Update>, Error>) -> Result<Option<Update>, UpdateFailure> {
    match checked {
        Err(Error::TargetNotFound(_) | Error::TargetsNotFound(_)) => Ok(None),
        other => other.map_err(UpdateFailure::from),
    }
}

/// `builder` with the time limits: in total for the feed, and for connecting and for each
/// wait for data for both the feed and the archive.
fn limited(builder: UpdaterBuilder) -> UpdaterBuilder {
    builder.timeout(FEED_TIME_LIMIT).configure_client(|client| {
        client
            .connect_timeout(CONNECT_LIMIT)
            .read_timeout(IDLE_LIMIT)
    })
}

/// Downloads `update` and checks its signature, reporting the bytes so far to `on_progress`.
/// Stops as soon as `cancel` is pressed, or once the archive is larger than
/// [`MAX_ARCHIVE_BYTES`] (by its announced size or by what has arrived).
async fn download(
    update: &Update,
    cancel: &Cancel,
    on_progress: impl Fn(Progress),
) -> Result<Vec<u8>, UpdateError> {
    let too_large = AtomicBool::new(false);
    let mut done = 0u64;
    let mut reporter = None;
    let fetch = update.download(
        |chunk, total| {
            done += chunk as u64;
            if done.max(total.unwrap_or(0)) > MAX_ARCHIVE_BYTES {
                too_large.store(true, Ordering::Relaxed);
            }
            reporter
                .get_or_insert_with(|| Reporter::new(total.unwrap_or(0), &on_progress))
                .report(done);
        },
        || {},
    );
    let refused = async {
        while !too_large.load(Ordering::Relaxed) {
            tokio::time::sleep(SIZE_CHECK).await;
        }
    };
    let limited = async {
        tokio::select! {
            archive = fetch => archive.map_err(|e| UpdateError::Failed(e.into())),
            () = refused => Err(UpdateError::TooLarge),
        }
    };
    let result = cancel.or(limited).await;
    // A small archive can arrive whole between two checks.
    if too_large.load(Ordering::Relaxed) {
        return Err(UpdateError::TooLarge);
    }
    result.unwrap_or(Err(UpdateError::Cancelled))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::server::{Behaviour, Server};
    use serde_json::json;
    use std::time::Instant;
    use tauri::test::MockRuntime;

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
        assert_eq!(status, UpdateStatus::NotSetUp);
    }

    /// An app with the shipped updater settings, except that it trusts the test key and reads
    /// its feed over plain http from `feed`.
    fn app_reading(feed: &str) -> tauri::App<MockRuntime> {
        let shipped: serde_json::Value =
            serde_json::from_str(include_str!("../../tauri.conf.json")).unwrap();
        let mut updater = shipped["plugins"]["updater"].clone();
        updater["pubkey"] = json!(TEST_KEY.trim());
        updater["endpoints"] = json!([feed]);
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

    /// A feed announcing `version` with the archive `archive` serves and `signature`, answering
    /// as `behaviour` says.
    fn feed_for(version: &str, signature: &str, archive: &Server, behaviour: Behaviour) -> Server {
        let feed = json!({
            "version": version,
            "platforms": {"test": {"url": archive.url(), "signature": signature.trim()}}
        });
        Server::new(serde_json::to_vec(&feed).unwrap(), behaviour)
    }

    /// Checks `feed` with the app's time limits, as `newer` does; returns the app too, which
    /// the update belongs to.
    fn check(feed: &Server) -> (tauri::App<MockRuntime>, Result<Option<Update>, Error>) {
        check_as(&feed.url(), "test")
    }

    /// Checks the feed at `feed` for the system `target`, as [`check`] does.
    fn check_as(
        feed: &str,
        target: &str,
    ) -> (tauri::App<MockRuntime>, Result<Option<Update>, Error>) {
        let app = app_reading(feed);
        let checked = tauri::async_runtime::block_on(async {
            limited(app.updater_builder().target(target))
                .build()?
                .check()
                .await
        });
        (app, checked)
    }

    /// The problem the window shows when checking the feed at `feed` fails.
    fn check_problem(feed: &str) -> UpdateProblem {
        let Err(failure) = found(check_as(feed, "test").1) else {
            panic!("the check of {feed} succeeded")
        };
        failure.problem
    }

    /// The update a feed offers for the test archive signed for `99.0.0`, served by `archive`.
    fn offered_from(archive: &Server) -> (tauri::App<MockRuntime>, Update) {
        let feed = feed_for("99.0.0", SIGNED_FOR_99, archive, Behaviour::Normal);
        let (app, checked) = check(&feed);
        (
            app,
            checked.unwrap().expect("the feed offers a newer version"),
        )
    }

    /// Runs the plugin's own check and download (which verifies the signature) for a feed
    /// that announces `version` with the test archive and `signature`.
    fn download_offered(version: &str, signature: &str) -> Result<(), Error> {
        let archive = Server::serving(ARCHIVE.to_vec());
        let (_app, checked) = check(&feed_for(version, signature, &archive, Behaviour::Normal));
        let update = checked?.expect("the feed offers a newer version");
        tauri::async_runtime::block_on(update.download(|_, _| {}, || {})).map(drop)
    }

    /// Runs `download` for `update` with `cancel`; returns its result and how long it took.
    fn timed_download(
        update: &Update,
        cancel: &Cancel,
    ) -> (Result<Vec<u8>, UpdateError>, Duration) {
        let start = Instant::now();
        let result = tauri::async_runtime::block_on(download(update, cancel, |_| {}));
        (result, start.elapsed())
    }

    #[test]
    fn a_feed_that_sends_nothing_fails_within_its_time_limit() {
        let archive = Server::serving(ARCHIVE.to_vec());
        let start = Instant::now();
        let stalled = feed_for("99.0.0", SIGNED_FOR_99, &archive, Behaviour::StallAfter(0));
        let (_app, checked) = check(&stalled);
        assert!(matches!(found(checked), Err(f) if f.problem == UpdateProblem::Offline));
        assert!(
            start.elapsed() < FEED_TIME_LIMIT * 3,
            "{:?}",
            start.elapsed()
        );
    }

    #[test]
    fn an_archive_download_that_stalls_stops() {
        let archive = Server::new(ARCHIVE.to_vec(), Behaviour::StallAfter(4));
        let (_app, update) = offered_from(&archive);
        let (result, took) = timed_download(&update, &Cancel::default());
        let Err(UpdateError::Failed(failure)) = result else {
            panic!("{result:?}")
        };
        assert_eq!(failure.problem, UpdateProblem::Offline, "{failure:?}");
        assert!(took < IDLE_LIMIT * 3, "{took:?}");
    }

    #[test]
    fn an_archive_larger_than_the_maximum_is_refused() {
        let too_large = vec![0; usize::try_from(MAX_ARCHIVE_BYTES).unwrap() * 2];
        let (_app, update) = offered_from(&Server::serving(too_large));
        let (result, _) = timed_download(&update, &Cancel::default());
        assert_eq!(result, Err(UpdateError::TooLarge));
        assert!(UpdateError::TooLarge.to_string().contains("larger than"));
        assert_eq!(
            JobFailure::from(UpdateError::TooLarge),
            JobFailure::UpdateFailed {
                problem: UpdateProblem::Other
            }
        );
        let (_app, update) = offered_from(&Server::serving(ARCHIVE.to_vec()));
        assert_eq!(
            timed_download(&update, &Cancel::default()).0,
            Ok(ARCHIVE.to_vec())
        );
    }

    #[test]
    fn cancel_stops_the_download_at_once() {
        let archive = Server::new(ARCHIVE.to_vec(), Behaviour::StallAfter(4));
        let (_app, update) = offered_from(&archive);
        let cancel = Cancel::default();
        let pressing = cancel.clone();
        std::thread::spawn(move || {
            std::thread::sleep(SIZE_CHECK);
            pressing.cancel();
        });
        let (result, took) = timed_download(&update, &cancel);
        assert_eq!(result, Err(UpdateError::Cancelled));
        assert!(
            took < IDLE_LIMIT,
            "stopped by Cancel, not by the idle limit: {took:?}"
        );
        assert!(matches!(
            JobFailure::from(UpdateError::Cancelled),
            JobFailure::Cancelled { .. }
        ));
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
        let refused = UpdateError::Failed(
            download_offered("100.0.0", SIGNED_FOR_99)
                .unwrap_err()
                .into(),
        );
        assert_eq!(
            JobFailure::from(refused),
            JobFailure::UpdateFailed {
                problem: UpdateProblem::CannotVerify
            }
        );
    }

    /// The live feed lists only `darwin-aarch64` until Windows has a release: Windows then
    /// has no update, and no failure either.
    #[test]
    fn a_feed_without_this_system_has_no_update_for_it() {
        let archive = Server::serving(ARCHIVE.to_vec());
        let feed = feed_for("99.0.0", SIGNED_FOR_99, &archive, Behaviour::Normal);
        let (_app, checked) = check_as(&feed.url(), "windows-x86_64");
        assert!(matches!(found(checked), Ok(None)));
        // Without a chosen target, the plugin names every target it looked for.
        let targets = Error::TargetsNotFound(vec!["windows-x86_64-nsis".into()]);
        assert!(matches!(found(Err(targets)), Ok(None)));
    }

    #[test]
    fn only_a_server_that_cannot_be_reached_is_a_connection_problem() {
        let closed = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let address = closed.local_addr().unwrap();
        drop(closed);
        assert_eq!(
            check_problem(&format!("http://{address}/latest.json")),
            UpdateProblem::Offline
        );
        let broken = Server::new(Vec::new(), Behaviour::Status(500));
        assert_eq!(check_problem(&broken.url()), UpdateProblem::Other);
        let not_a_feed = Server::serving(b"<html>Log in to the wifi</html>".to_vec());
        assert_eq!(check_problem(&not_a_feed.url()), UpdateProblem::Other);
    }
}
