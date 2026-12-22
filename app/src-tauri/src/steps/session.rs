//! The browser session for a lecture, when the user has Lectern read a browser's login: finds
//! the profile logged in to the lecture's site, only in the browser the user chose, and writes
//! its cookies to a temporary file that is deleted when dropped. Every function that looks at
//! a browser takes that [`Browser`], so without one (the setting is off) none can be reached. Link checking and the login scan come from `lectern-cookie-reader`,
//! so those rules live there once.

use lectern_cookie_reader::{
    Browser, Cookie, CookieFile, Engine, Error, Profile, Scan, Skipped, find_logins, host_of_link,
    read_cookies,
};

/// Why the browser session could not be used.
#[derive(Debug, PartialEq, Eq)]
pub enum SessionError {
    /// Not a usable lecture link; the reason from the cookie library, never the link.
    InvalidLink(String),
    /// No profile of the chosen browser has an unexpired cookie for the site.
    NotLoggedIn {
        /// The lecture's site.
        host: String,
        /// The browser the user chose, by name.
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
    /// The user has not logged in to the site inside Lectern yet (`in_app_login`).
    NotLoggedInInside {
        /// The browser that was to be read but could not be, for example `Google Chrome`; none
        /// when no browser is read.
        browser: Option<String>,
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
                write!(f, "your login could not be read: {reason}")
            }
            SessionError::NotLoggedInInside { .. } => {
                write!(f, "no login was made inside the app for this site")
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
    /// The link can be used; which login the job would use.
    Usable(LoginStatus),
    /// The link cannot be used.
    Unusable {
        /// Why, as a kind the window words.
        problem: LinkProblem,
    },
}

/// Why a pasted link cannot be used. Sorted only after the cookie library refused it, so
/// whether a link can be used stays the library's rule alone.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum LinkProblem {
    /// The text is no web address at all, for example `lecture seven`.
    NotALink,
    /// A web address the cookie library refuses.
    Refused {
        /// The library's reason, for example `only https links are accepted`.
        reason: String,
    },
}

impl LinkProblem {
    /// The problem with `text`, which the cookie library refused for `reason`: not a link
    /// when it has no scheme and either a space or no dot, as a web address always has.
    fn of(text: &str, reason: String) -> Self {
        let text = text.trim();
        let address =
            text.contains("://") || (text.contains('.') && !text.contains(char::is_whitespace));
        if address {
            LinkProblem::Refused { reason }
        } else {
            LinkProblem::NotALink
        }
    }
}

/// Which login the job would use for a link, found without decrypting anything and without
/// any permission dialog.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoginStatus {
    /// The lecture's site, for example `mediaserver.unige.ch`.
    pub host: String,
    /// Which case it is, for the line under the link.
    pub login: LoginCase,
    /// The browser whose login a job would read, if one may have a login for the site.
    pub browser: Option<String>,
    /// The chosen browser, if it could not be checked, apart from the reason below.
    pub unreadable: Vec<String>,
    /// The chosen browser, if Lectern can check it only with Full Disk Access.
    pub needs_access: Vec<String>,
    /// How the login made inside Lectern stands, where a job uses that one; sent only there.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub inside: Option<Inside>,
}

impl LoginStatus {
    /// The status for the site `host` while no browser is read: the user logs in inside.
    fn inside_only(host: String) -> Self {
        LoginStatus {
            host,
            login: LoginCase::WillLogIn,
            browser: None,
            unreadable: Vec::new(),
            needs_access: Vec::new(),
            inside: Some(Inside::Offer),
        }
    }

    /// The status once a login made inside Lectern is found for the site.
    pub fn signed_in(self) -> Self {
        LoginStatus {
            login: LoginCase::SignedIn,
            inside: Some(Inside::SignedIn),
            ..self
        }
    }
}

/// Which login a job would use for a link, decided here so the window never guesses.
///
/// What is known is only that a cookie exists which would be sent to the link, not that the
/// site accepts it: a site can set one before anyone logs in, and end a login early. Cookies
/// of other sites never count.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum LoginCase {
    /// The user will log in inside Lectern.
    WillLogIn,
    /// Lectern's own store has a login for the site.
    SignedIn,
    /// The chosen browser has a login for the site.
    BrowserFound {
        /// The browser's name.
        browser: String,
        /// Whether macOS may ask first if Lectern may use the browser's key.
        asks_for_key: bool,
    },
    /// The chosen browser was checked and has no login for the site.
    BrowserNotFound {
        /// The browser's name.
        browser: String,
    },
    /// The chosen browser cannot be checked before the job reads it.
    BrowserNotChecked {
        /// The browser's name.
        browser: String,
        /// Whether macOS lets Lectern read it only with Full Disk Access.
        needs_access: bool,
    },
}

/// How the login made inside Lectern stands for a link's site, where a job uses it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Inside {
    /// Lectern has no login for the site yet: the window offers to log in inside.
    Offer,
    /// Lectern has a login for the site, which the job uses.
    SignedIn,
}

/// Where a login was read from.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LoginSource {
    /// A browser, by its name, for example `Google Chrome`, so messages can name it.
    Browser(String),
    /// The window Lectern opened on the site, where the user logged in (`in_app_login`).
    Inside,
}

/// Told which login is about to be read, so the window can name it while the system's
/// dialog, if any, shows: where it is read from and the site's name, never the link.
pub type Reading<'a> = &'a mut dyn FnMut(&LoginSource, &str);

/// The cookie file for a lecture's site, and where it was read from.
pub struct SiteLogin {
    /// The site's cookies, in a file deleted when this is dropped.
    pub cookies: CookieFile,
    /// Where they were read from.
    pub source: LoginSource,
}

impl SiteLogin {
    /// The login of `cookies`, read from `source`, written to a private cookie file for
    /// yt-dlp. Every cookie is written secure-only, whatever the browser or the webview says: every lecture link is https, so a site that redirects to http never gets the
    /// login sent in the clear.
    pub fn from_cookies(cookies: &[Cookie], source: LoginSource) -> Result<Self, SessionError> {
        let https_only: Vec<Cookie> = cookies
            .iter()
            .map(|cookie| Cookie {
                secure: true,
                ..cookie.clone()
            })
            .collect();
        Ok(SiteLogin {
            cookies: CookieFile::create(&https_only)
                .map_err(|e| SessionError::Cookies(e.to_string()))?,
            source,
        })
    }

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
    /// The chosen browser, by name, if it could not be checked.
    unreadable: Vec<String>,
    /// The chosen browser, by name, if it can be checked only with Full Disk Access.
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

/// The profiles to read, in order: only those of the browser the user chose, never another
/// browser's, with its logins the scan saw, most recently used first, then its own profile
/// if the scan cannot read it (Safari).
fn candidates(scan: &Scan, chosen: Browser) -> Vec<Candidate> {
    let seen = scan
        .logins
        .iter()
        .filter(|l| l.profile.browser == chosen)
        .map(|l| Candidate {
            profile: l.profile.clone(),
            seen: true,
        });
    let unscanned = Some(chosen)
        .filter(|b| matches!(b.engine(), Engine::Safari))
        .and_then(|b| b.default_profile().ok())
        .map(|profile| Candidate {
            profile,
            seen: false,
        });
    seen.chain(unscanned).collect()
}

/// The name of the browser `profile` belongs to, for example `Google Chrome`.
fn browser_name(profile: &Profile) -> String {
    profile.browser.name().to_owned()
}

/// The site of `link`, checked by the cookie library: the one place a link is turned into
/// its site, for a browser's login and the login made inside Lectern alike.
pub fn site_of(link: &str) -> Result<String, SessionError> {
    host_of_link(link).map_err(|e| match e {
        Error::InvalidLink(reason) => SessionError::InvalidLink(reason),
        other => SessionError::Cookies(other.to_string()),
    })
}

/// The logins for `host` in the browsers on this computer: the one place they are looked for.
/// shortcut: the cookie library looks in every browser, and only the chosen one's result is
/// kept; ask it for that browser alone once it can.
fn scan(host: &str) -> Result<Scan, SessionError> {
    #[cfg(test)]
    crate::testing::browser_touched();
    find_logins(host).map_err(|e| SessionError::Cookies(e.to_string()))
}

/// Checks the link, then finds the profiles of `chosen` that may be logged in to its site.
/// The one place that does this, for both the login line and the job.
fn find_login(link: &str, chosen: Browser) -> Result<Login, SessionError> {
    let host = site_of(link)?;
    let scan = scan(&host)?;
    let (needs_access, unreadable) = not_checked(&scan, chosen);
    Ok(Login {
        candidates: candidates(&scan, chosen),
        host,
        unreadable,
        needs_access,
    })
}

/// Whether the scan could not check the `chosen` browser, by name: first if Full Disk Access
/// would let Lectern check it, then for any other reason. Safari is left out: the scan never
/// reads it, even with Full Disk Access, so naming it would only give advice that cannot help.
fn not_checked(scan: &Scan, chosen: Browser) -> (Vec<String>, Vec<String>) {
    let (needs_access, unreadable): (Vec<_>, Vec<_>) = scan
        .skipped
        .iter()
        .filter(|s| s.browser == chosen)
        .filter(|s| !matches!(s.browser.engine(), Engine::Safari))
        .partition(|s| Refusal::of(&s.error) == Some(Refusal::NeedsAccess));
    // Each profile that could not be checked is listed; the browser is named once.
    let names = |skipped: Vec<&Skipped>| {
        crate::once::each_once(skipped.iter().map(|s| s.browser.name().to_owned()))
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

/// Whether `link` can be used and, if so, which login the job would use, without decrypting
/// anything. With no `browser` to read, no browser is looked at. `asks_for_key` says whether
/// macOS may ask for that browser's key first.
pub fn check_link(
    link: &str,
    browser: Option<Browser>,
    asks_for_key: bool,
) -> Result<LinkCheck, SessionError> {
    let host = match site_of(link) {
        Err(SessionError::InvalidLink(reason)) => {
            return Ok(LinkCheck::Unusable {
                problem: LinkProblem::of(link, reason),
            });
        }
        host => host?,
    };
    let Some(browser) = browser else {
        return Ok(LinkCheck::Usable(LoginStatus::inside_only(host)));
    };
    let login = find_login(link, browser)?;
    Ok(LinkCheck::Usable(LoginStatus {
        login: login_case(&login, browser, asks_for_key),
        browser: login.candidates.first().map(|c| browser_name(&c.profile)),
        host,
        unreadable: login.unreadable,
        needs_access: login.needs_access,
        inside: None,
    }))
}

/// Which case `login`, looked for in `browser`, is. For Safari, whether there is one is only
/// known once the job reads it, which needs Full Disk Access.
fn login_case(login: &Login, browser: Browser, asks_for_key: bool) -> LoginCase {
    let name = browser.name().to_owned();
    match login.candidates.first() {
        Some(candidate) if candidate.seen => LoginCase::BrowserFound {
            browser: name,
            asks_for_key,
        },
        Some(_) => LoginCase::BrowserNotChecked {
            browser: name,
            needs_access: true,
        },
        None if login.needs_access.is_empty() && login.unreadable.is_empty() => {
            LoginCase::BrowserNotFound { browser: name }
        }
        None => LoginCase::BrowserNotChecked {
            browser: name,
            needs_access: !login.needs_access.is_empty(),
        },
    }
}

/// The ids of the browsers with a login for `host` (a host name, not a link), each once,
/// most recently used first. Decrypts nothing and shows no permission dialog.
pub fn browsers_logged_in(host: &str) -> Result<Vec<String>, SessionError> {
    Ok(logged_in_ids(&scan(host)?))
}

/// The browser ids of the scan's logins, each once, in the scan's order.
fn logged_in_ids(scan: &Scan) -> Vec<String> {
    crate::once::each_once(
        scan.logins
            .iter()
            .map(|l| l.profile.browser.id().to_owned()),
    )
}

/// The cookie file for `link`, from the first profile of `chosen` that holds a login for its
/// site. It is named to `reading` before its login is read.
pub fn cookie_file_for(
    link: &str,
    chosen: Browser,
    reading: Reading,
) -> Result<SiteLogin, SessionError> {
    let login = find_login(link, chosen)?;
    let found = first_login(&login.candidates, |p| {
        reading(&LoginSource::Browser(browser_name(p)), &login.host);
        read_cookies(p, &login.host)
    })?;
    let Some((profile, cookies)) = found else {
        return Err(SessionError::NotLoggedIn {
            browser: Some(chosen.name().to_owned()),
            host: login.host,
            unreadable: login.unreadable,
            needs_access: login.needs_access,
        });
    };
    SiteLogin::from_cookies(&cookies, LoginSource::Browser(browser_name(profile)))
}

/// Reads the candidates in order with `read` and returns the first with a login, or the
/// first read error. A profile tried without being seen by the scan (Safari) is passed over
/// when it has no cookie for the site.
fn first_login<T>(
    candidates: &[Candidate],
    mut read: impl FnMut(&Profile) -> Result<Vec<T>, Error>,
) -> Result<Option<(&Profile, Vec<T>)>, SessionError> {
    for candidate in candidates {
        let profile = &candidate.profile;
        match read(profile) {
            Ok(cookies) if candidate.seen || !cookies.is_empty() => {
                return Ok(Some((profile, cookies)));
            }
            Ok(_) => {}
            Err(e) => return Err(read_failed(e, profile)),
        }
    }
    Ok(None)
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

    /// Every lecture link is https, so the cookie file never lets yt-dlp send a login over
    /// http, even for a cookie the browser kept without the secure flag.
    #[test]
    fn every_cookie_written_for_yt_dlp_is_sent_over_https_only() {
        let cookie = |name: &str, secure: bool| Cookie {
            domain: ".uni.example".into(),
            name: name.into(),
            value: lectern_cookie_reader::SecretValue::new("value".into()),
            path: "/".into(),
            secure,
            http_only: false,
            expires: None,
        };
        let cookies = [cookie("plain", false), cookie("secure", true)];
        let login = SiteLogin::from_cookies(&cookies, LoginSource::Inside).unwrap();
        let written = std::fs::read_to_string(login.cookies.path()).unwrap();
        let read_back =
            lectern_cookie_reader::cookies_from_netscape(&written, "video.uni.example").unwrap();
        assert_eq!(read_back.len(), 2);
        assert!(read_back.iter().all(|c| c.secure), "{written}");
        assert!(!cookies[0].secure, "the cookies read are left as they are");
        assert_eq!(login.source, LoginSource::Inside);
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

    /// The browser with the catalog id `id`.
    fn browser(id: &str) -> Browser {
        Browser::by_id(id).unwrap()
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
    fn only_the_chosen_browsers_logins_are_read() {
        let scan = logins_in(&["arc", "dia", "arc"]);
        let of = |id| ids(&candidates(&scan, browser(id)));
        assert_eq!(of("arc"), ["arc", "arc"]);
        assert_eq!(of("dia"), ["dia"]);
        assert!(of("brave").is_empty());
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn a_chosen_safari_is_read_even_when_another_browser_has_a_login() {
        let safari = browser("safari");
        assert_eq!(ids(&candidates(&logins_in(&["dia"]), safari)), ["safari?"]);
        assert_eq!(ids(&candidates(&logins_in(&[]), safari)), ["safari?"]);
    }

    /// Candidates for `profiles`, each seen by the scan or not.
    fn tried_of(profiles: &[(&str, bool)]) -> Vec<Candidate> {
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
    fn safaris_refusal_is_reported_and_no_cookie_means_no_login() {
        let list = tried_of(&[("safari", false)]);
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
        let list = tried_of(&[("dia", true), ("arc", true)]);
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
    fn browsers_not_checked_are_the_chosen_one_split_by_whether_full_disk_access_helps() {
        let scan = Scan {
            logins: Vec::new(),
            checked: Vec::new(),
            skipped: vec![
                skipped("chrome", Error::PermissionNeeded("/x".into())),
                skipped("safari", Error::PermissionNeeded("/x".into())),
                skipped("brave", Error::DatabaseQuery("q".into())),
                skipped("brave", Error::DatabaseQuery("q".into())),
            ],
        };
        let chosen = |id| not_checked(&scan, browser(id));
        assert_eq!(chosen("chrome"), (vec!["Google Chrome".into()], Vec::new()));
        assert_eq!(chosen("brave"), (Vec::new(), vec!["Brave".into()]));
        assert_eq!(chosen("dia"), (Vec::new(), Vec::new()));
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

    /// What the check says for `link` when Firefox is read.
    fn checked(link: &str) -> LinkCheck {
        check_link(link, Some(browser("firefox")), false).unwrap()
    }

    #[test]
    fn a_usable_link_names_the_host_and_no_browser_for_an_unknown_site() {
        let LinkCheck::Usable(status) = checked("https://No-Such-Site.invalid/x?sig=1") else {
            panic!("the link should be usable");
        };
        assert_eq!(status.host, "no-such-site.invalid");
        assert_eq!(status.browser, None);
        assert_eq!(status.inside, None, "the browser is read");
    }

    #[test]
    fn with_no_browser_to_read_none_is_looked_at_and_the_user_logs_in_inside() {
        let before = crate::testing::browsers_touched();
        let check = check_link("https://no-such-site.invalid/x?sig=1", None, false).unwrap();
        let LinkCheck::Usable(status) = check else {
            panic!("the link should be usable");
        };
        assert_eq!(status.login, LoginCase::WillLogIn);
        assert_eq!(status.inside, Some(Inside::Offer));
        assert_eq!(crate::testing::browsers_touched(), before);
        checked("https://no-such-site.invalid/x");
        assert!(
            crate::testing::browsers_touched() > before,
            "a look at a browser is noticed"
        );
    }

    #[test]
    fn the_case_says_only_what_is_known_about_the_chosen_browser() {
        let login = |tried: &[(&str, bool)], unreadable: &[&str], needs_access: &[&str]| Login {
            host: "a.ch".into(),
            candidates: tried_of(tried),
            unreadable: unreadable.iter().map(|s| (*s).to_owned()).collect(),
            needs_access: needs_access.iter().map(|s| (*s).to_owned()).collect(),
        };
        let case = |found: Login, id: &str, asks| {
            serde_json::to_value(login_case(&found, browser(id), asks)).unwrap()
        };
        assert_eq!(
            case(login(&[("dia", true)], &[], &[]), "dia", true),
            serde_json::json!({"kind": "browserFound", "browser": "Dia", "asksForKey": true})
        );
        assert_eq!(
            case(login(&[], &[], &[]), "dia", true),
            serde_json::json!({"kind": "browserNotFound", "browser": "Dia"})
        );
        let not_checked = |browser: &str, needs_access: bool| serde_json::json!({"kind": "browserNotChecked", "browser": browser, "needsAccess": needs_access});
        assert_eq!(
            case(login(&[("safari", false)], &[], &[]), "safari", false),
            not_checked("Safari", true)
        );
        assert_eq!(
            case(login(&[], &[], &["Dia"]), "dia", true),
            not_checked("Dia", true)
        );
        assert_eq!(
            case(login(&[], &["Dia"], &[]), "dia", true),
            not_checked("Dia", false)
        );
    }

    #[test]
    fn links_are_checked_by_the_cookie_library() {
        for browser in [None, Some(browser("firefox"))] {
            assert_eq!(
                check_link("http://x.ch", browser, false).unwrap(),
                LinkCheck::Unusable {
                    problem: LinkProblem::Refused {
                        reason: "only https links are accepted".into()
                    }
                }
            );
        }
        assert!(matches!(
            cookie_file_for("https://user@x.ch/", browser("firefox"), &mut |_, _| {})
                .err()
                .unwrap(),
            SessionError::InvalidLink(_)
        ));
    }

    /// Text that is no web address says so; an address the cookie library refuses keeps its
    /// reason, so the window can say what to change.
    #[test]
    fn text_that_is_no_web_address_is_not_a_link() {
        for text in ["lecture seven", "lecture", " seven ", "lecture.seven notes"] {
            assert_eq!(
                check_link(text, None, false).unwrap(),
                LinkCheck::Unusable {
                    problem: LinkProblem::NotALink
                },
                "{text}"
            );
        }
        for address in [
            "mediaserver.unige.ch/play/1",
            "ftp://x",
            "https://user@x.ch/",
        ] {
            assert!(
                matches!(
                    check_link(address, None, false).unwrap(),
                    LinkCheck::Unusable {
                        problem: LinkProblem::Refused { .. }
                    }
                ),
                "{address}"
            );
        }
    }

    #[test]
    fn the_link_check_is_sent_tagged_by_kind() {
        let refused = LinkCheck::Unusable {
            problem: LinkProblem::Refused { reason: "p".into() },
        };
        assert_eq!(
            serde_json::to_value(refused).unwrap(),
            serde_json::json!({"kind": "unusable", "problem": {"kind": "refused", "reason": "p"}})
        );
        let not_a_link = LinkCheck::Unusable {
            problem: LinkProblem::NotALink,
        };
        assert_eq!(
            serde_json::to_value(not_a_link).unwrap(),
            serde_json::json!({"kind": "unusable", "problem": {"kind": "notALink"}})
        );
        let status = LoginStatus {
            host: "a.ch".into(),
            login: LoginCase::BrowserNotFound {
                browser: "Dia".into(),
            },
            browser: Some("Dia".into()),
            unreadable: Vec::new(),
            needs_access: Vec::new(),
            inside: None,
        };
        assert_eq!(
            serde_json::to_value(LinkCheck::Usable(status.clone())).unwrap(),
            serde_json::json!({"kind": "usable", "host": "a.ch", "login": {"kind": "browserNotFound", "browser": "Dia"}, "browser": "Dia", "unreadable": [], "needsAccess": []})
        );
        let signed_in = serde_json::to_value(LinkCheck::Usable(status.signed_in())).unwrap();
        assert_eq!(signed_in["inside"], "signedIn");
        assert_eq!(signed_in["login"], serde_json::json!({"kind": "signedIn"}));
    }

    #[test]
    fn a_site_nobody_is_logged_in_to_is_reported() {
        let err = cookie_file_for(
            "https://no-such-site.invalid/x",
            browser("firefox"),
            &mut |_, _| {},
        )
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
