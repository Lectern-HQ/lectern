//! Logging in to a lecture's site inside Lectern, and signing out of it (`in_app_login`).

use std::sync::mpsc::{self, Receiver};
use std::time::Duration;

use parking_lot::Mutex;
use tauri::webview::PageLoadEvent;
use tauri::{
    AppHandle, LogicalSize, Manager, Runtime, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    WindowEvent,
};

use super::in_background;
use crate::in_app_login::{self, CookieStore, LOGIN_WINDOW, ReturnWatch};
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
/// The size the login window opens at, so a university's login page and the title fit.
/// Without one, tao opens 800x600 screen pixels: 400x300 on a Retina screen.
const LOGIN_SIZE: LogicalSize<f64> = LogicalSize::new(900.0, 700.0);
/// The smallest size of the login window. It wins over the limit to the screen, so it has
/// to fit the smallest screens at a high scaling.
const LOGIN_MIN_SIZE: LogicalSize<f64> = LogicalSize::new(480.0, 360.0);
/// The height the login window leaves free on a small screen. On macOS, Tauri limits and
/// centres a window without counting its title bar, so this is twice a title bar's height.
const SCREEN_MARGIN: LogicalSize<f64> = LogicalSize::new(0.0, 64.0);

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
        .inner_size(LOGIN_SIZE.width, LOGIN_SIZE.height)
        .min_inner_size(LOGIN_MIN_SIZE.width, LOGIN_MIN_SIZE.height)
        .center()
        .prevent_overflow_with_margin(SCREEN_MARGIN)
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

    /// The smallest size is applied after the limit to the screen, so one too large would
    /// push the window off a small screen. Tauri's mock windows keep no size: that the
    /// window opens in [`LOGIN_SIZE`] can only be seen in the real app.
    #[test]
    fn the_login_windows_smallest_size_fits_small_screens() {
        const TASKBAR: f64 = 48.0;
        const MENU_BAR_AND_DOCK: f64 = 120.0;
        let screens = [
            ("1366x768 at 150 %", 1366.0 / 1.5, 768.0 / 1.5 - TASKBAR),
            ("1920x1080 at 200 %", 960.0, 540.0 - TASKBAR),
            ("a Mac at 1024x640", 1024.0, 640.0 - MENU_BAR_AND_DOCK),
        ];
        for (screen, width, height) in screens {
            assert!(LOGIN_MIN_SIZE.width <= width, "{screen}: too wide");
            assert!(
                LOGIN_MIN_SIZE.height + SCREEN_MARGIN.height <= height,
                "{screen}: too tall"
            );
        }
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
