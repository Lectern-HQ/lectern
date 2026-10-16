//! What Lectern remembers between runs, in the store plugin's file in the app's data
//! folder. Only the Rust side reads and writes it: the window asks through commands and
//! has no permission for the store.

use lectern_cookie_reader::Browser;
use tauri::{AppHandle, Runtime};
use tauri_plugin_store::StoreExt;

use crate::shared::is_offered_language;

/// The settings file, in the app's data folder.
const FILE: &str = "settings.json";
/// The key of the browser the user chose, saved as its catalog id.
const BROWSER: &str = "browser";
/// The key of the transcript language selected when the app opens, saved as its code.
const LANGUAGE: &str = "language";

/// The browser the user chose, if any and if this version still knows it.
pub fn chosen_browser<R: Runtime>(app: &AppHandle<R>) -> Option<Browser> {
    let store = app.store(FILE).ok()?;
    let id = store.get(BROWSER)?;
    Browser::by_id(id.as_str()?)
}

/// Saves `id` as the browser the user chose.
pub fn choose_browser<R: Runtime>(app: &AppHandle<R>, id: &str) -> Result<Browser, String> {
    let browser = Browser::by_id(id).ok_or_else(|| format!("unknown browser: {id}"))?;
    save(app, BROWSER, browser.id())?;
    Ok(browser)
}

/// The transcript language the user chose as the default, if any and if this version
/// still offers it.
pub fn default_language<R: Runtime>(app: &AppHandle<R>) -> Option<String> {
    let store = app.store(FILE).ok()?;
    let code = store.get(LANGUAGE)?;
    code.as_str()
        .filter(|c| is_offered_language(c))
        .map(str::to_owned)
}

/// Saves `code` as the default transcript language, if the app offers it.
pub fn choose_language<R: Runtime>(app: &AppHandle<R>, code: &str) -> Result<(), String> {
    if !is_offered_language(code) {
        return Err(format!("unknown language: {code}"));
    }
    save(app, LANGUAGE, code)
}

/// Writes `value` under `key` and saves the file: the one way a setting is saved.
fn save<R: Runtime>(app: &AppHandle<R>, key: &str, value: &str) -> Result<(), String> {
    let store = app
        .store(FILE)
        .map_err(|e| format!("the settings could not be opened: {e}"))?;
    store.set(key, value);
    store
        .save()
        .map_err(|e| format!("the settings could not be saved: {e}"))
}

#[cfg(test)]
pub mod tests {
    use super::*;

    /// An app with the store plugin, as the real app has. Its own identifier keeps the
    /// tests' settings file in a folder of its own, never in the real app's.
    pub fn app() -> tauri::App<tauri::test::MockRuntime> {
        let mut context = tauri::test::mock_context(tauri::test::noop_assets());
        context.config_mut().identifier = "com.lecternstudy.lectern.tests".into();
        tauri::test::mock_builder()
            .plugin(tauri_plugin_store::Builder::new().build())
            .build(context)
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
    fn the_default_language_is_saved_only_if_offered() {
        let app = app();
        let handle = app.handle();
        choose_language(handle, "fr").unwrap();
        assert_eq!(default_language(handle).as_deref(), Some("fr"));
        assert_eq!(
            choose_language(handle, "xx").unwrap_err(),
            "unknown language: xx"
        );
        assert_eq!(default_language(handle).as_deref(), Some("fr"));
    }

    #[test]
    fn a_language_this_version_does_not_offer_counts_as_no_choice() {
        let app = app();
        let handle = app.handle();
        handle.store(FILE).unwrap().set(LANGUAGE, "xx");
        assert_eq!(default_language(handle), None);
        handle.store(FILE).unwrap().set(LANGUAGE, 3);
        assert_eq!(default_language(handle), None);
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
