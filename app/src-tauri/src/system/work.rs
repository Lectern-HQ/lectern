//! The app's private work folder (downloads, audio, whisper.cpp's output) and keeping the
//! computer awake while a job runs.
//!
//! The work folder is emptied when the app starts, in case a crash left files behind, and
//! after every job, whatever its result. Before one of the app's folders is emptied, it is
//! checked to be a real folder of the user's own, so nothing outside it is ever deleted.

use std::fs::Metadata;
use std::io::{self, ErrorKind};
use std::path::Path;

/// Creates `dir` (and its parents) readable only by the user. A link already at `dir` is
/// refused, as is a folder of another account: neither is the app's private folder.
pub fn create_private_dir(dir: &Path) -> io::Result<()> {
    let mut builder = std::fs::DirBuilder::new();
    builder.recursive(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    builder.create(dir)?;
    // Checked after creating, so a link placed in between is refused too.
    if !is_own_real_dir(&std::fs::symlink_metadata(dir)?, current_user()) {
        return Err(not_own_folder());
    }
    Ok(())
}

/// Makes `dir` an empty private folder: what is in it is deleted, a missing one is
/// created, and a link in its place is replaced (see [`empty`]).
pub fn reset(dir: &Path) -> io::Result<()> {
    empty(dir)?;
    create_private_dir(dir)
}

/// Deletes everything inside `dir`, keeping the folder. A missing folder is already empty,
/// and a file that another emptying removed first is already gone. A link or a file in
/// the folder's place is never followed: it is replaced by a new private folder, which is
/// empty. A folder of another account is refused.
pub fn empty(dir: &Path) -> io::Result<()> {
    if !may_delete_inside(dir)? {
        return Ok(());
    }
    let Some(entries) = gone_is_fine(std::fs::read_dir(dir))? else {
        return Ok(());
    };
    for entry in entries {
        let entry = entry?;
        // `file_type` does not follow links: a link inside is removed, not what it points to.
        let removed = if entry.file_type()?.is_dir() {
            std::fs::remove_dir_all(entry.path())
        } else {
            std::fs::remove_file(entry.path())
        };
        gone_is_fine(removed)?;
    }
    Ok(())
}

/// Whether what is inside `dir` may be deleted: it is a real folder of the user's own.
/// When it is missing, there is nothing to delete. A link or a file in its place is
/// removed (only the link, never what it points to) and a private folder made instead,
/// with nothing inside. A folder of another account is refused with an error.
pub fn may_delete_inside(dir: &Path) -> io::Result<bool> {
    let Some(meta) = gone_is_fine(std::fs::symlink_metadata(dir))? else {
        return Ok(false);
    };
    if is_own_real_dir(&meta, current_user()) {
        return Ok(true);
    }
    if meta.file_type().is_dir() {
        return Err(not_own_folder());
    }
    std::fs::remove_file(dir)?;
    create_private_dir(dir)?;
    Ok(false)
}

/// Whether `meta`, read without following links, is a folder owned by `user`. Other
/// systems check only that it is a folder (Windows comes with #21).
fn is_own_real_dir(meta: &Metadata, user: u32) -> bool {
    #[cfg(unix)]
    let owned = std::os::unix::fs::MetadataExt::uid(meta) == user;
    #[cfg(not(unix))]
    let owned = {
        let _ = user;
        true
    };
    meta.file_type().is_dir() && owned
}

/// The user the app runs as, who owns the folders it creates.
fn current_user() -> u32 {
    #[cfg(unix)]
    {
        rustix::process::geteuid().as_raw()
    }
    #[cfg(not(unix))]
    {
        0
    }
}

/// The error for a folder that is a link, a file, or another account's.
fn not_own_folder() -> io::Error {
    io::Error::new(
        ErrorKind::PermissionDenied,
        "it is not a folder of the user's own",
    )
}

/// The value, or `None` when the file or folder does not exist (any more).
fn gone_is_fine<T>(result: io::Result<T>) -> io::Result<Option<T>> {
    match result {
        Ok(value) => Ok(Some(value)),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e),
    }
}

/// Keeps the computer from sleeping while it is alive. On macOS this runs the system's
/// `caffeinate`, tied to this app's process so the hold also ends if the app crashes.
/// Other systems: nothing yet (Windows comes with #21).
pub struct KeepAwake {
    /// The running `caffeinate`, if it could be started.
    #[cfg(target_os = "macos")]
    child: Option<std::process::Child>,
}

impl KeepAwake {
    /// Starts keeping the computer awake until the value is dropped.
    pub fn start() -> Self {
        #[cfg(target_os = "macos")]
        {
            // If caffeinate cannot start, the job still runs; the Mac may just sleep.
            let child = std::process::Command::new("/usr/bin/caffeinate")
                .args(["-i", "-w", &std::process::id().to_string()])
                .stdin(std::process::Stdio::null())
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null())
                .spawn()
                .ok();
            Self { child }
        }
        #[cfg(not(target_os = "macos"))]
        Self {}
    }

    /// Whether the computer is being kept awake.
    #[cfg(test)]
    pub fn is_active(&mut self) -> bool {
        #[cfg(target_os = "macos")]
        {
            self.child
                .as_mut()
                .is_some_and(|c| matches!(c.try_wait(), Ok(None)))
        }
        #[cfg(not(target_os = "macos"))]
        false
    }
}

impl Drop for KeepAwake {
    fn drop(&mut self) {
        #[cfg(target_os = "macos")]
        if let Some(mut child) = self.child.take() {
            // Nothing to do if it already ended; reap it either way.
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::TempFolder;

    #[cfg(unix)]
    #[test]
    fn the_work_folder_is_private() {
        use std::os::unix::fs::PermissionsExt;
        let dir = TempFolder::new("work-private");
        create_private_dir(&dir.join("work")).unwrap();
        let mode = std::fs::metadata(dir.join("work"))
            .unwrap()
            .permissions()
            .mode();
        assert_eq!(mode & 0o777, 0o700);
    }

    #[test]
    fn emptying_removes_files_and_folders_but_keeps_the_folder() {
        let dir = TempFolder::new("work-empty");
        std::fs::create_dir_all(dir.join("sub")).unwrap();
        std::fs::write(dir.join("media.mp4"), "x").unwrap();
        std::fs::write(dir.join("sub/audio.wav"), "x").unwrap();
        empty(&dir).unwrap();
        assert!(dir.is_dir());
        assert_eq!(std::fs::read_dir(&*dir).unwrap().count(), 0);
    }

    #[test]
    fn a_missing_folder_is_already_empty() {
        assert!(empty(&TempFolder::new("work-missing").join("absent")).is_ok());
    }

    /// `dir/target` holding `kept.txt`, and the link `dir/<name>` to it.
    #[cfg(unix)]
    fn link_to_a_folder(dir: &Path, name: &str) -> std::path::PathBuf {
        std::fs::create_dir(dir.join("target")).unwrap();
        std::fs::write(dir.join("target/kept.txt"), "x").unwrap();
        let link = dir.join(name);
        std::os::unix::fs::symlink(dir.join("target"), &link).unwrap();
        link
    }

    /// Whether `path` is a real folder, not a link, readable only by the user.
    #[cfg(unix)]
    fn is_private_folder(path: &Path) -> bool {
        use std::os::unix::fs::PermissionsExt;
        let meta = std::fs::symlink_metadata(path).unwrap();
        meta.file_type().is_dir() && meta.permissions().mode() & 0o777 == 0o700
    }

    #[cfg(unix)]
    #[test]
    fn a_linked_folder_is_not_emptied_but_replaced_by_a_private_one() {
        let dir = TempFolder::new("work-linked");
        let link = link_to_a_folder(&dir, "work");
        empty(&link).unwrap();
        assert!(
            dir.join("target/kept.txt").is_file(),
            "the target is untouched"
        );
        assert!(is_private_folder(&link));
    }

    #[cfg(unix)]
    #[test]
    fn a_private_folder_is_not_made_through_a_link() {
        let dir = TempFolder::new("work-create-linked");
        let link = link_to_a_folder(&dir, "work");
        assert!(create_private_dir(&link).is_err());
        assert!(dir.join("target/kept.txt").is_file());
        assert!(std::fs::symlink_metadata(&link).unwrap().is_symlink());
    }

    #[cfg(unix)]
    #[test]
    fn a_reset_makes_a_linked_folder_an_empty_private_one() {
        let dir = TempFolder::new("work-reset-linked");
        let link = link_to_a_folder(&dir, "work");
        reset(&link).unwrap();
        assert!(dir.join("target/kept.txt").is_file());
        assert!(is_private_folder(&link));
        assert_eq!(std::fs::read_dir(&link).unwrap().count(), 0);
    }

    #[test]
    fn a_reset_creates_a_missing_folder_and_empties_one_that_is_there() {
        let dir = TempFolder::new("work-reset");
        let work = dir.join("work");
        reset(&work).unwrap();
        std::fs::write(work.join("media.mp4"), "x").unwrap();
        reset(&work).unwrap();
        assert_eq!(std::fs::read_dir(&work).unwrap().count(), 0);
    }

    #[cfg(unix)]
    #[test]
    fn a_link_inside_the_folder_is_removed_without_its_target() {
        let dir = TempFolder::new("work-inner-link");
        std::fs::create_dir(dir.join("work")).unwrap();
        let link = link_to_a_folder(&dir, "work/media");
        empty(&dir.join("work")).unwrap();
        assert!(std::fs::symlink_metadata(&link).is_err());
        assert!(dir.join("target/kept.txt").is_file());
    }

    #[cfg(unix)]
    #[test]
    fn only_a_real_folder_of_the_users_own_may_be_emptied() {
        use std::os::unix::fs::MetadataExt;
        let dir = TempFolder::new("work-owner");
        let link = link_to_a_folder(&dir, "link");
        let folder = std::fs::symlink_metadata(&*dir).unwrap();
        let uid = folder.uid();
        assert!(is_own_real_dir(&folder, uid));
        assert!(!is_own_real_dir(&folder, uid + 1), "another account's");
        let link = std::fs::symlink_metadata(link).unwrap();
        assert!(!is_own_real_dir(&link, uid));
        let file = std::fs::symlink_metadata(dir.join("target/kept.txt")).unwrap();
        assert!(!is_own_real_dir(&file, uid));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn the_mac_is_kept_awake_until_the_guard_is_dropped() {
        let mut awake = KeepAwake::start();
        assert!(awake.is_active());
        let pid = awake.child.as_ref().unwrap().id();
        drop(awake);
        let still_there = std::process::Command::new("/bin/kill")
            .args(["-0", &pid.to_string()])
            .status()
            .unwrap()
            .success();
        assert!(!still_there, "caffeinate ended with the guard");
    }
}
