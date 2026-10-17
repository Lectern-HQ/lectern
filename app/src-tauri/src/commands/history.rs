//! The History screen: the transcripts made before, listed, opened and deleted by id only.
//! The window never gets or passes a path.

use tauri::{AppHandle, Manager, Runtime};

use crate::history::{History, Row};
use crate::job::Transcript;
use crate::places;

/// The transcripts made before, newest first.
#[tauri::command]
pub fn history_rows<R: Runtime>(app: AppHandle<R>) -> Result<Vec<Row>, String> {
    app.state::<History>().rows()
}

/// The transcript with `id`, read back from its files. Export and Show in Finder name it
/// by the same id; the last job's transcript is not changed.
#[tauri::command]
pub fn open_history<R: Runtime>(app: AppHandle<R>, id: u64) -> Result<Transcript, String> {
    let entry = app.state::<History>().entry(id)?;
    entry.transcript(places::shown_path(&app, &entry.folder))
}

/// Deletes the transcript with `id` (its four files; a kept recording stays) and returns
/// the transcripts left.
#[tauri::command]
pub fn delete_history<R: Runtime>(app: AppHandle<R>, id: u64) -> Result<Vec<Row>, String> {
    app.state::<History>().delete(id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::history::tests::saved;
    use crate::testing::TempFolder;

    #[test]
    fn a_transcript_opens_by_id_and_deleting_it_lists_the_rest() {
        let dir = TempFolder::new("history-commands");
        let app = crate::settings::tests::app();
        app.manage(History::at(dir.join("history.json")));
        let handle = app.handle().clone();
        let history = app.state::<History>();
        history.add(&saved(&dir, "Algebra")).unwrap();
        history.add(&saved(&dir, "Physics")).unwrap();
        let rows = history_rows(handle.clone()).unwrap();
        let opened = open_history(handle.clone(), rows[1].id).unwrap();
        assert_eq!(opened.title, "Algebra");
        assert_eq!(opened.folder, dir.display().to_string());
        assert_eq!(opened.history_id, Some(rows[1].id));
        let left = delete_history(handle.clone(), rows[0].id).unwrap();
        assert_eq!(left, rows[1..]);
        assert!(open_history(handle, rows[0].id).is_err());
    }
}
