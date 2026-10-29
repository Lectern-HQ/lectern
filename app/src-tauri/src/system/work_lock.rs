//! The lock on the work folder. A job holds it from start to end, and the folder is emptied
//! at start only when no job holds it, so a second copy of the app never empties the folder
//! of a running job. The single-instance plugin should keep that second copy from starting;
//! this lock does not rely on it.
//!
//! The lock is an exclusive lock (`fs4`) on a file next to the work folder, never inside it:
//! emptying the folder must not remove the file a job holds. The lock is freed when the job
//! ends, and by the system when the app crashes.

use std::fs::{File, OpenOptions};
use std::io;
use std::path::{Path, PathBuf};

/// The name of the lock file, next to the work folder.
const LOCK_FILE: &str = "work.lock";

/// The work folder's lock, held until dropped.
#[derive(Debug)]
pub struct WorkLock {
    /// The open lock file, locked.
    file: File,
}

impl Drop for WorkLock {
    /// Frees the lock itself instead of leaving it to closing the file: a program being
    /// started shares the open file for an instant and would keep the lock until it runs.
    fn drop(&mut self) {
        // A lock that cannot be freed is freed by the system when the file is closed.
        drop(fs4::FileExt::unlock(&self.file));
    }
}

/// Takes the lock on `work_dir`, or `None` when another job (of this copy of the app or of
/// another one) holds it.
pub fn try_hold(work_dir: &Path) -> io::Result<Option<WorkLock>> {
    let file = open(&lock_path(work_dir))?;
    // Named in full: the standard library's own `File::try_lock` would be picked otherwise.
    match fs4::FileExt::try_lock(&file) {
        Ok(()) => Ok(Some(WorkLock { file })),
        Err(fs4::TryLockError::WouldBlock) => Ok(None),
        Err(fs4::TryLockError::Error(e)) => Err(e),
    }
}

/// The lock file of `work_dir`: `work.lock` in the folder that holds it.
fn lock_path(work_dir: &Path) -> PathBuf {
    work_dir.with_file_name(LOCK_FILE)
}

/// Opens the lock file at `path`, created readable only by the user if missing, with the
/// folder that holds it. Its content is never read or written, so an existing file is kept
/// as it is.
fn open(path: &Path) -> io::Result<File> {
    if let Some(folder) = path.parent() {
        std::fs::create_dir_all(folder)?;
    }
    let mut options = OpenOptions::new();
    options.read(true).write(true).create(true).truncate(false);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    options.open(path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::TempFolder;

    #[test]
    fn a_held_lock_is_refused_until_it_is_dropped() {
        let dir = TempFolder::new("work-lock");
        let work = dir.join("work");
        let held = try_hold(&work).unwrap();
        assert!(held.is_some());
        assert!(
            try_hold(&work).unwrap().is_none(),
            "a second job is refused"
        );
        drop(held);
        assert!(
            try_hold(&work).unwrap().is_some(),
            "free again once dropped"
        );
    }

    /// A program the app starts shares its open files for an instant, until it runs; the
    /// lock must still be free as soon as the guard is dropped.
    #[test]
    fn a_shared_copy_of_the_open_file_does_not_keep_the_lock() {
        let dir = TempFolder::new("work-lock-shared");
        let work = dir.join("work");
        let held = try_hold(&work).unwrap().unwrap();
        let shared = held.file.try_clone().unwrap();
        drop(held);
        assert!(try_hold(&work).unwrap().is_some());
        drop(shared);
    }

    /// On the first start the app's cache folder, which holds the work folder, may not exist.
    #[test]
    fn the_folder_for_the_lock_file_is_created_if_missing() {
        let dir = TempFolder::new("work-lock-first");
        let work = dir.join("cache/work");
        assert!(try_hold(&work).unwrap().is_some());
        assert!(dir.join("cache/work.lock").is_file());
    }

    #[test]
    fn the_lock_file_is_next_to_the_work_folder_not_in_it() {
        let dir = TempFolder::new("work-lock-place");
        let work = dir.join("work");
        std::fs::create_dir(&work).unwrap();
        let _held = try_hold(&work).unwrap().unwrap();
        assert!(dir.join("work.lock").is_file());
        assert_eq!(std::fs::read_dir(&work).unwrap().count(), 0);
    }
}
