//! The lists the interface and the Rust side share, read from `app/shared` when the app is
//! built. Each list lives once, in its JSON file; see `app/shared/README.md`.

use std::sync::LazyLock;

use serde::Deserialize;

/// A transcript language the app offers.
#[derive(Debug, Deserialize)]
pub struct Language {
    /// The code whisper.cpp takes, for example `fr`; `auto` lets it detect the language.
    pub code: String,
}

/// `app/shared/languages.json`.
#[derive(Debug, Deserialize)]
struct LanguageList {
    /// Every offered language, in the picker's order.
    languages: Vec<Language>,
}

/// The offered languages, parsed once from the file built into the app.
static LANGUAGES: LazyLock<LanguageList> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../shared/languages.json"))
        .unwrap_or_else(|e| panic!("app/shared/languages.json is not valid: {e}"))
});

/// Every language the app offers, in the picker's order.
pub fn languages() -> &'static [Language] {
    &LANGUAGES.languages
}

/// Whether `code` is one of the offered languages.
pub fn is_offered_language(code: &str) -> bool {
    languages().iter().any(|l| l.code == code)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::job::{JobFailure, StepId};

    /// One entry of `app/shared/steps.json`; only the id matters here.
    #[derive(Deserialize)]
    struct Step {
        /// The step's name, as `StepId` is written in events.
        id: String,
    }

    /// Every `StepId`, in the order a job runs them.
    const STEP_IDS: &[StepId] = &[
        StepId::Login,
        StepId::Download,
        StepId::Audio,
        StepId::Silence,
        StepId::Transcribe,
        StepId::Save,
    ];

    /// One entry of `app/shared/failures.json`; only the kind matters here.
    #[derive(Deserialize)]
    struct Failure {
        /// The kind, as `JobFailure` is tagged in JSON.
        kind: String,
    }

    /// One `JobFailure` of each kind, in the order of the shared list.
    fn every_failure() -> Vec<JobFailure> {
        vec![
            JobFailure::NotLoggedIn {
                host: String::new(),
                browser: None,
                unreadable: Vec::new(),
                needs_access: Vec::new(),
            },
            JobFailure::NeedsAccess {
                browser: String::new(),
            },
            JobFailure::BrowserOpen {
                browser: String::new(),
            },
            JobFailure::AppBound {
                browser: String::new(),
            },
            JobFailure::KeychainDenied {
                browser: String::new(),
            },
            JobFailure::SessionExpired {
                browser: String::new(),
            },
            JobFailure::UnsupportedSite,
            JobFailure::ProtectedStream,
            JobFailure::DiskFull,
            JobFailure::ToolMissing {
                tool: String::new(),
            },
            JobFailure::ModelMissing,
            JobFailure::ModelDownloadFailed {
                detail: String::new(),
            },
            JobFailure::Cancelled,
            JobFailure::other(""),
        ]
    }

    #[test]
    fn the_failure_kinds_match_the_shared_list() {
        let shared: Vec<Failure> =
            serde_json::from_str(include_str!("../../shared/failures.json")).unwrap();
        let shared: Vec<String> = shared.into_iter().map(|f| f.kind).collect();
        let ours: Vec<String> = every_failure()
            .iter()
            .map(|f| {
                serde_json::to_value(f).unwrap()["kind"]
                    .as_str()
                    .unwrap()
                    .to_owned()
            })
            .collect();
        assert_eq!(ours, shared);
        for failure in every_failure() {
            // A new variant must be added above, or this match stops compiling.
            match failure {
                JobFailure::NotLoggedIn { .. }
                | JobFailure::NeedsAccess { .. }
                | JobFailure::BrowserOpen { .. }
                | JobFailure::AppBound { .. }
                | JobFailure::KeychainDenied { .. }
                | JobFailure::SessionExpired { .. }
                | JobFailure::UnsupportedSite
                | JobFailure::ProtectedStream
                | JobFailure::DiskFull
                | JobFailure::ToolMissing { .. }
                | JobFailure::ModelMissing
                | JobFailure::ModelDownloadFailed { .. }
                | JobFailure::Cancelled
                | JobFailure::Other { .. } => {}
            }
        }
    }

    #[test]
    fn the_offered_languages_come_from_the_shared_list() {
        let codes: Vec<&str> = languages().iter().map(|l| l.code.as_str()).collect();
        assert_eq!(codes, ["en", "fr", "de", "it", "auto"]);
        assert!(is_offered_language("fr"));
        assert!(!is_offered_language("xx"));
    }

    #[test]
    fn the_steps_match_the_shared_list_in_order() {
        let shared: Vec<Step> =
            serde_json::from_str(include_str!("../../shared/steps.json")).unwrap();
        let shared: Vec<String> = shared.into_iter().map(|s| s.id).collect();
        let ours: Vec<String> = STEP_IDS
            .iter()
            .map(|s| {
                serde_json::to_value(s)
                    .unwrap()
                    .as_str()
                    .unwrap()
                    .to_owned()
            })
            .collect();
        assert_eq!(ours, shared);
    }
}
