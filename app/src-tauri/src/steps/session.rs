//! The browser session for a lecture: finds the profile logged in to the lecture's site,
//! only in the browser the user chose, and writes its cookies to a temporary file that is
//! deleted when dropped. Link checking and the login scan come from `lectern-cookie-reader`,
//! so those rules live there once.

use lectern_cookie_reader::{
    Browser, Cookie, CookieFile, Engine, Error, Profile, Scan, Skipped, default_browser,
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
    /// The dropped `cookies.txt` cannot be used; why, never its content.
    CookiesFile(String),
    /// The dropped `cookies.txt` has no cookie for the lecture's site.
    NotInCookiesFile {
        /// The lecture's site.
        host: String,
    },
    /// Lectern logs in inside instead of reading the browser, and the user has not logged in
    /// to the site inside Lectern yet (`in_app_login`).
    NotLoggedInInside {
        /// The browser it replaces, for example `Google Chrome`; none when no browser's login
        /// could be used.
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
                write!(f, "your browser login could not be read: {reason}")
            }
            SessionError::CookiesFile(reason) => {
                write!(f, "the cookies.txt cannot be used: {reason}")
            }
            SessionError::NotInCookiesFile { host } => {
                write!(f, "the cookies.txt has no login for {host}")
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
    /// The link can be used; which browser is logged in to its site.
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
    /// The browser whose login a job would read: the chosen one, else the one logged in.
    /// `None` when no browser's login can be used. Not sent: `in_app_login` decides from it.
    #[serde(skip)]
    pub uses: Option<Browser>,
    /// Where the login made inside Lectern replaces the browser's (`in_app_login`), how it
    /// stands; sent only there.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub inside: Option<Inside>,
}

/// How the login made inside Lectern stands for a link's site, where it replaces the
/// browser's.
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
    /// A `cookies.txt` the user dropped on the window.
    CookiesFile,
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
    /// yt-dlp. Every cookie is written secure-only, whatever the browser or the dropped file
    /// says: every lecture link is https, so a site that redirects to http never gets the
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
    /// The browser to log in with when no profile has a login.
    log_in_with: Option<String>,
    /// Browsers that could not be checked, by name.
    unreadable: Vec<String>,
    /// Browsers that can be checked only with Full Disk Access, by name.
    needs_access: Vec<String>,
}

impl Login {
    /// The browser whose login a job would read: `chosen`, else the first candidate's.
    fn uses(&self, chosen: Option<Browser>) -> Option<Browser> {
        chosen.or_else(|| self.candidates.first().map(|c| c.profile.browser))
    }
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

/// Whether `browser` is the one the user chose, or any browser when none is chosen.
fn is_chosen(browser: Browser, chosen: Option<Browser>) -> bool {
    chosen.is_none_or(|c| c == browser)
}

/// The profiles to read, in order: only those of the browser the user chose, never another
/// browser's, with its logins the scan saw, most recently used first, then its own profile
/// if the scan cannot read it (Safari). With no browser chosen, every login the scan saw.
fn candidates(scan: &Scan, chosen: Option<Browser>) -> Vec<Candidate> {
    let mut list: Vec<Candidate> = scan
        .logins
        .iter()
        .filter(|l| is_chosen(l.profile.browser, chosen))
        .map(|l| Candidate {
            profile: l.profile.clone(),
            seen: true,
        })
        .collect();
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

/// The site of `link`, checked by the cookie library: the one place a link is turned into
/// its site, for a browser's login and a dropped `cookies.txt` alike.
pub fn site_of(link: &str) -> Result<String, SessionError> {
    host_of_link(link).map_err(|e| match e {
        Error::InvalidLink(reason) => SessionError::InvalidLink(reason),
        other => SessionError::Cookies(other.to_string()),
    })
}

/// Checks the link, then finds the profiles that may be logged in to its site, those of
/// `chosen` first. The one place that does this, for both the login line and the job.
fn find_login(link: &str, chosen: Option<Browser>) -> Result<Login, SessionError> {
    let host = site_of(link)?;
    // shortcut: on Windows the reader's scan fails as a whole ("not supported yet: Arc on
    // Windows") instead of skipping Arc; upgrade with #172 once the reader skips it.
    let scan = find_logins(&host).map_err(|e| SessionError::Cookies(e.to_string()))?;
    let log_in_with = chosen
        .or_else(|| suggest(&scan, default_browser().as_ref()).map(|s| s.profile.browser))
        .map(|b| b.name().to_owned());
    let (needs_access, unreadable) = not_checked(&scan, chosen);
    Ok(Login {
        candidates: candidates(&scan, chosen),
        host,
        log_in_with,
        unreadable,
        needs_access,
    })
}

/// The browsers the scan could not check, by name, only the chosen one if any: first those
/// Full Disk Access would let Lectern check, then the others. Safari is left out: the scan
/// never reads it, even with Full Disk Access, so naming it would only give advice that
/// cannot help.
fn not_checked(scan: &Scan, chosen: Option<Browser>) -> (Vec<String>, Vec<String>) {
    let (needs_access, unreadable): (Vec<_>, Vec<_>) = scan
        .skipped
        .iter()
        .filter(|s| is_chosen(s.browser, chosen))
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
            uses: login.uses(chosen),
            host: login.host,
            unreadable: login.unreadable,
            needs_access: login.needs_access,
            inside: None,
        })),
        Err(SessionError::InvalidLink(reason)) => Ok(LinkCheck::Unusable {
            problem: LinkProblem::of(link, reason),
        }),
        Err(other) => Err(other),
    }
}

/// The browser whose login a job for `link` would read: the chosen one, else the one
/// logged in, or `None` when no browser's login can be used. Decrypts nothing.
pub fn browser_used(link: &str, chosen: Option<Browser>) -> Result<Option<Browser>, SessionError> {
    if chosen.is_some() {
        site_of(link)?;
        return Ok(chosen);
    }
    Ok(find_login(link, None)?.uses(None))
}

/// The ids of the browsers with a login for `host` (a host name, not a link), each once,
/// most recently used first. Decrypts nothing and shows no permission dialog.
pub fn browsers_logged_in(host: &str) -> Result<Vec<String>, SessionError> {
    let scan = find_logins(host).map_err(|e| SessionError::Cookies(e.to_string()))?;
    Ok(logged_in_ids(&scan))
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
/// site (any browser's when none is chosen). Each browser is named to `reading` before its
/// login is read.
pub fn cookie_file_for(
    link: &str,
    chosen: Option<Browser>,
    reading: Reading,
) -> Result<SiteLogin, SessionError> {
    let login = find_login(link, chosen)?;
    let found = first_login(&login.candidates, |p| {
        reading(&LoginSource::Browser(browser_name(p)), &login.host);
        read_cookies(p, &login.host)
    })?;
    let Some((profile, cookies)) = found else {
        return Err(SessionError::NotLoggedIn {
            browser: login.log_in_with,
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
        let login = SiteLogin::from_cookies(&cookies, LoginSource::CookiesFile).unwrap();
        let written = std::fs::read_to_string(login.cookies.path()).unwrap();
        let read_back =
            lectern_cookie_reader::cookies_from_netscape(&written, "video.uni.example").unwrap();
        assert_eq!(read_back.len(), 2);
        assert!(read_back.iter().all(|c| c.secure), "{written}");
        assert!(!cookies[0].secure, "the cookies read are left as they are");
        assert_eq!(login.source, LoginSource::CookiesFile);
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
    fn only_the_chosen_browsers_logins_are_read() {
        let scan = logins_in(&["arc", "dia", "arc"]);
        assert_eq!(ids(&candidates(&scan, None)), ["arc", "dia", "arc"]);
        assert_eq!(
            ids(&candidates(&scan, Browser::by_id("arc"))),
            ["arc", "arc"]
        );
        assert_eq!(ids(&candidates(&scan, Browser::by_id("dia"))), ["dia"]);
        assert!(candidates(&scan, Browser::by_id("brave")).is_empty());
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn a_chosen_safari_is_read_even_when_another_browser_has_a_login() {
        let safari = Browser::by_id("safari");
        assert_eq!(ids(&candidates(&logins_in(&["dia"]), safari)), ["safari?"]);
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
    fn safaris_refusal_is_reported_and_no_cookie_means_no_login() {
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
    fn browsers_not_checked_are_the_chosen_one_split_by_whether_full_disk_access_helps() {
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
            not_checked(&scan, None),
            (vec!["Google Chrome".into()], vec!["Brave".into()])
        );
        let chosen = |id| not_checked(&scan, Browser::by_id(id));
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

    // lectern-cookie-reader v0.5.1 fails the whole scan on Windows (see `find_login`).
    #[cfg(not(windows))]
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
                problem: LinkProblem::Refused {
                    reason: "only https links are accepted".into()
                }
            }
        );
        assert!(matches!(
            cookie_file_for("https://user@x.ch/", None, &mut |_, _| {})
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
                check_link(text, None).unwrap(),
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
                    check_link(address, None).unwrap(),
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
            browser: Some("Dia".into()),
            unreadable: Vec::new(),
            needs_access: Vec::new(),
            uses: Browser::by_id("dia"),
            inside: None,
        };
        assert_eq!(
            serde_json::to_value(LinkCheck::Usable(status.clone())).unwrap(),
            serde_json::json!({"kind": "usable", "host": "a.ch", "browser": "Dia", "unreadable": [], "needsAccess": []})
        );
        let signed_in = LinkCheck::Usable(LoginStatus {
            inside: Some(Inside::SignedIn),
            ..status
        });
        assert_eq!(
            serde_json::to_value(signed_in).unwrap()["inside"],
            "signedIn"
        );
    }

    #[test]
    fn a_site_nobody_is_logged_in_to_is_reported() {
        let err = cookie_file_for("https://no-such-site.invalid/x", None, &mut |_, _| {})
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
