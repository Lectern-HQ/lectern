//! The transcripts made before, for the list on the home page: the transcript files themselves.
//! Every `.json` with Lectern's block (see `steps/save/stored.rs`) at the top of a folder
//! transcripts were saved in is one; nothing else is kept. Read by Rust only: the window gets
//! rows without paths and names a transcript by its id, the time it was made.

mod migrate;

use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::{AppHandle, Runtime};

use crate::job::{Saved, Transcript};
use crate::once::{each_once, each_once_by};
use crate::places;
use crate::settings;
use crate::steps::save::{self, About, SavedFiles};

/// Moves the old `history.json` in `app`'s data folder into the transcripts' own `.json`,
/// once, for the transcripts in the [`folders`] History reads already. Never stops the app
/// from opening: if it fails, the reason is printed and it is tried again at the next start.
pub fn move_old_history_at_start<R: Runtime>(app: &AppHandle<R>) {
    let moved = places::data_dir(app).and_then(|dir| {
        migrate::move_old_history(
            &dir.join(migrate::OLD_FILE_NAME),
            &folders(app)?,
            |folder| settings::remember_history_folder(app, folder),
        )
    });
    match moved {
        Ok(0) => {}
        Ok(skipped) => {
            eprintln!("History: {skipped} old entries were outside History's folders, not moved");
        }
        Err(reason) => eprintln!("History could not be moved over: {reason}"),
    }
}

/// One transcript found in a folder: what its `.json` says, and its files.
#[derive(Debug, Clone, PartialEq)]
pub struct Entry {
    /// What Lectern knows about it.
    pub about: About,
    /// Its four files.
    pub files: SavedFiles,
}

impl Entry {
    /// The folder its files are in.
    pub fn folder(&self) -> &Path {
        self.files.folder()
    }

    /// The transcript read back from its files, for the window; `folder_shown` is its
    /// folder as the window shows it.
    pub fn transcript(&self, folder_shown: String) -> Result<Transcript, String> {
        let (segments, silences) = save::read(&self.files)
            .map_err(|e| format!("this transcript's files could not be read: {e}"))?;
        Ok(Transcript::from_saved(Saved {
            about: self.about.clone(),
            folder: folder_shown,
            files: self.files.clone(),
            segments,
            silences,
        }))
    }

    /// Its file of `format`, if it is a format to export.
    pub fn file(&self, format: &str) -> Result<PathBuf, String> {
        self.files
            .exported(format)
            .map(PathBuf::from)
            .ok_or_else(|| format!("{format} is not a format to export"))
    }
}

/// One line of the list on the home page: no paths.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Row {
    /// When it was made, in milliseconds since 1970: its id, to open, export or delete it.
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
            id: entry.about.made,
            title: entry.about.title.clone(),
            language: entry.about.language.clone(),
            date: entry.about.date.clone(),
            duration: entry.about.duration,
        }
    }
}

/// The folders History reads: where transcripts go now, then every folder Lectern saved
/// transcripts in before, each once.
pub fn folders<R: Runtime>(app: &AppHandle<R>) -> Result<Vec<PathBuf>, String> {
    let now = places::output_dir(app)?;
    let before = settings::history_folders(app);
    Ok(each_once(std::iter::once(now).chain(before)))
}

/// A folder with the user's transcripts that Lectern cannot read, so the home page says why they
/// are not listed.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Unread {
    /// The folder, as the window shows it.
    pub folder: String,
    /// Whether the system refuses Lectern the folder (on macOS after "Don't Allow"); else it is
    /// not there: moved, renamed, deleted, or on a disk that is not connected.
    pub refused: bool,
}

/// Those of the [`folders`] the home page names, as they cannot be read. One the system refuses
/// always is: it is there, and the user can allow it. One that is not there is only while it is
/// where the user's transcripts should be ([`places::expected_dir`]), so a folder deleted long
/// ago is passed over once another is chosen in Settings.
pub fn unread<R: Runtime>(app: &AppHandle<R>) -> Result<Vec<Unread>, String> {
    let expected = places::expected_dir(app)?;
    let all = each_once(folders(app)?.into_iter().chain(expected.clone()));
    let unread = all.iter().filter_map(|folder| {
        let error = std::fs::read_dir(folder).err()?;
        let refused = error.kind() == ErrorKind::PermissionDenied;
        (refused || expected.as_ref() == Some(folder)).then(|| Unread {
            folder: places::shown_path(app, folder),
            refused,
        })
    });
    Ok(unread.collect())
}

/// Every transcript in `folders`, newest first. Only the top of each folder is read; a
/// folder that is gone, and a `.json` that is not Lectern's or is damaged, are passed over.
/// The same transcript in two folders is listed once, from the first folder.
pub fn entries(folders: &[PathBuf]) -> Vec<Entry> {
    let all = folders.iter().flat_map(|folder| in_folder(folder));
    let mut found = each_once_by(all, |entry| entry.about.made);
    found.sort_by_key(|e| std::cmp::Reverse(e.about.made));
    found
}

/// The transcripts at the top of `folder`; none if it cannot be read, which [`unread`] tells.
fn in_folder(folder: &Path) -> Vec<Entry> {
    let Ok(listing) = std::fs::read_dir(folder) else {
        return Vec::new();
    };
    listing
        .filter_map(|item| item.ok().map(|i| i.path()))
        .filter(|path| path.is_file())
        .filter_map(|path| {
            let files = SavedFiles::of_json(&path)?;
            Some(Entry {
                about: save::about(&files.json)?,
                files,
            })
        })
        .collect()
}

/// The rows of every transcript in `folders`, newest first.
pub fn rows(folders: &[PathBuf]) -> Vec<Row> {
    entries(folders).iter().map(Row::from).collect()
}

/// The transcript in `folders` made at `id`.
pub fn entry(folders: &[PathBuf], id: u64) -> Result<Entry, String> {
    entries(folders)
        .into_iter()
        .find(|e| e.about.made == id)
        .ok_or_else(|| "this transcript's files can no longer be found".to_owned())
}

/// Deletes the transcript made at `id`: its four files. A kept recording stays. Returns the
/// rows left.
pub fn delete(folders: &[PathBuf], id: u64) -> Result<Vec<Row>, String> {
    save::remove(&entry(folders, id)?.files)
        .map_err(|e| format!("the transcript's files could not be deleted: {e}"))?;
    Ok(rows(folders))
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::steps::save::{about_of, write_old_json};
    use crate::steps::transcribe::Segment;
    use crate::testing::{Refused, TempFolder};

    /// A transcript made at `made`, titled `title`, saved in `dir` as a job leaves it.
    pub(crate) fn saved(dir: &Path, made: u64, title: &str) -> Transcript {
        let segments = vec![Segment {
            start: 0.0,
            end: 90.0,
            text: "Hello.".into(),
        }];
        let about = about_of(made, title);
        let stem = format!("2026-10-14 {title}");
        let files = save::write(dir, &stem, &about, &segments, &[]).unwrap();
        Transcript::from_saved(Saved {
            about,
            folder: "~/Out".into(),
            files,
            segments,
            silences: vec![],
        })
    }

    /// The titles of `rows`, in order.
    fn titles(rows: &[Row]) -> Vec<&str> {
        rows.iter().map(|r| r.title.as_str()).collect()
    }

    #[test]
    fn transcripts_in_every_folder_are_listed_newest_first_without_paths() {
        let dir = TempFolder::new("history-list");
        let [now, before] = [dir.join("now"), dir.join("before")];
        assert_eq!(rows(&[now.clone(), before.clone()]), []);
        saved(&now, 1, "Algebra");
        saved(&before, 3, "Physics");
        saved(&now, 2, "Chemistry");
        let listed = rows(&[now, before]);
        assert_eq!(titles(&listed), ["Physics", "Chemistry", "Algebra"]);
        assert_eq!(
            serde_json::to_value(&listed[0]).unwrap(),
            serde_json::json!({"id": 3, "title": "Physics", "language": "fr", "date": "2026-10-14", "duration": 90.0})
        );
    }

    #[test]
    fn only_lecterns_transcripts_at_the_top_of_a_folder_are_listed() {
        let dir = TempFolder::new("history-foreign");
        saved(&dir, 1, "Algebra");
        std::fs::write(dir.join("notes.json"), r#"{"segments":[],"silences":[]}"#).unwrap();
        std::fs::write(dir.join("notes.txt"), "mine").unwrap();
        std::fs::write(dir.join("broken.json"), "not json").unwrap();
        std::fs::create_dir(dir.join("folder.json")).unwrap();
        saved(&dir.join("inside"), 2, "Physics");
        write_old_json(&SavedFiles::at(&dir, "old"));
        let folders = [dir.to_path_buf(), dir.join("gone")];
        assert_eq!(titles(&rows(&folders)), ["Algebra"]);
        assert!(entry(&folders, 2).is_err());
        assert_eq!(
            std::fs::read_to_string(dir.join("broken.json")).unwrap(),
            "not json"
        );
        assert_eq!(
            std::fs::read_to_string(dir.join("notes.txt")).unwrap(),
            "mine"
        );
    }

    /// The folders the home page of `app` names: how each is shown, and whether it is refused.
    fn named<R: Runtime>(app: &AppHandle<R>) -> Vec<(String, bool)> {
        let unread = unread(app).unwrap();
        unread.into_iter().map(|u| (u.folder, u.refused)).collect()
    }

    #[test]
    fn a_folder_the_system_refuses_is_named_and_the_others_are_still_listed() {
        let dir = TempFolder::new("history-refused");
        let [now, before] = [dir.join("now"), dir.join("before")];
        saved(&now, 1, "Algebra");
        saved(&before, 2, "Physics");
        let app = settings::tests::app();
        let handle = app.handle();
        settings::choose_output_folder(handle, &now).unwrap();
        settings::remember_history_folder(handle, &before).unwrap();
        assert_eq!(named(handle), []);
        for (refused, other) in [(&before, "Algebra"), (&now, "Physics")] {
            let _refused = Refused::new(refused);
            let shown = places::shown_path(handle, refused);
            assert_eq!(named(handle), [(shown, true)]);
            assert_eq!(titles(&rows(&folders(handle).unwrap())), [other]);
        }
        assert_eq!(named(handle), []);
    }

    #[test]
    fn a_folder_that_is_gone_is_named_until_it_is_back_or_another_is_chosen() {
        let dir = TempFolder::new("history-gone");
        let [chosen, renamed] = [dir.join("chosen"), dir.join("renamed")];
        saved(&chosen, 1, "Algebra");
        let app = settings::tests::app();
        let handle = app.handle();
        settings::choose_output_folder(handle, &chosen).unwrap();
        settings::remember_history_folder(handle, &chosen).unwrap();
        std::fs::rename(&chosen, &renamed).unwrap();
        let shown = places::shown_path(handle, &chosen);
        assert_eq!(named(handle), [(shown, false)]);
        std::fs::rename(&renamed, &chosen).unwrap();
        assert_eq!(named(handle), []);
        std::fs::rename(&chosen, &renamed).unwrap();
        settings::choose_output_folder(handle, &renamed).unwrap();
        assert_eq!(named(handle), [], "the old folder is not named forever");
        assert_eq!(titles(&rows(&folders(handle).unwrap())), ["Algebra"]);
    }

    /// Only looks for the default folder of the test app, which is never made.
    #[test]
    fn the_default_folder_is_named_only_once_a_transcript_was_saved_there() {
        let app = settings::tests::app();
        let handle = app.handle();
        let default = places::output_dir(handle).unwrap();
        assert!(!default.exists());
        assert_eq!(named(handle), [], "a new user has no folder yet");
        settings::remember_history_folder(handle, &default).unwrap();
        let shown = places::output_shown(handle).unwrap();
        assert_eq!(named(handle), [(shown, false)]);
    }

    #[test]
    fn the_same_transcript_in_two_folders_is_listed_once_from_the_first() {
        let dir = TempFolder::new("history-copy");
        let [first, second] = [dir.join("first"), dir.join("second")];
        saved(&first, 1, "Algebra");
        saved(&second, 1, "Algebra");
        let folders = [first.clone(), second.clone()];
        assert_eq!(rows(&folders).len(), 1);
        assert_eq!(entry(&folders, 1).unwrap().folder(), first);
        delete(&folders, 1).unwrap();
        assert_eq!(entry(&folders, 1).unwrap().folder(), second);
    }

    #[test]
    fn a_transcript_opens_from_its_files_and_one_moved_away_is_left_out() {
        let dir = TempFolder::new("history-open");
        let made = saved(&dir, 5, "Algebra");
        let folders = [dir.to_path_buf()];
        let found = entry(&folders, 5).unwrap();
        assert_eq!(found.folder(), &*dir);
        assert_eq!(found.transcript("~/Out".into()).unwrap(), made);
        assert_eq!(found.file("srt").unwrap(), found.files.srt);
        assert!(found.file("json").is_err());
        assert!(entry(&folders, 7).is_err());
        std::fs::remove_file(&found.files.json).unwrap();
        assert_eq!(rows(&folders), []);
        assert!(found.transcript("~".into()).is_err());
    }

    #[test]
    fn deleting_removes_the_four_files_and_keeps_the_recording() {
        let dir = TempFolder::new("history-delete");
        saved(&dir, 1, "Algebra");
        saved(&dir, 2, "Physics");
        let folders = [dir.to_path_buf()];
        let files = entry(&folders, 2).unwrap().files;
        let recording = dir.join("2026-10-14 Physics.mp4");
        std::fs::write(&recording, b"video").unwrap();
        assert_eq!(titles(&delete(&folders, 2).unwrap()), ["Algebra"]);
        assert!(files.all().iter().all(|f| !f.exists()));
        assert!(recording.exists());
        assert!(delete(&folders, 2).is_err());
    }

    #[test]
    fn a_transcript_whose_files_cannot_be_deleted_is_an_error() {
        let dir = TempFolder::new("history-stuck");
        saved(&dir, 1, "Algebra");
        let folders = [dir.to_path_buf()];
        let files = entry(&folders, 1).unwrap().files;
        std::fs::remove_file(&files.txt).unwrap();
        std::fs::create_dir(&files.txt).unwrap();
        std::fs::write(files.txt.join("inside"), b"x").unwrap();
        assert!(delete(&folders, 1).is_err());
    }
}
