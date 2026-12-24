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

/// The file extensions a downloaded recording may have, parsed once from the file built
/// into the app: the kinds the bundled ffmpeg reads, and the only ones a kept recording
/// is given, so a site can never name a file that would run when opened.
static RECORDINGS: LazyLock<Vec<String>> = LazyLock::new(|| {
    built_in::parse(
        include_str!("../../shared/recordings.json"),
        "app/shared/recordings.json",
    )
});

/// Whether a downloaded recording may have the extension `extension` (any case).
pub fn is_recording_extension(extension: &str) -> bool {
    RECORDINGS.iter().any(|e| e.eq_ignore_ascii_case(extension))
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

/// `app/shared/plans.json`: only the support address, the pages Rust opens and the licence
/// limits; the window reads the rest.
#[derive(Debug, Deserialize)]
struct Plans {
    /// The address users write to.
    support: String,
    /// The page where a buyer manages or cancels a plan.
    manage: String,
    /// The website's download section, for a copy that cannot update itself.
    download: String,
    /// The limits the licence service and the website share.
    licence: Limits,
    /// The plans, each with its payment page.
    plans: Vec<PlanPage>,
}

/// The `licence` block of `app/shared/plans.json`, only the limits Rust keeps.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Limits {
    /// Lectures transcribed free before a plan is needed.
    free_lectures: u32,
    /// Macs one key works on.
    macs_per_key: u32,
    /// Days a key lasts past its paid period.
    grace_days: u32,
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

/// The page `page` names: a plan's id (its payment page), `manage`, or `download` (the
/// website's download section), if it is one.
pub fn plan_page(page: &str) -> Option<&'static str> {
    match page {
        "manage" => return Some(&PLANS.manage),
        "download" => return Some(&PLANS.download),
        _ => {}
    }
    PLANS
        .plans
        .iter()
        .find(|p| p.id == page)
        .map(|p| p.link.as_str())
}

/// The address users write to, for feedback too.
pub fn support_address() -> &'static str {
    &PLANS.support
}

/// How many lectures are transcribed free before a plan is needed.
pub fn free_lectures() -> u32 {
    PLANS.licence.free_lectures
}

/// How many Macs one key works on (`MAX_MACS` in the licence service, tied by a test).
pub fn macs_per_key() -> u32 {
    PLANS.licence.macs_per_key
}

/// How many days a key lasts past its paid period (`graceDays` in the
/// licence service, tied by a test).
pub fn grace_days() -> u32 {
    PLANS.licence.grace_days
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
        for page in ["monthly", "semester", "yearly", "manage"] {
            let link = super::plan_page(page).unwrap();
            let ok = link.starts_with("https://buy.stripe.com/")
                || link.starts_with("https://billing.stripe.com/");
            assert!(ok, "{page}: {link}");
        }
        assert_eq!(super::plan_page("weekly"), None);
        let download = super::plan_page("download").unwrap();
        assert_eq!(download, "https://lecternstudy.com/#download");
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

    /// One entry of `app/shared/failures.json`: its kind and the texts that name fields.
    #[derive(Deserialize)]
    struct Failure {
        /// The kind, as `JobFailure` is tagged in JSON.
        kind: String,
        /// The notice's first line.
        title: String,
        /// The explanation.
        body: String,
        /// The reason in one line, if the entry has one.
        short: Option<String>,
    }

    impl Failure {
        /// The `{field}` names in the title, the body and the short reason, in that order.
        fn fields(&self) -> Vec<&str> {
            [Some(&self.title), Some(&self.body), self.short.as_ref()]
                .into_iter()
                .flatten()
                .flat_map(|text| placeholders(text))
                .collect()
        }
    }

    /// The `{field}` names in `text`, in order.
    fn placeholders(text: &str) -> Vec<&str> {
        text.split('{')
            .skip(1)
            .filter_map(|rest| rest.split_once('}').map(|(name, _)| name))
            .filter(|name| {
                !name.is_empty() && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
            })
            .collect()
    }

    /// The fields any text may name without the failure sending them: the shared phrases of
    /// `app/shared/words.json` and the app's name, as `PHRASES` in `src/job/messages.ts` fills
    /// them.
    fn global_fields() -> Vec<String> {
        let words: serde_json::Map<String, serde_json::Value> =
            serde_json::from_str(include_str!("../../shared/words.json")).unwrap();
        words
            .into_iter()
            .map(|(name, _)| name)
            .chain(["app".to_owned()])
            .collect()
    }

    /// `kind.field` for each field `text` names that `failure` sends; fails if it names one
    /// that is neither sent nor global.
    fn sent_fields(failure: &JobFailure, text: &Failure, globals: &[String]) -> Vec<String> {
        let sent = serde_json::to_value(failure).unwrap();
        assert_eq!(sent["kind"], text.kind.as_str());
        text.fields()
            .into_iter()
            .filter(|field| !globals.iter().any(|global| global == field))
            .map(|field| {
                assert!(
                    sent.get(field).is_some(),
                    "failures.json {}: {{{field}}} is not a field Rust sends in {sent}",
                    text.kind
                );
                format!("{}.{field}", text.kind)
            })
            .collect()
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
            JobFailure::NotLoggedInInside {
                browser: Some(String::new()),
            },
            JobFailure::KeychainDenied {
                browser: String::new(),
            },
            JobFailure::SessionExpired {
                browser: String::new(),
            },
            JobFailure::InsideLoginExpired,
            JobFailure::UnsupportedSite,
            JobFailure::ProtectedStream,
            JobFailure::UnsupportedStream,
            JobFailure::TooBig { max_bytes: 0 },
            JobFailure::TooLong { max_hours: 0 },
            JobFailure::NotFound {
                detail: String::new(),
                files_deleted: false,
            },
            JobFailure::Unreachable {
                files_deleted: false,
            },
            JobFailure::DiskFull,
            JobFailure::NotEnoughSpace {
                needed_bytes: 0,
                free_bytes: 0,
            },
            JobFailure::FolderUnusable {
                folder: String::new(),
            },
            JobFailure::ToolMissing {
                tool: String::new(),
            },
            JobFailure::ProcessorTooOld,
            JobFailure::ModelMissing,
            JobFailure::ModelDownloadFailed {
                detail: String::new(),
            },
            JobFailure::NoPlan,
            JobFailure::UpdateFailed {
                problem: crate::updates::UpdateProblem::Other,
            },
            JobFailure::cancelled(),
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
                | JobFailure::NotLoggedInInside { .. }
                | JobFailure::KeychainDenied { .. }
                | JobFailure::SessionExpired { .. }
                | JobFailure::InsideLoginExpired
                | JobFailure::UnsupportedSite
                | JobFailure::ProtectedStream
                | JobFailure::UnsupportedStream
                | JobFailure::TooBig { .. }
                | JobFailure::TooLong { .. }
                | JobFailure::NotFound { .. }
                | JobFailure::Unreachable { .. }
                | JobFailure::DiskFull
                | JobFailure::NotEnoughSpace { .. }
                | JobFailure::FolderUnusable { .. }
                | JobFailure::ToolMissing { .. }
                | JobFailure::ProcessorTooOld
                | JobFailure::ModelMissing
                | JobFailure::ModelDownloadFailed { .. }
                | JobFailure::NoPlan
                | JobFailure::UpdateFailed { .. }
                | JobFailure::Cancelled { .. }
                | JobFailure::Other { .. } => {}
            }
        }
    }

    #[test]
    fn every_field_a_failure_text_names_is_one_rust_sends() {
        let texts: Vec<Failure> =
            serde_json::from_str(include_str!("../../shared/failures.json")).unwrap();
        let globals = global_fields();
        let failures = every_failure();
        assert_eq!(failures.len(), texts.len());
        let checked: Vec<String> = failures
            .iter()
            .zip(&texts)
            .flat_map(|(failure, text)| sent_fields(failure, text, &globals))
            .collect();
        for field in [
            "notLoggedIn.host",
            "tooBig.maxBytes",
            "tooLong.maxHours",
            "notEnoughSpace.neededBytes",
            "notEnoughSpace.freeBytes",
            "folderUnusable.folder",
            "toolMissing.tool",
            "modelDownloadFailed.detail",
        ] {
            assert!(
                checked.iter().any(|c| c == field),
                "{field} was not checked"
            );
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
