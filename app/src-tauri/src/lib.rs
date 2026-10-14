//! The desktop app: the window and, in later steps, the commands the front end calls.
//!
//! The app's name is written in one place only, `productName` in `tauri.conf.json`.
//! The window title and the name shown in the window are read from it at start.

use tauri::Manager;

/// Starts the app and opens its window.
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let name = app.package_info().name.clone();
            if let Some(window) = app.get_webview_window("main") {
                window.set_title(&name)?;
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("the app window could not be opened");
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
        assert!(id.chars().all(|c| c.is_ascii_lowercase() || c == '.'), "{id}");
        assert!(config["app"]["windows"][0].get("title").is_none());
    }
}
