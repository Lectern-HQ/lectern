//! The browser session for a lecture: finds the profile logged in to the lecture's site and
//! writes its cookies to a temporary file that is deleted when dropped. Link checking and
//! the choice of profile come from `lectern-cookie-reader`, so the rules live there once.

use lectern_cookie_reader::{
    CookieFile, Engine, Error, Profile, Reason, Scan, Skipped, Suggestion, default_browser,
    find_logins, host_of_link, read_cookies, suggest,
};

/// Why the browser session could not be used.
#[derive(Debug, PartialEq, Eq)]
pub enum SessionError {
    /// Not a usable lecture link; the reason from the cookie library, never the link.
    InvalidLink(String),
    /// No browser profile has an unexpired cookie for the site.
    NotLoggedIn {
        /// The lecture's site.
        host: String,
        /// The browser to log in with: the default one, else the one used most recently.
        browser: Option<String>,
        /// Browsers that could not be checked, by name.
        unreadable: Vec<String>,
        /// Browsers the system lets Lectern check only with Full Disk Access, by name.
        needs_access: Vec<String>,
    },
    /// The browser's login was found, but something the user can change stopped Lectern
    /// from reading it.
    Refused {
        /// The browser's name, for example `Google Chrome`.
        browser: String,
        /// What stopped it.
        refusal: Refusal,
    },
    /// Reading the cookies failed for another reason.
    Cookies(String),
}

/// What stopped Lectern from reading a browser's login, each with its own advice.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Refusal {
    /// The system protects the browser's data: Lectern needs Full Disk Access.
    NeedsAccess,
    /// The running browser keeps its cookie database locked (Windows).
    BrowserOpen,
    /// The browser keeps its login readable only by itself (app-bound encryption).
    AppBound,
    /// The user said no to the Keychain dialog.
    KeychainDenied,
}

impl Refusal {
    /// The refusal behind a cookie library error, if the user can do something about it.
    fn of(error: &Error) -> Option<Self> {
        match error {
            Error::PermissionNeeded(_) => Some(Refusal::NeedsAccess),
            Error::DatabaseLocked(_) => Some(Refusal::BrowserOpen),
            Error::AppBoundEncryption { .. } => Some(Refusal::AppBound),
            Error::KeyAccessDenied => Some(Refusal::KeychainDenied),
            _ => None,
        }
    }
}

impl std::fmt::Display for SessionError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            SessionError::InvalidLink(reason) => write!(f, "not a usable lecture link: {reason}"),
            SessionError::NotLoggedIn { host, .. } => {
                write!(f, "no browser is logged in to {host}")
            }
            SessionError::Refused { browser, refusal } => {
                write!(f, "the login in {browser} could not be read: {refusal:?}")
            }
            SessionError::Cookies(reason) => {
                write!(f, "your browser login could not be read: {reason}")
            }
        }
    }
}

impl std::error::Error for SessionError {}

/// What the window shows for a pasted link: whether it can be used, decided here once with
/// the cookie library's rules, so the window has no link rules of its own.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum LinkCheck {
    /// The link can be used; which browser is logged in to its site.
    Usable(LoginStatus),
    /// The link cannot be used.
    Unusable {
        /// Why, for example `only https links are accepted`.
        problem: String,
    },
}

/// Which browser the job would use for `link`, found without decrypting anything and
/// without any permission dialog.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoginStatus {
    /// The lecture's site, for example `mediaserver.unige.ch`.
    pub host: String,
    /// The browser logged in to the site, if one is.
    pub browser: Option<String>,
    /// Browsers that could not be checked, apart from those below.
    pub unreadable: Vec<String>,
    /// Browsers Lectern can check only with Full Disk Access.
    pub needs_access: Vec<String>,
}

/// The cookie file for a lecture's site, and the browser it was read from.
pub struct BrowserLogin {
    /// The site's cookies, in a file deleted when this is dropped.
    pub cookies: CookieFile,
    /// The browser's name, for example `Google Chrome`, so messages can name it.
    pub browser: String,
}

/// What [`find_login`] found for a link.
struct Login {
    /// The lecture's site.
    host: String,
    /// The profile logged in to the site, else the one to log in with, if any was checked.
    suggestion: Option<Suggestion>,
    /// Browsers that could not be checked, by name.
    unreadable: Vec<String>,
    /// Browsers that can be checked only with Full Disk Access, by name.
    needs_access: Vec<String>,
}

impl Login {
    /// The suggested profile, if it is logged in to the site: the one rule for "logged in",
    /// used by the login line and by the job.
    fn logged_in(&self) -> Option<&Profile> {
        self.suggestion
            .as_ref()
            .filter(|s| s.reason == Reason::LoggedIn)
            .map(|s| &s.profile)
    }
}

/// The name of the browser `profile` belongs to, for example `Google Chrome`.
fn browser_name(profile: &Profile) -> String {
    profile.browser.name().to_owned()
}

/// Checks the link, then finds the profile logged in to its site. The one place that does
/// this, for both the login line and the job.
fn find_login(link: &str) -> Result<Login, SessionError> {
    let host = host_of_link(link).map_err(|e| match e {
        Error::InvalidLink(reason) => SessionError::InvalidLink(reason),
        other => SessionError::Cookies(other.to_string()),
    })?;
    let scan = find_logins(&host).map_err(|e| SessionError::Cookies(e.to_string()))?;
    let suggestion = suggest(&scan, default_browser().as_ref());
    let (needs_access, unreadable) = not_checked(&scan);
    Ok(Login {
        host,
        suggestion,
        unreadable,
        needs_access,
    })
}

/// The browsers the scan could not check, by name: first those Full Disk Access would let
/// Lectern check, then the others. Safari is left out: the scan never reads it, even with
/// Full Disk Access, so naming it would only give advice that cannot help.
fn not_checked(scan: &Scan) -> (Vec<String>, Vec<String>) {
    let (needs_access, unreadable): (Vec<_>, Vec<_>) = scan
        .skipped
        .iter()
        .filter(|s| !matches!(s.browser.engine(), Engine::Safari))
        .partition(|s| Refusal::of(&s.error) == Some(Refusal::NeedsAccess));
    let names = |skipped: Vec<&Skipped>| {
        skipped
            .iter()
            .map(|s| s.browser.name().to_owned())
            .collect()
    };
    (names(needs_access), names(unreadable))
}

/// The session error for a failed read of `profile`'s cookies.
fn read_failed(error: Error, profile: &Profile) -> SessionError {
    match Refusal::of(&error) {
        Some(refusal) => SessionError::Refused {
            browser: browser_name(profile),
            refusal,
        },
        None => SessionError::Cookies(error.to_string()),
    }
}

/// Whether `link` can be used and, if so, which browser is logged in to its site, without
/// decrypting anything.
pub fn check_link(link: &str) -> Result<LinkCheck, SessionError> {
    match find_login(link) {
        Ok(login) => Ok(LinkCheck::Usable(LoginStatus {
            browser: login.logged_in().map(browser_name),
            host: login.host,
            unreadable: login.unreadable,
            needs_access: login.needs_access,
        })),
        Err(SessionError::InvalidLink(problem)) => Ok(LinkCheck::Unusable { problem }),
        Err(other) => Err(other),
    }
}

/// The cookie file for `link`, from the profile logged in to its site.
pub fn cookie_file_for(link: &str) -> Result<BrowserLogin, SessionError> {
    let login = find_login(link)?;
    let Some(profile) = login.logged_in() else {
        return Err(SessionError::NotLoggedIn {
            browser: login.suggestion.as_ref().map(|s| browser_name(&s.profile)),
            host: login.host,
            unreadable: login.unreadable,
            needs_access: login.needs_access,
        });
    };
    let cookies = read_cookies(profile, &login.host).map_err(|e| read_failed(e, profile))?;
    Ok(BrowserLogin {
        cookies: CookieFile::create(&cookies).map_err(|e| SessionError::Cookies(e.to_string()))?,
        browser: browser_name(profile),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// What the window says is in `app/shared/failures.json`; this text is for logs only.
    #[test]
    fn not_logged_in_names_the_site() {
        let err = SessionError::NotLoggedIn {
            host: "mediaserver.unige.ch".into(),
            browser: Some("Arc".into()),
            unreadable: vec!["Brave".into()],
            needs_access: vec!["Google Chrome".into()],
        };
        assert_eq!(
            err.to_string(),
            "no browser is logged in to mediaserver.unige.ch"
        );
    }

    /// A browser the scan skipped because of `error`.
    fn skipped(id: &str, error: Error) -> Skipped {
        Skipped {
            browser: lectern_cookie_reader::Browser::by_id(id).unwrap(),
            path: "/x".into(),
            error,
        }
    }

    #[test]
    fn browsers_not_checked_are_split_by_whether_full_disk_access_helps() {
        let scan = Scan {
            logins: Vec::new(),
            checked: Vec::new(),
            skipped: vec![
                skipped("chrome", Error::PermissionNeeded("/x".into())),
                skipped("safari", Error::PermissionNeeded("/x".into())),
                skipped("brave", Error::DatabaseQuery("q".into())),
            ],
        };
        assert_eq!(
            not_checked(&scan),
            (vec!["Google Chrome".into()], vec!["Brave".into()])
        );
    }

    #[test]
    fn read_errors_the_user_can_fix_name_the_browser() {
        let profile = Profile {
            browser: lectern_cookie_reader::Browser::by_id("dia").unwrap(),
            name: "Default".into(),
            path: "/x".into(),
        };
        let refused = |error| match read_failed(error, &profile) {
            SessionError::Refused { browser, refusal } => {
                assert_eq!(browser, "Dia");
                Some(refusal)
            }
            _ => None,
        };
        assert_eq!(
            refused(Error::PermissionNeeded("/x".into())),
            Some(Refusal::NeedsAccess)
        );
        assert_eq!(
            refused(Error::DatabaseLocked("/x".into())),
            Some(Refusal::BrowserOpen)
        );
        assert_eq!(
            refused(Error::AppBoundEncryption {
                browser: "Dia".into()
            }),
            Some(Refusal::AppBound)
        );
        assert_eq!(
            refused(Error::KeyAccessDenied),
            Some(Refusal::KeychainDenied)
        );
        assert_eq!(refused(Error::InvalidKey), None);
        assert!(
            read_failed(Error::KeyAccessDenied, &profile)
                .to_string()
                .contains("Dia")
        );
    }

    #[test]
    fn a_usable_link_names_the_host_and_no_browser_for_an_unknown_site() {
        let LinkCheck::Usable(status) = check_link("https://No-Such-Site.invalid/x?sig=1").unwrap()
        else {
            panic!("the link should be usable");
        };
        assert_eq!(status.host, "no-such-site.invalid");
        assert_eq!(status.browser, None);
    }

    #[test]
    fn links_are_checked_by_the_cookie_library() {
        assert_eq!(
            check_link("http://x.ch").unwrap(),
            LinkCheck::Unusable {
                problem: "only https links are accepted".into()
            }
        );
        assert!(matches!(
            cookie_file_for("https://user@x.ch/").err().unwrap(),
            SessionError::InvalidLink(_)
        ));
    }

    #[test]
    fn the_link_check_is_sent_tagged_by_kind() {
        let unusable = LinkCheck::Unusable {
            problem: "p".into(),
        };
        assert_eq!(
            serde_json::to_value(unusable).unwrap(),
            serde_json::json!({"kind": "unusable", "problem": "p"})
        );
        let usable = LinkCheck::Usable(LoginStatus {
            host: "a.ch".into(),
            browser: Some("Dia".into()),
            unreadable: Vec::new(),
            needs_access: Vec::new(),
        });
        assert_eq!(
            serde_json::to_value(usable).unwrap(),
            serde_json::json!({"kind": "usable", "host": "a.ch", "browser": "Dia", "unreadable": [], "needsAccess": []})
        );
    }

    #[test]
    fn a_site_nobody_is_logged_in_to_is_reported() {
        let err = cookie_file_for("https://no-such-site.invalid/x")
            .err()
            .unwrap();
        assert!(matches!(
            err,
            SessionError::NotLoggedIn { .. } | SessionError::Cookies(_)
        ));
        assert!(
            SessionError::Cookies("denied".into())
                .to_string()
                .contains("denied")
        );
        assert_eq!(
            SessionError::InvalidLink("only https links are accepted".into()).to_string(),
            "not a usable lecture link: only https links are accepted"
        );
    }
}
