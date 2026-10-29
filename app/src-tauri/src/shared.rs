//! The lists the interface and the Rust side share, read from `app/shared` when the app is
//! built. Each list lives once, in its JSON file; see `app/shared/README.md`.

use std::sync::LazyLock;

use serde::Deserialize;

use crate::system::built_in;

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
    built_in::parse(
        include_str!("../../shared/languages.json"),
        "app/shared/languages.json",
    )
});

/// One format a transcript can be exported in, from `app/shared/exports.json`.
#[derive(Debug, Deserialize)]
struct ExportFormat {
    /// The file extension, for example `srt`.
    format: String,
}

/// The formats a transcript can be exported in, parsed once from the file built into the
/// app.
static EXPORTS: LazyLock<Vec<ExportFormat>> = LazyLock::new(|| {
    built_in::parse(
        include_str!("../../shared/exports.json"),
        "app/shared/exports.json",
    )
});

/// Whether a transcript can be exported as `format` (an extension such as `srt`).
pub fn is_export_format(format: &str) -> bool {
    EXPORTS.iter().any(|e| e.format == format)
}

/// Every format a transcript can be exported in, in the menu's order (for tests).
#[cfg(test)]
pub fn export_formats() -> impl Iterator<Item = &'static str> {
    EXPORTS.iter().map(|e| e.format.as_str())
}

/// `app/shared/words.json`: phrases said in more than one place, only those Rust writes.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Words {
    /// The line for a skipped break, with `{minutes}` for its length.
    break_skipped: String,
}

/// The shared phrases, parsed once from the file built into the app.
static WORDS: LazyLock<Words> = LazyLock::new(|| {
    built_in::parse(
        include_str!("../../shared/words.json"),
        "app/shared/words.json",
    )
});

/// The line for a break of `minutes` that was skipped, as the window also says it.
pub fn break_skipped(minutes: u32) -> String {
    WORDS
        .break_skipped
        .replace("{minutes}", &minutes.to_string())
}

/// `app/shared/plans.json`: only the pages Rust opens; the window reads the rest.
#[derive(Debug, Deserialize)]
struct Plans {
    /// The page where a buyer manages or cancels a Monthly or Yearly plan.
    manage: String,
    /// The plans, each with its payment page.
    plans: Vec<PlanPage>,
}

/// One plan's payment page.
#[derive(Debug, Deserialize)]
struct PlanPage {
    /// The plan's id, for example `yearly`.
    id: String,
    /// Its payment page.
    link: String,
}

/// The plans and their pages, parsed once from the file built into the app.
static PLANS: LazyLock<Plans> = LazyLock::new(|| {
    built_in::parse(
        include_str!("../../shared/plans.json"),
        "app/shared/plans.json",
    )
});

/// The page `page` names: a plan's id (its payment page) or `manage`, if it is one.
pub fn plan_page(page: &str) -> Option<&'static str> {
    if page == "manage" {
        return Some(&PLANS.manage);
    }
    PLANS
        .plans
        .iter()
        .find(|p| p.id == page)
        .map(|p| p.link.as_str())
}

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
    #[test]
    fn every_plan_page_is_https_on_a_known_host() {
        for page in ["monthly", "yearly", "lifetime", "manage"] {
            let link = super::plan_page(page).unwrap();
            let ok = link.starts_with("https://buy.stripe.com/")
                || link.starts_with("https://billing.stripe.com/");
            assert!(ok, "{page}: {link}");
        }
        assert_eq!(super::plan_page("weekly"), None);
    }

    #[test]
    fn the_break_line_comes_from_the_shared_words() {
        assert_eq!(super::break_skipped(17), "Break skipped, 17 min");
    }

    use super::*;
    use crate::job::{JobFailure, StepId};

    /// One entry of `app/shared/steps.json`; only the id matters here.
    #[derive(Deserialize)]
    struct Step {
        /// The step's name, as `StepId` is written in events.
        id: String,
    }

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
            JobFailure::CookiesFileExpired,
            JobFailure::NotInCookiesFile {
                host: String::new(),
            },
            JobFailure::CookiesFileUnusable {
                detail: String::new(),
            },
            JobFailure::UnsupportedSite,
            JobFailure::ProtectedStream,
            JobFailure::UnsupportedStream,
            JobFailure::TooBig { max_bytes: 0 },
            JobFailure::TooLong { max_hours: 0 },
            JobFailure::DiskFull,
            JobFailure::NotEnoughSpace {
                needed_bytes: 0,
                free_bytes: 0,
            },
            JobFailure::ToolMissing {
                tool: String::new(),
            },
            JobFailure::ModelMissing,
            JobFailure::ModelDownloadFailed {
                detail: String::new(),
            },
            JobFailure::NoPlan,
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
                | JobFailure::CookiesFileExpired
                | JobFailure::NotInCookiesFile { .. }
                | JobFailure::CookiesFileUnusable { .. }
                | JobFailure::UnsupportedSite
                | JobFailure::ProtectedStream
                | JobFailure::UnsupportedStream
                | JobFailure::TooBig { .. }
                | JobFailure::TooLong { .. }
                | JobFailure::DiskFull
                | JobFailure::NotEnoughSpace { .. }
                | JobFailure::ToolMissing { .. }
                | JobFailure::ModelMissing
                | JobFailure::ModelDownloadFailed { .. }
                | JobFailure::NoPlan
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
        let ours: Vec<String> = StepId::ALL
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
