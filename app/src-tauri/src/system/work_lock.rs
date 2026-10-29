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

use super::own_dir;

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

/// Opens the lock file at `path`, created if missing (readable only by the user on Unix),
/// in a folder of the user's own, created too if missing. A link in the file's place is
/// never followed, and anything but a file of the user's own is refused. Its content is
/// never read or written, so an existing file is kept as it is.
fn open(path: &Path) -> io::Result<File> {
    if let Some(folder) = path.parent() {
        own_folder(folder)?;
    }
    let mut options = OpenOptions::new();
    options.read(true).write(true).create(true).truncate(false);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options
            .mode(0o600)
            .custom_flags(rustix::fs::OFlags::NOFOLLOW.bits().cast_signed());
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        options.custom_flags(windows::FILE_FLAG_OPEN_REPARSE_POINT);
    }
    let file = options.open(path)?;
    if !is_own_file(&file.metadata()?) {
        return Err(io::Error::new(
            io::ErrorKind::PermissionDenied,
            "the work folder's lock is not a file of the user's own",
        ));
    }
    Ok(file)
}

/// Creates `folder` if missing, then checks, without following a link, that it is a folder
/// of the user's own.
fn own_folder(folder: &Path) -> io::Result<()> {
    std::fs::create_dir_all(folder)?;
    let meta = std::fs::symlink_metadata(folder)?;
    if own_dir::is_own_real_dir(&meta, own_dir::current_user()) {
        Ok(())
    } else {
        Err(own_dir::not_own_folder())
    }
}

/// Whether `meta`, read from the open lock file, is a plain file of the user's own (on
/// Windows: a file that is no link).
fn is_own_file(meta: &std::fs::Metadata) -> bool {
    #[cfg(unix)]
    let own = std::os::unix::fs::MetadataExt::uid(meta) == own_dir::current_user();
    #[cfg(windows)]
    let own = std::os::windows::fs::MetadataExt::file_attributes(meta)
        & windows::FILE_ATTRIBUTE_REPARSE_POINT
        == 0;
    #[cfg(not(any(unix, windows)))]
    let own = true;
    meta.is_file() && own
}

/// The Windows values for opening a link itself rather than what it points to.
#[cfg(windows)]
mod windows {
    /// Opens a link (reparse point) itself, so it is never followed.
    pub const FILE_FLAG_OPEN_REPARSE_POINT: u32 = 0x0020_0000;
    /// Marks a file that is a link (reparse point).
    pub const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x0400;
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

    #[cfg(unix)]
    #[test]
    fn a_link_in_the_lock_file_place_is_refused_and_not_followed() {
        let dir = TempFolder::new("work-lock-link");
        let work = dir.join("work");
        std::os::unix::fs::symlink(dir.join("elsewhere"), dir.join("work.lock")).unwrap();
        assert!(try_hold(&work).is_err());
        assert!(
            !dir.join("elsewhere").exists(),
            "nothing is created through the link"
        );
    }

    #[test]
    fn a_folder_in_the_lock_file_place_is_refused() {
        let dir = TempFolder::new("work-lock-folder");
        std::fs::create_dir(dir.join("work.lock")).unwrap();
        assert!(try_hold(&dir.join("work")).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn a_link_in_the_cache_folder_place_is_refused() {
        let dir = TempFolder::new("work-lock-cache-link");
        std::fs::create_dir(dir.join("real")).unwrap();
        std::os::unix::fs::symlink(dir.join("real"), dir.join("cache")).unwrap();
        assert!(try_hold(&dir.join("cache/work")).is_err());
        assert!(!dir.join("real/work.lock").exists());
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
