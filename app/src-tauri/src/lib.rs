//! The desktop app: the window and the commands the interface calls. The layout of the
//! modules is described in docs/ARCHITECTURE.md.
//!
//! Every item has a doc comment, private ones too: `cargo clippy` fails otherwise. Test
//! code is exempt, because a test's name says what it checks.
//!
//! The window title, the menu, the folder for transcripts and the interface take the app's
//! name from `productName` in `tauri.conf.json`. Rust's own sentences spell it out.
//!
//! No function has more than 50 lines or 5 arguments (`clippy.toml`); tests are exempt.
#![cfg_attr(
    not(test),
    deny(clippy::missing_docs_in_private_items, clippy::too_many_lines)
)]

mod browsers;
mod commands;
mod history;
mod in_app_login;
mod job;
mod jobs;
mod licence;
mod links;
mod listener;
mod once;
mod places;
mod queue;
mod quit;
mod settings;
mod shared;
mod steps;
mod system;
#[cfg(test)]
mod testing;
mod updates;
mod window;

use tauri::{Manager, RunEvent};

/// Starts the app and opens its window.
pub fn run() {
    let builder = tauri::Builder::default()
        // First, so a second launch shows this window and ends before it empties the work
        // folder of the running one.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            window::show(app)
        }))
        // After single-instance, which hands it a link that started a second copy.
        .plugin(tauri_plugin_deep_link::init())
        // Only Rust opens dialogs (the folder for transcripts); the window has no dialog
        // permission, which the test below checks.
        .plugin(tauri_plugin_dialog::init())
        // Rust checks for and installs updates; the window has no updater permission.
        .plugin(tauri_plugin_updater::Builder::new().build());
    let builder = with_commands(with_state(builder))
        .on_window_event(window::on_window_event)
        .setup(setup);
    #[cfg(target_os = "macos")]
    let builder = builder
        .menu(window::menu::build)
        .on_menu_event(window::menu::on_event);
    let mut context = tauri::generate_context!();
    window::centre_on_windows(context.config_mut());
    builder
        .build(context)
        .expect("the app window could not be opened")
        .run(on_run_event);
}

/// The commands the window may call, each named by its file in `commands`.
fn with_commands(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    builder.invoke_handler(tauri::generate_handler![
        commands::job::cancel_job,
        commands::queue::watch_queue,
        commands::queue::add_to_queue,
        commands::queue::remove_from_queue,
        commands::queue::clear_queue,
        commands::queue::stop_lecture,
        commands::queue::start_queue,
        commands::browsers::check_link,
        commands::browsers::choose_browser,
        commands::browsers::browser_login,
        commands::browsers::use_browser_login,
        commands::settings::general_settings,
        commands::settings::choose_language,
        commands::settings::choose_output_folder,
        commands::browsers::site_logins,
        commands::settings::choose_keep_media,
        commands::transcript::export_transcript,
        commands::transcript::show_transcript,
        commands::history::history_rows,
        commands::history::unread_folders,
        commands::history::open_history,
        commands::history::delete_history,
        commands::in_app_login::log_in_inside,
        commands::in_app_login::sign_out_inside,
        commands::models::model_status,
        commands::models::install_models,
        commands::quit::watch_quit,
        commands::quit::quit_app,
        commands::updates::check_update,
        commands::updates::install_update,
        commands::licence::licence_status,
        commands::licence::activate_licence,
        commands::licence::remove_licence,
        commands::licence::licence_macs,
        commands::licence::free_mac,
        commands::licence::renew_licence,
        commands::licence::open_plan_page,
        commands::licence::watch_licence_links,
        commands::licence::activate_link,
        commands::licence::cancel_link,
        commands::system_settings::open_full_disk_access_settings,
        commands::feedback::open_feedback_email,
        commands::platform::platform
    ])
}

/// The state the commands share: the one job, the list of lectures, the quit question, the last
/// licence renewal and the key a link opened.
fn with_state(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    builder
        .manage(jobs::Jobs::default())
        .manage(queue::Queue::default())
        .manage(quit::QuitWatch::default())
        .manage(licence::renewal::Renewals::default())
        .manage(links::Links::default())
}

/// At start: empties the work folder, removes unfinished saves of the settings, moves an old
/// History into the transcripts, opens the saved list of lectures (starting none), names the
/// window after the app and listens for `lectern://` links.
fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    // First, before any cookie is read: the cookie files an earlier run left.
    quit::clean_up_at_start(
        lectern_cookie_reader::remove_leftovers,
        lectern_cookie_reader::clean_up_on_signals,
    );
    places::clean_work_dir_at_start(app.handle());
    // Before the old History, the first that can save a setting.
    settings::clean_up_at_start(app.handle());
    history::move_old_history_at_start(app.handle());
    queue::open_at_start(app.handle());
    let name = app.package_info().name.clone();
    if let Some(window) = app.get_webview_window("main") {
        window.set_title(&name)?;
    }
    links::listen(app.handle());
    Ok(())
}

/// On quit, stops the job and removes the cookie reader's folders; on macOS, the Dock
/// icon brings the window back.
fn on_run_event(app: &tauri::AppHandle, event: RunEvent) {
    match event {
        RunEvent::Exit => quit::clean_up(
            &app.state::<jobs::Jobs>(),
            lectern_cookie_reader::remove_work_folders,
        ),
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } => window::show(app),
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    /// The single place that names the app, and its bundle id.
    #[test]
    fn name_and_bundle_id_are_set_in_the_config() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let name = config["productName"].as_str().unwrap();
        let id = config["identifier"].as_str().unwrap();
        assert!(!name.is_empty());
        assert_eq!(id.split('.').count(), 3, "reverse domain name: {id}");
        assert!(
            id.chars().all(|c| c.is_ascii_lowercase() || c == '.'),
            "{id}"
        );
        assert!(config["app"]["windows"][0].get("title").is_none());
    }

    /// The window has no permission of its own: it only calls the app's commands. It must
    /// never be able to run programs or reach files: tools are started by the Rust side only.
    #[test]
    fn the_window_has_only_the_permissions_listed_here() {
        let capability: serde_json::Value =
            serde_json::from_str(include_str!("../capabilities/default.json")).unwrap();
        let permissions: Vec<&str> = capability["permissions"]
            .as_array()
            .unwrap()
            .iter()
            .map(|p| p.as_str().expect("permissions are plain names"))
            .collect();
        assert!(permissions.is_empty(), "{permissions:?}");
        assert_eq!(capability["windows"], serde_json::json!(["main"]));
        assert!(capability.get("remote").is_none(), "no remote pages");
    }

    /// The one scheme the app opens links for; Rust reads them, the window has no permission.
    #[test]
    fn the_app_opens_only_lectern_links() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let schemes = &config["plugins"]["deep-link"]["desktop"]["schemes"];
        assert_eq!(*schemes, serde_json::json!(["lectern"]));
        assert!(config["plugins"]["deep-link"].get("mobile").is_none());
    }

    /// Only the app's own files may load; nothing from the network. (`devCsp`, used only
    /// by `npm run tauri dev`, also allows the dev server's injected styles and reload
    /// connection.)
    #[test]
    fn the_content_security_policy_allows_only_the_apps_own_files() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let csp = config["app"]["security"]["csp"].as_str().unwrap();
        assert!(csp.starts_with("default-src 'self'"));
        // Tauri's own channel between the window and the Rust side (used on Windows).
        let csp = csp.replace("http://ipc.localhost", "");
        for forbidden in ["http:", "https:", "unsafe-eval", "unsafe-inline", "*"] {
            assert!(!csp.contains(forbidden), "{forbidden} in {csp}");
        }
    }
}
