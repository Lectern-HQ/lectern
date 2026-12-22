//! Logging in to a lecture's site inside Lectern, and signing out of it (`in_app_login`).

use std::sync::mpsc::{self, Receiver};
use std::time::Duration;

use parking_lot::Mutex;
use tauri::webview::PageLoadEvent;
use tauri::{
    AppHandle, Manager, Runtime, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};

use super::in_background;
use crate::in_app_login::{self, CookieStore, InsideBefore, LOGIN_WINDOW, ReturnWatch};
use crate::settings;
use crate::steps::session::site_of;
use crate::window::MAIN;

/// How often a sign out checks that the store is empty: the webview clears it in the
/// background (WKWebView and WebView2 alike).
const CLEARED_POLL: Duration = Duration::from_millis(100);
/// How many checks a sign out waits for at most, about two seconds, before the login line
/// is checked again either way.
const CLEARED_CHECKS: u32 = 20;
/// Why the login cannot be read once the main window is gone.
const NO_WINDOW: &str = "the app's window is closed";

/// Opens the site of `link` in a window of Lectern's own for the user to log in, and waits
/// until it closes: by itself once the user is back on the site after logging in, or by
/// the user. True if Lectern's store then holds a login for the site, so the window runs
/// the job again. A second call while the window is open brings it to the front and is
/// false.
#[tauri::command]
pub async fn log_in_inside<R: Runtime>(app: AppHandle<R>, link: String) -> Result<bool, String> {
    let Some(closed) = open(&app, &link)? else {
        return Ok(false);
    };
    in_background(move || closed.recv().map_err(|e| e.to_string())).await??;
    let main = main_window(&app)?;
    in_background(move || in_app_login::has_login(&main, &link).map_err(|e| e.to_string())).await?
}

/// Forgets every login made inside Lectern: clears its webview store, which only the login
/// window fills (the app's own window keeps nothing there), and waits until it is empty, so
/// the login line checked next no longer finds the login.
#[tauri::command]
pub async fn sign_out_inside<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    let main = main_window(&app)?;
    in_background(move || {
        main.clear_all_browsing_data().map_err(|e| e.to_string())?;
        wait_until_empty(|| main.cookies().map(|c| c.is_empty()).unwrap_or(true));
        Ok(())
    })
    .await?
}

/// Checks `empty` every [`CLEARED_POLL`] until it is true, at most [`CLEARED_CHECKS`] times.
fn wait_until_empty(empty: impl Fn() -> bool) {
    for _ in 0..CLEARED_CHECKS {
        if empty() {
            return;
        }
        std::thread::sleep(CLEARED_POLL);
    }
}

/// How the login made inside Lectern stands before any link is pasted; none where a browser's
/// login is read. Looks at no browser.
#[tauri::command]
pub async fn login_before<R: Runtime>(app: AppHandle<R>) -> Result<Option<InsideBefore>, String> {
    if settings::browser_to_read(&app).is_some() {
        return Ok(None);
    }
    let (store, site) = (store(&app), settings::last_site(&app));
    in_background(move || Some(in_app_login::before_link(store.as_deref(), site))).await
}

/// Lectern's own cookie store, read through its main window; `None` once that window is
/// gone, which counts as no login made inside.
pub(super) fn store<R: Runtime>(app: &AppHandle<R>) -> Option<Box<dyn CookieStore>> {
    let main = app.get_webview_window(MAIN)?;
    Some(Box::new(main))
}

/// The app's own window, whose webview shares the login window's store.
fn main_window<R: Runtime>(app: &AppHandle<R>) -> Result<WebviewWindow<R>, String> {
    app.get_webview_window(MAIN).ok_or_else(|| NO_WINDOW.into())
}

/// Opens the login window on `link`, closed by itself once the user is back on the site.
/// What it returns hears when the window is gone; `None` when the window was open already
/// and is brought to the front instead.
fn open<R: Runtime>(app: &AppHandle<R>, link: &str) -> Result<Option<Receiver<()>>, String> {
    let host = site_of(link).map_err(|e| e.to_string())?;
    let url = Url::parse(link).map_err(|e| e.to_string())?;
    if let Some(window) = app.get_webview_window(LOGIN_WINDOW) {
        // Already in front, or about to close; either way the first call goes on.
        let _ = window.set_focus();
        return Ok(None);
    }
    let watch = Mutex::new(ReturnWatch::new(host.clone()));
    let window = WebviewWindowBuilder::new(app, LOGIN_WINDOW, WebviewUrl::External(url))
        .title(format!("Log in to {host}, then close this window"))
        .on_page_load(move |window, page| {
            if page.event() == PageLoadEvent::Finished && watch.lock().page_finished(page.url()) {
                // A window already closing is closed either way.
                let _ = window.close();
            }
        })
        .build()
        .map_err(|e| e.to_string())?;
    let (closed, on_close) = mpsc::channel();
    window.on_window_event(move |event| {
        if matches!(event, WindowEvent::Destroyed) {
            // The command may have stopped waiting; nothing to tell then.
            let _ = closed.send(());
        }
    });
    Ok(Some(on_close))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_login_window_opens_once_on_the_link_and_needs_a_usable_link() {
        let app = crate::settings::tests::app();
        let handle = app.handle().clone();
        assert!(open(&handle, "ftp://x").is_err());
        let link = "https://mediaserver.unige.ch/play/1";
        assert!(open(&handle, link).unwrap().is_some());
        let window = handle.get_webview_window(LOGIN_WINDOW).unwrap();
        assert_eq!(window.url().unwrap().as_str(), link);
        assert!(
            open(&handle, link).unwrap().is_none(),
            "focused, not opened twice"
        );
    }

    /// The site shown in the login window is remote: Tauri refuses it the app's commands,
    /// since no capability names the window.
    #[test]
    fn the_site_in_the_login_window_cannot_call_the_apps_commands() {
        use tauri::test::{INVOKE_KEY, get_ipc_response, mock_builder, mock_context, noop_assets};
        use tauri::webview::InvokeRequest;
        let app = mock_builder()
            .invoke_handler(tauri::generate_handler![
                crate::commands::platform::platform
            ])
            .build(mock_context(noop_assets()))
            .unwrap();
        let window = WebviewWindowBuilder::new(&app, LOGIN_WINDOW, Default::default())
            .build()
            .unwrap();
        let from = |url: &str| {
            get_ipc_response(
                &window,
                InvokeRequest {
                    cmd: "platform".into(),
                    callback: tauri::ipc::CallbackFn(0),
                    error: tauri::ipc::CallbackFn(1),
                    url: url.parse().unwrap(),
                    body: tauri::ipc::InvokeBody::default(),
                    headers: Default::default(),
                    invoke_key: INVOKE_KEY.to_string(),
                },
            )
        };
        assert!(from("https://login.eduid.ch/x").is_err());
        // The app's own page: served as `http://tauri.localhost` on Windows.
        let own = if cfg!(windows) {
            "http://tauri.localhost"
        } else {
            "tauri://localhost"
        };
        assert!(from(own).is_ok(), "the app's own page may");
    }

    #[test]
    fn the_commands_need_the_main_window() {
        let app = crate::settings::tests::app();
        let handle = app.handle().clone();
        assert_eq!(
            tauri::async_runtime::block_on(sign_out_inside(handle.clone())),
            Err(NO_WINDOW.into())
        );
        assert_eq!(main_window(&handle).err(), Some(NO_WINDOW.into()));
    }

    #[test]
    fn before_a_link_the_login_inside_is_shown_unless_a_browser_is_read() {
        let app = crate::settings::tests::app();
        let handle = app.handle().clone();
        let before = || tauri::async_runtime::block_on(login_before(handle.clone())).unwrap();
        let inside = Some(InsideBefore { signed_in: None });
        assert_eq!(before(), inside);
        settings::choose_browser(&handle, "firefox").unwrap();
        assert_eq!(before(), inside, "chosen, but not read");
        settings::choose_use_browser(&handle, true).unwrap();
        assert_eq!(before(), None);
    }

    #[test]
    fn a_sign_out_waits_until_the_store_is_empty_but_not_forever() {
        let checks = std::cell::Cell::new(0);
        wait_until_empty(|| {
            checks.set(checks.get() + 1);
            checks.get() == 3
        });
        assert_eq!(checks.get(), 3, "stops once empty");
        checks.set(0);
        wait_until_empty(|| {
            checks.set(checks.get() + 1);
            false
        });
        assert_eq!(
            checks.get(),
            CLEARED_CHECKS,
            "gives up after the last check"
        );
    }
}
