//! New files in folders other programs can write in too (the output folder, the place an
//! export goes, the folders of the old History): a file is always created new, never opened
//! through a link, and a name held by anything, a dangling link too, counts as taken.

use std::fs::File;
use std::io::Write;
use std::path::Path;

/// How many hex digits [`unguessable`] gives: 64 bits.
const UNGUESSABLE_DIGITS: usize = 16;
/// The end of the new file [`replace`] fills beside the one it replaces.
const FRESH_SUFFIX: &str = "new";

/// Creates the file `path` for writing. Fails if anything is there already, a link too, so
/// it never writes into a file someone else put in its place.
pub fn create(path: &Path) -> std::io::Result<File> {
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(rustix::fs::OFlags::NOFOLLOW.bits().cast_signed());
    }
    options.open(path)
}

/// Creates the file `path` (see [`create`]) holding `contents`. A file that cannot be
/// written whole is removed.
pub fn write(path: &Path, contents: impl AsRef<[u8]>) -> std::io::Result<()> {
    fill(path, |file| file.write_all(contents.as_ref()))
}

/// Copies `source` into the new file `target` (see [`create`]). A copy that fails halfway
/// is removed.
pub fn copy(source: &Path, target: &Path) -> std::io::Result<()> {
    let mut from = File::open(source)?;
    fill(target, |file| std::io::copy(&mut from, file).map(drop))
}

/// Puts a new `target` in place: `write` fills a new file beside it, `.<random>.new`, never
/// through a link (see [`create`]), which is then renamed over `target`, so a
/// crash or a failed write never leaves it half written. The new file's name does not grow
/// with `target`'s, so a name near the length limit works too. The new file is removed if
/// anything fails.
pub fn replace(
    target: &Path,
    write: impl FnOnce(File) -> std::io::Result<()>,
) -> std::io::Result<()> {
    let fresh = target.with_file_name(format!(".{}.{FRESH_SUFFIX}", unguessable()));
    let done = write(create(&fresh)?).and_then(|()| std::fs::rename(&fresh, target));
    if done.is_err() {
        let _ = std::fs::remove_file(&fresh);
    }
    done
}

/// Creates the file `path` (see [`create`]) and has `with` fill it. If `with` fails, the
/// file is removed: this call made it, so it is no one else's.
fn fill(path: &Path, with: impl FnOnce(&mut File) -> std::io::Result<()>) -> std::io::Result<()> {
    let filled = with(&mut create(path)?);
    if filled.is_err() {
        // The fill's own error is the one to report.
        drop(std::fs::remove_file(path));
    }
    filled
}

/// Whether something has the name `path`: a file, a folder, or a link, even one that leads
/// nowhere.
pub fn is_taken(path: &Path) -> bool {
    std::fs::symlink_metadata(path).is_ok()
}

/// A part of a file name that is hard to guess beforehand, in hex, from the standard
/// library's `RandomState`, which today is seeded from the system's random source (not a
/// documented promise). Only makes it harder to block a name in advance: [`create`] is what
/// keeps a write from going through a link, whatever the name.
pub fn unguessable() -> String {
    use std::hash::BuildHasher;
    let value = std::collections::hash_map::RandomState::new().hash_one(());
    format!("{value:0UNGUESSABLE_DIGITS$x}")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::TempFolder;

    #[cfg(unix)]
    #[test]
    fn a_planted_link_is_never_written_through() {
        let dir = TempFolder::new("new-file-link");
        let victim = dir.join("victim");
        std::fs::write(&victim, "keep me").unwrap();
        let [live, dangling] = [dir.join("live"), dir.join("dangling")];
        std::os::unix::fs::symlink(&victim, &live).unwrap();
        std::os::unix::fs::symlink(dir.join("nowhere"), &dangling).unwrap();
        for link in [&live, &dangling] {
            assert!(is_taken(link));
            let err = write(link, "x").unwrap_err();
            assert_eq!(err.kind(), std::io::ErrorKind::AlreadyExists);
            assert!(copy(&victim, link).is_err());
        }
        assert_eq!(std::fs::read_to_string(&victim).unwrap(), "keep me");
        assert!(!is_taken(&dir.join("nowhere")));
    }

    #[test]
    fn new_files_are_written_and_copied_but_never_replace_one() {
        let dir = TempFolder::new("new-file");
        let [one, two] = [dir.join("one"), dir.join("two")];
        assert!(!is_taken(&one));
        write(&one, "hello").unwrap();
        assert!(is_taken(&one));
        copy(&one, &two).unwrap();
        assert_eq!(std::fs::read_to_string(&two).unwrap(), "hello");
        assert!(write(&one, "again").is_err());
        assert!(copy(&dir.join("gone"), &dir.join("three")).is_err());
        assert!(!is_taken(&dir.join("three")));
        assert_eq!(std::fs::read_to_string(&one).unwrap(), "hello");
    }

    #[test]
    fn a_new_file_that_cannot_be_filled_is_removed() {
        let dir = TempFolder::new("new-file-fill");
        let path = dir.join("half");
        let err = fill(&path, |file| {
            file.write_all(b"half")?;
            Err(std::io::Error::other("the disk is full"))
        })
        .unwrap_err();
        assert_eq!(err.to_string(), "the disk is full");
        assert!(!is_taken(&path), "the half written file is removed");
        std::fs::write(&path, "the user's").unwrap();
        assert!(fill(&path, |_| Err(std::io::Error::other("never"))).is_err());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "the user's");
    }

    #[test]
    fn unguessable_parts_differ_and_have_a_fixed_length() {
        let [a, b] = [unguessable(), unguessable()];
        assert_ne!(a, b);
        assert_eq!(a.len(), UNGUESSABLE_DIGITS);
        assert!(a.chars().all(|c| c.is_ascii_hexdigit()));
    }
}
