//! Helpers shared by the tests: scratch folders and stand-ins for the real tools and for
//! a download server.

pub(crate) mod server;

use std::path::{Path, PathBuf};

/// Taken by the tests that start a job or empty the work folder of the test app, which they
/// all share: a job holds that folder's lock, so the start's emptying would skip it.
pub(crate) static TEST_APP_WORK_FOLDER: parking_lot::Mutex<()> = parking_lot::Mutex::new(());

thread_local! {
    /// How often this test's thread looked at a browser of this computer.
    static BROWSERS_TOUCHED: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

/// Notes that a browser of this computer is looked at. Called by every function that asks the
/// cookie library to look, so a test can check that nothing does.
pub(crate) fn browser_touched() {
    BROWSERS_TOUCHED.set(browsers_touched() + 1);
}

/// How often this test's thread has looked at a browser so far.
pub(crate) fn browsers_touched() -> usize {
    BROWSERS_TOUCHED.get()
}

/// A fresh, empty folder under the system's temporary folder, removed when dropped. Use it
/// like a `Path` (`folder.join("a.wav")`).
pub(crate) struct TempFolder(PathBuf);

impl TempFolder {
    /// Creates the folder `lectern-<name>-<process id>`, emptied first if a crashed test left it.
    pub(crate) fn new(name: &str) -> Self {
        let path = std::env::temp_dir().join(format!("lectern-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&path);
        std::fs::create_dir_all(&path).unwrap();
        Self(path)
    }
}

impl std::ops::Deref for TempFolder {
    type Target = Path;

    fn deref(&self) -> &Path {
        &self.0
    }
}

impl Drop for TempFolder {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// A folder this account may neither read nor write in, as after "Don't Allow" on macOS; as it
/// was before when dropped.
pub(crate) struct Refused(PathBuf);

impl Refused {
    /// Refuses `folder`, which exists.
    pub(crate) fn new(folder: &Path) -> Self {
        refuse(folder, true);
        Self(folder.to_owned())
    }
}

impl Drop for Refused {
    fn drop(&mut self) {
        refuse(&self.0, false);
    }
}

/// Has the system refuse `folder` to this account, or not any more.
#[cfg(unix)]
fn refuse(folder: &Path, on: bool) {
    use std::os::unix::fs::PermissionsExt;
    let mode = if on { 0o000 } else { 0o700 };
    std::fs::set_permissions(folder, std::fs::Permissions::from_mode(mode)).unwrap();
}

/// Has the system refuse `folder` to this account, or not any more: a rule on its list that denies
/// everyone (`S-1-1-0`) to list it (RD) and to make files (WD) and folders (AD) in it. Git's bash
/// run as administrator reads past it (see the Test step in `ci.yml`).
#[cfg(windows)]
fn refuse(folder: &Path, on: bool) {
    let rule: &[&str] = if on {
        &["/deny", "*S-1-1-0:(RD,WD,AD)"]
    } else {
        &["/remove:d", "*S-1-1-0"]
    };
    let icacls = std::process::Command::new("icacls")
        .arg(folder)
        .args(rule)
        .output()
        .unwrap();
    assert!(icacls.status.success(), "{icacls:?}");
}

/// A stand-in for a real tool: a shell script in its own folder, which is also its work
/// folder.
#[cfg(unix)]
pub(crate) struct FakeTool {
    /// The tool's folder.
    folder: TempFolder,
    /// The script, in `folder`.
    path: PathBuf,
}

#[cfg(unix)]
impl FakeTool {
    /// A tool that runs `script` with `/bin/sh`.
    pub(crate) fn new(name: &str, script: &str) -> Self {
        let folder = TempFolder::new(&format!("fake-tool-{name}"));
        let path = folder.join("tool");
        std::fs::write(&path, format!("#!/bin/sh\n{script}\n")).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        Self { folder, path }
    }

    /// Where the tool's program is.
    pub(crate) fn path(&self) -> PathBuf {
        self.path.clone()
    }

    /// The tool to run, in its own folder as the work folder.
    pub(crate) fn program(&self) -> crate::system::process::Program<'_> {
        crate::system::process::Program {
            path: &self.path,
            work_dir: &self.folder,
        }
    }
}

/// A login from Arc with one session cookie for `a.ch` whose value is `value`, in a real
/// cookie file deleted when dropped.
pub(crate) fn login_with(value: &str) -> crate::steps::session::SiteLogin {
    let cookie = lectern_cookie_reader::Cookie {
        domain: "a.ch".into(),
        name: "session".into(),
        value: lectern_cookie_reader::SecretValue::new(value.into()),
        path: "/".into(),
        secure: true,
        http_only: true,
        expires: None,
    };
    crate::steps::session::SiteLogin {
        cookies: lectern_cookie_reader::CookieFile::create(&[cookie]).unwrap(),
        source: crate::steps::session::LoginSource::Browser("Arc".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_temp_folder_starts_empty_and_is_removed_when_dropped() {
        let folder = TempFolder::new("testing-self");
        assert!(folder.is_dir());
        assert_eq!(std::fs::read_dir(&*folder).unwrap().count(), 0);
        let path = folder.to_path_buf();
        drop(folder);
        assert!(!path.exists());
    }
}
