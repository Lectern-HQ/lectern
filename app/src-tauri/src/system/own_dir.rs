//! Making the app's private folders, and deleting inside one (the work folder, the models
//! folder) without ever reaching outside it. The folder is opened once, never through a link, and checked
//! to be the user's own on that open handle; everything inside is then named relative to
//! the handle, so swapping the folder for a link after the check changes nothing. Links
//! inside are removed, never followed. On Windows there is no such handle: the folder is
//! reached by its path, and its owner is not checked.
//!
//! The folders above it are trusted: they are the app's own data and cache folders.

use std::ffi::{OsStr, OsString};
use std::io::{self, ErrorKind};
use std::path::Path;

/// What an entry of a folder is, read without following a link.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Kind {
    /// A folder.
    Folder,
    /// A regular file.
    File,
    /// Anything else: a link, a pipe, a socket.
    Other,
}

/// One of the app's folders, opened for deleting inside it.
pub struct OwnDir {
    /// The open folder; everything is deleted relative to it.
    #[cfg(unix)]
    handle: std::os::fd::OwnedFd,
    /// The folder's path, on Windows.
    #[cfg(not(unix))]
    path: std::path::PathBuf,
}

impl OwnDir {
    /// Opens `dir`, a real folder of the user's own. Nothing is opened when there is nothing
    /// inside to delete: the folder is missing, or a link or a file was in its place, which
    /// is then removed (only the link, never what it points to) and a new private folder
    /// made instead. A folder of another account is refused with an error.
    pub fn open(dir: &Path) -> io::Result<Option<Self>> {
        let meta = match std::fs::symlink_metadata(dir) {
            Ok(meta) => meta,
            Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
            Err(e) => return Err(e),
        };
        if !meta.file_type().is_dir() {
            std::fs::remove_file(dir)?;
            create_private(dir)?;
            return Ok(None);
        }
        Self::open_folder(dir).map(Some)
    }

    /// Makes the real folder `dir`, of the user's own, readable only by the user, through
    /// the handle it is opened with, so a link put in its place is never followed. A link
    /// or another account's folder is refused. On Windows this does
    /// nothing: the folder keeps the access it takes from the one above it.
    pub fn make_private(dir: &Path) -> io::Result<()> {
        Self::open_folder(dir)?.make_private_impl()
    }

    /// The names of what is inside, with what each is.
    pub fn entries(&self) -> io::Result<Vec<(OsString, Kind)>> {
        self.entries_impl()
    }

    /// Removes `name` inside the folder: a file or a link (never what it points to), or a
    /// folder with everything in it. Something already gone is fine.
    pub fn remove(&self, name: &OsStr, kind: Kind) -> io::Result<()> {
        match self.remove_impl(name, kind) {
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
            result => result,
        }
    }

    /// Removes everything inside the folder, keeping the folder.
    pub fn empty(&self) -> io::Result<()> {
        for (name, kind) in self.entries()? {
            self.remove(&name, kind)?;
        }
        Ok(())
    }
}

/// Creates `dir` (and its parents) readable only by the user, and makes it so again if it
/// was there already, as each start and each job do. A link already at `dir` is refused,
/// as is a folder of another account: neither is the app's private folder.
pub fn create_private(dir: &Path) -> io::Result<()> {
    let mut builder = std::fs::DirBuilder::new();
    builder.recursive(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    builder.create(dir)?;
    // Checked after creating, so a link placed in between is refused too.
    check_own(dir)?;
    OwnDir::make_private(dir)
}

/// Refuses `dir` unless it is, without following a link, a folder of the user's own.
pub fn check_own(dir: &Path) -> io::Result<()> {
    if is_own_real_dir(&std::fs::symlink_metadata(dir)?, current_user()) {
        Ok(())
    } else {
        Err(not_own_folder())
    }
}

/// The error for a folder that is a link, a file, or another account's.
fn not_own_folder() -> io::Error {
    io::Error::new(
        ErrorKind::PermissionDenied,
        "it is not a folder of the user's own",
    )
}

/// The user the app runs as, who owns the folders it creates.
pub fn current_user() -> u32 {
    #[cfg(unix)]
    {
        rustix::process::geteuid().as_raw()
    }
    #[cfg(not(unix))]
    {
        0
    }
}

/// Whether `meta`, read without following links, is a folder owned by `user`. On Windows
/// it checks only that it is a folder.
pub fn is_own_real_dir(meta: &std::fs::Metadata, user: u32) -> bool {
    meta.file_type().is_dir() && is_owned_by(meta, user)
}

/// Whether what `meta` describes is owned by `user`. Other systems do not check it.
pub fn is_owned_by(meta: &std::fs::Metadata, user: u32) -> bool {
    #[cfg(unix)]
    {
        std::os::unix::fs::MetadataExt::uid(meta) == user
    }
    #[cfg(not(unix))]
    {
        let _ = (meta, user);
        true
    }
}

/// The Unix calls: open with `O_NOFOLLOW`, check with `fstat`, delete with `unlinkat`.
#[cfg(unix)]
mod unix {
    use std::ffi::{OsStr, OsString};
    use std::io;
    use std::os::fd::{AsFd, BorrowedFd, OwnedFd};
    use std::os::unix::ffi::OsStrExt;
    use std::path::Path;

    use rustix::fs::{AtFlags, CWD, Dir, FileType, Mode, OFlags};

    use super::{Kind, OwnDir};

    /// How a folder is opened: for reading its entries, never through a link.
    const FOLDER_FLAGS: OFlags = OFlags::RDONLY
        .union(OFlags::DIRECTORY)
        .union(OFlags::NOFOLLOW)
        .union(OFlags::CLOEXEC);

    impl OwnDir {
        /// Opens the folder `dir` (not a link: that fails) and checks its owner on the
        /// handle.
        pub(super) fn open_folder(dir: &Path) -> io::Result<Self> {
            let handle = rustix::fs::openat(CWD, dir, FOLDER_FLAGS, Mode::empty())?;
            let meta = std::fs::File::from(handle.try_clone()?).metadata()?;
            if !super::is_own_real_dir(&meta, super::current_user()) {
                return Err(super::not_own_folder());
            }
            Ok(Self { handle })
        }

        /// See [`OwnDir::make_private`].
        pub(super) fn make_private_impl(&self) -> io::Result<()> {
            Ok(rustix::fs::fchmod(&self.handle, Mode::RWXU)?)
        }

        /// See [`OwnDir::entries`].
        pub(super) fn entries_impl(&self) -> io::Result<Vec<(OsString, Kind)>> {
            entries_of(self.handle.as_fd())
        }

        /// See [`OwnDir::remove`].
        pub(super) fn remove_impl(&self, name: &OsStr, kind: Kind) -> io::Result<()> {
            remove_in(self.handle.as_fd(), name, kind)
        }
    }

    /// The entries of the open folder `folder`, without `.` and `..`.
    fn entries_of(folder: BorrowedFd<'_>) -> io::Result<Vec<(OsString, Kind)>> {
        let mut entries = Vec::new();
        for entry in Dir::read_from(folder)? {
            let entry = entry?;
            let name = entry.file_name();
            if name != c"." && name != c".." {
                let name = OsStr::from_bytes(name.to_bytes()).to_os_string();
                let kind = kind_in(folder, &name)?;
                entries.push((name, kind));
            }
        }
        Ok(entries)
    }

    /// What `name` in `folder` is, without following a link.
    fn kind_in(folder: BorrowedFd<'_>, name: &OsStr) -> io::Result<Kind> {
        let stat = rustix::fs::statat(folder, name, AtFlags::SYMLINK_NOFOLLOW)?;
        Ok(match FileType::from_raw_mode(stat.st_mode) {
            FileType::Directory => Kind::Folder,
            FileType::RegularFile => Kind::File,
            _ => Kind::Other,
        })
    }

    /// Removes `name` in `folder`; a folder is emptied through its own handle first. If a
    /// folder was swapped for a link meanwhile, opening it fails and nothing is followed.
    fn remove_in(folder: BorrowedFd<'_>, name: &OsStr, kind: Kind) -> io::Result<()> {
        if kind != Kind::Folder {
            return Ok(rustix::fs::unlinkat(folder, name, AtFlags::empty())?);
        }
        let inner: OwnedFd = rustix::fs::openat(folder, name, FOLDER_FLAGS, Mode::empty())?;
        for (child, kind) in entries_of(inner.as_fd())? {
            remove_in(inner.as_fd(), &child, kind)?;
        }
        Ok(rustix::fs::unlinkat(folder, name, AtFlags::REMOVEDIR)?)
    }
}

/// The same with the standard library's paths, on systems without the Unix calls.
#[cfg(not(unix))]
mod other {
    use std::ffi::{OsStr, OsString};
    use std::io;
    use std::path::Path;

    use super::{Kind, OwnDir};

    impl OwnDir {
        /// Keeps the path of the folder `dir`.
        pub(super) fn open_folder(dir: &Path) -> io::Result<Self> {
            Ok(Self {
                path: dir.to_path_buf(),
            })
        }

        /// See [`OwnDir::make_private`]: nothing yet.
        pub(super) fn make_private_impl(&self) -> io::Result<()> {
            Ok(())
        }

        /// See [`OwnDir::entries`].
        pub(super) fn entries_impl(&self) -> io::Result<Vec<(OsString, Kind)>> {
            let mut entries = Vec::new();
            for entry in std::fs::read_dir(&self.path)? {
                let entry = entry?;
                let kind = entry.file_type()?;
                let kind = if kind.is_dir() {
                    Kind::Folder
                } else if kind.is_file() {
                    Kind::File
                } else {
                    Kind::Other
                };
                entries.push((entry.file_name(), kind));
            }
            Ok(entries)
        }

        /// See [`OwnDir::remove`].
        pub(super) fn remove_impl(&self, name: &OsStr, kind: Kind) -> io::Result<()> {
            let path = self.path.join(name);
            if kind == Kind::Folder {
                std::fs::remove_dir_all(path)
            } else {
                std::fs::remove_file(path)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::TempFolder;

    /// `dir/<name>` holding `kept.txt`.
    fn folder_with_a_file(dir: &Path, name: &str) -> std::path::PathBuf {
        let folder = dir.join(name);
        std::fs::create_dir(&folder).unwrap();
        std::fs::write(folder.join("kept.txt"), "x").unwrap();
        folder
    }

    #[cfg(unix)]
    #[test]
    fn a_folder_swapped_for_a_link_after_the_check_is_still_the_one_emptied() {
        let dir = TempFolder::new("own-dir-swap");
        let target = folder_with_a_file(&dir, "target");
        let work = dir.join("work");
        std::fs::create_dir_all(work.join("kept.txt/inner")).unwrap();
        let opened = OwnDir::open(&work).unwrap().unwrap();
        std::fs::rename(&work, dir.join("moved")).unwrap();
        std::os::unix::fs::symlink(&target, &work).unwrap();
        opened.empty().unwrap();
        assert!(
            target.join("kept.txt").is_file(),
            "the link's target is untouched"
        );
        assert_eq!(std::fs::read_dir(dir.join("moved")).unwrap().count(), 0);
    }

    #[test]
    fn files_folders_and_links_inside_are_listed_and_removed() {
        let dir = TempFolder::new("own-dir-kinds");
        let work = folder_with_a_file(&dir, "work");
        let target = folder_with_a_file(&dir, "target");
        std::fs::create_dir_all(work.join("sub/deeper")).unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(&target, work.join("link")).unwrap();
        let opened = OwnDir::open(&work).unwrap().unwrap();
        let mut entries = opened.entries().unwrap();
        entries.sort();
        let mut expected = vec![
            (OsString::from("kept.txt"), Kind::File),
            (OsString::from("sub"), Kind::Folder),
        ];
        if cfg!(unix) {
            expected.push((OsString::from("link"), Kind::Other));
        }
        expected.sort();
        assert_eq!(entries, expected);
        opened.empty().unwrap();
        assert_eq!(std::fs::read_dir(&work).unwrap().count(), 0);
        assert!(target.join("kept.txt").is_file());
        opened.remove(OsStr::new("gone"), Kind::File).unwrap();
    }

    #[test]
    fn nothing_is_opened_for_a_missing_folder() {
        let dir = TempFolder::new("own-dir-missing");
        assert!(OwnDir::open(&dir.join("absent")).unwrap().is_none());
    }

    #[cfg(unix)]
    #[test]
    fn only_a_real_folder_of_the_users_own_counts() {
        use std::os::unix::fs::MetadataExt;
        let dir = TempFolder::new("own-dir-owner");
        let target = folder_with_a_file(&dir, "target");
        std::os::unix::fs::symlink(&target, dir.join("link")).unwrap();
        let folder = std::fs::symlink_metadata(&*dir).unwrap();
        let uid = folder.uid();
        assert_eq!(uid, current_user());
        assert!(is_own_real_dir(&folder, uid));
        assert!(!is_own_real_dir(&folder, uid + 1), "another account's");
        let link = std::fs::symlink_metadata(dir.join("link")).unwrap();
        assert!(!is_own_real_dir(&link, uid));
        let file = std::fs::symlink_metadata(target.join("kept.txt")).unwrap();
        assert!(!is_own_real_dir(&file, uid));
    }
}
