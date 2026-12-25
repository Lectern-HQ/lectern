//! The window and the app behave as each system expects. On macOS, closing the window hides
//! it and the app stays in the Dock, so a transcription goes on; clicking the Dock icon
//! brings the window back, and Quit (Cmd+Q) is the menu's own item, which asks first while
//! work runs. On Windows, closing the window quits, after asking while work runs. Opening
//! the app a second time shows the running window.

use tauri::{AppHandle, Config, Manager, Runtime, Window, WindowEvent};

use crate::jobs::Jobs;
use crate::quit::{QuitWatch, ask_first};

/// The window's label in tauri.conf.json.
pub const MAIN: &str = "main";

/// Opens the window in the middle of the screen's usable area on Windows, which would else
/// place it by itself, partly behind the taskbar on a small screen. Not on macOS: the system
/// centres it already, and Tauri would move it by its title bar once it shows.
pub fn centre_on_windows(config: &mut Config) {
    for window in &mut config.app.windows {
        window.center = cfg!(windows);
    }
}

/// Brings the main window to the front: after a Dock click, a second launch, or a quit
/// that waits for the user's answer.
pub fn show<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window(MAIN) {
        // The window may already be as asked; nothing to do then.
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// The user asked to quit (the menu's Quit, or closing the window on Windows): quits at
/// once, or shows the window to ask first while work runs. True when the quit waits.
pub fn request_quit<R: Runtime>(app: &AppHandle<R>) -> bool {
    let waits = ask_first(&app.state::<Jobs>(), &app.state::<QuitWatch>());
    if waits {
        show(app);
    }
    waits
}

/// Handles the main window's close button (and Cmd+W, Alt+F4).
/// Another window (the login window) closes as any window does.
pub fn on_window_event<R: Runtime>(window: &Window<R>, event: &WindowEvent) {
    if window.label() != MAIN {
        return;
    }
    let WindowEvent::CloseRequested { api, .. } = event else {
        return;
    };
    if cfg!(target_os = "macos") {
        api.prevent_close();
        // A hidden window stays hidden until the Dock icon is clicked; nothing else to do.
        let _ = window.hide();
    } else if request_quit(window.app_handle()) {
        api.prevent_close();
    }
}

/// The macOS menu: the system's default, with its Quit item replaced by one that asks
/// first while work runs (the default one quits at once and cannot be stopped).
#[cfg(target_os = "macos")]
pub mod menu {
    use tauri::menu::{Menu, MenuEvent, MenuItem, MenuItemKind};
    use tauri::{AppHandle, Runtime};

    /// The id of the Quit item.
    const QUIT: &str = "quit";

    /// The default menu with Lectern's own Quit item, under the same name and shortcut.
    pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
        let menu = Menu::default(app)?;
        if let Some(MenuItemKind::Submenu(app_menu)) = menu.items()?.into_iter().next() {
            // The default app menu ends with the system's Quit item.
            if let Some(quit) = app_menu.items()?.pop() {
                app_menu.remove(&quit)?;
            }
            let label = format!("Quit {}", app.package_info().name);
            let quit = MenuItem::with_id(app, QUIT, label, true, Some("CmdOrCtrl+Q"))?;
            app_menu.append(&quit)?;
        }
        Ok(menu)
    }

    /// Handles a click on one of the menu's own items.
    pub fn on_event<R: Runtime>(app: &AppHandle<R>, event: MenuEvent) {
        if event.id() == QUIT && !super::request_quit(app) {
            app.exit(0);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri::ipc::Channel;

    /// An app with the state the window module reads.
    fn app() -> tauri::App<tauri::test::MockRuntime> {
        let app = crate::settings::tests::app();
        app.manage(Jobs::default());
        app.manage(QuitWatch::default());
        app
    }

    #[test]
    fn a_quit_waits_only_while_work_runs_and_the_window_can_ask() {
        let app = app();
        let handle = app.handle();
        assert!(!request_quit(handle), "idle: quits at once");
        let _job = app.state::<Jobs>().begin().unwrap();
        app.state::<QuitWatch>().watch(Channel::new(|_| Ok(())));
        assert!(request_quit(handle));
        show(handle);
    }

    /// The window opens no larger than the screen's usable area, but its smallest size wins
    /// over that limit, so it has to fit above the taskbar too, title bar included.
    #[test]
    fn the_window_fits_small_screens_at_a_high_scaling() {
        const TITLE_BAR: f64 = 31.0;
        const TASKBAR: f64 = 48.0;
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let window = &config["app"]["windows"][0];
        assert_eq!(window["preventOverflow"], true);
        let width = window["minWidth"].as_f64().unwrap();
        let height = window["minHeight"].as_f64().unwrap() + TITLE_BAR + TASKBAR;
        let screens = [
            ("1366x768 at 150 %", 1366.0 / 1.5, 768.0 / 1.5),
            ("1920x1080 at 200 %", 1920.0 / 2.0, 1080.0 / 2.0),
        ];
        for (screen, screen_width, screen_height) in screens {
            assert!(width <= screen_width, "{screen}: too wide");
            assert!(height <= screen_height, "{screen}: too tall");
        }
    }

    #[test]
    fn only_windows_is_told_where_the_window_opens() {
        let mut config: Config = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        centre_on_windows(&mut config);
        let window = &config.app.windows[0];
        assert_eq!(window.label, MAIN);
        assert_eq!(window.center, cfg!(windows));
        assert_eq!((window.x, window.y), (None, None), "no fixed place");
    }
}
