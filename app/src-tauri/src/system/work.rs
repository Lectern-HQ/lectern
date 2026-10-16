//! The app's private work folder (downloads, audio, whisper.cpp's output) and keeping the
//! computer awake while a job runs.
//!
//! The work folder is emptied when the app starts, in case a crash left files behind, and
//! after every job, whatever its result.

use std::path::Path;

/// Creates `dir` (and its parents) readable only by the user.
pub fn create_private_dir(dir: &Path) -> std::io::Result<()> {
    let mut builder = std::fs::DirBuilder::new();
    builder.recursive(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    builder.create(dir)
}

/// Deletes everything inside `dir`, keeping the folder. A missing folder is already empty,
/// and a file that another emptying removed first is already gone.
pub fn empty(dir: &Path) -> std::io::Result<()> {
    let Some(entries) = gone_is_fine(std::fs::read_dir(dir))? else {
        return Ok(());
    };
    for entry in entries {
        let path = entry?.path();
        let removed = if path.is_dir() {
            std::fs::remove_dir_all(&path)
        } else {
            std::fs::remove_file(&path)
        };
        gone_is_fine(removed)?;
    }
    Ok(())
}

/// The value, or `None` when the file or folder does not exist (any more).
fn gone_is_fine<T>(result: std::io::Result<T>) -> std::io::Result<Option<T>> {
    match result {
        Ok(value) => Ok(Some(value)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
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
