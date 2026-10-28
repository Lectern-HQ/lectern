//! The settings on the Settings screen's General tab. Each save returns the settings as they now stand.

use tauri::{AppHandle, Runtime};
use tauri_plugin_dialog::DialogExt;

use super::in_background;
use crate::places;
use crate::settings;

/// The settings the Settings screen's General tab shows. Shows no permission dialog.
#[tauri::command]
pub fn general_settings<R: Runtime>(app: AppHandle<R>) -> Result<GeneralSettings, String> {
    Ok(GeneralSettings {
        language: settings::default_language(&app),
        output_folder: places::output_shown(&app)?,
        keep_media: settings::keep_media(&app),
        delete_dropped: settings::delete_dropped(&app),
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
    general_settings(app)
}

/// Saves whether the downloaded recording is kept next to the transcript, and returns the
/// settings as they now stand.
#[tauri::command]
pub fn choose_keep_media<R: Runtime>(
    app: AppHandle<R>,
    keep: bool,
) -> Result<GeneralSettings, String> {
    settings::choose_keep_media(&app, keep)?;
    general_settings(app)
}

/// Saves whether a dropped `cookies.txt` is deleted for good after use, and returns the
/// settings as they now stand.
#[tauri::command]
pub fn choose_delete_dropped<R: Runtime>(
    app: AppHandle<R>,
    delete: bool,
) -> Result<GeneralSettings, String> {
    settings::choose_delete_dropped(&app, delete)?;
    general_settings(app)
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
    general_settings(app)
}

/// Whether the user confirmed, for the site of `link`, that they have the teacher's
/// permission to download; the window asks only when not. An error for a link without a
/// usable host.
#[tauri::command]
pub fn download_permission<R: Runtime>(
    app: AppHandle<R>,
    link: String,
) -> Result<DownloadPermission, String> {
    let host = settings::site_of(&link)?;
    let confirmed = settings::downloads_confirmed(&app, &host);
    Ok(DownloadPermission { host, confirmed })
}

/// Remembers that the user confirmed it for the site of `link`, and returns the permission
/// as it now stands.
#[tauri::command]
pub fn confirm_downloads<R: Runtime>(
    app: AppHandle<R>,
    link: String,
) -> Result<DownloadPermission, String> {
    settings::confirm_downloads(&app, &settings::site_of(&link)?)?;
    download_permission(app, link)
}

/// What [`download_permission`] sends.
#[derive(Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadPermission {
    /// The lecture's site, for example `mediaserver.unige.ch`.
    host: String,
    /// Whether the user confirmed the teacher's permission for it.
    confirmed: bool,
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
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_general_settings_give_the_language_and_the_output_folder() {
        let app = crate::settings::tests::app();
        let handle = app.handle().clone();
        let saved = choose_language(handle.clone(), "de".into()).unwrap();
        assert_eq!(saved, general_settings(handle.clone()).unwrap());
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
        assert!(choose_keep_media(handle, true).unwrap().keep_media);
    }

    #[test]
    fn the_teachers_permission_is_asked_once_for_each_site() {
        let app = crate::settings::tests::app();
        let handle = app.handle().clone();
        let link = "https://mediaserver.unige.ch/play/311754";
        let first = download_permission(handle.clone(), link.into()).unwrap();
        assert_eq!(
            serde_json::to_value(first).unwrap(),
            serde_json::json!({ "host": "mediaserver.unige.ch", "confirmed": false })
        );
        let confirmed = confirm_downloads(handle.clone(), link.into()).unwrap();
        assert!(confirmed.confirmed);
        let later = "https://mediaserver.unige.ch/play/42";
        assert!(
            download_permission(handle.clone(), later.into())
                .unwrap()
                .confirmed
        );
        let other = "https://moodle.unige.ch/x";
        assert!(
            !download_permission(handle.clone(), other.into())
                .unwrap()
                .confirmed
        );
        assert!(download_permission(handle.clone(), "ftp://x".into()).is_err());
        assert!(confirm_downloads(handle, "ftp://x".into()).is_err());
    }
}
