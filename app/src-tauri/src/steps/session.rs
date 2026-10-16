//! The browser session for a lecture: finds the profile logged in to the lecture's site,
//! the browser the user chose first, and writes its cookies to a temporary file that is
//! deleted when dropped. Link checking and the login scan come from `lectern-cookie-reader`,
//! so those rules live there once.

use lectern_cookie_reader::{
    Browser, CookieFile, Engine, Error, Profile, Scan, Skipped, default_browser, find_logins,
    host_of_link, read_cookies, suggest,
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
    /// The dropped `cookies.txt` cannot be used; why, never its content.
    CookiesFile(String),
    /// The dropped `cookies.txt` has no cookie for the lecture's site.
    NotInCookiesFile {
        /// The lecture's site.
        host: String,
    },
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
            SessionError::CookiesFile(reason) => {
                write!(f, "the cookies.txt cannot be used: {reason}")
            }
            SessionError::NotInCookiesFile { host } => {
                write!(f, "the cookies.txt has no login for {host}")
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

/// Where a login was read from.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LoginSource {
    /// A browser, by its name, for example `Google Chrome`, so messages can name it.
    Browser(String),
    /// A `cookies.txt` the user dropped on the window.
    CookiesFile,
}

/// The cookie file for a lecture's site, and where it was read from.
pub struct SiteLogin {
    /// The site's cookies, in a file deleted when this is dropped.
    pub cookies: CookieFile,
    /// Where they were read from.
    pub source: LoginSource,
}

impl SiteLogin {
    /// A hash of the cookie file, to tell whether the browser has saved a new login since an
    /// earlier read. Only the hash is kept, never the cookies. `None` if the file cannot be
    /// read.
    pub fn fingerprint(&self) -> Option<u64> {
        use std::hash::{DefaultHasher, Hash, Hasher};
        let bytes = std::fs::read(self.cookies.path()).ok()?;
        let mut hasher = DefaultHasher::new();
        bytes.hash(&mut hasher);
        Some(hasher.finish())
    }
}

/// What [`find_login`] found for a link.
struct Login {
    /// The lecture's site.
    host: String,
    /// The profiles to read, in order: the one rule for which login is used, by the login
    /// line and by the job.
    candidates: Vec<Candidate>,
    /// The browser to log in with when no profile has a login.
    log_in_with: Option<String>,
    /// Browsers that could not be checked, by name.
    unreadable: Vec<String>,
    /// Browsers that can be checked only with Full Disk Access, by name.
    needs_access: Vec<String>,
}

/// A profile that may hold the site's login.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Candidate {
    /// The profile to read.
    profile: Profile,
    /// Whether the scan saw an unexpired cookie for the site there. Safari is never
    /// scanned, so its profile is tried without knowing.
    seen: bool,
}

/// The profiles to read, in order: logins in the browser the user chose, then the other
/// logins, most recently used first, then the chosen browser's own profile if the scan
/// cannot read it (Safari). A login the scan saw always comes first, so the login line
/// never names a browser nobody checked while one with a login exists.
fn candidates(scan: &Scan, chosen: Option<Browser>) -> Vec<Candidate> {
    let seen = |profile: &Profile| Candidate {
        profile: profile.clone(),
        seen: true,
    };
    let is_chosen = |profile: &Profile| Some(profile.browser) == chosen;
    let logins = || scan.logins.iter().map(|l| &l.profile);
    let mut list: Vec<Candidate> = logins().filter(|p| is_chosen(p)).map(seen).collect();
    list.extend(logins().filter(|p| !is_chosen(p)).map(seen));
    let unscanned = chosen
        .filter(|b| matches!(b.engine(), Engine::Safari))
        .and_then(|b| b.default_profile().ok());
    list.extend(unscanned.map(|profile| Candidate {
        profile,
        seen: false,
    }));
    list
}

/// The name of the browser `profile` belongs to, for example `Google Chrome`.
fn browser_name(profile: &Profile) -> String {
    profile.browser.name().to_owned()
}

/// Checks the link, then finds the profiles that may be logged in to its site, those of
/// `chosen` first. The one place that does this, for both the login line and the job.
fn find_login(link: &str, chosen: Option<Browser>) -> Result<Login, SessionError> {
    let host = host_of_link(link).map_err(|e| match e {
        Error::InvalidLink(reason) => SessionError::InvalidLink(reason),
        other => SessionError::Cookies(other.to_string()),
    })?;
    let scan = find_logins(&host).map_err(|e| SessionError::Cookies(e.to_string()))?;
    let log_in_with = chosen
        .or_else(|| suggest(&scan, default_browser().as_ref()).map(|s| s.profile.browser))
        .map(|b| b.name().to_owned());
    let (needs_access, unreadable) = not_checked(&scan);
    Ok(Login {
        candidates: candidates(&scan, chosen),
        host,
        log_in_with,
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

/// Whether `link` can be used and, if so, which browser's login the job would use, without
/// decrypting anything. For Safari, the login is only known once the job reads it.
pub fn check_link(link: &str, chosen: Option<Browser>) -> Result<LinkCheck, SessionError> {
    match find_login(link, chosen) {
        Ok(login) => Ok(LinkCheck::Usable(LoginStatus {
            browser: login.candidates.first().map(|c| browser_name(&c.profile)),
            host: login.host,
            unreadable: login.unreadable,
            needs_access: login.needs_access,
        })),
        Err(SessionError::InvalidLink(problem)) => Ok(LinkCheck::Unusable { problem }),
        Err(other) => Err(other),
    }
}

/// The ids of the browsers with a login for `host` (a host name, not a link), each once,
/// most recently used first. Decrypts nothing and shows no permission dialog.
pub fn browsers_logged_in(host: &str) -> Result<Vec<String>, SessionError> {
    let scan = find_logins(host).map_err(|e| SessionError::Cookies(e.to_string()))?;
    Ok(logged_in_ids(&scan))
}

/// The browser ids of the scan's logins, each once, in the scan's order.
fn logged_in_ids(scan: &Scan) -> Vec<String> {
    scan.logins.iter().fold(Vec::new(), |mut ids, login| {
        let id = login.profile.browser.id().to_owned();
        if !ids.contains(&id) {
            ids.push(id);
        }
        ids
    })
}

/// The cookie file for `link`, from the first profile that holds a login for its site,
/// those of `chosen` first.
pub fn cookie_file_for(link: &str, chosen: Option<Browser>) -> Result<SiteLogin, SessionError> {
    let login = find_login(link, chosen)?;
    let found = first_login(&login.candidates, |p| read_cookies(p, &login.host))?;
    let Some((profile, cookies)) = found else {
        return Err(SessionError::NotLoggedIn {
            browser: login.log_in_with,
            host: login.host,
            unreadable: login.unreadable,
            needs_access: login.needs_access,
        });
    };
    Ok(SiteLogin {
        cookies: CookieFile::create(&cookies).map_err(|e| SessionError::Cookies(e.to_string()))?,
        source: LoginSource::Browser(browser_name(profile)),
    })
}

/// Reads the candidates in order with `read` and returns the first with a login. A profile
/// tried without being seen by the scan (Safari) is passed over when it has no cookie for
/// the site or cannot be read; its error is returned only if no other profile has a login.
fn first_login<T>(
    candidates: &[Candidate],
    mut read: impl FnMut(&Profile) -> Result<Vec<T>, Error>,
) -> Result<Option<(&Profile, Vec<T>)>, SessionError> {
    let mut unseen_error = None;
    for candidate in candidates {
        let profile = &candidate.profile;
        match read(profile) {
            Ok(cookies) if candidate.seen || !cookies.is_empty() => {
                return Ok(Some((profile, cookies)));
            }
            Ok(_) => {}
            Err(e) if candidate.seen => return Err(read_failed(e, profile)),
            Err(e) => unseen_error = unseen_error.or(Some(read_failed(e, profile))),
        }
    }
    unseen_error.map_or(Ok(None), Err)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_fingerprint_changes_only_with_the_login() {
        use crate::testing::login_with;
        let first = login_with("old").fingerprint();
        assert!(first.is_some());
        assert_eq!(login_with("old").fingerprint(), first);
        assert_ne!(login_with("new").fingerprint(), first);
    }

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

    /// A profile of the browser `id`.
    fn profile_of(id: &str) -> Profile {
        Profile {
            browser: Browser::by_id(id).unwrap(),
            name: "Default".into(),
            path: format!("/{id}").into(),
        }
    }

    /// A scan that found logins in the browsers `ids`, most recently used first.
    fn logins_in(ids: &[&str]) -> Scan {
        Scan {
            logins: ids
                .iter()
                .map(|id| lectern_cookie_reader::Login {
                    profile: profile_of(id),
                    last_used: 0,
                })
                .collect(),
            checked: Vec::new(),
            skipped: Vec::new(),
        }
    }

    #[test]
    fn each_browser_with_a_login_is_listed_once() {
        assert_eq!(
            logged_in_ids(&logins_in(&["arc", "dia", "arc"])),
            ["arc", "dia"]
        );
        assert!(logged_in_ids(&logins_in(&[])).is_empty());
        assert!(browsers_logged_in("not a host").is_err());
    }

    /// The browser ids of `list`, with `?` after a profile tried without being seen.
    fn ids(list: &[Candidate]) -> Vec<String> {
        list.iter()
            .map(|c| {
                format!(
                    "{}{}",
                    c.profile.browser.id(),
                    if c.seen { "" } else { "?" }
                )
            })
            .collect()
    }

    #[test]
    fn the_chosen_browsers_login_comes_first_then_the_others() {
        let scan = logins_in(&["arc", "dia"]);
        assert_eq!(ids(&candidates(&scan, None)), ["arc", "dia"]);
        assert_eq!(
            ids(&candidates(&scan, Browser::by_id("dia"))),
            ["dia", "arc"]
        );
        assert_eq!(
            ids(&candidates(&scan, Browser::by_id("brave"))),
            ["arc", "dia"]
        );
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn a_chosen_safari_is_tried_after_the_logins_the_scan_found() {
        let safari = Browser::by_id("safari");
        assert_eq!(
            ids(&candidates(&logins_in(&["dia"]), safari)),
            ["dia", "safari?"]
        );
        assert_eq!(ids(&candidates(&logins_in(&[]), safari)), ["safari?"]);
    }

    /// Candidates for `profiles`, each seen by the scan or not.
    fn tried(profiles: &[(&str, bool)]) -> Vec<Candidate> {
        profiles
            .iter()
            .map(|(id, seen)| Candidate {
                profile: profile_of(id),
                seen: *seen,
            })
            .collect()
    }

    /// The browser of the login `first_login` picks, reading `cookies` for each id.
    fn picked(
        list: &[Candidate],
        cookies: impl Fn(&str) -> Result<Vec<u8>, Error>,
    ) -> Result<Option<String>, SessionError> {
        let found = first_login(list, |p| cookies(p.browser.id()))?;
        Ok(found.map(|(p, _)| p.browser.id().to_owned()))
    }

    #[test]
    fn safari_without_a_login_or_access_gives_way_to_another_login() {
        let list = tried(&[("safari", false), ("dia", true)]);
        let no_cookie = |id: &str| Ok(if id == "dia" { vec![1] } else { Vec::new() });
        assert_eq!(picked(&list, no_cookie), Ok(Some("dia".into())));
        let refused = |id: &str| match id {
            "safari" => Err(Error::PermissionNeeded("/x".into())),
            _ => Ok(vec![1]),
        };
        assert_eq!(picked(&list, refused), Ok(Some("dia".into())));
        assert_eq!(picked(&list, |_| Ok(vec![1])), Ok(Some("safari".into())));
    }

    #[test]
    fn safaris_refusal_is_reported_when_no_other_browser_has_a_login() {
        let list = tried(&[("safari", false)]);
        let refused = |_: &str| Err(Error::PermissionNeeded("/x".into()));
        assert_eq!(
            picked(&list, refused),
            Err(SessionError::Refused {
                browser: "Safari".into(),
                refusal: Refusal::NeedsAccess
            })
        );
        assert_eq!(picked(&list, |_| Ok(Vec::new())), Ok(None));
        assert_eq!(picked(&[], |_| Ok(Vec::new())), Ok(None));
    }

    #[test]
    fn a_login_the_scan_saw_is_used_or_its_error_reported_at_once() {
        let list = tried(&[("dia", true), ("arc", true)]);
        assert_eq!(picked(&list, |_| Ok(Vec::new())), Ok(Some("dia".into())));
        assert_eq!(
            picked(&list, |_| Err(Error::KeyAccessDenied)),
            Err(SessionError::Refused {
                browser: "Dia".into(),
                refusal: Refusal::KeychainDenied
            })
        );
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
        let LinkCheck::Usable(status) =
            check_link("https://No-Such-Site.invalid/x?sig=1", None).unwrap()
        else {
            panic!("the link should be usable");
        };
        assert_eq!(status.host, "no-such-site.invalid");
        assert_eq!(status.browser, None);
    }

    #[test]
    fn links_are_checked_by_the_cookie_library() {
        assert_eq!(
            check_link("http://x.ch", None).unwrap(),
            LinkCheck::Unusable {
                problem: "only https links are accepted".into()
            }
        );
        assert!(matches!(
            cookie_file_for("https://user@x.ch/", None).err().unwrap(),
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
        let err = cookie_file_for("https://no-such-site.invalid/x", None)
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
