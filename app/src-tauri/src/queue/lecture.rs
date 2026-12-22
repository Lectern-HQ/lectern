//! One lecture of the list, and the checks it passes when it is added and when the saved list
//! is read back.

use serde::{Deserialize, Serialize};

use crate::steps::session::site_of;
use crate::steps::transcribe::check_language;

/// Why a lecture is refused without the user's word that it may be downloaded
/// (docs/decisions/0010-teacher-download-permission.md).
const NOT_ALLOWED: &str = "the teacher does not allow this lecture to be downloaded";

/// A lecture's link. It can hold a private access token, so its `Debug` hides it: a link
/// never reaches the log or an error text.
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(transparent)]
pub struct Link(String);

impl Link {
    /// The link itself, for the job.
    pub fn as_str(&self) -> &str {
        &self.0
    }

    /// The link up to its first `?`, `#` or `;`: without the query, the fragment and a path
    /// parameter such as `;jsessionid=...`, which can hold a token.
    pub fn page(&self) -> &str {
        self.0.split(['?', '#', ';']).next().unwrap_or_default()
    }
}

impl std::fmt::Debug for Link {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Link(hidden)")
    }
}

/// One lecture of the list, as it is saved.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Lecture {
    /// The lecture's https link.
    pub link: Link,
    /// The transcript's language, a code from `app/shared/languages.json`.
    pub language: String,
    /// The user's answer, when the lecture was added, that the teacher allows downloading it.
    pub teacher_allows: bool,
}

impl Lecture {
    /// The lecture at `link`, if it passes [`Lecture::check`]. The reason never holds the link.
    pub fn new(link: &str, language: String, teacher_allows: bool) -> Result<Self, String> {
        let lecture = Self {
            link: Link(link.trim().to_owned()),
            language,
            teacher_allows,
        };
        lecture.check()?;
        Ok(lecture)
    }

    /// Refuses a link or a language a job would refuse, and a lecture the teacher does not
    /// allow to be downloaded.
    pub fn check(&self) -> Result<(), String> {
        site_of(self.link.as_str()).map_err(|e| e.to_string())?;
        check_language(&self.language).map_err(|e| e.to_string())?;
        if self.teacher_allows {
            Ok(())
        } else {
            Err(NOT_ALLOWED.into())
        }
    }
}

#[cfg(test)]
pub mod tests {
    use super::*;

    /// The lecture `name` on a site that does not exist, with a token in its link.
    pub fn lecture(name: &str) -> Lecture {
        let link = format!("https://no-such-site.invalid/{name}?token=SECRET");
        Lecture::new(&link, "en".into(), true).unwrap()
    }

    #[test]
    fn a_lecture_needs_a_usable_link_an_offered_language_and_the_teachers_yes() {
        let refused = |link: &str, language: &str, allows| {
            let reason = Lecture::new(link, language.into(), allows).unwrap_err();
            assert!(!reason.contains("SECRET"), "{reason}");
            reason
        };
        let good = "https://a.ch/1?token=SECRET";
        assert_eq!(
            refused("http://a.ch/1?token=SECRET", "en", true),
            "not a usable lecture link: only https links are accepted"
        );
        assert!(refused(good, "xx", true).contains("xx"));
        assert_eq!(refused(good, "en", false), NOT_ALLOWED);
        let added = Lecture::new(&format!(" {good}\n"), "fr".into(), true).unwrap();
        assert_eq!(added.link.as_str(), good);
    }

    #[test]
    fn a_links_page_has_no_query_fragment_or_path_parameter() {
        for link in [
            "https://a.ch/1",
            "https://a.ch/1?t=S#x",
            "https://a.ch/1#t=S?",
            "https://a.ch/1;jsessionid=S?t=S",
            "https://a.ch/1;jsessionid=S/more",
        ] {
            let lecture = Lecture::new(link, "en".into(), true).unwrap();
            assert_eq!(lecture.link.page(), "https://a.ch/1");
        }
    }

    #[test]
    fn a_link_is_hidden_when_a_lecture_is_printed() {
        let printed = format!("{:?}", lecture("one"));
        assert!(printed.contains("Link(hidden)"), "{printed}");
        assert!(!printed.contains("https"), "{printed}");
    }
}
