//! Logging in to a lecture's site inside Lectern, for a browser that keeps its login to
//! itself (app-bound encryption: Chrome, Edge and Dia on Windows). Offered only when reading
//! the browser's login failed with that error, never by browser name. Lectern opens the site
//! in a window of its own, the user logs in there, and the job reads that window's cookies
//! for the lecture's site only, from Lectern's own webview store. Nothing of the user's
//! browser is read (docs/decisions/0011-log-in-inside-when-the-browser-keeps-its-login.md).

use lectern_cookie_reader::{Cookie, SecretValue};
use tauri::webview::Cookie as WebCookie;
use tauri::{Runtime, Url, WebviewWindow};

use crate::steps::session::{LoginSource, Reading, Refusal, SessionError, SiteLogin, site_of};

/// Whether the login inside Lectern is offered: on Windows, the only system where a browser
/// keeps its login to itself.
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

/// The login made inside Lectern for `link`, instead of a browser's that failed with
/// `error`. Only an app-bound refusal is replaced, and only when `store` is offered: any
/// other error is returned as it is. Without a login inside yet, says so for that browser.
pub fn instead_of(
    error: SessionError,
    link: &str,
    store: Option<&dyn CookieStore>,
    reading: Reading,
) -> Result<SiteLogin, SessionError> {
    let (
        SessionError::Refused {
            browser,
            refusal: Refusal::AppBound,
        },
        Some(store),
    ) = (&error, store)
    else {
        return Err(error);
    };
    let host = site_of(link)?;
    let cookies = site_cookies(store, link, &host)?;
    if cookies.is_empty() {
        return Err(SessionError::NotLoggedInInside {
            browser: browser.clone(),
        });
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
            assert_eq!(link.path(), "/play/1", "the lecture's own link");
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

    /// The app-bound refusal of `browser`.
    fn app_bound(browser: &str) -> SessionError {
        SessionError::Refused {
            browser: browser.into(),
            refusal: Refusal::AppBound,
        }
    }

    #[test]
    fn an_app_bound_refusal_of_any_browser_uses_the_login_made_inside() {
        for browser in ["Google Chrome", "Microsoft Edge", "Dia"] {
            let mut named = Vec::new();
            let login = instead_of(
                app_bound(browser),
                LINK,
                Some(&logged_in()),
                &mut |source, host| named.push((source.clone(), host.to_owned())),
            )
            .unwrap();
            assert_eq!(login.source, LoginSource::Inside);
            assert_eq!(
                named,
                [(LoginSource::Inside, "mediaserver.unige.ch".to_owned())]
            );
            let written = std::fs::read_to_string(login.cookies.path()).unwrap();
            let read_back =
                lectern_cookie_reader::cookies_from_netscape(&written, "mediaserver.unige.ch")
                    .unwrap();
            let names: Vec<&str> = read_back.iter().map(|c| c.name.as_str()).collect();
            assert_eq!(names, ["mediaserver_session", "shib"]);
            assert!(read_back.iter().all(|c| c.secure), "sent over https only");
        }
    }

    #[test]
    fn without_a_login_inside_the_browser_is_named_so_the_login_is_offered() {
        let err = instead_of(
            app_bound("Dia"),
            LINK,
            Some(&FakeStore(Ok(Vec::new()))),
            &mut |_, _| panic!("nothing is read"),
        )
        .err()
        .unwrap();
        assert_eq!(
            err,
            SessionError::NotLoggedInInside {
                browser: "Dia".into()
            }
        );
        assert_eq!(
            crate::job::JobFailure::from(err),
            crate::job::JobFailure::AppBoundInside {
                browser: "Dia".into()
            }
        );
    }

    #[test]
    fn other_errors_and_systems_without_the_offer_keep_their_error() {
        let keychain = SessionError::Refused {
            browser: "Dia".into(),
            refusal: Refusal::KeychainDenied,
        };
        let same = |error: SessionError, store: Option<&dyn CookieStore>| {
            let expected = format!("{error}");
            let got = instead_of(error, LINK, store, &mut |_, _| {})
                .err()
                .unwrap();
            assert_eq!(got.to_string(), expected);
        };
        same(keychain, Some(&logged_in()));
        same(app_bound("Google Chrome"), None);
        same(SessionError::Cookies("x".into()), Some(&logged_in()));
    }

    #[test]
    fn a_store_that_fails_or_a_bad_link_is_an_error() {
        let failing = FakeStore(Err("webview gone".into()));
        assert_eq!(
            instead_of(app_bound("Dia"), LINK, Some(&failing), &mut |_, _| {})
                .err()
                .unwrap(),
            SessionError::Cookies("webview gone".into())
        );
        assert!(matches!(
            has_login(&logged_in(), "ftp://x"),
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
}
