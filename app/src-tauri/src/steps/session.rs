//! The browser session for a lecture: finds the profile logged in to the lecture's site and
//! writes its cookies to a temporary file that is deleted when dropped.

use lectern_cookie_reader::{
    CookieFile, Reason, Scan, default_browser, find_logins, read_cookies, suggest,
};

/// Why the browser session could not be used.
#[derive(Debug, PartialEq, Eq)]
pub enum SessionError {
    /// Lectern only opens `https` links.
    NotHttps,
    /// No browser profile has an unexpired cookie for the site.
    NotLoggedIn {
        /// The lecture's site.
        host: String,
        /// Browsers that could not be checked, by name.
        unreadable: Vec<String>,
    },
    /// Reading the cookies failed (for example the Keychain dialog was denied).
    Cookies(String),
}

impl std::fmt::Display for SessionError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            SessionError::NotHttps => write!(f, "only https lecture links can be opened"),
            SessionError::NotLoggedIn { host, unreadable } => {
                write!(
                    f,
                    "no browser is logged in to {host}; log in there in your browser, then try again"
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

/// The host of an `https` link, for example `mediaserver.unige.ch`.
pub fn host_of(link: &str) -> Result<String, SessionError> {
    let rest = link
        .strip_prefix("https://")
        .ok_or(SessionError::NotHttps)?;
    let authority = rest.split(['/', '?', '#']).next().unwrap_or_default();
    let host = authority.rsplit('@').next().unwrap_or_default();
    let host = host.split(':').next().unwrap_or_default();
    if host.is_empty() || authority.contains('@') {
        return Err(SessionError::NotHttps);
    }
    Ok(host.to_ascii_lowercase())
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

/// Which browser is logged in to the site of `link`, without decrypting anything.
pub fn login_status(link: &str) -> Result<LoginStatus, SessionError> {
    let host = host_of(link)?;
    let scan = find_logins(&host).map_err(|e| SessionError::Cookies(e.to_string()))?;
    let browser = match suggest(&scan, default_browser().as_ref()) {
        Some(s) if s.reason == Reason::LoggedIn => Some(s.profile.browser.name().to_owned()),
        _ => None,
    };
    Ok(LoginStatus {
        host,
        browser,
        unreadable: scan
            .skipped
            .iter()
            .map(|s| s.browser.name().to_owned())
            .collect(),
    })
}

/// The cookie file for `link`, from the profile logged in to its site.
pub fn cookie_file_for(link: &str) -> Result<CookieFile, SessionError> {
    let host = host_of(link)?;
    let scan = find_logins(&host).map_err(|e| SessionError::Cookies(e.to_string()))?;
    let profile = match suggest(&scan, default_browser().as_ref()) {
        Some(s) if s.reason == Reason::LoggedIn => s.profile,
        _ => return Err(not_logged_in(host, &scan)),
    };
    let cookies =
        read_cookies(&profile, &host).map_err(|e| SessionError::Cookies(e.to_string()))?;
    CookieFile::create(&cookies).map_err(|e| SessionError::Cookies(e.to_string()))
}

/// The "not logged in" error, naming the browsers that could not be checked.
fn not_logged_in(host: String, scan: &Scan) -> SessionError {
    SessionError::NotLoggedIn {
        host,
        unreadable: scan
            .skipped
            .iter()
            .map(|s| s.browser.name().to_owned())
            .collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_host_comes_from_an_https_link() {
        assert_eq!(
            host_of("https://MediaServer.unige.ch/play/311754?x=1").unwrap(),
            "mediaserver.unige.ch"
        );
        assert_eq!(
            host_of("https://example.com:8443#top").unwrap(),
            "example.com"
        );
    }

    #[test]
    fn other_links_are_refused() {
        for bad in [
            "http://example.com/",
            "example.com",
            "https:///x",
            "https://u@example.com/",
        ] {
            assert_eq!(host_of(bad), Err(SessionError::NotHttps), "{bad}");
        }
    }

    #[test]
    fn not_logged_in_names_the_site_and_the_browsers_it_could_not_check() {
        let err = SessionError::NotLoggedIn {
            host: "mediaserver.unige.ch".into(),
            unreadable: vec!["Google Chrome".into()],
        };
        let text = err.to_string();
        assert!(text.contains("no browser is logged in to mediaserver.unige.ch"));
        assert!(text.contains("could not check: Google Chrome"));
        let scan = Scan {
            logins: Vec::new(),
            checked: Vec::new(),
            skipped: Vec::new(),
        };
        assert_eq!(
            not_logged_in("a.ch".into(), &scan).to_string(),
            "no browser is logged in to a.ch; log in there in your browser, then try again"
        );
    }

    #[test]
    fn the_login_status_names_the_host_and_no_browser_for_an_unknown_site() {
        let status = login_status("https://no-such-site.invalid/x").unwrap();
        assert_eq!(status.host, "no-such-site.invalid");
        assert_eq!(status.browser, None);
        assert_eq!(
            login_status("http://x.ch").unwrap_err(),
            SessionError::NotHttps
        );
    }

    #[test]
    fn a_site_nobody_is_logged_in_to_is_reported() {
        let err = cookie_file_for("https://no-such-site.invalid/x").unwrap_err();
        assert!(matches!(
            err,
            SessionError::NotLoggedIn { .. } | SessionError::Cookies(_)
        ));
        assert_eq!(
            cookie_file_for("http://x.ch").unwrap_err(),
            SessionError::NotHttps
        );
        assert!(
            SessionError::Cookies("denied".into())
                .to_string()
                .contains("denied")
        );
        assert!(SessionError::NotHttps.to_string().contains("https"));
    }
}
