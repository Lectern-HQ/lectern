//! The browser session for a lecture: finds the profile logged in to the lecture's site and
//! writes its cookies to a temporary file that is deleted when dropped. Link checking and
//! the choice of profile come from `lectern-cookie-reader`, so the rules live there once.

use lectern_cookie_reader::{
    CookieFile, Error, Reason, Suggestion, default_browser, find_logins, host_of_link,
    read_cookies, suggest,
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
    },
    /// Reading the cookies failed (for example the Keychain dialog was denied).
    Cookies(String),
}

impl std::fmt::Display for SessionError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            SessionError::InvalidLink(reason) => write!(f, "not a usable lecture link: {reason}"),
            SessionError::NotLoggedIn {
                host,
                browser,
                unreadable,
            } => {
                let browser = browser.as_deref().unwrap_or("your browser");
                write!(
                    f,
                    "no browser is logged in to {host}; log in there in {browser}, then try again"
                )?;
                if !unreadable.is_empty() {
                    write!(f, " (could not check: {})", unreadable.join(", "))?;
                }
                Ok(())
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
    /// Browsers that could not be checked (for example macOS refused access).
    pub unreadable: Vec<String>,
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
}

impl Login {
    /// The suggested profile's browser if it is logged in to the site.
    fn logged_in_browser(&self) -> Option<String> {
        self.suggestion
            .as_ref()
            .filter(|s| s.reason == Reason::LoggedIn)
            .map(|s| s.profile.browser.name().to_owned())
    }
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
    let unreadable = scan
        .skipped
        .iter()
        .map(|s| s.browser.name().to_owned())
        .collect();
    Ok(Login {
        host,
        suggestion,
        unreadable,
    })
}

/// Whether `link` can be used and, if so, which browser is logged in to its site, without
/// decrypting anything.
pub fn check_link(link: &str) -> Result<LinkCheck, SessionError> {
    match find_login(link) {
        Ok(login) => Ok(LinkCheck::Usable(LoginStatus {
            browser: login.logged_in_browser(),
            host: login.host,
            unreadable: login.unreadable,
        })),
        Err(SessionError::InvalidLink(problem)) => Ok(LinkCheck::Unusable { problem }),
        Err(other) => Err(other),
    }
}

/// The cookie file for `link`, from the profile logged in to its site.
pub fn cookie_file_for(link: &str) -> Result<BrowserLogin, SessionError> {
    let login = find_login(link)?;
    let profile = match login.suggestion {
        Some(s) if s.reason == Reason::LoggedIn => s.profile,
        other => {
            return Err(SessionError::NotLoggedIn {
                host: login.host,
                browser: other.map(|s| s.profile.browser.name().to_owned()),
                unreadable: login.unreadable,
            });
        }
    };
    let cookies =
        read_cookies(&profile, &login.host).map_err(|e| SessionError::Cookies(e.to_string()))?;
    Ok(BrowserLogin {
        cookies: CookieFile::create(&cookies).map_err(|e| SessionError::Cookies(e.to_string()))?,
        browser: profile.browser.name().to_owned(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn not_logged_in_names_the_site_and_the_browsers_it_could_not_check() {
        let err = SessionError::NotLoggedIn {
            host: "mediaserver.unige.ch".into(),
            browser: Some("Arc".into()),
            unreadable: vec!["Google Chrome".into()],
        };
        let text = err.to_string();
        assert!(text.contains("no browser is logged in to mediaserver.unige.ch"));
        assert!(text.contains("log in there in Arc"));
        assert!(text.contains("could not check: Google Chrome"));
        let alone = SessionError::NotLoggedIn {
            host: "a.ch".into(),
            browser: None,
            unreadable: Vec::new(),
        };
        assert_eq!(
            alone.to_string(),
            "no browser is logged in to a.ch; log in there in your browser, then try again"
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
        });
        assert_eq!(
            serde_json::to_value(usable).unwrap(),
            serde_json::json!({"kind": "usable", "host": "a.ch", "browser": "Dia", "unreadable": []})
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
