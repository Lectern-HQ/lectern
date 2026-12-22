//! Logging in to a lecture's site inside Lectern: the one way a job gets a login, on both
//! systems, unless the user has Lectern read a browser's login (docs/decisions/0015). Lectern
//! opens the site in a window of its own, the user logs in there, and the job reads that
//! window's cookies for the lecture's site only, from Lectern's own webview store.
//!
//! The rule, in one place: without a browser to read (`settings::browser_to_read`) only that
//! store is looked at. With one, the browser is read first, and any failure to read it
//! ([`gives_way`]), or a login of it the site refused ([`login_after_refusal`]), gives way to
//! the login made inside. [`replaces`] names the browsers that are never read.

use lectern_cookie_reader::{Browser, Cookie, Engine, SecretValue};
use tauri::webview::Cookie as WebCookie;
use tauri::{Runtime, Url, WebviewWindow};

use crate::steps::session::{
    self, LinkCheck, LoginSource, Reading, SessionError, SiteLogin, site_of,
};

/// Whether the app runs on Windows, where Chromium browsers keep their login to themselves;
/// else on macOS, where every browser can be read. The rule's functions take it, so the
/// tests check both systems on either.
const ON_WINDOWS: bool = cfg!(windows);

/// The login window's label. No capability names it, so the site it shows cannot call any
/// of the app's commands.
pub const LOGIN_WINDOW: &str = "login";

/// Lectern's own webview cookie store, shared by its windows. Tests fake it.
pub trait CookieStore: Send + Sync {
    /// The cookies the store would send to `link`, session cookies included.
    fn cookies_for(&self, link: Url) -> Result<Vec<WebCookie<'static>>, String>;
}

impl<R: Runtime> CookieStore for WebviewWindow<R> {
    fn cookies_for(&self, link: Url) -> Result<Vec<WebCookie<'static>>, String> {
        // Called off the main thread only: the webview answers there. WKWebView's own
        // `cookies_for_url` keeps only the cookies set for the link's exact host, which loses
        // a parent domain's login (`.unige.ch`), so on macOS every cookie is read and sorted.
        let cookies = if ON_WINDOWS {
            self.cookies_for_url(link)
        } else {
            self.cookies().map(|all| sent_to(all, &link))
        };
        cookies.map_err(|e| e.to_string())
    }
}

/// The cookies of `all` a browser sends to `link`: set for its host or a parent domain of
/// it, and a secure one only over https.
/// shortcut: ignores each cookie's path, as the job's cookie file is for one link anyway;
/// check the path too if a site keeps two logins on one host.
fn sent_to(all: Vec<WebCookie<'static>>, link: &Url) -> Vec<WebCookie<'static>> {
    let host = link.host_str().unwrap_or_default();
    let https = link.scheme() == "https";
    all.into_iter()
        .filter(|cookie| {
            let domain = cookie.domain().unwrap_or(host);
            let on_site = host == domain || host.ends_with(&format!(".{domain}"));
            on_site && (https || !cookie.secure().unwrap_or(false))
        })
        .collect()
}

/// Whether Lectern never reads the login of `browser` on this system, so it cannot be chosen
/// instead of logging in inside.
pub fn replaces(browser: Browser) -> bool {
    replaces_on(ON_WINDOWS, browser)
}

/// [`replaces`] on Windows (`windows`) or macOS: on Windows every Chromium browser, by its
/// engine in the cookie reader's catalog, never by its name.
fn replaces_on(windows: bool, browser: Browser) -> bool {
    windows && matches!(browser.engine(), Engine::Chromium)
}

/// Whether a browser read that failed with `error` gives way to the
/// login made inside Lectern. Any failure to read it does, on both systems: a refusal (the
/// Keychain, Full Disk Access, app-bound encryption, an open browser), no login, or a
/// browser that cannot be read. So every failure that offers to log in inside finds that
/// login on Retry. A link that cannot be used never does.
fn gives_way(error: &SessionError) -> bool {
    match error {
        SessionError::Refused { .. }
        | SessionError::NotLoggedIn { .. }
        | SessionError::Cookies(_) => true,
        SessionError::InvalidLink(_) | SessionError::NotLoggedInInside { .. } => false,
    }
}

/// `check` with the login made inside Lectern, where a job would use that one: with no
/// browser to read, or none of its profiles to try (no login for the site there, or a browser
/// that cannot be checked). Unchanged when `store` has no login, or is gone with the app's
/// window.
pub fn with_inside(check: LinkCheck, link: &str, store: Option<&dyn CookieStore>) -> LinkCheck {
    let (LinkCheck::Usable(status), Some(store)) = (&check, store) else {
        return check;
    };
    if status.browser.is_none() && is_signed_in(store, link) {
        return LinkCheck::Usable(status.clone().signed_in());
    }
    check
}

/// [`has_login`], or false when the store cannot be read: the job reads it again and reports
/// the reason if the user goes ahead.
fn is_signed_in(store: &dyn CookieStore, link: &str) -> bool {
    has_login(store, link).unwrap_or_else(|e| {
        eprintln!("The login made inside the app could not be checked: {e}");
        false
    })
}

/// How the login made inside Lectern stands before any link is pasted, where no browser is
/// read: the main screen then never names a browser's login.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InsideBefore {
    /// The last lecture site, when the store holds a login for it; else none, and the line
    /// says the user logs in inside Lectern.
    pub signed_in: Option<String>,
}

/// [`InsideBefore`] with `store`, none once the app's window is gone, and the last lecture
/// `site`.
/// shortcut: checks the site's root page only; a login scoped to another path shows as not
/// signed in until a link is pasted, which checks the lecture's own link.
pub fn before_link(store: Option<&dyn CookieStore>, site: Option<String>) -> InsideBefore {
    let signed_in =
        site.filter(|site| store.is_some_and(|s| is_signed_in(s, &format!("https://{site}/"))));
    InsideBefore { signed_in }
}

/// The login a job for `link` uses. Without a `browser` to read: the one made inside Lectern,
/// and no browser is looked at. With one: the browser's, replaced when reading it fails
/// ([`gives_way`], [`instead_of`]). `store` is none once the app's window is gone, which
/// counts as no login made inside.
pub fn job_login(
    link: &str,
    browser: Option<Browser>,
    store: Option<&dyn CookieStore>,
    reading: Reading,
) -> Result<SiteLogin, SessionError> {
    let Some(browser) = browser else {
        return inside_login(store, link, None, reading);
    };
    match session::cookie_file_for(link, browser, reading) {
        Err(error) if gives_way(&error) => instead_of(error, link, store, browser, reading),
        read => read,
    }
}

/// The login to try after the site refused the one [`job_login`] gave, which had expired in
/// the browser: the one made inside Lectern if there is one, so logging in inside after that
/// failure helps, else the browser's again, which may have saved a new one since.
pub fn login_after_refusal(
    link: &str,
    browser: Option<Browser>,
    store: Option<&dyn CookieStore>,
    reading: Reading,
) -> Result<SiteLogin, SessionError> {
    match inside_login(store, link, None, reading) {
        Err(_) => job_login(link, browser, store, reading),
        inside => inside,
    }
}

/// The login made inside Lectern for `link`, instead of the login of `browser` that failed
/// with `error`. Without one, `error` stays, as its failure says what to change and offers to
/// log in inside; only a failure without such advice (`Cookies`) becomes the offer to log in
/// inside.
fn instead_of(
    error: SessionError,
    link: &str,
    store: Option<&dyn CookieStore>,
    browser: Browser,
    reading: Reading,
) -> Result<SiteLogin, SessionError> {
    match (inside_login(store, link, Some(browser), reading), error) {
        (Err(SessionError::NotLoggedInInside { browser }), SessionError::Cookies(reason)) => {
            eprintln!("The browser's login could not be read: {reason}");
            Err(SessionError::NotLoggedInInside { browser })
        }
        (Err(SessionError::NotLoggedInInside { .. }), error) => Err(error),
        (inside, _) => inside,
    }
}

/// The login `store` holds for `link`, in place of the login of `browser`, if one was to be
/// read; without one, says so, so the window offers to log in inside.
fn inside_login(
    store: Option<&dyn CookieStore>,
    link: &str,
    browser: Option<Browser>,
    reading: Reading,
) -> Result<SiteLogin, SessionError> {
    let host = site_of(link)?;
    let cookies = match store {
        Some(store) => site_cookies(store, link, &host)?,
        None => Vec::new(),
    };
    if cookies.is_empty() {
        return Err(SessionError::NotLoggedInInside {
            browser: browser.map(|b| b.name().to_owned()),
        });
    }
    reading(&LoginSource::Inside, &host);
    SiteLogin::from_cookies(&cookies, LoginSource::Inside)
}

/// Whether `store` holds a login for the site of `link`: a cookie sent to it, the same check
/// as for a browser's login. Other sites' cookies never count; that the site still accepts
/// this one is only known once the job uses it.
pub fn has_login(store: &dyn CookieStore, link: &str) -> Result<bool, SessionError> {
    let host = site_of(link)?;
    Ok(!site_cookies(store, link, &host)?.is_empty())
}

/// The cookies `store` sends to `link` (of the site `host`), as the cookie reader's cookies.
/// shortcut: only the cookies sent to the lecture's own link, not to other pages of the
/// site; read the whole store for the host if a site scopes its login to another path.
fn site_cookies(
    store: &dyn CookieStore,
    link: &str,
    host: &str,
) -> Result<Vec<Cookie>, SessionError> {
    let url = Url::parse(link).map_err(|e| SessionError::InvalidLink(e.to_string()))?;
    let cookies = store.cookies_for(url).map_err(SessionError::Cookies)?;
    Ok(cookies.iter().map(|c| reader_cookie(c, host)).collect())
}

/// The webview's `cookie` as the cookie reader's, its value wrapped at once so it is never
/// printed. The store gives only cookies sent to the site `host`, without their leading dot:
/// one for another domain is a parent domain's, sent to its subdomains (`.unige.ch`); one
/// without a domain, or for `host` itself, is `host`'s alone.
fn reader_cookie(cookie: &WebCookie, host: &str) -> Cookie {
    let domain = match cookie.domain() {
        Some(parent) if parent != host => format!(".{parent}"),
        _ => host.to_owned(),
    };
    Cookie {
        domain,
        name: cookie.name().to_owned(),
        value: SecretValue::new(cookie.value().to_owned()),
        path: cookie.path().unwrap_or("/").to_owned(),
        secure: cookie.secure().unwrap_or(false),
        http_only: cookie.http_only().unwrap_or(false),
        expires: cookie.expires_datetime().map(|t| t.unix_timestamp()),
    }
}

/// Follows the login window's pages to tell when the user is back on the lecture's site
/// after logging in elsewhere (the university's login page).
pub struct ReturnWatch {
    /// The lecture's site.
    host: String,
    /// Whether a page of another site was shown.
    left: bool,
}

impl ReturnWatch {
    /// Watches for a return to `host`.
    pub fn new(host: String) -> Self {
        Self { host, left: false }
    }

    /// Notes a page that finished loading at `url`; true when it is the lecture's site
    /// again after another site's page. A page that stays on the site is not a login: sites
    /// set cookies before they send the user to log in.
    pub fn page_finished(&mut self, url: &Url) -> bool {
        let Some(page_host) = url.host_str() else {
            return false;
        };
        let on_site = page_host == self.host;
        self.left |= !on_site;
        on_site && self.left
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::steps::session::{Inside, LoginCase, LoginStatus, Refusal};
    use crate::testing::browsers_touched;

    /// A store with a host-only cookie and one for `.no-such-site.invalid`, or none, or one
    /// that fails.
    struct FakeStore(Result<Vec<WebCookie<'static>>, String>);

    impl CookieStore for FakeStore {
        fn cookies_for(&self, link: Url) -> Result<Vec<WebCookie<'static>>, String> {
            assert!(
                ["/play/1", "/"].contains(&link.path()),
                "the lecture's own link, or the site's root before any link"
            );
            self.0.clone()
        }
    }

    /// A lecture link on a site no browser is logged in to, so no test reads a real login.
    const LINK: &str = "https://media.no-such-site.invalid/play/1";
    /// The site of [`LINK`].
    const HOST: &str = "media.no-such-site.invalid";

    /// A cookie parsed from `text`.
    fn cookie(text: &str) -> WebCookie<'static> {
        WebCookie::parse(text.to_owned()).unwrap()
    }

    /// A store logged in to the site, with a host-only cookie and a domain cookie.
    fn logged_in() -> FakeStore {
        let domain = cookie(
            "shib=fake-value; Domain=.no-such-site.invalid; Path=/; Secure; HttpOnly; \
             Expires=Wed, 21 Oct 2099 07:28:00 GMT",
        );
        FakeStore(Ok(vec![WebCookie::new("media_session", "fake"), domain]))
    }

    /// An empty store.
    fn empty() -> FakeStore {
        FakeStore(Ok(Vec::new()))
    }

    /// The refusal of `browser` for `refusal`.
    fn refused(browser: &str, refusal: Refusal) -> SessionError {
        SessionError::Refused {
            browser: browser.into(),
            refusal,
        }
    }

    /// The browser with the catalog id `id`.
    fn browser(id: &str) -> Browser {
        Browser::by_id(id).unwrap()
    }

    /// The names of the cookies in `login`'s file for the lecture's site.
    fn written(login: &SiteLogin) -> Vec<String> {
        let text = std::fs::read_to_string(login.cookies.path()).unwrap();
        let read_back = lectern_cookie_reader::cookies_from_netscape(&text, HOST).unwrap();
        assert!(read_back.iter().all(|c| c.secure), "sent over https only");
        read_back.into_iter().map(|c| c.name).collect()
    }

    #[test]
    fn on_windows_no_chromium_browser_is_ever_read_and_on_macos_every_browser_can_be() {
        for id in ["chrome", "edge", "dia", "arc", "brave"] {
            assert!(replaces_on(true, browser(id)), "{id}");
            assert!(!replaces_on(false, browser(id)), "{id}");
        }
        for windows in [true, false] {
            assert!(!replaces_on(windows, browser("firefox")));
        }
        assert_eq!(replaces(browser("chrome")), ON_WINDOWS);
    }

    #[test]
    fn every_failure_to_read_the_browser_gives_way_to_the_login_made_inside() {
        let not_logged_in = SessionError::NotLoggedIn {
            host: HOST.into(),
            browser: Some("Safari".into()),
            unreadable: Vec::new(),
            needs_access: Vec::new(),
        };
        let unsupported = SessionError::Cookies("not supported yet".into());
        let refusals = [
            Refusal::KeychainDenied,
            Refusal::NeedsAccess,
            Refusal::AppBound,
            Refusal::BrowserOpen,
        ];
        let failures = refusals.map(|refusal| refused("Dia", refusal));
        for error in failures.iter().chain([&not_logged_in, &unsupported]) {
            assert!(gives_way(error), "{error}");
        }
        let never = [
            SessionError::InvalidLink("only https links are accepted".into()),
            SessionError::NotLoggedInInside { browser: None },
        ];
        for error in never {
            assert!(!gives_way(&error), "{error}");
        }
    }

    #[test]
    fn a_job_with_no_browser_to_read_uses_only_the_login_made_inside() {
        let before = browsers_touched();
        let mut named = Vec::new();
        let login = job_login(LINK, None, Some(&logged_in()), &mut |source, host| {
            named.push((source.clone(), host.to_owned()))
        })
        .unwrap();
        assert_eq!(login.source, LoginSource::Inside);
        assert_eq!(named, [(LoginSource::Inside, HOST.to_owned())]);
        assert_eq!(written(&login), ["media_session", "shib"]);
        let empty = empty();
        let none: [Option<&dyn CookieStore>; 2] = [Some(&empty), None];
        for store in none {
            let missing = job_login(LINK, None, store, &mut |_, _| panic!("nothing is read"));
            assert_eq!(
                missing.err().map(crate::job::JobFailure::from),
                Some(crate::job::JobFailure::NotLoggedInInside { browser: None }),
                "with an empty store, and once the app's window is gone"
            );
            let refused = login_after_refusal(LINK, None, store, &mut |_, _| {});
            assert!(refused.is_err());
        }
        assert_eq!(browsers_touched(), before, "no browser was looked at");
    }

    #[test]
    fn a_job_with_a_browser_reads_it_first_then_falls_back_to_the_login_made_inside() {
        let before = browsers_touched();
        let firefox = Some(browser("firefox"));
        let login = job_login(LINK, firefox, Some(&logged_in()), &mut |_, _| {});
        assert_eq!(login.unwrap().source, LoginSource::Inside);
        assert!(browsers_touched() > before, "the browser was looked at");
        let without = job_login(LINK, firefox, None, &mut |_, _| {});
        assert!(without.is_err());
    }

    #[test]
    fn after_the_site_refused_the_browsers_login_the_one_made_inside_is_tried_first() {
        let before = browsers_touched();
        let firefox = Some(browser("firefox"));
        let login = login_after_refusal(LINK, firefox, Some(&logged_in()), &mut |_, _| {});
        assert_eq!(login.unwrap().source, LoginSource::Inside);
        assert_eq!(browsers_touched(), before, "the browser is not read again");
        let again = login_after_refusal(LINK, firefox, Some(&empty()), &mut |_, _| {});
        assert!(again.is_err());
        assert!(browsers_touched() > before, "else the browser is");
    }

    #[test]
    fn a_browser_that_failed_is_replaced_by_the_login_made_inside_or_keeps_its_advice() {
        for refusal in [
            Refusal::AppBound,
            Refusal::BrowserOpen,
            Refusal::KeychainDenied,
        ] {
            let login = instead_of(
                refused("Dia", refusal),
                LINK,
                Some(&logged_in()),
                browser("dia"),
                &mut |_, _| {},
            )
            .unwrap();
            assert_eq!(login.source, LoginSource::Inside);
        }
        let kept = instead_of(
            refused("Dia", Refusal::KeychainDenied),
            LINK,
            Some(&empty()),
            browser("dia"),
            &mut |_, _| panic!("nothing is read"),
        );
        assert_eq!(kept.err(), Some(refused("Dia", Refusal::KeychainDenied)));
        let unreadable = instead_of(
            SessionError::Cookies("not supported yet".into()),
            LINK,
            Some(&empty()),
            browser("dia"),
            &mut |_, _| {},
        );
        assert_eq!(
            unreadable.err(),
            Some(SessionError::NotLoggedInInside {
                browser: Some("Dia".into())
            }),
            "a failure without advice of its own offers the login inside"
        );
        let failing = FakeStore(Err("webview gone".into()));
        let gone = instead_of(
            refused("Dia", Refusal::AppBound),
            LINK,
            Some(&failing),
            browser("dia"),
            &mut |_, _| {},
        );
        assert_eq!(
            gone.err(),
            Some(SessionError::Cookies("webview gone".into()))
        );
    }

    /// A usable link's check whose login case is `login`, with a profile of `browser` to try.
    fn usable(login: LoginCase, browser: Option<&str>) -> LinkCheck {
        LinkCheck::Usable(LoginStatus {
            host: HOST.into(),
            login,
            browser: browser.map(str::to_owned),
            unreadable: Vec::new(),
            needs_access: Vec::new(),
            inside: None,
        })
    }

    /// The login case the link check ends with, from `login` and `store`, with no browser
    /// profile to try.
    fn case(login: LoginCase, store: Option<&dyn CookieStore>) -> LoginCase {
        case_of(usable(login, None), store)
    }

    /// The login case `check` ends with, from `store`.
    fn case_of(check: LinkCheck, store: Option<&dyn CookieStore>) -> LoginCase {
        match with_inside(check, LINK, store) {
            LinkCheck::Usable(status) => {
                let signed_in = status.login == LoginCase::SignedIn;
                assert_eq!(status.inside == Some(Inside::SignedIn), signed_in);
                status.login
            }
            LinkCheck::Unusable { .. } => panic!("usable"),
        }
    }

    #[test]
    fn the_link_check_says_signed_in_only_where_a_job_uses_the_login_made_inside() {
        let failing = FakeStore(Err("webview gone".into()));
        let will = LoginCase::WillLogIn;
        assert_eq!(case(will.clone(), Some(&empty())), will);
        assert_eq!(case(will.clone(), Some(&failing)), will);
        assert_eq!(case(will.clone(), None), will, "the app's window is gone");
        assert_eq!(case(will, Some(&logged_in())), LoginCase::SignedIn);
        let dia = || "Dia".to_owned();
        let not_found = LoginCase::BrowserNotFound { browser: dia() };
        assert_eq!(case(not_found.clone(), Some(&empty())), not_found);
        assert_eq!(case(not_found, Some(&logged_in())), LoginCase::SignedIn);
        let not_checked = LoginCase::BrowserNotChecked {
            browser: dia(),
            needs_access: true,
        };
        assert_eq!(case(not_checked.clone(), Some(&empty())), not_checked);
        assert_eq!(
            case(not_checked.clone(), Some(&logged_in())),
            LoginCase::SignedIn,
            "no profile to try, so the job uses the login made inside"
        );
        let found = LoginCase::BrowserFound {
            browser: dia(),
            asks_for_key: true,
        };
        for read_first in [found, not_checked] {
            let check = usable(read_first.clone(), Some("Dia"));
            assert_eq!(case_of(check, Some(&logged_in())), read_first);
        }
        let unusable = LinkCheck::Unusable {
            problem: crate::steps::session::LinkProblem::NotALink,
        };
        assert_eq!(
            with_inside(unusable.clone(), LINK, Some(&logged_in())),
            unusable
        );
    }

    #[test]
    fn the_link_check_and_the_job_agree_on_which_login_is_used() {
        for browser in [None, Some(browser("firefox"))] {
            for store in [logged_in(), empty()] {
                let check = session::check_link(LINK, browser, false).unwrap();
                let LinkCheck::Usable(status) = with_inside(check, LINK, Some(&store)) else {
                    panic!("usable");
                };
                let job = job_login(LINK, browser, Some(&store), &mut |_, _| {});
                let inside = job.is_ok_and(|login| login.source == LoginSource::Inside);
                assert_eq!(status.login == LoginCase::SignedIn, inside, "{browser:?}");
            }
        }
    }

    /// A store that holds `all` and gives what a browser would send, as the real one does.
    struct WholeStore(Vec<WebCookie<'static>>);

    impl CookieStore for WholeStore {
        fn cookies_for(&self, link: Url) -> Result<Vec<WebCookie<'static>>, String> {
            Ok(sent_to(self.0.clone(), &link))
        }
    }

    #[test]
    fn other_sites_cookies_never_count_as_signed_in() {
        let others = WholeStore(vec![
            cookie("idp=1; Domain=login.eduid.ch"),
            cookie("sibling=1; Domain=other.no-such-site.invalid"),
            cookie("lookalike=1; Domain=such-site.invalid"),
        ]);
        assert_eq!(
            case(LoginCase::WillLogIn, Some(&others)),
            LoginCase::WillLogIn
        );
        let missing = job_login(LINK, None, Some(&others), &mut |_, _| {});
        assert_eq!(
            missing.err(),
            Some(SessionError::NotLoggedInInside { browser: None })
        );
    }

    #[test]
    fn a_store_that_fails_or_a_bad_link_is_an_error() {
        let failing = FakeStore(Err("webview gone".into()));
        assert_eq!(
            job_login(LINK, None, Some(&failing), &mut |_, _| {})
                .err()
                .unwrap(),
            SessionError::Cookies("webview gone".into())
        );
        assert!(matches!(
            has_login(&logged_in(), "ftp://x"),
            Err(SessionError::InvalidLink(_))
        ));
        assert!(matches!(
            job_login("ftp://x", None, Some(&logged_in()), &mut |_, _| {}),
            Err(SessionError::InvalidLink(_))
        ));
        assert_eq!(has_login(&logged_in(), LINK), Ok(true));
        assert_eq!(has_login(&empty(), LINK), Ok(false));
    }

    #[test]
    fn only_the_cookies_sent_to_the_link_are_kept_from_the_whole_store() {
        let all = vec![
            cookie("own=1; Domain=media.no-such-site.invalid"),
            cookie("parent=1; Domain=.no-such-site.invalid; Secure"),
            WebCookie::new("no_domain", "1"),
            cookie("sibling=1; Domain=other.no-such-site.invalid"),
            cookie("suffix=1; Domain=dia.no-such-site.invalid.evil"),
            cookie("lookalike=1; Domain=such-site.invalid"),
        ];
        let names = |link: &str| -> Vec<String> {
            sent_to(all.clone(), &Url::parse(link).unwrap())
                .iter()
                .map(|c| c.name().to_owned())
                .collect()
        };
        assert_eq!(names(LINK), ["own", "parent", "no_domain"]);
        assert_eq!(
            names("http://media.no-such-site.invalid/"),
            ["own", "no_domain"],
            "a secure cookie only over https"
        );
    }

    #[test]
    fn a_host_only_cookie_gets_the_sites_domain() {
        let host_only = reader_cookie(&WebCookie::new("n", "v"), "a.ch");
        assert_eq!(host_only.domain, "a.ch");
        assert_eq!(
            reader_cookie(&cookie("n=v; Domain=a.ch"), "a.ch").domain,
            "a.ch"
        );
        assert_eq!(
            reader_cookie(&cookie("n=v; Domain=.ch"), "a.ch").domain,
            ".ch"
        );
        assert_eq!(host_only.path, "/");
        assert_eq!(host_only.expires, None);
        assert!(
            !format!("{host_only:?}").contains("\"v\""),
            "the value is hidden"
        );
    }

    #[test]
    fn the_login_is_seen_only_on_a_return_to_the_site() {
        let url = |s: &str| Url::parse(s).unwrap();
        let mut watch = ReturnWatch::new(HOST.into());
        assert!(
            !watch.page_finished(&url(LINK)),
            "the first page sets cookies too"
        );
        assert!(!watch.page_finished(&url("about:blank")));
        assert!(!watch.page_finished(&url("https://login.eduid.ch/x")));
        assert!(watch.page_finished(&url(LINK)));
    }

    #[test]
    fn before_a_link_the_line_says_how_the_login_inside_stands() {
        let site = || Some(HOST.to_owned());
        let signed_in = |store: Option<&dyn CookieStore>, site| before_link(store, site).signed_in;
        let failing = FakeStore(Err("store gone".into()));
        assert_eq!(signed_in(Some(&logged_in()), site()), site());
        assert_eq!(signed_in(Some(&empty()), site()), None);
        assert_eq!(signed_in(Some(&logged_in()), None), None, "no site yet");
        assert_eq!(signed_in(Some(&failing), site()), None);
        assert_eq!(signed_in(None, site()), None, "the app's window is gone");
    }
}
