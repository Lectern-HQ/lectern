//! Once, at the first start after History became the transcript files: the entries of the
//! old `history.json` are written into their transcripts' `.json`, their folders remembered,
//! and `history.json` deleted. Safe to run at every start: with no `history.json` it does
//! nothing, and a transcript that already has its block is left as it is.
//!
//! The app's data folder is not protected from other programs, so `history.json` is not
//! trusted: an entry is moved only if its folder is one History reads already (the output
//! folder or one Lectern saved transcripts in) and its name is a plain file name.

use std::path::{Path, PathBuf};

use serde::Deserialize;

use crate::once::each_once;
use crate::steps::save::{self, ABOUT_VERSION, About, SavedFiles};

/// The old history file's name in the app's data folder.
pub const OLD_FILE_NAME: &str = "history.json";

/// One entry of the old `history.json`.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct OldEntry {
    /// When it was added, in milliseconds since 1970: becomes when it was made.
    id: u64,
    /// The lecture's title.
    title: String,
    /// The language code.
    language: String,
    /// The day, `YYYY-MM-DD`.
    date: String,
    /// The length in seconds.
    duration: f64,
    /// The folder its files were saved in.
    folder: PathBuf,
    /// Its files' name without the extension.
    stem: String,
    /// The kept recording's file name, if any.
    media: Option<String>,
}

/// Moves the old `history.json` at `file` into the transcripts' own `.json`, after calling
/// `remember` with each folder that holds one of them. Only entries in one of the `trusted`
/// folders are moved; a transcript that is elsewhere, gone or damaged is passed over, as
/// History passes it over. `history.json` is deleted only once every folder is remembered
/// and every other transcript has its block; otherwise it stays, to try again at the next
/// start. Returns how many entries were passed over for not being in a `trusted` folder.
pub fn move_old_history(
    file: &Path,
    trusted: &[PathBuf],
    mut remember: impl FnMut(&Path) -> Result<(), String>,
) -> Result<usize, String> {
    let text = match std::fs::read_to_string(file) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(0),
        Err(e) => return Err(format!("the old History could not be read: {e}")),
    };
    let old: Vec<OldEntry> = serde_json::from_str(&text)
        .map_err(|e| format!("the old History could not be read: {e}"))?;
    let (in_trusted, untrusted): (Vec<&OldEntry>, Vec<&OldEntry>) =
        old.iter().partition(|e| e.is_in(trusted));
    let present: Vec<&OldEntry> = in_trusted
        .into_iter()
        .filter(|e| e.files().json.is_file())
        .collect();
    let folders = each_once(present.iter().map(|e| e.folder.as_path()));
    folders.into_iter().try_for_each(&mut remember)?;
    let failed = present.iter().find_map(|entry| move_entry(entry).err());
    if let Some(reason) = failed {
        return Err(reason);
    }
    std::fs::remove_file(file)
        .map(|()| untrusted.len())
        .map_err(|e| format!("the old History could not be deleted: {e}"))
}

impl OldEntry {
    /// Its transcript's four files.
    fn files(&self) -> SavedFiles {
        SavedFiles::at(&self.folder, &self.stem)
    }

    /// Whether its files are right in one of the `trusted` folders: its folder is one of
    /// them and its name is a plain file name, which cannot lead out of it.
    fn is_in(&self, trusted: &[PathBuf]) -> bool {
        let plain = Path::new(&self.stem).file_name() == Some(self.stem.as_ref());
        plain && trusted.contains(&self.folder)
    }
}

/// Writes `entry` into its transcript's `.json`, unless that already has its block or
/// cannot be read.
fn move_entry(entry: &OldEntry) -> Result<(), String> {
    let files = entry.files();
    if save::about(&files.json).is_some() || save::read(&files).is_err() {
        return Ok(());
    }
    let about = About {
        version: ABOUT_VERSION,
        made: entry.id,
        title: entry.title.clone(),
        language: entry.language.clone(),
        date: entry.date.clone(),
        duration: entry.duration,
        media: entry.media.clone(),
    };
    save::add_about(&files, &about)
        .map_err(|e| format!("a transcript could not be moved into its own file: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::steps::save::{about_of, write_old_json};
    use crate::testing::TempFolder;

    /// An old `history.json` entry for the transcript `stem` in `folder`.
    fn old_entry(id: u64, folder: &Path, stem: &str) -> serde_json::Value {
        serde_json::json!({"id": id, "title": stem, "language": "fr", "date": "2026-10-14",
            "duration": 90.0, "folder": folder, "stem": stem, "media": null})
    }

    /// Writes an old `history.json` with `entries` in `dir`, and returns its path.
    fn old_history(dir: &Path, entries: &[serde_json::Value]) -> PathBuf {
        let file = dir.join(OLD_FILE_NAME);
        std::fs::write(&file, serde_json::to_string(entries).unwrap()).unwrap();
        file
    }

    #[test]
    fn each_old_entry_moves_into_its_transcript_and_the_old_file_goes() {
        let dir = TempFolder::new("migrate-move");
        let [one, two] = [dir.join("one"), dir.join("two")];
        for folder in [&one, &two] {
            std::fs::create_dir_all(folder).unwrap();
        }
        write_old_json(&SavedFiles::at(&one, "Algebra"));
        write_old_json(&SavedFiles::at(&two, "Physics"));
        let file = old_history(
            &dir,
            &[
                old_entry(1, &one, "Algebra"),
                old_entry(2, &two, "Physics"),
                old_entry(3, &dir.join("gone"), "Chemistry"),
            ],
        );
        let mut remembered = Vec::new();
        let trusted = [one.clone(), two.clone(), dir.join("gone")];
        move_old_history(&file, &trusted, |f| {
            remembered.push(f.to_owned());
            Ok(())
        })
        .unwrap();
        assert_eq!(remembered, [one.clone(), two.clone()]);
        assert!(!file.exists());
        let moved = save::about(&SavedFiles::at(&one, "Algebra").json).unwrap();
        assert_eq!(moved.made, 1);
        assert_eq!(moved.title, "Algebra");
        assert_eq!(moved.version, save::ABOUT_VERSION);
    }

    #[test]
    fn nothing_happens_without_an_old_file_and_a_moved_transcript_is_left_as_it_is() {
        let dir = TempFolder::new("migrate-again");
        let never = |_: &Path| -> Result<(), String> { panic!("no folder to remember") };
        let trusted = [dir.to_path_buf()];
        move_old_history(&dir.join(OLD_FILE_NAME), &trusted, never).unwrap();
        let files = SavedFiles::at(&dir, "Algebra");
        save::write(&dir, "Algebra", &about_of(7, "Newer"), &[], &[]).unwrap();
        let file = old_history(&dir, &[old_entry(1, &dir, "Algebra")]);
        move_old_history(&file, &trusted, |_| Ok(())).unwrap();
        assert_eq!(save::about(&files.json).unwrap().made, 7);
    }

    #[test]
    fn a_damaged_transcript_is_skipped_and_the_others_still_move() {
        let dir = TempFolder::new("migrate-damaged");
        let [one, two] = [dir.join("one"), dir.join("two")];
        for folder in [&one, &two] {
            std::fs::create_dir_all(folder).unwrap();
        }
        let damaged = SavedFiles::at(&one, "Algebra");
        std::fs::write(&damaged.json, "not json").unwrap();
        write_old_json(&SavedFiles::at(&two, "Physics"));
        let file = old_history(
            &dir,
            &[old_entry(1, &one, "Algebra"), old_entry(2, &two, "Physics")],
        );
        let mut remembered = Vec::new();
        move_old_history(&file, &[one, two.clone()], |f| {
            remembered.push(f.to_owned());
            Ok(())
        })
        .unwrap();
        assert!(remembered.contains(&two));
        assert!(!file.exists());
        assert!(save::about(&SavedFiles::at(&two, "Physics").json).is_some());
        assert_eq!(std::fs::read_to_string(&damaged.json).unwrap(), "not json");
    }

    #[cfg(unix)]
    #[test]
    fn the_old_file_stays_when_a_transcript_cannot_be_written_or_a_folder_remembered() {
        use std::os::unix::fs::PermissionsExt;
        let dir = TempFolder::new("migrate-stays");
        let out = dir.join("out");
        std::fs::create_dir(&out).unwrap();
        write_old_json(&SavedFiles::at(&out, "Algebra"));
        let file = old_history(&dir, &[old_entry(1, &out, "Algebra")]);
        let trusted = [out.clone()];
        std::fs::set_permissions(&out, std::fs::Permissions::from_mode(0o500)).unwrap();
        let blocked = move_old_history(&file, &trusted, |_| Ok(()));
        std::fs::set_permissions(&out, std::fs::Permissions::from_mode(0o700)).unwrap();
        assert!(blocked.is_err());
        assert!(file.exists());
        let refused = |_: &Path| Err("the settings could not be saved".to_owned());
        assert!(move_old_history(&file, &trusted, refused).is_err());
        assert!(file.exists());
        std::fs::write(&file, "not json").unwrap();
        assert!(move_old_history(&file, &trusted, |_| Ok(())).is_err());
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "not json");
    }

    #[cfg(unix)]
    #[test]
    fn a_planted_new_file_is_never_written_through() {
        let dir = TempFolder::new("migrate-link");
        let outside = TempFolder::new("migrate-link-outside");
        let victim = outside.join("victim");
        std::fs::write(&victim, "keep me").unwrap();
        let files = SavedFiles::at(&dir, "Algebra");
        write_old_json(&files);
        let planted = dir.join("Algebra.json.new");
        std::os::unix::fs::symlink(&victim, &planted).unwrap();
        let file = old_history(&dir, &[old_entry(1, &dir, "Algebra")]);
        move_old_history(&file, &[dir.to_path_buf()], |_| Ok(())).unwrap();
        assert_eq!(save::about(&files.json).unwrap().made, 1);
        assert_eq!(std::fs::read_to_string(&victim).unwrap(), "keep me");
        assert!(planted.is_symlink(), "the planted link is left alone");
    }

    #[test]
    fn only_folders_the_user_chose_are_trusted() {
        let dir = TempFolder::new("migrate-trusted");
        let [chosen, planted] = [dir.join("chosen"), dir.join("planted")];
        for folder in [&chosen, &planted] {
            std::fs::create_dir_all(folder).unwrap();
        }
        let elsewhere = SavedFiles::at(&planted, "Algebra");
        write_old_json(&elsewhere);
        write_old_json(&SavedFiles::at(&dir, "Physics"));
        let file = old_history(
            &dir,
            &[
                old_entry(1, &planted, "Algebra"),
                old_entry(2, &chosen, "../Physics"),
            ],
        );
        let never = |_: &Path| -> Result<(), String> { panic!("no folder to remember") };
        assert_eq!(
            move_old_history(&file, &[chosen], never),
            Ok(2),
            "both passed over"
        );
        assert!(!file.exists());
        assert_eq!(save::about(&elsewhere.json), None, "left as it was");
        assert_eq!(save::about(&SavedFiles::at(&dir, "Physics").json), None);
    }
}
