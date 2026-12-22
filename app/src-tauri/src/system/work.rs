//! The app's private work folder (downloads, audio, whisper.cpp's output) and keeping the
//! computer awake while a job runs.
//!
//! The work folder is emptied when the app starts, in case a crash left files behind, and
//! after every job, whatever its result. It is emptied through `system::own_dir`, which
//! checks that it is a real folder of the user's own and deletes only inside it.

use std::io;
use std::path::Path;

use super::own_dir::{self, OwnDir};

/// Creates `dir` (and its parents) readable only by the user, and makes it so again if it
/// was there already, as each start and each job do. A link already at `dir` is refused,
/// as is a folder of another account: neither is the app's private folder.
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
    let meta = std::fs::symlink_metadata(dir)?;
    if !own_dir::is_own_real_dir(&meta, own_dir::current_user()) {
        return Err(own_dir::not_own_folder());
    }
    OwnDir::make_private(dir)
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
/// empty. A folder of another account is refused (see [`OwnDir::open`]).
pub fn empty(dir: &Path) -> io::Result<()> {
    match OwnDir::open(dir)? {
        Some(folder) => folder.empty(),
        None => Ok(()),
    }
}

/// Keeps the computer from sleeping while it is alive. On macOS this runs the system's
/// `caffeinate`, tied to this app's process so the hold also ends if the app crashes. On
/// Windows it asks the system with `SetThreadExecutionState`, which Windows ends with the
/// process too. Other systems: nothing.
pub struct KeepAwake {
    /// The running `caffeinate`, if it could be started.
    #[cfg(target_os = "macos")]
    child: Option<std::process::Child>,
    /// Windows keeps the request per thread, so the guard must be dropped on the thread
    /// that started it: this makes it impossible to send to another one.
    #[cfg(windows)]
    _this_thread: std::marker::PhantomData<*const ()>,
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
        #[cfg(windows)]
        {
            windows::hold();
            Self {
                _this_thread: std::marker::PhantomData,
            }
        }
        #[cfg(not(any(target_os = "macos", windows)))]
        Self {}
    }

    /// Whether the computer is being kept awake.
    #[cfg(all(test, target_os = "macos"))]
    pub fn is_active(&mut self) -> bool {
        self.child
            .as_mut()
            .is_some_and(|c| matches!(c.try_wait(), Ok(None)))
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
        #[cfg(windows)]
        windows::release();
    }
}

/// The Windows calls that keep the computer awake for the thread that makes them.
#[cfg(windows)]
mod windows {
    use windows_sys::Win32::System::Power::{
        ES_CONTINUOUS, ES_SYSTEM_REQUIRED, SetThreadExecutionState,
    };

    /// Asks Windows not to sleep until [`release`] on this thread. If it refuses, the job
    /// still runs; the computer may just sleep.
    pub fn hold() {
        // SAFETY: a system call with flags only; it reads and keeps no memory of ours.
        unsafe { SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED) };
    }

    /// Lets Windows sleep again, ending this thread's request from [`hold`].
    pub fn release() {
        // SAFETY: as in `hold`.
        unsafe { SetThreadExecutionState(ES_CONTINUOUS) };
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

    #[cfg(unix)]
    #[test]
    fn a_reset_makes_a_folder_opened_up_since_private_again() {
        use std::os::unix::fs::PermissionsExt;
        let dir = TempFolder::new("work-reopened");
        let work = dir.join("work");
        std::fs::create_dir(&work).unwrap();
        std::fs::set_permissions(&work, std::fs::Permissions::from_mode(0o755)).unwrap();
        reset(&work).unwrap();
        assert!(is_private_folder(&work));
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

    /// A folder owned by the system, not by the user running the tests. Nothing in it is
    /// ever deleted: the calls below only look at it.
    #[cfg(unix)]
    const SYSTEM_FOLDER: &str = "/usr";

    #[cfg(unix)]
    #[test]
    fn another_accounts_folder_is_refused_and_not_emptied() {
        if rustix::process::geteuid().is_root() {
            return;
        }
        let system = Path::new(SYSTEM_FOLDER);
        assert!(create_private_dir(system).is_err());
        assert!(crate::system::own_dir::OwnDir::open(system).is_err());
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

    /// Windows returns the thread's state before each call; each probe sets what is
    /// expected, so it changes nothing.
    #[cfg(windows)]
    #[test]
    fn windows_is_kept_awake_until_the_guard_is_dropped() {
        use windows_sys::Win32::System::Power::{
            ES_CONTINUOUS, ES_SYSTEM_REQUIRED, SetThreadExecutionState,
        };
        let awake = KeepAwake::start();
        let held = unsafe { SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED) };
        assert_ne!(held & ES_SYSTEM_REQUIRED, 0, "awake while the guard lives");
        drop(awake);
        let after = unsafe { SetThreadExecutionState(ES_CONTINUOUS) };
        assert_eq!(after & ES_SYSTEM_REQUIRED, 0, "free to sleep once dropped");
    }
}
