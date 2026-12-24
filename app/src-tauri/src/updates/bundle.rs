//! Installing a downloaded update on macOS without the updater plugin's install (#212).
//!
//! The plugin unpacks the archive into the temp folder and moves it over the app, as root
//! with an administrator's password when this account cannot replace the app itself, and
//! nothing checks the unpacked files before Lectern restarts into them. Lectern instead
//! unpacks the archive (whose signature the plugin's download has checked) into a staging
//! folder next to the app, on the same volume, checks the staged app's code signature
//! (Lectern, signed with this build's Developer ID team), and only then swaps it with the
//! installed app in one step. On any failure the installed app stays as it was. When this
//! account cannot replace the app by itself, Lectern asks for the DMG and never asks for a
//! password.
//!
//! An accepted limit: the staging folder is reached by its path, so an administrator's
//! program changing `/Applications` at the same moment could race it. Such a program can
//! change the installed app anyway.

use std::io::Read;
use std::os::unix::fs::DirBuilderExt;
use std::path::{Component, Path, PathBuf};

use rustix::fs::{Access, CWD, RenameFlags, access, renameat_with};

use crate::system::disk::MEGABYTE;
use crate::system::signature;
use crate::updates::{UpdateFailure, UpdateProblem};

/// What to do when the app cannot update itself.
const REINSTALL: &str = "download Lectern from lecternstudy.com and drag it to Applications";
/// Only this account may open the staging folder while the update is unpacked there.
const STAGING_MODE: u32 = 0o700;
/// The most an update may unpack to, well above the app's real size (a few hundred MB); the
/// archive itself is capped at download, but it could expand far more.
const MAX_UNPACKED_BYTES: u64 = if cfg!(test) {
    MEGABYTE
} else {
    2_000 * MEGABYTE
};

/// The installed app and what an update must be signed as to replace it.
pub struct Installed {
    /// The app, for example `/Applications/Lectern.app`.
    path: PathBuf,
    /// The code requirement the update must meet.
    requirement: String,
}

impl Installed {
    /// The running app, if this account can replace it by itself and this build knows its
    /// Developer ID team. `identifier` is the app's bundle id (`identifier` in the config).
    pub fn running(identifier: &str) -> Result<Self, UpdateFailure> {
        let requirement = requirement(identifier, signature::own_team())?;
        let program = tauri::utils::platform::current_exe().map_err(|e| {
            UpdateFailure::new(
                UpdateProblem::Other,
                format!("Lectern could not find itself: {e}"),
            )
        })?;
        let path = bundle_of(&program).ok_or_else(|| {
            cannot_replace(format!(
                "Lectern is not running from an app, so {REINSTALL}"
            ))
        })?;
        Self::at(path, requirement)
    }

    /// The app at `path`, if this account can replace it by itself.
    fn at(path: PathBuf, requirement: String) -> Result<Self, UpdateFailure> {
        let installed = Self { path, requirement };
        installed.check_replaceable()?;
        Ok(installed)
    }

    /// Fails unless this account may move the app and change the folder it is in.
    fn check_replaceable(&self) -> Result<(), UpdateFailure> {
        let folder = self.folder();
        let writable = |path: &Path| access(path, Access::WRITE_OK).is_ok();
        if writable(folder) && writable(&self.path) {
            return Ok(());
        }
        Err(cannot_replace(format!(
            "this account cannot replace Lectern in {}, so {REINSTALL}",
            folder.display()
        )))
    }

    /// The folder the app is in.
    fn folder(&self) -> &Path {
        self.path.parent().unwrap_or(Path::new("/"))
    }

    /// Unpacks `archive` (a `.app.tar.gz` whose signature was checked) next to the app, checks
    /// the unpacked app and swaps it in. The installed app is unchanged unless this succeeds.
    pub fn install(&self, archive: &[u8]) -> Result<(), UpdateFailure> {
        self.check_replaceable()?;
        let staging = self.staging_folder()?;
        let result = self.install_from(&staging, archive);
        // After the swap, the staging folder holds the old app. Its removal failing does not
        // undo the install.
        if let Err(reason) = std::fs::remove_dir_all(&staging) {
            eprintln!(
                "The update's staging folder {} stays: {reason}",
                staging.display()
            );
        }
        result
    }

    /// Unpacks, checks and swaps in the update, using `staging`.
    fn install_from(&self, staging: &Path, archive: &[u8]) -> Result<(), UpdateFailure> {
        let unpacked = |e: std::io::Error| {
            UpdateFailure::new(
                UpdateProblem::Other,
                format!("the update could not be unpacked: {e}"),
            )
        };
        unpack(archive, staging).map_err(unpacked)?;
        let staged = only_app_in(staging).map_err(unpacked)?;
        signature::check(&staged, &self.requirement).map_err(|e| {
            UpdateFailure::new(
                UpdateProblem::CannotVerify,
                format!("the update is not signed by Lectern's developer ({e}), so {REINSTALL}"),
            )
        })?;
        renameat_with(CWD, &staged, CWD, &self.path, RenameFlags::EXCHANGE).map_err(|e| {
            cannot_replace(format!(
                "the update could not be put in place ({e}), so {REINSTALL}"
            ))
        })
    }

    /// A new, empty folder only this account can open, next to the app (so the swap stays on
    /// one volume). A folder a stopped earlier update left there is removed first.
    fn staging_folder(&self) -> Result<PathBuf, UpdateFailure> {
        let name = self.path.file_name().unwrap_or_default().to_string_lossy();
        let staging = self.folder().join(format!(".{name}.update"));
        match std::fs::remove_dir_all(&staging) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => {
                return Err(cannot_replace(format!(
                    "an earlier update left {} and it cannot be removed ({e}), so {REINSTALL}",
                    staging.display()
                )));
            }
            _ => {}
        }
        std::fs::DirBuilder::new()
            .mode(STAGING_MODE)
            .create(&staging)
            .map_err(|e| cannot_replace(format!("{}: {e}", staging.display())))?;
        Ok(staging)
    }
}

/// The failure for an app this account cannot replace where it is, saying why.
fn cannot_replace(detail: String) -> UpdateFailure {
    UpdateFailure::new(UpdateProblem::CannotReplace, detail)
}

/// The error for an archive whose contents cannot be used, saying why.
fn bad_archive(why: String) -> std::io::Error {
    std::io::Error::new(std::io::ErrorKind::InvalidData, why)
}

/// Unpacks the gzipped tar `archive` into `folder`, refusing any entry that is absolute or
/// goes up a folder, or that the tar library would not place inside `folder`.
fn unpack(archive: &[u8], folder: &Path) -> std::io::Result<()> {
    let unpacked = Capped {
        inner: flate2::read::GzDecoder::new(archive),
        left: MAX_UNPACKED_BYTES,
        exceeded: false,
    };
    let mut entries = tar::Archive::new(unpacked);
    let result = unpack_entries(&mut entries, folder);
    // The tar library wraps the reader's error in its own, so the limit is reported here.
    if entries.into_inner().exceeded {
        let most = MAX_UNPACKED_BYTES / MEGABYTE;
        return Err(bad_archive(format!(
            "the update unpacks to more than {most} MB"
        )));
    }
    result
}

/// Unpacks each entry of `archive` into `folder`, as [`unpack`] says.
fn unpack_entries(archive: &mut tar::Archive<impl Read>, folder: &Path) -> std::io::Result<()> {
    for entry in archive.entries()? {
        let mut entry = entry?;
        let path = entry.path()?.into_owned();
        let inside = path
            .components()
            .all(|c| matches!(c, Component::Normal(_) | Component::CurDir));
        if !inside || !entry.unpack_in(folder)? {
            let shown = path.display();
            return Err(bad_archive(format!(
                "the archive has an entry outside its folder: {shown}"
            )));
        }
    }
    Ok(())
}

/// A reader that fails once more than `left` bytes come out of `inner`: the unpacked
/// archive's size limit.
struct Capped<R> {
    /// The decompressed archive.
    inner: R,
    /// How many more bytes may come out.
    left: u64,
    /// Whether more than the limit came out.
    exceeded: bool,
}

impl<R: Read> Read for Capped<R> {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        let read = self.inner.read(buf)?;
        let Some(left) = self.left.checked_sub(read as u64) else {
            self.exceeded = true;
            return Err(bad_archive("the update unpacks to too much".into()));
        };
        self.left = left;
        Ok(read)
    }
}

/// The one app `folder` holds: the archive's single top entry, a real folder (not a link)
/// named `<name>.app`.
fn only_app_in(folder: &Path) -> std::io::Result<PathBuf> {
    let found: Vec<std::fs::DirEntry> = std::fs::read_dir(folder)?.collect::<Result<_, _>>()?;
    let [entry] = found.as_slice() else {
        return Err(bad_archive("the archive does not hold one app".into()));
    };
    let app = entry.path();
    // `file_type` does not follow a link, unlike `Path::is_dir`.
    if entry.file_type()?.is_dir() && app.extension().is_some_and(|e| e == "app") {
        return Ok(app);
    }
    Err(bad_archive("the archive does not hold one app".into()))
}

/// The code requirement for the update: the app `identifier` signed with a Developer ID of
/// `team`. A build signed without one (ad hoc) cannot tell a genuine update, so it refuses.
fn requirement(identifier: &str, team: Option<&str>) -> Result<String, UpdateFailure> {
    let team = team.ok_or_else(|| {
        UpdateFailure::new(
            UpdateProblem::CannotVerify,
            format!(
                "this build of Lectern is not signed with a Developer ID, so it cannot check \
                 an update: {REINSTALL}"
            ),
        )
    })?;
    Ok(signature::developer_id(identifier, team))
}

/// The app of the program at `program`: `<name>.app` for `<name>.app/Contents/MacOS/<file>`.
fn bundle_of(program: &Path) -> Option<PathBuf> {
    let macos = program.parent()?;
    let contents = macos.parent()?;
    let app = contents.parent()?;
    let shaped = macos.file_name()? == "MacOS"
        && contents.file_name()? == "Contents"
        && app.extension()? == "app";
    shaped.then(|| app.to_path_buf())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::system::signature::tests::{TEST_ID, signed_app};
    use crate::testing::TempFolder;
    use flate2::{Compression, write::GzEncoder};
    use std::io::Read;
    use std::os::unix::fs::PermissionsExt;

    /// The requirement the test app meets.
    fn test_requirement() -> String {
        format!("identifier \"{TEST_ID}\"")
    }

    /// An installed app at `folder/Lectern.app` holding a file that says `old`.
    fn installed_in(folder: &Path) -> Installed {
        let path = folder.join("Lectern.app");
        std::fs::create_dir_all(path.join("Contents")).unwrap();
        std::fs::write(path.join("Contents/version"), "old").unwrap();
        Installed::at(path, test_requirement()).unwrap()
    }

    /// An update archive of `app` with the top folder `Lectern.app`, as the release script
    /// packs it.
    fn archive_of(app: &Path) -> Vec<u8> {
        let mut tar = tar::Builder::new(GzEncoder::new(Vec::new(), Compression::fast()));
        tar.append_dir_all("Lectern.app", app).unwrap();
        tar.into_inner().unwrap().finish().unwrap()
    }

    /// An archive with one file named `name` as is (the tar library refuses such names when
    /// building).
    fn archive_with_name(name: &str) -> Vec<u8> {
        let mut header = tar::Header::new_old();
        header.as_old_mut().name[..name.len()].copy_from_slice(name.as_bytes());
        header.set_size(3);
        header.set_cksum();
        let mut tar = tar::Builder::new(GzEncoder::new(Vec::new(), Compression::fast()));
        tar.append(&header, &b"bad"[..]).unwrap();
        tar.into_inner().unwrap().finish().unwrap()
    }

    /// What the installed app's marker file says, if it is there.
    fn version_of(installed: &Installed) -> Option<String> {
        std::fs::read_to_string(installed.path.join("Contents/version")).ok()
    }

    /// The names in `folder`.
    fn names_in(folder: &Path) -> Vec<String> {
        std::fs::read_dir(folder)
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect()
    }

    #[test]
    fn the_app_is_found_from_its_program() {
        let program = Path::new("/Applications/Lectern.app/Contents/MacOS/lectern");
        assert_eq!(
            bundle_of(program),
            Some(PathBuf::from("/Applications/Lectern.app"))
        );
        assert_eq!(bundle_of(Path::new("/usr/local/bin/lectern")), None);
        assert_eq!(bundle_of(Path::new("/a/Contents/MacOS/lectern")), None);
    }

    #[test]
    fn a_build_without_a_developer_id_refuses_to_check_an_update() {
        let refused = requirement("com.lecternstudy.lectern", None).unwrap_err();
        assert_eq!(refused.problem, UpdateProblem::CannotVerify);
        assert!(refused.detail.contains("lecternstudy.com"), "{refused:?}");
        let required = requirement("com.lecternstudy.lectern", Some("ABCDE12345")).unwrap();
        assert_eq!(
            required,
            signature::developer_id("com.lecternstudy.lectern", "ABCDE12345")
        );
    }

    #[test]
    fn an_app_this_account_cannot_replace_is_not_updated_in_place() {
        let folder = TempFolder::new("bundle-locked");
        let installed = installed_in(&folder);
        std::fs::set_permissions(&*folder, std::fs::Permissions::from_mode(0o555)).unwrap();
        let refused = Installed::at(installed.path.clone(), test_requirement());
        let refused_later = installed.install(b"");
        std::fs::set_permissions(&*folder, std::fs::Permissions::from_mode(0o755)).unwrap();
        let refused = refused.err().expect("the folder is read-only");
        assert_eq!(refused.problem, UpdateProblem::CannotReplace);
        assert!(
            refused.detail.contains("drag it to Applications"),
            "{refused:?}"
        );
        assert!(refused_later.is_err(), "checked again at install");
        assert_eq!(version_of(&installed).as_deref(), Some("old"));
    }

    #[test]
    fn a_checked_update_replaces_the_app_and_leaves_nothing_behind() {
        let folder = TempFolder::new("bundle-install");
        let installed = installed_in(&folder);
        let source = TempFolder::new("bundle-install-source");
        let archive = archive_of(&signed_app(&source));
        assert_eq!(installed.install(&archive), Ok(()));
        assert_eq!(version_of(&installed), None, "the old app is gone");
        assert_eq!(
            signature::check(&installed.path, &test_requirement()),
            Ok(())
        );
        assert_eq!(names_in(&folder), ["Lectern.app"]);
    }

    #[test]
    fn an_update_that_fails_the_check_leaves_the_app_untouched() {
        let folder = TempFolder::new("bundle-refused");
        let installed = installed_in(&folder);
        let source = TempFolder::new("bundle-refused-source");
        let app = signed_app(&source);
        let other_team = Installed::at(
            installed.path.clone(),
            signature::developer_id(TEST_ID, "ABCDE12345"),
        )
        .unwrap();
        assert!(other_team.install(&archive_of(&app)).is_err());
        std::fs::write(app.join("Contents/Resources/notes.txt"), "changed").unwrap();
        let refused = installed.install(&archive_of(&app)).unwrap_err();
        assert_eq!(refused.problem, UpdateProblem::CannotVerify);
        assert!(
            refused.detail.contains("not signed by Lectern's developer"),
            "{refused:?}"
        );
        assert_eq!(version_of(&installed).as_deref(), Some("old"));
        assert_eq!(names_in(&folder), ["Lectern.app"]);
    }

    /// An archive whose only entry is a link `Lectern.app` to `target`.
    fn archive_with_link_to(target: &Path) -> Vec<u8> {
        let mut header = tar::Header::new_gnu();
        header.set_entry_type(tar::EntryType::Symlink);
        header.set_size(0);
        let mut tar = tar::Builder::new(GzEncoder::new(Vec::new(), Compression::fast()));
        tar.append_link(&mut header, "Lectern.app", target).unwrap();
        tar.into_inner().unwrap().finish().unwrap()
    }

    /// An archive of the files `names` (each holding `size` zero bytes).
    fn archive_of_files(names: &[&str], size: usize) -> Vec<u8> {
        let mut tar = tar::Builder::new(GzEncoder::new(Vec::new(), Compression::fast()));
        for name in names {
            let mut header = tar::Header::new_gnu();
            header.set_size(size as u64);
            header.set_mode(0o644);
            header.set_cksum();
            tar.append_data(&mut header, name, std::io::repeat(0).take(size as u64))
                .unwrap();
        }
        tar.into_inner().unwrap().finish().unwrap()
    }

    /// yt-dlp's folder holds links within itself (the Python framework's, see
    /// app/sidecars/tools.json); an update keeps them as links, or their signatures break.
    #[test]
    fn a_link_inside_the_app_stays_a_link() {
        let folder = TempFolder::new("bundle-inner-link");
        let internal = "Lectern.app/Contents/Resources/yt-dlp/_internal";
        let target = "Python.framework/Versions/3.14/Python";
        let mut tar = tar::Builder::new(GzEncoder::new(Vec::new(), Compression::fast()));
        let mut file = tar::Header::new_gnu();
        file.set_size(0);
        file.set_mode(0o755);
        file.set_cksum();
        tar.append_data(&mut file, format!("{internal}/{target}"), std::io::empty())
            .unwrap();
        let mut link = tar::Header::new_gnu();
        link.set_entry_type(tar::EntryType::Symlink);
        link.set_size(0);
        tar.append_link(&mut link, format!("{internal}/Python"), target)
            .unwrap();
        let archive = tar.into_inner().unwrap().finish().unwrap();
        assert!(unpack(&archive, &folder).is_ok());
        let unpacked = folder.join(internal).join("Python");
        assert_eq!(std::fs::read_link(&unpacked).unwrap(), Path::new(target));
        assert!(
            unpacked.is_file(),
            "the link leads to the framework's program"
        );
    }

    #[test]
    fn a_link_in_place_of_the_app_is_refused() {
        let folder = TempFolder::new("bundle-link");
        let installed = installed_in(&folder);
        let source = TempFolder::new("bundle-link-source");
        let app = signed_app(&source);
        let refused = installed.install(&archive_with_link_to(&app)).unwrap_err();
        assert_eq!(refused.problem, UpdateProblem::Other);
        assert!(
            refused.detail.contains("does not hold one app"),
            "{refused:?}"
        );
        assert_eq!(version_of(&installed).as_deref(), Some("old"));
        assert!(
            !std::fs::symlink_metadata(&installed.path)
                .unwrap()
                .is_symlink()
        );
        assert_eq!(names_in(&folder), ["Lectern.app"]);
    }

    #[test]
    fn an_archive_without_exactly_one_app_is_refused() {
        let folder = TempFolder::new("bundle-shape");
        let installed = installed_in(&folder);
        let two = archive_of_files(&["Lectern.app/a", "Other.app/b"], 1);
        for archive in [
            two,
            archive_of_files(&["Lectern/a"], 1),
            archive_of_files(&[], 0),
        ] {
            let refused = installed.install(&archive).unwrap_err().detail;
            assert!(refused.contains("does not hold one app"), "{refused}");
        }
        assert_eq!(version_of(&installed).as_deref(), Some("old"));
        assert_eq!(names_in(&folder), ["Lectern.app"]);
    }

    #[test]
    fn an_archive_that_unpacks_too_large_is_refused() {
        let folder = TempFolder::new("bundle-large");
        let installed = installed_in(&folder);
        let size = usize::try_from(MAX_UNPACKED_BYTES).unwrap() + 1;
        let refused = installed.install(&archive_of_files(&["Lectern.app/big"], size));
        let refused = refused.unwrap_err().detail;
        assert!(refused.contains("unpacks to more than"), "{refused}");
        assert_eq!(names_in(&folder), ["Lectern.app"]);
    }

    #[test]
    fn a_staging_folder_that_cannot_be_removed_is_reported() {
        let folder = TempFolder::new("bundle-leftover");
        let installed = installed_in(&folder);
        let locked = folder.join(".Lectern.app.update/locked");
        std::fs::create_dir_all(&locked).unwrap();
        std::fs::write(locked.join("file"), "x").unwrap();
        std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o555)).unwrap();
        let refused = installed.install(b"");
        std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o755)).unwrap();
        let refused = refused.unwrap_err();
        assert_eq!(refused.problem, UpdateProblem::CannotReplace);
        assert!(
            refused.detail.contains("an earlier update left"),
            "{refused:?}"
        );
        assert!(refused.detail.contains(REINSTALL), "{refused:?}");
        assert_eq!(version_of(&installed).as_deref(), Some("old"));
    }

    #[test]
    fn an_archive_entry_outside_its_folder_is_refused() {
        let folder = TempFolder::new("bundle-escape");
        let installed = installed_in(&folder);
        for name in [
            "../escaped",
            "/tmp/lectern-escaped",
            "Lectern.app/../../escaped",
        ] {
            let refused = installed
                .install(&archive_with_name(name))
                .unwrap_err()
                .detail;
            assert!(refused.contains("outside its folder"), "{name}: {refused}");
        }
        assert!(!folder.join("escaped").exists());
        assert!(!folder.parent().unwrap().join("escaped").exists());
        assert!(!Path::new("/tmp/lectern-escaped").exists());
        assert_eq!(version_of(&installed).as_deref(), Some("old"));
        assert_eq!(names_in(&folder), ["Lectern.app"]);
    }
}
