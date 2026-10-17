//! The History screen: the transcripts made before, listed, opened and deleted by id only.
//! The window never gets or passes a path.

use tauri::{AppHandle, Manager, Runtime};

use crate::finished::Finished;
use crate::history::{History, Row};
use crate::job::Transcript;
use crate::places;

/// The transcripts made before, newest first.
#[tauri::command]
pub fn history_rows<R: Runtime>(app: AppHandle<R>) -> Result<Vec<Row>, String> {
    app.state::<History>().rows()
}

/// The transcript with `id`, read back from its files. It becomes the one Export and Show
/// in Finder act on, as a transcript just made does.
#[tauri::command]
pub fn open_history<R: Runtime>(app: AppHandle<R>, id: u64) -> Result<Transcript, String> {
    let entry = app.state::<History>().entry(id)?;
    let transcript = entry.transcript(places::shown_path(&app, &entry.folder))?;
    app.state::<Finished>().set(transcript.files.clone());
    Ok(transcript)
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
    fn an_opened_transcript_is_the_one_exported_and_deleting_it_lists_the_rest() {
        let dir = TempFolder::new("history-commands");
        let app = crate::settings::tests::app();
        app.manage(History::at(dir.join("history.json")));
        app.manage(Finished::default());
        let handle = app.handle().clone();
        let history = app.state::<History>();
        history.add(&saved(&dir, "Algebra")).unwrap();
        history.add(&saved(&dir, "Physics")).unwrap();
        let rows = history_rows(handle.clone()).unwrap();
        let opened = open_history(handle.clone(), rows[1].id).unwrap();
        assert_eq!(opened.title, "Algebra");
        assert_eq!(opened.folder, dir.display().to_string());
        let exported = app.state::<Finished>().file("txt").unwrap();
        assert_eq!(exported, dir.join("2026-10-14 Algebra.txt"));
        let left = delete_history(handle.clone(), rows[0].id).unwrap();
        assert_eq!(left, rows[1..]);
        assert!(open_history(handle, rows[0].id).is_err());
    }
}
