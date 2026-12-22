//! Saving a copy of a transcript and showing it in the Finder, named by its History id and by
//! format only, never by path.

use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_dialog::DialogExt;

use super::in_background;
use crate::history;
use crate::job::is_disk_full;
use crate::places;
use crate::steps::save;

/// Saves a copy of transcript `id` as `format` (`txt`, `srt` or `vtt`): Rust asks where with the
/// system's save dialog, which opens in Downloads with a name free there, and copies the
/// file (see [`save::export`]). Returns where it went, as the window shows it, or nothing if
/// the user closed the dialog. The window never passes a path.
#[tauri::command]
pub async fn export_transcript<R: Runtime>(
    app: AppHandle<R>,
    format: String,
    id: u64,
) -> Result<Option<String>, String> {
    let source = transcript_file(&app, id, &format)?;
    let downloads = app
        .path()
        .download_dir()
        .map_err(|e| format!("no Downloads folder: {e}"))?;
    let name = save::export_name(&source, &downloads);
    let dialog = app.clone();
    let picked = in_background(move || {
        dialog
            .dialog()
            .file()
            .set_title("Save a copy")
            .set_directory(downloads)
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
    save_copy(&source, &target)?;
    Ok(Some(places::shown_path(&app, &target)))
}

/// Copies `source` to `target`; if it cannot, says why, a full disk in the user's words.
fn save_copy(source: &Path, target: &Path) -> Result<(), String> {
    save::export(source, target).map_err(|e| not_saved(&e))
}

/// Why a copy could not be saved, for the window.
fn not_saved(error: &std::io::Error) -> String {
    let reason = if is_disk_full(error) {
        "the disk is full".to_owned()
    } else {
        error.to_string()
    };
    format!("the file could not be saved: {reason}")
}

/// Shows transcript `id`'s `.txt` selected in the Finder. Rust
/// asks the system directly (the opener crate's function, no plugin and no window
/// permission); the window never passes a path. A plain command, so it runs on the main
/// thread as AppKit wants.
#[tauri::command]
pub fn show_transcript<R: Runtime>(app: AppHandle<R>, id: u64) -> Result<(), String> {
    let path = transcript_file(&app, id, "txt")?;
    tauri_plugin_opener::reveal_item_in_dir(path)
        .map_err(|e| format!("the folder could not be shown: {e}"))
}

/// The file of `format` of transcript `id` in History, which must still be there: one of the
/// four can be moved or deleted alone, and the user should not pick a place for nothing.
fn transcript_file<R: Runtime>(
    app: &AppHandle<R>,
    id: u64,
    format: &str,
) -> Result<PathBuf, String> {
    let file = history::entry(&history::folders(app)?, id)?.file(format)?;
    if !file.is_file() {
        return Err(format!(
            "this transcript's .{format} file can no longer be found"
        ));
    }
    Ok(file)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_transcript_is_named_by_its_id_and_format_only() {
        let dir = crate::testing::TempFolder::new("transcript-files");
        let app = crate::settings::tests::app();
        let handle = app.handle();
        crate::settings::choose_output_folder(handle, &dir).unwrap();
        crate::history::tests::saved(&dir, 4, "Algebra");
        assert_eq!(
            transcript_file(handle, 4, "srt").unwrap(),
            dir.join("2026-10-14 Algebra.srt")
        );
        assert!(transcript_file(handle, 4, "json").is_err());
        assert!(transcript_file(handle, 5, "txt").is_err());
        assert!(show_transcript(handle.clone(), 5).is_err());
    }

    #[test]
    fn a_file_deleted_alone_is_said_before_the_user_picks_a_place() {
        let dir = crate::testing::TempFolder::new("transcript-file-gone");
        let app = crate::settings::tests::app();
        let handle = app.handle();
        crate::settings::choose_output_folder(handle, &dir).unwrap();
        crate::history::tests::saved(&dir, 4, "Algebra");
        std::fs::remove_file(dir.join("2026-10-14 Algebra.srt")).unwrap();
        assert_eq!(
            transcript_file(handle, 4, "srt").unwrap_err(),
            "this transcript's .srt file can no longer be found"
        );
        assert!(transcript_file(handle, 4, "vtt").is_ok());
        std::fs::remove_file(dir.join("2026-10-14 Algebra.txt")).unwrap();
        assert!(show_transcript(handle.clone(), 4).is_err());
    }

    #[test]
    fn a_copy_that_could_not_be_saved_says_why() {
        let dir = crate::testing::TempFolder::new("transcript-copy");
        let source = dir.join("a.txt");
        std::fs::write(&source, "text").unwrap();
        save_copy(&source, &dir.join("b.txt")).unwrap();
        assert_eq!(std::fs::read_to_string(dir.join("b.txt")).unwrap(), "text");
        let refused = save_copy(&source, &dir.join("gone").join("b.txt")).unwrap_err();
        assert!(refused.starts_with("the file could not be saved: "));
        assert_eq!(
            not_saved(&std::io::ErrorKind::StorageFull.into()),
            "the file could not be saved: the disk is full"
        );
    }
}
