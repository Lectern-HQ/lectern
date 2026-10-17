//! The transcripts made before, for the History screen: kept in `history.json` in the
//! app's data folder, read and written by Rust only. The window gets rows without paths,
//! and opens, exports or deletes a transcript by its id.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use crate::job::{Saved, Transcript};
use crate::places;
use crate::steps::save::{self, SavedFiles};
use crate::system::lock::lock;

/// The history file's name in the app's data folder.
const FILE_NAME: &str = "history.json";

/// One transcript in the history file. Its files are rebuilt from `folder` and `stem`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    /// Its number: when it was added, in milliseconds since 1970, and always above the
    /// ids before it, so an id is never used again for another transcript.
    pub id: u64,
    /// The lecture's title.
    pub title: String,
    /// The language code it was made in.
    pub language: String,
    /// The day it was made, `YYYY-MM-DD`.
    pub date: String,
    /// How long the recording runs, in seconds.
    pub duration: f64,
    /// The folder its files were saved in.
    pub folder: PathBuf,
    /// Its files' name without the extension.
    pub stem: String,
    /// The kept recording's file name, if any.
    pub media: Option<String>,
}

impl Entry {
    /// Its four files.
    pub fn files(&self) -> SavedFiles {
        SavedFiles::at(&self.folder, &self.stem)
    }

    /// The transcript read back from its files, for the window; `folder_shown` is its
    /// folder as the window shows it.
    pub fn transcript(&self, folder_shown: String) -> Result<Transcript, String> {
        let files = self.files();
        let (segments, silences) = save::read(&files)
            .map_err(|e| format!("this transcript's files could not be read: {e}"))?;
        let transcript = Transcript::from_saved(Saved {
            title: self.title.clone(),
            language: self.language.clone(),
            date: self.date.clone(),
            folder: folder_shown,
            media: self.media.clone(),
            files,
            segments,
            silences,
        });
        Ok(Transcript {
            history_id: Some(self.id),
            ..transcript
        })
    }
}

/// One line of the History screen: no paths.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Row {
    /// The entry's id, to open, export or delete it.
    pub id: u64,
    /// The lecture's title.
    pub title: String,
    /// The language code.
    pub language: String,
    /// The day, `YYYY-MM-DD`.
    pub date: String,
    /// The length in seconds.
    pub duration: f64,
}

impl From<&Entry> for Row {
    fn from(entry: &Entry) -> Self {
        Self {
            id: entry.id,
            title: entry.title.clone(),
            language: entry.language.clone(),
            date: entry.date.clone(),
            duration: entry.duration,
        }
    }
}

/// The history file, one reader or writer at a time.
pub struct History {
    /// Where `history.json` is.
    file: PathBuf,
    /// Held while the file is read and written again.
    busy: Mutex<()>,
}

impl History {
    /// The history kept in `file`, which need not exist yet.
    pub fn at(file: PathBuf) -> Self {
        Self {
            file,
            busy: Mutex::new(()),
        }
    }

    /// The history of `app`, in its data folder.
    pub fn of<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> Result<Self, String> {
        places::data_dir(app).map(|dir| Self::at(dir.join(FILE_NAME)))
    }

    /// Adds a new transcript, with a new id, and returns that id.
    pub fn add(&self, transcript: &Transcript) -> Result<u64, String> {
        let _busy = lock(&self.busy);
        let entries = self.load()?;
        let after_last = entries
            .iter()
            .map(|e| e.id.saturating_add(1))
            .max()
            .unwrap_or(0);
        let id = now_millis().max(after_last);
        let added = entry_for(id, transcript)?;
        self.store(&[entries, vec![added]].concat())?;
        Ok(id)
    }

    /// The transcripts whose files are still there, newest first. One the user moved or
    /// deleted in the Finder is left out.
    pub fn rows(&self) -> Result<Vec<Row>, String> {
        let _busy = lock(&self.busy);
        let entries = self.load()?;
        Ok(entries
            .iter()
            .rev()
            .filter(|e| e.files().json.is_file())
            .map(Row::from)
            .collect())
    }

    /// The entry with `id`.
    pub fn entry(&self, id: u64) -> Result<Entry, String> {
        let _busy = lock(&self.busy);
        self.load()?
            .into_iter()
            .find(|e| e.id == id)
            .ok_or_else(|| "this transcript is no longer in History".to_owned())
    }

    /// Deletes the transcript with `id`: its four files, then its entry. A kept recording
    /// stays. Returns the rows left.
    pub fn delete(&self, id: u64) -> Result<Vec<Row>, String> {
        let entry = self.entry(id)?;
        save::remove(&entry.files())
            .map_err(|e| format!("the transcript's files could not be deleted: {e}"))?;
        {
            let _busy = lock(&self.busy);
            let left: Vec<Entry> = self.load()?.into_iter().filter(|e| e.id != id).collect();
            self.store(&left)?;
        }
        self.rows()
    }

    /// Every entry, oldest first; none if the file does not exist yet.
    fn load(&self) -> Result<Vec<Entry>, String> {
        let text = match std::fs::read_to_string(&self.file) {
            Ok(text) => text,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
            Err(e) => return Err(format!("History could not be read: {e}")),
        };
        serde_json::from_str(&text).map_err(|e| format!("History could not be read: {e}"))
    }

    /// Writes `entries` to a new file next to the history file, then puts it in its place,
    /// so a crash never leaves half a file.
    fn store(&self, entries: &[Entry]) -> Result<(), String> {
        let failed = |e: std::io::Error| format!("History could not be saved: {e}");
        if let Some(dir) = self.file.parent() {
            std::fs::create_dir_all(dir).map_err(failed)?;
        }
        let json = serde_json::to_string_pretty(entries).expect("entries always serialise");
        let fresh = self.file.with_extension("json.new");
        std::fs::write(&fresh, json).map_err(failed)?;
        std::fs::rename(&fresh, &self.file).map_err(failed)
    }
}

/// The time now in milliseconds since 1970.
fn now_millis() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
}

/// The entry numbered `id` for a transcript just saved.
fn entry_for(id: u64, transcript: &Transcript) -> Result<Entry, String> {
    let txt: &Path = &transcript.files.txt;
    let folder = txt.parent().ok_or("the transcript has no folder")?;
    let stem = txt.file_stem().ok_or("the transcript has no file name")?;
    Ok(Entry {
        id,
        title: transcript.title.clone(),
        language: transcript.language.clone(),
        date: transcript.date.clone(),
        duration: transcript.duration,
        folder: folder.to_owned(),
        stem: stem.to_string_lossy().into_owned(),
        media: transcript.media.clone(),
    })
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::steps::transcribe::Segment;
    use crate::testing::TempFolder;

    /// A transcript saved in `dir` as `title`, as a job leaves it.
    pub(crate) fn saved(dir: &Path, title: &str) -> Transcript {
        let segments = vec![Segment {
            start: 0.0,
            end: 90.0,
            text: "Hello.".into(),
        }];
        let files = save::write(dir, &format!("2026-10-14 {title}"), &segments, &[]).unwrap();
        Transcript::from_saved(Saved {
            title: title.into(),
            language: "fr".into(),
            date: "2026-10-14".into(),
            folder: "~/Out".into(),
            media: None,
            files,
            segments,
            silences: vec![],
        })
    }

    #[test]
    fn transcripts_are_listed_newest_first_without_paths() {
        let dir = TempFolder::new("history-list");
        let history = History::at(dir.join("data/history.json"));
        assert_eq!(history.rows().unwrap(), []);
        history.add(&saved(&dir, "Algebra")).unwrap();
        let added = history.add(&saved(&dir, "Physics")).unwrap();
        let rows = history.rows().unwrap();
        assert_eq!(rows[0].id, added);
        let titles: Vec<&str> = rows.iter().map(|r| r.title.as_str()).collect();
        assert_eq!(titles, ["Physics", "Algebra"]);
        let json = serde_json::to_value(&rows[0]).unwrap();
        assert_eq!(
            json,
            serde_json::json!({"id": rows[0].id, "title": "Physics", "language": "fr", "date": "2026-10-14", "duration": 90.0})
        );
    }

    #[test]
    fn a_transcript_opens_from_its_files_and_one_moved_away_is_left_out() {
        let dir = TempFolder::new("history-open");
        let history = History::at(dir.join("history.json"));
        history.add(&saved(&dir, "Algebra")).unwrap();
        let id = history.rows().unwrap()[0].id;
        let opened = history
            .entry(id)
            .unwrap()
            .transcript("~/Out".into())
            .unwrap();
        assert_eq!(opened.history_id, Some(id));
        assert_eq!(
            Transcript {
                history_id: None,
                ..opened
            },
            saved(&dir, "Algebra")
        );
        assert!(history.entry(7).is_err());
        std::fs::remove_file(history.entry(id).unwrap().files().json).unwrap();
        assert_eq!(history.rows().unwrap(), []);
        assert!(history.entry(id).unwrap().transcript("~".into()).is_err());
    }

    #[test]
    fn deleting_removes_the_files_and_the_entry_and_ids_are_not_reused() {
        let dir = TempFolder::new("history-delete");
        let history = History::at(dir.join("history.json"));
        history.add(&saved(&dir, "Algebra")).unwrap();
        history.add(&saved(&dir, "Physics")).unwrap();
        let [newest, oldest] = [0, 1].map(|n| history.rows().unwrap()[n].id);
        assert!(newest > oldest);
        let files = history.entry(newest).unwrap().files();
        let left = history.delete(newest).unwrap();
        assert_eq!(left.len(), 1);
        assert!(!files.txt.exists());
        assert!(history.delete(newest).is_err());
        history.add(&saved(&dir, "Chemistry")).unwrap();
        assert!(history.rows().unwrap()[0].id > newest);
    }

    #[test]
    fn an_id_is_above_every_id_before_it_even_when_the_clock_is_behind() {
        let dir = TempFolder::new("history-clock");
        let file = dir.join("history.json");
        let ahead = Entry {
            id: u64::MAX - 1,
            ..entry_for(1, &saved(&dir, "Algebra")).unwrap()
        };
        std::fs::write(&file, serde_json::to_string(&[ahead]).unwrap()).unwrap();
        let history = History::at(file);
        history.add(&saved(&dir, "Physics")).unwrap();
        assert_eq!(history.rows().unwrap()[0].id, u64::MAX);
    }

    #[test]
    fn a_damaged_history_file_is_an_error_and_is_not_replaced() {
        let dir = TempFolder::new("history-damaged");
        let file = dir.join("history.json");
        std::fs::write(&file, "not json").unwrap();
        let history = History::at(file.clone());
        assert!(
            history
                .rows()
                .unwrap_err()
                .starts_with("History could not be read")
        );
        assert!(history.add(&saved(&dir, "Algebra")).is_err());
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "not json");
        std::fs::remove_file(&file).unwrap();
        std::fs::create_dir(&file).unwrap();
        assert!(history.rows().is_err());
    }

    #[test]
    fn a_history_that_cannot_be_saved_or_a_transcript_without_a_folder_is_an_error() {
        let dir = TempFolder::new("history-unsaved");
        std::fs::write(dir.join("blocked"), b"a file, not a folder").unwrap();
        let history = History::at(dir.join("blocked/history.json"));
        assert!(history.add(&saved(&dir, "Algebra")).is_err());
        let mut nowhere = saved(&dir, "Physics");
        nowhere.files.txt = PathBuf::from("/");
        assert!(entry_for(1, &nowhere).is_err());
    }
}
