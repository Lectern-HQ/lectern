//! Logging in to a lecture's site inside Lectern, on Windows, instead of reading a Chromium
//! browser's login: those keep it to themselves (app-bound encryption) or lock it while open.
//! The rule is [`replaces`], decided from the browser's engine in the cookie reader's catalog,
//! never from a browser's name. Lectern opens the site in a window of its own, the user logs
//! in there, and the job reads that window's cookies for the lecture's site only, from
//! Lectern's own webview store. Nothing of the user's browser is read
//! (docs/decisions/0011-log-in-inside-when-the-browser-keeps-its-login.md).

use lectern_cookie_reader::{Browser, Cookie, Engine, SecretValue};
use tauri::webview::Cookie as WebCookie;
use tauri::{Runtime, Url, WebviewWindow};

use crate::steps::session::{
    self, Inside, LinkCheck, LoginSource, LoginStatus, Reading, Refusal, SessionError, SiteLogin,
    site_of,
};

/// Whether the login inside Lectern is offered: on Windows, where Chromium browsers keep
/// their login to themselves.
pub const OFFERED: bool = cfg!(windows);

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
        // Called off the main thread only: on Windows it waits for the webview there.
        self.cookies_for_url(link).map_err(|e| e.to_string())
    }
}

/// The rule, in one place: whether the login made inside Lectern replaces the login of the
/// browser `uses` (`None` when no browser's login can be used), where a store is offered.
/// Every Chromium browser is replaced; the Firefox family is read as everywhere.
pub fn replaces(uses: Option<Browser>) -> bool {
    uses.is_none_or(|browser| matches!(browser.engine(), Engine::Chromium))
}

/// `check` with how the login inside stands, where it replaces the browser's: signed in when
/// `store` has a login for the site, else offered. Unchanged without `store` (where not
/// offered) or for a browser that is read.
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
/// that browser refuses ([`instead_of`]). Without `store` (where not offered), the browser's.
pub fn job_login(
    link: &str,
    chosen: Option<Browser>,
    store: Option<&dyn CookieStore>,
    reading: Reading,
) -> Result<SiteLogin, SessionError> {
    let Some(store) = store else {
        return session::cookie_file_for(link, chosen, reading);
    };
    let uses = session::browser_used(link, chosen)?;
    if replaces(uses) {
        return inside_login(store, link, uses.map(|b| b.name().to_owned()), reading);
    }
    match session::cookie_file_for(link, chosen, reading) {
        Err(error) => instead_of(error, link, store, reading),
        read => read,
    }
}

/// The login made inside Lectern for `link`, instead of a browser's that failed with
/// `error`: only when the browser keeps its login to itself or is open and locks it. Any
/// other error is returned as it is.
fn instead_of(
    error: SessionError,
    link: &str,
    store: &dyn CookieStore,
    reading: Reading,
) -> Result<SiteLogin, SessionError> {
    match error {
        SessionError::Refused {
            browser,
            refusal: Refusal::AppBound | Refusal::BrowserOpen,
        } => inside_login(store, link, Some(browser), reading),
        other => Err(other),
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

/// Whether `store` holds a login for the site of `link`: an unexpired cookie for it, the
/// same check as for a browser's login and a dropped `cookies.txt`.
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

    /// A store with one cookie for `.unige.ch`, or none, or one that fails.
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

    /// A lecture link.
    const LINK: &str = "https://mediaserver.unige.ch/play/1";

    /// A store logged in to the site, with a host-only cookie and a domain cookie.
    fn logged_in() -> FakeStore {
        let domain = WebCookie::parse(
            "shib=fake-value; Domain=.unige.ch; Path=/; Secure; HttpOnly; \
             Expires=Wed, 21 Oct 2099 07:28:00 GMT",
        )
        .unwrap()
        .into_owned();
        FakeStore(Ok(vec![
            WebCookie::new("mediaserver_session", "fake"),
            domain,
        ]))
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

    /// The names of the cookies in `login`'s file for the lecture's site.
    fn written(login: &SiteLogin) -> Vec<String> {
        let text = std::fs::read_to_string(login.cookies.path()).unwrap();
        let read_back =
            lectern_cookie_reader::cookies_from_netscape(&text, "mediaserver.unige.ch").unwrap();
        assert!(read_back.iter().all(|c| c.secure), "sent over https only");
        read_back.into_iter().map(|c| c.name).collect()
    }

    #[test]
    fn every_chromium_browser_is_replaced_and_the_firefox_family_is_read() {
        for id in ["chrome", "edge", "dia", "arc", "brave"] {
            assert!(replaces(browser(id)), "{id}");
        }
        assert!(!replaces(browser("firefox")));
        assert!(replaces(None), "no browser's login can be used");
    }

    #[test]
    fn a_job_with_a_chromium_browser_uses_the_login_made_inside_without_reading_it() {
        for id in ["chrome", "edge", "dia"] {
            let mut named = Vec::new();
            let login = job_login(
                LINK,
                browser(id),
                Some(&logged_in()),
                &mut |source, host| named.push((source.clone(), host.to_owned())),
            )
            .unwrap();
            assert_eq!(login.source, LoginSource::Inside);
            assert_eq!(
                named,
                [(LoginSource::Inside, "mediaserver.unige.ch".to_owned())]
            );
            assert_eq!(written(&login), ["mediaserver_session", "shib"]);
        }
        let empty = FakeStore(Ok(Vec::new()));
        let err = job_login(LINK, browser("chrome"), Some(&empty), &mut |_, _| {})
            .err()
            .unwrap();
        assert_eq!(
            crate::job::JobFailure::from(err),
            crate::job::JobFailure::NotLoggedInInside {
                browser: Some("Google Chrome".into())
            }
        );
    }

    #[test]
    fn a_job_with_firefox_or_without_the_offer_reads_the_browser() {
        let site = "https://no-such-site.invalid/play/1";
        let firefox = job_login(site, browser("firefox"), Some(&logged_in()), &mut |_, _| {});
        assert!(
            !matches!(firefox, Ok(_) | Err(SessionError::NotLoggedInInside { .. })),
            "Firefox is read, never replaced"
        );
        let chrome = job_login(site, browser("chrome"), None, &mut |_, _| {});
        assert!(
            !matches!(chrome, Ok(_) | Err(SessionError::NotLoggedInInside { .. })),
            "where not offered, the browser is read"
        );
    }

    #[test]
    fn a_browser_that_refuses_or_is_open_is_replaced_by_the_login_made_inside() {
        for refusal in [Refusal::AppBound, Refusal::BrowserOpen] {
            let login =
                instead_of(refused("Dia", refusal), LINK, &logged_in(), &mut |_, _| {}).unwrap();
            assert_eq!(login.source, LoginSource::Inside);
        }
        let err = instead_of(
            refused("Dia", Refusal::AppBound),
            LINK,
            &FakeStore(Ok(Vec::new())),
            &mut |_, _| panic!("nothing is read"),
        )
        .err()
        .unwrap();
        assert_eq!(
            err,
            SessionError::NotLoggedInInside {
                browser: Some("Dia".into())
            }
        );
        let keychain = refused("Dia", Refusal::KeychainDenied);
        let expected = keychain.to_string();
        let kept = instead_of(keychain, LINK, &logged_in(), &mut |_, _| {});
        assert_eq!(kept.err().unwrap().to_string(), expected);
    }

    #[test]
    fn the_link_check_says_how_the_login_inside_stands_where_it_replaces_the_browsers() {
        let status = |uses: Option<Browser>| {
            LinkCheck::Usable(LoginStatus {
                host: "mediaserver.unige.ch".into(),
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
        let empty = FakeStore(Ok(Vec::new()));
        let failing = FakeStore(Err("webview gone".into()));
        assert_eq!(
            inside(with_inside(status(None), LINK, Some(&empty))),
            Some(Inside::Offer)
        );
        assert_eq!(
            inside(with_inside(status(None), LINK, Some(&failing))),
            Some(Inside::Offer)
        );
        assert_eq!(
            inside(with_inside(
                status(browser("chrome")),
                LINK,
                Some(&logged_in())
            )),
            Some(Inside::SignedIn)
        );
        assert_eq!(
            inside(with_inside(status(browser("firefox")), LINK, Some(&empty))),
            None
        );
        assert_eq!(inside(with_inside(status(None), LINK, None)), None, "macOS");
        let unusable = LinkCheck::Unusable {
            problem: crate::steps::session::LinkProblem::NotALink,
        };
        assert_eq!(with_inside(unusable.clone(), LINK, Some(&empty)), unusable);
    }

    #[test]
    fn a_store_that_fails_or_a_bad_link_is_an_error() {
        let failing = FakeStore(Err("webview gone".into()));
        assert_eq!(
            job_login(LINK, browser("dia"), Some(&failing), &mut |_, _| {})
                .err()
                .unwrap(),
            SessionError::Cookies("webview gone".into())
        );
        assert!(matches!(
            has_login(&logged_in(), "ftp://x"),
            Err(SessionError::InvalidLink(_))
        ));
        assert!(matches!(
            job_login(
                "ftp://x",
                browser("dia"),
                Some(&logged_in()),
                &mut |_, _| {}
            ),
            Err(SessionError::InvalidLink(_))
        ));
        assert_eq!(has_login(&logged_in(), LINK), Ok(true));
        assert_eq!(has_login(&FakeStore(Ok(Vec::new())), LINK), Ok(false));
    }

    #[test]
    fn a_host_only_cookie_gets_the_sites_domain() {
        let cookie = reader_cookie(&WebCookie::new("n", "v"), "a.ch");
        assert_eq!(cookie.domain, "a.ch");
        let own = WebCookie::parse("n=v; Domain=a.ch").unwrap();
        assert_eq!(reader_cookie(&own, "a.ch").domain, "a.ch");
        let parent = WebCookie::parse("n=v; Domain=.ch").unwrap();
        assert_eq!(reader_cookie(&parent, "a.ch").domain, ".ch");
        assert_eq!(cookie.path, "/");
        assert_eq!(cookie.expires, None);
        assert!(
            !format!("{cookie:?}").contains("\"v\""),
            "the value is hidden"
        );
    }

    #[test]
    fn the_login_is_seen_only_on_a_return_to_the_site() {
        let url = |s: &str| Url::parse(s).unwrap();
        let mut watch = ReturnWatch::new("mediaserver.unige.ch".into());
        assert!(
            !watch.page_finished(&url(LINK)),
            "the first page sets cookies too"
        );
        assert!(!watch.page_finished(&url("about:blank")));
        assert!(!watch.page_finished(&url("https://login.eduid.ch/x")));
        assert!(watch.page_finished(&url(LINK)));
    }

    #[test]
    fn before_a_link_the_line_says_how_the_login_inside_stands_for_a_chromium_browser() {
        let site = || Some("mediaserver.unige.ch".to_owned());
        for id in ["chrome", "edge", "dia"] {
            assert_eq!(
                before_link(browser(id), &logged_in(), site()),
                Some(InsideBefore { signed_in: site() }),
                "{id}"
            );
        }
        let empty = FakeStore(Ok(Vec::new()));
        let neutral = Some(InsideBefore { signed_in: None });
        assert_eq!(before_link(browser("chrome"), &empty, site()), neutral);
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
