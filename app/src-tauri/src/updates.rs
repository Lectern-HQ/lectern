//! Updates of the app itself. The feed's address and the key its updates are signed with
//! are in `tauri.conf.json` (`plugins.updater`); while either is empty, updates are not set
//! up and nothing is asked online. A check sends no identifier: only what the feed's address
//! itself holds (#15). On macOS, `bundle` installs a downloaded update
//! only after checking its code signature (#212).

#[cfg(target_os = "macos")]
pub mod bundle;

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
    }
}
