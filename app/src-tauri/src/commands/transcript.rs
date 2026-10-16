//! The last finished transcript: exporting it and showing it in the Finder, by format only, never by path.

use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_dialog::DialogExt;

use super::in_background;
use crate::finished::Finished;
use crate::places;

/// Exports the last transcript as `format` (`txt`, `srt` or `vtt`): Rust asks where with
/// the system's save dialog and copies the file there. Returns where it went, as the window
/// shows it, or nothing if the user closed the dialog. The window never passes a path.
#[tauri::command]
pub async fn export_transcript<R: Runtime>(
    app: AppHandle<R>,
    format: String,
) -> Result<Option<String>, String> {
    let source = app.state::<Finished>().file(&format)?;
    let name = places::file_name(&source);
    let dialog = app.clone();
    let picked = in_background(move || {
        dialog
            .dialog()
            .file()
            .set_title("Export the transcript")
            .set_file_name(name)
            .add_filter(format.clone(), &[format.as_str()])
            .blocking_save_file()
    })
    .await?;
    let Some(target) = picked else {
        return Ok(None);
    };
    let target = target
        .into_path()
        .map_err(|e| format!("this place cannot be used: {e}"))?;
    std::fs::copy(&source, &target).map_err(|e| format!("the file could not be saved: {e}"))?;
    Ok(Some(places::shown_path(&app, &target)))
}

/// Shows the last transcript's `.txt` selected in the Finder. Rust asks the system
/// directly (the opener crate's function, no plugin and no window permission); the window
/// never passes a path. A plain command, so it runs on the main thread as AppKit wants.
#[tauri::command]
pub fn show_transcript<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    let path = app.state::<Finished>().file("txt")?;
    tauri_plugin_opener::reveal_item_in_dir(path)
        .map_err(|e| format!("the folder could not be shown: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri::Manager;

    #[test]
    fn nothing_is_shown_before_a_transcript_exists() {
        let app = crate::settings::tests::app();
        app.manage(Finished::default());
        assert_eq!(
            show_transcript(app.handle().clone()).unwrap_err(),
            "no transcript has been made yet"
        );
    }
}
