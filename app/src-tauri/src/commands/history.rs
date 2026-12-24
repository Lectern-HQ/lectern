//! The lectures on the home page: the transcripts made before, listed, opened and deleted by id only.
//! The window never gets or passes a path.

use tauri::{AppHandle, Runtime};

use super::off_main;
use crate::history::{self, Row, Unread};
use crate::job::Transcript;
use crate::places;

/// The transcripts made before, newest first, read on a worker thread: each one's file is
/// read, which must not hold up the window as History grows.
#[tauri::command]
pub async fn history_rows<R: Runtime>(app: AppHandle<R>) -> Result<Vec<Row>, String> {
    off_main(&app, |app| Ok(history::rows(&history::folders(app)?))).await?
}

/// The folders whose transcripts are missing from [`history_rows`], as they cannot be read. On a
/// worker thread: macOS can hold the read until the user answers its question.
#[tauri::command]
pub async fn unread_folders<R: Runtime>(app: AppHandle<R>) -> Result<Vec<Unread>, String> {
    off_main(&app, history::unread).await?
}

/// The transcript with `id`, read back from its files on a worker thread: finding it reads
/// every transcript's file, which must not hold up the window. Export and Show in Finder name it
/// by the same id.
#[tauri::command]
pub async fn open_history<R: Runtime>(app: AppHandle<R>, id: u64) -> Result<Transcript, String> {
    off_main(&app, move |app| {
        let entry = history::entry(&history::folders(app)?, id)?;
        entry.transcript(places::shown_path(app, entry.folder()))
    })
    .await?
}

/// Deletes the transcript with `id` (its four files; a kept recording stays) and returns
/// the transcripts left.
#[tauri::command]
pub fn delete_history<R: Runtime>(app: AppHandle<R>, id: u64) -> Result<Vec<Row>, String> {
    history::delete(&history::folders(&app)?, id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::history::tests::saved;
    use crate::settings;
    use crate::testing::TempFolder;

    #[test]
    fn a_transcript_opens_by_id_and_deleting_it_lists_the_rest() {
        let dir = TempFolder::new("history-commands");
        let earlier = dir.join("earlier");
        let app = settings::tests::app();
        let handle = app.handle().clone();
        settings::choose_output_folder(&handle, &dir).unwrap();
        settings::remember_history_folder(&handle, &earlier).unwrap();
        saved(&earlier, 1, "Algebra");
        saved(&dir, 2, "Physics");
        let rows = tauri::async_runtime::block_on(history_rows(handle.clone())).unwrap();
        assert_eq!(rows.iter().map(|r| r.id).collect::<Vec<_>>(), [2, 1]);
        let open = |id| tauri::async_runtime::block_on(open_history(handle.clone(), id));
        let opened = open(1).unwrap();
        assert_eq!(opened.title, "Algebra");
        assert_eq!(opened.folder, earlier.display().to_string());
        assert_eq!(opened.history_id, 1);
        assert_eq!(delete_history(handle.clone(), 2).unwrap(), rows[1..]);
        assert!(open(2).is_err());
    }
}
