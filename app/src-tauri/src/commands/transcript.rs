//! Exporting a transcript and showing it in the Finder, named by its History id (or, for one
//! History could not take, the last job's), and by format only, never by path.

use std::path::PathBuf;

use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_dialog::DialogExt;

use super::in_background;
use crate::finished::{self, Finished};
use crate::history::History;
use crate::places;

/// Exports transcript `id` (the last job's without one) as `format` (`txt`, `srt` or
/// `vtt`): Rust asks where with the system's save dialog and copies the file there. Returns
/// where it went, as the window shows it, or nothing if the user closed the dialog. The
/// window never passes a path.
#[tauri::command]
pub async fn export_transcript<R: Runtime>(
    app: AppHandle<R>,
    format: String,
    id: Option<u64>,
) -> Result<Option<String>, String> {
    let source = transcript_file(&app, id, &format)?;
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

/// Shows transcript `id`'s `.txt` (the last job's without one) selected in the Finder. Rust
/// asks the system directly (the opener crate's function, no plugin and no window
/// permission); the window never passes a path. A plain command, so it runs on the main
/// thread as AppKit wants.
#[tauri::command]
pub fn show_transcript<R: Runtime>(app: AppHandle<R>, id: Option<u64>) -> Result<(), String> {
    let path = transcript_file(&app, id, "txt")?;
    tauri_plugin_opener::reveal_item_in_dir(path)
        .map_err(|e| format!("the folder could not be shown: {e}"))
}

/// The file of `format` of transcript `id` in History, or of the last job's transcript when
/// the window names none.
fn transcript_file<R: Runtime>(
    app: &AppHandle<R>,
    id: Option<u64>,
    format: &str,
) -> Result<PathBuf, String> {
    match id {
        Some(id) => finished::file_of(&app.state::<History>().entry(id)?.files(), format),
        None => app.state::<Finished>().file(format),
    }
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
            show_transcript(app.handle().clone(), None).unwrap_err(),
            "no transcript has been made yet"
        );
    }

    #[test]
    fn a_transcript_named_by_id_is_its_own_and_none_is_the_last_jobs() {
        use crate::history::tests::saved;
        use crate::steps::save::SavedFiles;
        let dir = crate::testing::TempFolder::new("transcript-files");
        let app = crate::settings::tests::app();
        app.manage(History::at(dir.join("history.json")));
        app.manage(Finished::default());
        let older = app.state::<History>().add(&saved(&dir, "Algebra")).unwrap();
        let job = SavedFiles::at(&dir, "2026-10-14 Physics");
        app.state::<Finished>().set(job.clone());
        let handle = app.handle();
        assert_eq!(transcript_file(handle, None, "srt").unwrap(), job.srt);
        assert_eq!(
            transcript_file(handle, Some(older), "srt").unwrap(),
            dir.join("2026-10-14 Algebra.srt")
        );
        assert!(transcript_file(handle, Some(older), "json").is_err());
        assert!(transcript_file(handle, Some(older + 1), "txt").is_err());
    }
}
