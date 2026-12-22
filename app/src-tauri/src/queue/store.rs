//! The waiting lectures on disk, so a quit or a crash loses none. Their links can hold private
//! access tokens, so the file is in a folder of its own that only the user's account can read,
//! is replaced whole at each change, and is deleted once nothing waits. Nothing read from it
//! is ever printed, not even by an error.

use std::ffi::OsStr;
use std::fs::File;
use std::io::{self, ErrorKind, Write};
use std::path::PathBuf;

use super::lecture::Lecture;
use crate::system::own_dir::OwnDir;
use crate::system::{new_file, work};

/// The list's file, in its own folder.
const FILE: &str = "waiting.json";

/// Where the waiting lectures are saved.
pub struct Store {
    /// The private folder that holds only the list's file.
    dir: PathBuf,
}

impl Store {
    /// The store in the folder `dir`, made at the first save.
    pub fn new(dir: PathBuf) -> Self {
        Self { dir }
    }

    /// The list's file.
    fn file(&self) -> PathBuf {
        self.dir.join(FILE)
    }

    /// Saves `lectures` in place of those saved before; with none, deletes the file.
    pub fn save(&self, lectures: &[&Lecture]) -> io::Result<()> {
        if lectures.is_empty() {
            return match std::fs::remove_file(self.file()) {
                Err(e) if e.kind() != ErrorKind::NotFound => Err(e),
                _ => Ok(()),
            };
        }
        work::create_private_dir(&self.dir)?;
        let text = serde_json::to_vec(lectures)?;
        new_file::replace(&self.file(), |mut file| {
            make_private(&file)?;
            file.write_all(&text)?;
            // On the disk before it takes the old file's place, even if the power fails.
            file.sync_all()
        })
    }

    /// The lectures saved, in order, after removing what a crash while saving left. A missing or
    /// unreadable list is an empty one. So is a damaged one, which is deleted, and an entry no
    /// job would take is left out and deleted. Each is printed, never the content.
    pub fn load(&self) -> Vec<Lecture> {
        if let Err(reason) = self.remove_leftovers() {
            eprintln!("An unfinished save of the list of lectures could not be removed: {reason}");
        }
        let text = match std::fs::read(self.file()) {
            Ok(text) => text,
            Err(e) if e.kind() == ErrorKind::NotFound => {
                eprintln!("No list of lectures is saved: it starts empty.");
                return Vec::new();
            }
            Err(reason) => {
                eprintln!(
                    "The saved list of lectures could not be read, it starts empty: {reason}"
                );
                return Vec::new();
            }
        };
        // The parser's own error can quote the content, so it is dropped here.
        let saved: Option<Vec<Lecture>> = serde_json::from_slice(&text).ok();
        let damaged = saved.is_none();
        let saved = saved.unwrap_or_default();
        let usable: Vec<Lecture> = saved
            .iter()
            .filter(|l| l.check().is_ok())
            .cloned()
            .collect();
        if damaged || usable.len() < saved.len() {
            eprintln!("The saved list of lectures was damaged: what could not be used is deleted.");
            if let Err(reason) = self.save(&usable.iter().collect::<Vec<_>>()) {
                eprintln!("The damaged list of lectures could not be replaced: {reason}");
            }
        }
        usable
    }

    /// Removes everything in the folder but the list's file: a new list a crash left before it
    /// took its place holds links too.
    fn remove_leftovers(&self) -> io::Result<()> {
        let Some(folder) = OwnDir::open(&self.dir)? else {
            return Ok(());
        };
        for (name, kind) in folder.entries()? {
            if name != OsStr::new(FILE) {
                folder.remove(&name, kind)?;
            }
        }
        Ok(())
    }
}

/// Lets only the user's account read `file`. On Windows the app's data folder already does.
fn make_private(file: &File) -> io::Result<()> {
    #[cfg(unix)]
    file.set_permissions(std::os::unix::fs::PermissionsExt::from_mode(0o600))?;
    #[cfg(not(unix))]
    let _ = file;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::super::lecture::tests::lecture;
    use super::*;
    use crate::testing::TempFolder;

    #[test]
    fn the_list_is_read_back_in_order_and_its_file_goes_with_the_last_lecture() {
        let dir = TempFolder::new("queue-store");
        let store = Store::new(dir.join("queue"));
        let [one, two] = [lecture("one"), lecture("two")];
        store.save(&[]).unwrap();
        store.save(&[&two, &one]).unwrap();
        assert_eq!(store.load(), [two.clone(), one]);
        store.save(&[&two]).unwrap();
        assert!(
            !std::fs::read_to_string(store.file())
                .unwrap()
                .contains("one")
        );
        store.save(&[]).unwrap();
        assert!(!store.file().exists());
        assert_eq!(store.load(), []);
    }

    #[cfg(unix)]
    #[test]
    fn only_the_users_account_can_read_the_list() {
        use std::os::unix::fs::PermissionsExt;
        let dir = TempFolder::new("queue-private");
        let store = Store::new(dir.join("queue"));
        store.save(&[&lecture("one")]).unwrap();
        let mode = |path| std::fs::metadata(path).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode(store.file()), 0o600);
        assert_eq!(mode(store.dir.clone()), 0o700);
    }

    #[test]
    fn a_damaged_list_is_empty_and_deleted() {
        let dir = TempFolder::new("queue-damaged");
        let store = Store::new(dir.to_path_buf());
        for damaged in [
            "",
            "[{\"link\": \"https://a.ch/SECRET\"",
            "[\"https://a.ch/SECRET\"]",
        ] {
            std::fs::write(store.file(), damaged).unwrap();
            assert_eq!(store.load(), []);
            assert!(!store.file().exists(), "no link is left behind");
        }
    }

    #[test]
    fn a_saved_lecture_no_job_would_take_is_dropped_and_the_others_kept() {
        let dir = TempFolder::new("queue-invalid");
        let store = Store::new(dir.join("queue"));
        let refused = Lecture {
            teacher_allows: false,
            ..lecture("refused")
        };
        store.save(&[&refused, &lecture("one")]).unwrap();
        assert_eq!(store.load(), [lecture("one")]);
        assert!(
            !std::fs::read_to_string(store.file())
                .unwrap()
                .contains("refused")
        );
    }

    #[test]
    fn a_save_a_crash_left_unfinished_is_removed_and_the_list_kept() {
        let dir = TempFolder::new("queue-leftover");
        let store = Store::new(dir.join("queue"));
        store.save(&[&lecture("one")]).unwrap();
        let leftover = store.dir.join(".0123.new");
        std::fs::write(&leftover, "https://a.ch/SECRET").unwrap();
        assert_eq!(store.load(), [lecture("one")]);
        assert!(!leftover.exists());
    }

    #[test]
    fn a_list_that_cannot_be_read_or_replaced_starts_empty() {
        let dir = TempFolder::new("queue-unreadable");
        std::fs::create_dir(dir.join(FILE)).unwrap();
        assert_eq!(Store::new(dir.to_path_buf()).load(), []);
        let blocked = dir.join("a file");
        std::fs::write(&blocked, "x").unwrap();
        let store = Store::new(blocked.join("queue"));
        assert!(store.save(&[&lecture("one")]).is_err());
        assert_eq!(store.load(), []);
    }
}
