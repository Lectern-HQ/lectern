//! The settings on the Settings screen's General tab. Each save returns the settings as they now stand.

use tauri::{AppHandle, Runtime};
use tauri_plugin_dialog::DialogExt;

use super::{in_background, off_main};
use crate::places;
use crate::settings;

/// The settings the Settings screen's General tab shows, read on a worker thread so the
/// window's first screen is never held up. Shows no permission dialog.
#[tauri::command]
pub async fn general_settings<R: Runtime>(app: AppHandle<R>) -> Result<GeneralSettings, String> {
    off_main(&app, |app| current(app)).await?
}

/// The settings as they now stand, as [`general_settings`] sends them.
fn current<R: Runtime>(app: &AppHandle<R>) -> Result<GeneralSettings, String> {
    Ok(GeneralSettings {
        language: settings::default_language(app),
        output_folder: places::output_shown(app)?,
        keep_media: settings::keep_media(app),
        delete_dropped: settings::delete_dropped(app),
        log_in_inside: crate::in_app_login::OFFERED,
    })
}

/// Saves `code` (from `app/shared/languages.json`) as the default transcript language, and
/// returns the settings as they now stand, so the window shows what was saved.
#[tauri::command]
pub fn choose_language<R: Runtime>(
    app: AppHandle<R>,
    code: String,
) -> Result<GeneralSettings, String> {
    settings::choose_language(&app, &code)?;
    current(&app)
}

/// Saves whether the downloaded recording is kept next to the transcript, and returns the
/// settings as they now stand.
#[tauri::command]
pub fn choose_keep_media<R: Runtime>(
    app: AppHandle<R>,
    keep: bool,
) -> Result<GeneralSettings, String> {
    settings::choose_keep_media(&app, keep)?;
    current(&app)
}

/// Saves whether a dropped `cookies.txt` is deleted for good after use, and returns the
/// settings as they now stand.
#[tauri::command]
pub fn choose_delete_dropped<R: Runtime>(
    app: AppHandle<R>,
    delete: bool,
) -> Result<GeneralSettings, String> {
    settings::choose_delete_dropped(&app, delete)?;
    current(&app)
}

/// Asks the user for a folder for transcripts with the system's folder dialog, opened by
/// Rust (the window has no dialog permission and never passes a path), and saves it if
/// Lectern can write there. Returns the settings as they now stand; unchanged if the user
/// closed the dialog.
#[tauri::command]
pub async fn choose_output_folder<R: Runtime>(
    app: AppHandle<R>,
) -> Result<GeneralSettings, String> {
    let dialog = app.clone();
    let start = places::output_dir(&app)?;
    let picked = in_background(move || {
        dialog
            .dialog()
            .file()
            .set_title("Folder for transcripts")
            .set_directory(start)
            .blocking_pick_folder()
    })
    .await?;
    if let Some(folder) = picked {
        let folder = folder
            .into_path()
            .map_err(|e| format!("the folder could not be used: {e}"))?;
        settings::choose_output_folder(&app, &folder)?;
    }
    current(&app)
}

/// What [`general_settings`] sends.
#[derive(Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GeneralSettings {
    /// The default transcript language's code, or none if the user never chose one.
    language: Option<String>,
    /// Where transcripts are saved, as the window shows it (`~/Documents/...`).
    output_folder: String,
    /// Whether the downloaded recording is kept next to the transcript.
    keep_media: bool,
    /// Whether a dropped `cookies.txt` is deleted after use; none until the user answered.
    delete_dropped: Option<bool>,
    /// Whether logging in inside Lectern is offered, so Settings can sign out of it.
    log_in_inside: bool,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_general_settings_give_the_language_and_the_output_folder() {
        let app = crate::settings::tests::app();
        let handle = app.handle().clone();
        let saved = choose_language(handle.clone(), "de".into()).unwrap();
        assert_eq!(
            saved,
            tauri::async_runtime::block_on(general_settings(handle.clone())).unwrap()
        );
        let sent = serde_json::to_value(saved).unwrap();
        assert_eq!(sent["language"], "de");
        assert!(
            sent["outputFolder"]
                .as_str()
                .unwrap()
                .ends_with(" Transcripts")
        );
        assert!(choose_language(handle.clone(), "xx".into()).is_err());
        assert_eq!(sent["keepMedia"], false);
        assert_eq!(sent["logInInside"], cfg!(windows));
        assert!(choose_keep_media(handle, true).unwrap().keep_media);
    }
}
