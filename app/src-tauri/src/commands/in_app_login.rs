//! Logging in to a lecture's site inside Lectern, and signing out of it (`in_app_login`).

use std::sync::mpsc::{self, Receiver};

use parking_lot::Mutex;
use tauri::webview::PageLoadEvent;
use tauri::{
    AppHandle, Manager, Runtime, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};

use super::in_background;
use crate::browsers;
use crate::in_app_login::{self, CookieStore, InsideBefore, LOGIN_WINDOW, OFFERED, ReturnWatch};
use crate::settings;
use crate::steps::session::site_of;
use crate::window::MAIN;

/// Why a login inside is refused where it is not offered.
const NOT_OFFERED: &str = "logging in inside the app is offered on Windows only";
/// Why the login cannot be read once the main window is gone.
const NO_WINDOW: &str = "the app's window is closed";

/// Opens the site of `link` in a window of Lectern's own for the user to log in, and waits
/// until it closes: by itself once the user is back on the site after logging in, or by
/// the user. True if Lectern's store then holds a login for the site, so the window runs
/// the job again. A second call while the window is open brings it to the front and is
/// false.
#[tauri::command]
pub async fn log_in_inside<R: Runtime>(app: AppHandle<R>, link: String) -> Result<bool, String> {
    if !OFFERED {
        return Err(NOT_OFFERED.into());
    }
    let Some(closed) = open(&app, &link)? else {
        return Ok(false);
    };
    in_background(move || closed.recv().map_err(|e| e.to_string())).await??;
    let main = main_window(&app)?;
    in_background(move || in_app_login::has_login(&main, &link).map_err(|e| e.to_string())).await?
}

/// Forgets every login made inside Lectern: clears its webview store, which only the login
/// window fills (the app's own window keeps nothing there).
#[tauri::command]
pub async fn sign_out_inside<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    if !OFFERED {
        return Err(NOT_OFFERED.into());
    }
    let main = main_window(&app)?;
    in_background(move || main.clear_all_browsing_data().map_err(|e| e.to_string())).await?
}

/// How the login made inside Lectern stands before any link is pasted, for the chosen
/// browser or else the best guess ([`in_app_login::before_link`]); none where it is not
/// offered or the browser's login is read.
#[tauri::command]
pub async fn login_before<R: Runtime>(app: AppHandle<R>) -> Result<Option<InsideBefore>, String> {
    let Some(store) = store(&app) else {
        return Ok(None);
    };
    let chosen = settings::chosen_browser(&app);
    let site = settings::last_site(&app);
    in_background(move || {
        let uses = chosen.or_else(|| {
            let guess = browsers::installed().guess?;
            lectern_cookie_reader::Browser::by_id(&guess)
        });
        in_app_login::before_link(uses, store.as_ref(), site)
    })
    .await
}

/// Lectern's own cookie store, read through its main window, where the login inside is
/// offered; `None` elsewhere, so the browser's login is read as before there.
pub(super) fn store<R: Runtime>(app: &AppHandle<R>) -> Option<Box<dyn CookieStore>> {
    let main = app.get_webview_window(MAIN)?;
    OFFERED.then(|| Box::new(main) as Box<dyn CookieStore>)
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
            .manage(crate::drops::Drops::default())
            .invoke_handler(tauri::generate_handler![
                crate::commands::drops::forget_dropped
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
                    cmd: "forget_dropped".into(),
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
    fn the_commands_are_refused_where_not_offered_and_need_the_main_window() {
        let app = crate::settings::tests::app();
        let handle = app.handle().clone();
        let link = "https://a.ch/1".to_owned();
        if OFFERED {
            assert_eq!(
                tauri::async_runtime::block_on(sign_out_inside(handle.clone())),
                Err(NO_WINDOW.into())
            );
        } else {
            assert_eq!(
                tauri::async_runtime::block_on(log_in_inside(handle.clone(), link)),
                Err(NOT_OFFERED.into())
            );
            assert_eq!(
                tauri::async_runtime::block_on(sign_out_inside(handle.clone())),
                Err(NOT_OFFERED.into())
            );
        }
        assert_eq!(main_window(&handle).err(), Some(NO_WINDOW.into()));
        let before = tauri::async_runtime::block_on(login_before(handle.clone()));
        assert_eq!(before, Ok(None), "no store to say anything from");
    }
}
