//! What Lectern remembers between runs, in the store plugin's file in the app's data
//! folder. Only the Rust side reads and writes it: the window asks through commands and
//! has no permission for the store.

use lectern_cookie_reader::Browser;
use tauri::{AppHandle, Runtime};
use tauri_plugin_store::StoreExt;

/// The settings file, in the app's data folder.
const FILE: &str = "settings.json";
/// The key of the browser the user chose, saved as its catalog id.
const BROWSER: &str = "browser";

/// The browser the user chose, if any and if this version still knows it.
pub fn chosen_browser<R: Runtime>(app: &AppHandle<R>) -> Option<Browser> {
    let store = app.store(FILE).ok()?;
    let id = store.get(BROWSER)?;
    Browser::by_id(id.as_str()?)
}

/// Saves `id` as the browser the user chose.
pub fn choose_browser<R: Runtime>(app: &AppHandle<R>, id: &str) -> Result<Browser, String> {
    let browser = Browser::by_id(id).ok_or_else(|| format!("unknown browser: {id}"))?;
    let store = app
        .store(FILE)
        .map_err(|e| format!("the settings could not be opened: {e}"))?;
    store.set(BROWSER, browser.id());
    store
        .save()
        .map_err(|e| format!("the settings could not be saved: {e}"))?;
    Ok(browser)
}

#[cfg(test)]
pub mod tests {
    use super::*;

    /// An app with the store plugin, as the real app has.
    pub fn app() -> tauri::App<tauri::test::MockRuntime> {
        tauri::test::mock_builder()
            .plugin(tauri_plugin_store::Builder::new().build())
            .build(tauri::test::mock_context(tauri::test::noop_assets()))
            .unwrap()
    }

    #[test]
    fn the_chosen_browser_is_remembered_by_its_id() {
        let app = app();
        let handle = app.handle();
        assert_eq!(choose_browser(handle, "dia").unwrap().id(), "dia");
        assert_eq!(chosen_browser(handle).unwrap().id(), "dia");
        assert_eq!(
            choose_browser(handle, "netscape").unwrap_err(),
            "unknown browser: netscape"
        );
        assert_eq!(chosen_browser(handle).unwrap().id(), "dia");
    }

    #[test]
    fn an_id_this_version_does_not_know_counts_as_no_choice() {
        let app = app();
        let handle = app.handle();
        handle.store(FILE).unwrap().set(BROWSER, "netscape");
        assert_eq!(chosen_browser(handle), None);
        handle.store(FILE).unwrap().set(BROWSER, 7);
        assert_eq!(chosen_browser(handle), None);
    }
}
