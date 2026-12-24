//! Updates of the app itself. The feed's address and the key its updates are signed with
//! are in `tauri.conf.json` (`plugins.updater`); while either is empty, updates are not set
//! up and nothing is asked online. A check sends no identifier: only what the feed's address
//! itself holds (#15). `download` asks the feed and downloads the archive. On macOS, `bundle`
//! installs a downloaded update only after checking its code signature (#212).

#[cfg(target_os = "macos")]
pub mod bundle;
pub mod download;

use serde::Serialize;

/// What the window shows about updates.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum UpdateStatus {
    /// No feed or key yet: the app never checks.
    NotSetUp,
    /// The feed has nothing newer.
    UpToDate,
    /// A newer version is published.
    Available {
        /// Its version, for example `0.2.0`.
        version: String,
    },
    /// The check failed.
    Failed {
        /// Why, as the window words it.
        problem: UpdateProblem,
    },
}

/// Why checking for or installing an update failed, as the window words it (#340).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum UpdateProblem {
    /// The feed's or the archive's server could not be reached: no network, or no answer.
    Offline,
    /// This copy cannot tell a genuine update: a signature that does not match, an app signed
    /// by another team, or a build without a Developer ID (ad hoc or test).
    CannotVerify,
    /// This account cannot replace the app where it is: no permission, a read-only volume, or
    /// the app not running from an app bundle.
    CannotReplace,
    /// Anything else; the detail goes to the log.
    Other,
}

/// Why an update failed: its problem for the window, and the detail for the log.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UpdateFailure {
    /// What the window says.
    pub problem: UpdateProblem,
    /// What happened, in words for the log.
    pub detail: String,
}

impl UpdateFailure {
    /// A failure with `problem`, described by `detail` with its links shortened: an archive's
    /// download can be redirected to a signed link.
    pub fn new(problem: UpdateProblem, detail: impl std::fmt::Display) -> Self {
        Self {
            problem,
            detail: crate::system::tool_output::shorten_links(&detail.to_string()),
        }
    }

    /// Logs the detail and returns the problem the window shows.
    pub fn logged(self) -> UpdateProblem {
        eprintln!("The update failed: {}", self.detail);
        self.problem
    }
}

impl From<tauri_plugin_updater::Error> for UpdateFailure {
    fn from(error: tauri_plugin_updater::Error) -> Self {
        use tauri_plugin_updater::Error;
        let problem = match &error {
            Error::Reqwest(e) if e.is_connect() || e.is_timeout() || e.is_body() => {
                UpdateProblem::Offline
            }
            Error::Minisign(_)
            | Error::Base64(_)
            | Error::SignatureUtf8(_)
            | Error::SignedVersionMismatch { .. }
            | Error::MissingSignedVersion => UpdateProblem::CannotVerify,
            Error::Io(e) if is_refused(e) => UpdateProblem::CannotReplace,
            _ => UpdateProblem::Other,
        };
        Self::new(problem, error)
    }
}

/// Whether a file error means this account may not change the place: no permission, or a
/// read-only volume.
fn is_refused(error: &std::io::Error) -> bool {
    matches!(
        error.kind(),
        std::io::ErrorKind::PermissionDenied | std::io::ErrorKind::ReadOnlyFilesystem
    )
}

/// Whether the updater's config (`plugins.updater`) names a feed and the key to check its
/// signatures with.
pub fn is_set_up(config: Option<&serde_json::Value>) -> bool {
    let filled = |field: &str| {
        config
            .and_then(|c| c.get(field))
            .is_some_and(|value| match value {
                serde_json::Value::String(text) => !text.is_empty(),
                serde_json::Value::Array(items) => !items.is_empty(),
                _ => false,
            })
    };
    filled("pubkey") && filled("endpoints")
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn updates_are_set_up_only_with_a_feed_and_a_key() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        assert!(
            is_set_up(config["plugins"].get("updater")),
            "the app ships with the feed and the key"
        );
        assert!(!is_set_up(None));
        assert!(!is_set_up(Some(&json!({"pubkey": "k", "endpoints": []}))));
        assert!(!is_set_up(Some(
            &json!({"pubkey": "", "endpoints": ["https://a.ch/u.json"]})
        )));
        assert!(is_set_up(Some(
            &json!({"pubkey": "k", "endpoints": ["https://a.ch/u.json"]})
        )));
    }

    /// A feed can only offer an archive signed for the version it announces, so it cannot
    /// pair a newer version number with an older signed release (#201).
    #[test]
    fn updates_must_be_signed_for_their_version() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let updater: tauri_plugin_updater::Config =
            serde_json::from_value(config["plugins"]["updater"].clone()).unwrap();
        assert!(updater.require_signed_version);
        assert!(!updater.allow_downgrades);
    }

    #[test]
    fn the_status_is_sent_in_the_shape_the_window_reads() {
        let available = UpdateStatus::Available {
            version: "0.2.0".into(),
        };
        assert_eq!(
            serde_json::to_value(available).unwrap(),
            json!({"kind": "available", "version": "0.2.0"})
        );
        assert_eq!(
            serde_json::to_value(UpdateStatus::NotSetUp).unwrap(),
            json!({"kind": "notSetUp"})
        );
        let failed = UpdateStatus::Failed {
            problem: UpdateProblem::CannotVerify,
        };
        assert_eq!(
            serde_json::to_value(failed).unwrap(),
            json!({"kind": "failed", "problem": "cannotVerify"})
        );
    }

    #[test]
    fn plugin_errors_map_to_what_the_window_says() {
        use std::io::{Error as IoError, ErrorKind};
        use tauri_plugin_updater::Error;
        let problem = |error: Error| UpdateFailure::from(error).problem;
        let mismatch = Error::SignedVersionMismatch {
            signed: "1.0.0".into(),
            announced: "2.0.0".into(),
        };
        assert_eq!(problem(mismatch), UpdateProblem::CannotVerify);
        assert_eq!(
            problem(Error::MissingSignedVersion),
            UpdateProblem::CannotVerify
        );
        assert_eq!(
            problem(Error::SignatureUtf8("x".into())),
            UpdateProblem::CannotVerify
        );
        let denied = IoError::from(ErrorKind::PermissionDenied);
        assert_eq!(problem(Error::Io(denied)), UpdateProblem::CannotReplace);
        let read_only = IoError::from(ErrorKind::ReadOnlyFilesystem);
        assert_eq!(problem(Error::Io(read_only)), UpdateProblem::CannotReplace);
        let missing = IoError::from(ErrorKind::NotFound);
        assert_eq!(problem(Error::Io(missing)), UpdateProblem::Other);
        // The server answered with an error status: not a connection problem.
        assert_eq!(problem(Error::ReleaseNotFound), UpdateProblem::Other);
        let status = Error::Network("Download request failed with status: 404".into());
        assert_eq!(problem(status), UpdateProblem::Other);
        let signed = Error::Network("failed: https://cdn.example/a.tar.gz?sig=secret".into());
        let detail = UpdateFailure::from(signed).detail;
        assert!(!detail.contains("secret"), "{detail}");
        let failure = UpdateFailure::from(Error::ReleaseNotFound);
        assert!(
            failure.detail.contains("release JSON"),
            "{}",
            failure.detail
        );
        assert_eq!(failure.logged(), UpdateProblem::Other);
    }
}
