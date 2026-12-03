//! Logging in to a lecture's site inside Lectern when the browser's login cannot be used.
//! The rule, in one place for both systems: [`replaces`] says when the browser is not read at
//! all (on Windows, a Chromium browser, decided from its engine in the cookie reader's
//! catalog, never from its name), and [`gives_way`] when a browser read that failed is
//! replaced (any failure, on both systems). Lectern opens the site in a window of its own, the user
//! logs in there, and the job reads that window's cookies for the lecture's site only, from
//! Lectern's own webview store (docs/decisions/0011 and 0012).

use lectern_cookie_reader::{Browser, Cookie, Engine, SecretValue};
use tauri::webview::Cookie as WebCookie;
use tauri::{Runtime, Url, WebviewWindow};

use crate::steps::session::{
    self, Inside, LinkCheck, LoginSource, LoginStatus, Reading, SessionError, SiteLogin, site_of,
};

/// Whether the app runs on Windows, where Chromium browsers keep their login to themselves;
/// else on macOS, where every browser is read first. The rule's functions take it, so the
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

/// The rule, first part: whether the login made inside Lectern replaces the login of the
/// browser `uses` (`None` when no browser's login can be used) without reading it.
pub fn replaces(uses: Option<Browser>) -> bool {
    replaces_on(ON_WINDOWS, uses)
}

/// [`replaces`] on Windows (`windows`) or macOS: always when no browser's login can be used;
/// on Windows also for every Chromium browser, while the Firefox family is read. On macOS
/// every browser is read first.
fn replaces_on(windows: bool, uses: Option<Browser>) -> bool {
    uses.is_none_or(|browser| windows && matches!(browser.engine(), Engine::Chromium))
}

/// The rule, second part: whether a browser read that failed with `error` gives way to the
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

/// `check` with how the login inside stands, where it replaces the browser's: signed in when
/// `store` has a login for the site, else offered. Unchanged without `store` (the app's
/// window is gone) or for a browser that is read.
pub fn with_inside(check: LinkCheck, link: &str, store: Option<&dyn CookieStore>) -> LinkCheck {
    let (LinkCheck::Usable(status), Some(store)) = (&check, store) else {
        return check;
    };
    if !replaces(status.uses) {
        return check;
    }
    let signed_in = has_login(store, link).unwrap_or_else(|e| {
        // The job reads the store again and reports the reason if the user goes ahead.
        eprintln!("The login made inside the app could not be checked: {e}");
        false
    });
    let inside = if signed_in {
        Inside::SignedIn
    } else {
        Inside::Offer
    };
    LinkCheck::Usable(LoginStatus {
        inside: Some(inside),
        ..status.clone()
    })
}

/// How the login made inside Lectern stands before any link is pasted, where it replaces the
/// browser's: the main screen then never names the browser's login.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InsideBefore {
    /// The last lecture site, when the store holds a login for it; else none, and the line
    /// says the user logs in inside Lectern.
    pub signed_in: Option<String>,
}

/// [`InsideBefore`] for the browser `uses` (chosen, or else the best guess), with `store`
/// and the last lecture `site`; none where the browser's login is read ([`replaces`]).
pub fn before_link(
    uses: Option<Browser>,
    store: &dyn CookieStore,
    site: Option<String>,
) -> Option<InsideBefore> {
    if !replaces(uses) {
        return None;
    }
    // shortcut: checks the site's root page only; a login scoped to another path shows as
    // not signed in until a link is pasted, which checks the lecture's own link.
    let signed_in = site.filter(|site| {
        has_login(store, &format!("https://{site}/")).unwrap_or_else(|e| {
            eprintln!("The login made inside the app could not be checked: {e}");
            false
        })
    });
    Some(InsideBefore { signed_in })
}

/// The login a job for `link` uses, with the browser `chosen`: the one made inside Lectern
/// where it replaces the browser's ([`replaces`]), else the browser's, itself replaced when
/// reading it fails ([`gives_way`], [`instead_of`]). Without `store` (the app's window is
/// gone), the browser's.
pub fn job_login(
    link: &str,
    chosen: Option<Browser>,
    store: Option<&dyn CookieStore>,
    reading: Reading,
) -> Result<SiteLogin, SessionError> {
    let Some(store) = store else {
        return session::cookie_file_for(link, chosen, reading);
    };
    let uses = match session::browser_used(link, chosen) {
        Ok(uses) => uses,
        Err(error) if gives_way(&error) => {
            return instead_of(
                error,
                link,
                store,
                chosen.map(|b| b.name().to_owned()),
                reading,
            );
        }
        Err(error) => return Err(error),
    };
    if replaces(uses) {
        return inside_login(store, link, uses.map(|b| b.name().to_owned()), reading);
    }
    match session::cookie_file_for(link, chosen, reading) {
        Err(error) if gives_way(&error) => instead_of(
            error,
            link,
            store,
            uses.map(|b| b.name().to_owned()),
            reading,
        ),
        read => read,
    }
}

/// The login made inside Lectern for `link`, instead of the login of the browser `uses`
/// that failed with `error`. Without one, `error` stays, as its failure says what to change
/// and offers to log in inside; only a failure without such advice (`Cookies`) becomes the
/// offer to log in inside.
fn instead_of(
    error: SessionError,
    link: &str,
    store: &dyn CookieStore,
    uses: Option<String>,
    reading: Reading,
) -> Result<SiteLogin, SessionError> {
    match (inside_login(store, link, uses, reading), error) {
        (Err(SessionError::NotLoggedInInside { browser }), SessionError::Cookies(reason)) => {
            eprintln!("The browser's login could not be read: {reason}");
            Err(SessionError::NotLoggedInInside { browser })
        }
        (Err(SessionError::NotLoggedInInside { .. }), error) => Err(error),
        (inside, _) => inside,
    }
}

/// The login `store` holds for `link`, in place of `browser`'s; without one, says so, so the
/// window offers to log in inside.
fn inside_login(
    store: &dyn CookieStore,
    link: &str,
    browser: Option<String>,
    reading: Reading,
) -> Result<SiteLogin, SessionError> {
    let host = site_of(link)?;
    let cookies = site_cookies(store, link, &host)?;
    if cookies.is_empty() {
        return Err(SessionError::NotLoggedInInside { browser });
    }
    reading(&LoginSource::Inside, &host);
    SiteLogin::from_cookies(&cookies, LoginSource::Inside)
}

/// Whether `store` holds a login for the site of `link`: a cookie sent to it, the same check
/// as for a browser's login.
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
    use crate::steps::session::Refusal;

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
    fn browser(id: &str) -> Option<Browser> {
        Some(Browser::by_id(id).unwrap())
    }

    /// A browser choice the login inside replaces on this system without reading it:
    /// Google Chrome on Windows; on macOS none chosen, for a site no browser is logged in to.
    fn replaced() -> Option<Browser> {
        if ON_WINDOWS { browser("chrome") } else { None }
    }

    /// The names of the cookies in `login`'s file for the lecture's site.
    fn written(login: &SiteLogin) -> Vec<String> {
        let text = std::fs::read_to_string(login.cookies.path()).unwrap();
        let read_back = lectern_cookie_reader::cookies_from_netscape(&text, HOST).unwrap();
        assert!(read_back.iter().all(|c| c.secure), "sent over https only");
        read_back.into_iter().map(|c| c.name).collect()
    }

    #[test]
    fn on_windows_every_chromium_browser_is_replaced_and_on_macos_every_browser_is_read() {
        for id in ["chrome", "edge", "dia", "arc", "brave"] {
            assert!(replaces_on(true, browser(id)), "{id}");
            assert!(!replaces_on(false, browser(id)), "{id}");
        }
        for windows in [true, false] {
            assert!(!replaces_on(windows, browser("firefox")));
            assert!(replaces_on(windows, None), "no browser's login can be used");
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
    fn a_job_for_a_replaced_browser_uses_the_login_made_inside_without_reading_it() {
        let mut named = Vec::new();
        let login = job_login(LINK, replaced(), Some(&logged_in()), &mut |source, host| {
            named.push((source.clone(), host.to_owned()))
        })
        .unwrap();
        assert_eq!(login.source, LoginSource::Inside);
        assert_eq!(named, [(LoginSource::Inside, HOST.to_owned())]);
        assert_eq!(written(&login), ["media_session", "shib"]);
        let err = job_login(LINK, replaced(), Some(&empty()), &mut |_, _| {})
            .err()
            .unwrap();
        assert_eq!(
            crate::job::JobFailure::from(err),
            crate::job::JobFailure::NotLoggedInInside {
                browser: replaced().map(|b| b.name().to_owned())
            }
        );
    }

    #[test]
    fn a_job_with_firefox_reads_it_first_then_falls_back_to_the_login_made_inside() {
        let mut named = Vec::new();
        let firefox = job_login(
            LINK,
            browser("firefox"),
            Some(&logged_in()),
            &mut |source, _| named.push(source.clone()),
        );
        assert_eq!(firefox.unwrap().source, LoginSource::Inside);
        assert_eq!(named.last(), Some(&LoginSource::Inside));
        let without = job_login(LINK, replaced(), None, &mut |_, _| {});
        assert!(
            !matches!(without, Ok(_) | Err(SessionError::NotLoggedInInside { .. })),
            "without the app's window, the browser is read"
        );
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
                &logged_in(),
                Some("Dia".into()),
                &mut |_, _| {},
            )
            .unwrap();
            assert_eq!(login.source, LoginSource::Inside);
        }
        let kept = instead_of(
            refused("Dia", Refusal::KeychainDenied),
            LINK,
            &empty(),
            Some("Dia".into()),
            &mut |_, _| panic!("nothing is read"),
        );
        assert_eq!(kept.err(), Some(refused("Dia", Refusal::KeychainDenied)));
        let unreadable = instead_of(
            SessionError::Cookies("not supported yet".into()),
            LINK,
            &empty(),
            Some("Dia".into()),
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
            &failing,
            None,
            &mut |_, _| {},
        );
        assert_eq!(
            gone.err(),
            Some(SessionError::Cookies("webview gone".into()))
        );
    }

    #[test]
    fn the_link_check_says_how_the_login_inside_stands_where_it_replaces_the_browsers() {
        let status = |uses: Option<Browser>| {
            LinkCheck::Usable(LoginStatus {
                host: HOST.into(),
                browser: None,
                unreadable: vec!["Google Chrome".into()],
                needs_access: Vec::new(),
                uses,
                inside: None,
            })
        };
        let inside = |check: LinkCheck| match check {
            LinkCheck::Usable(status) => status.inside,
            LinkCheck::Unusable { .. } => panic!("usable"),
        };
        let failing = FakeStore(Err("webview gone".into()));
        assert_eq!(
            inside(with_inside(status(None), LINK, Some(&empty()))),
            Some(Inside::Offer)
        );
        assert_eq!(
            inside(with_inside(status(None), LINK, Some(&failing))),
            Some(Inside::Offer)
        );
        assert_eq!(
            inside(with_inside(status(None), LINK, Some(&logged_in()))),
            Some(Inside::SignedIn)
        );
        assert_eq!(
            inside(with_inside(
                status(browser("firefox")),
                LINK,
                Some(&empty())
            )),
            None
        );
        assert_eq!(
            inside(with_inside(status(None), LINK, None)),
            None,
            "the app's window is gone"
        );
        let unusable = LinkCheck::Unusable {
            problem: crate::steps::session::LinkProblem::NotALink,
        };
        assert_eq!(
            with_inside(unusable.clone(), LINK, Some(&empty())),
            unusable
        );
    }

    #[test]
    fn a_store_that_fails_or_a_bad_link_is_an_error() {
        let failing = FakeStore(Err("webview gone".into()));
        assert_eq!(
            job_login(LINK, replaced(), Some(&failing), &mut |_, _| {})
                .err()
                .unwrap(),
            SessionError::Cookies("webview gone".into())
        );
        assert!(matches!(
            has_login(&logged_in(), "ftp://x"),
            Err(SessionError::InvalidLink(_))
        ));
        assert!(matches!(
            job_login("ftp://x", replaced(), Some(&logged_in()), &mut |_, _| {}),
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
    fn before_a_link_the_line_says_how_the_login_inside_stands_where_it_replaces_the_browser() {
        let site = || Some(HOST.to_owned());
        let neutral = Some(InsideBefore { signed_in: None });
        assert_eq!(
            before_link(replaced(), &logged_in(), site()),
            Some(InsideBefore { signed_in: site() })
        );
        assert_eq!(before_link(replaced(), &empty(), site()), neutral);
        assert_eq!(
            before_link(None, &logged_in(), None),
            neutral,
            "no site yet"
        );
        let failing = FakeStore(Err("store gone".into()));
        assert_eq!(before_link(None, &failing, site()), neutral);
        assert_eq!(before_link(browser("firefox"), &logged_in(), site()), None);
    }
}
