//! Checking a large file by its SHA-256 without reading it each time: the hash is computed
//! once and remembered, for the length of the run, with what identifies that version of
//! the file. Nothing is written to disk, so no other program can forge what was checked.
//! Only a regular file is read: a link or a pipe in a model's place is refused. Two
//! checks of the same file at once read it once: the second waits for the first's hash.
//! [`may_match`] answers without reading, for the window's first screen.

use std::collections::HashMap;
use std::fs::{File, Metadata};
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock};
use std::time::SystemTime;

use parking_lot::Mutex;

use crate::system::fetch;
use crate::system::process::Cancel;
use crate::system::sha256::Sha256;

/// What identifies one version of a file: changing what is in it, or putting another file
/// in its place, changes at least one of these.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Stamp {
    /// Its size in bytes.
    bytes: u64,
    /// When its content last changed, as the file says; a program can set this back.
    modified: Option<SystemTime>,
    /// The disk and the file on it (device and inode): another file put in its place has
    /// another inode.
    #[cfg(unix)]
    file_id: (u64, u64),
    /// When the file last changed in any way (content, name, permissions), in seconds and
    /// nanoseconds. Unlike the modified time, no program can set it back.
    #[cfg(unix)]
    changed: (i64, i64),
}

impl Stamp {
    /// The stamp of the file `meta` describes.
    fn of(meta: &Metadata) -> Self {
        #[cfg(unix)]
        use std::os::unix::fs::MetadataExt;
        Self {
            bytes: meta.len(),
            modified: meta.modified().ok(),
            #[cfg(unix)]
            file_id: (meta.dev(), meta.ino()),
            #[cfg(unix)]
            changed: (meta.ctime(), meta.ctime_nsec()),
        }
    }
}

/// The SHA-256 computed for each file this run, with the stamp of the version hashed.
static HASHED: LazyLock<Mutex<HashMap<PathBuf, (Stamp, String)>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

/// One lock for each file being hashed, held while it is read, so a second check of the
/// same file waits for the first one's hash instead of reading the file again.
static HASHING: LazyLock<Mutex<HashMap<PathBuf, Arc<Mutex<()>>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

/// Whether `path` is a file of exactly `bytes` bytes whose SHA-256 is `sha256` (lower
/// case hex). The file is read only when this version of it was not hashed before.
pub fn matches(path: &Path, bytes: u64, sha256: &str) -> bool {
    matches_by(path, bytes, sha256, &hash_of)
}

/// Whether `path` may be a file of `bytes` bytes whose SHA-256 is `sha256`, as far as is
/// known without reading it: a regular file of that size, and not a version of it already
/// hashed to something else. [`matches`] gives the answer for sure.
pub fn may_match(path: &Path, bytes: u64, sha256: &str) -> bool {
    let Ok(meta) = std::fs::symlink_metadata(path) else {
        return false;
    };
    if !(meta.is_file() && meta.len() == bytes) {
        return false;
    }
    remembered(path, Stamp::of(&meta)).is_none_or(|hash| hash == sha256)
}

/// [`matches`], hashing with `hash` when the file must be read.
fn matches_by(
    path: &Path,
    bytes: u64,
    sha256: &str,
    hash: &dyn Fn(&mut File, u64) -> Option<String>,
) -> bool {
    let is_candidate = |meta: &Metadata| meta.is_file() && meta.len() == bytes;
    // Looked at before opening: opening a pipe would wait for a writer.
    if !std::fs::symlink_metadata(path).is_ok_and(|meta| is_candidate(&meta)) {
        return false;
    }
    let Ok(mut file) = open_regular(path) else {
        return false;
    };
    let Ok(meta) = file.metadata() else {
        return false;
    };
    if !is_candidate(&meta) {
        return false;
    }
    let stamp = Stamp::of(&meta);
    let turn = turn_of(path);
    let _hashing = turn.lock();
    let found = remembered(path, stamp)
        .filter(|_| TRUSTS_REMEMBERED)
        .or_else(|| hashed_now(path, &mut file, stamp, hash));
    found.is_some_and(|found| found == sha256)
}

/// Remembers `sha256` as the hash of the file now at `path`, which a download checked
/// when its metadata was `checked`, so a job right after the install does not read it
/// again. Only if it is still that file, with nothing changed but its name (a rename
/// changes only the time of the last change); otherwise it is hashed when next checked.
pub(crate) fn remember_checked(path: &Path, checked: &Metadata, sha256: &str) {
    let Ok(now) = open_regular(path).and_then(|file| file.metadata()) else {
        return;
    };
    let now = Stamp::of(&now);
    if now.is_renamed(&Stamp::of(checked)) {
        HASHED
            .lock()
            .insert(path.to_path_buf(), (now, sha256.to_owned()));
    }
}

impl Stamp {
    /// Whether `self` is the file `before` describes, with only its name changed since.
    fn is_renamed(&self, before: &Stamp) -> bool {
        let renamed = Stamp {
            #[cfg(unix)]
            changed: self.changed,
            ..*before
        };
        renamed == *self
    }
}

/// The lock held while `path` is hashed.
fn turn_of(path: &Path) -> Arc<Mutex<()>> {
    Arc::clone(HASHING.lock().entry(path.to_path_buf()).or_default())
}

/// The hash of `file` (the version `stamp` describes), computed with `hash` and remembered
/// unless the file changed while it was read; `None` if it could not be read whole.
fn hashed_now(
    path: &Path,
    file: &mut File,
    stamp: Stamp,
    hash: &dyn Fn(&mut File, u64) -> Option<String>,
) -> Option<String> {
    let found = hash(file, stamp.bytes)?;
    // A file that changed while it was read is hashed again next time.
    if file
        .metadata()
        .is_ok_and(|after| Stamp::of(&after) == stamp)
    {
        HASHED
            .lock()
            .insert(path.to_path_buf(), (stamp, found.clone()));
    }
    Some(found)
}

/// Opens `path` for reading, never through a link and without waiting: if something else
/// took the file's place since it was looked at, the open fails or returns at once, and
/// the caller checks the handle is a regular file.
fn open_regular(path: &Path) -> std::io::Result<File> {
    let mut options = std::fs::OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use rustix::fs::OFlags;
        use std::os::unix::fs::OpenOptionsExt;
        let flags = OFlags::NOFOLLOW | OFlags::NONBLOCK;
        options.custom_flags(flags.bits().cast_signed());
    }
    options.open(path)
}

/// Whether [`matches`] trusts a remembered hash: only where the [`Stamp`] tells every
/// version of a file apart. [`may_match`] always uses them, as a job checks again anyway.
// shortcut: stable Rust gives no change time or file id on Windows, so a file rewritten with
// its old size and modified time looks unchanged; there each full check reads the file
// again. Upgrade with #104 (the file id and change time from the Windows API).
const TRUSTS_REMEMBERED: bool = cfg!(unix);

/// The hash remembered for `path`, if it was computed for the version `stamp` describes.
fn remembered(path: &Path, stamp: Stamp) -> Option<String> {
    HASHED
        .lock()
        .get(path)
        .filter(|(seen, _)| *seen == stamp)
        .map(|(_, hash)| hash.clone())
}

/// The SHA-256 of the `bytes` bytes of `file`, in lower case hex; `None` if it could not
/// be read whole.
fn hash_of(file: &mut File, bytes: u64) -> Option<String> {
    let mut hasher = Sha256::new();
    let read = fetch::hash_start(file, bytes, &mut hasher, &Cancel::default()).ok()?;
    (read == bytes).then(|| hasher.hex())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::system::sha256::hex_of;
    use crate::testing::TempFolder;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::{Arc, Barrier};
    use std::time::Duration;

    /// The content of the test file.
    const BODY: &[u8] = b"a model";

    /// How many times [`slow_hash`] ran; only the test that uses it counts.
    static SLOW_HASHES: AtomicUsize = AtomicUsize::new(0);

    /// [`hash_of`], slowed down so two checks overlap, and counted.
    fn slow_hash(file: &mut File, bytes: u64) -> Option<String> {
        SLOW_HASHES.fetch_add(1, Ordering::SeqCst);
        std::thread::sleep(Duration::from_millis(200));
        hash_of(file, bytes)
    }

    /// A file holding `body` in a scratch folder named `name`.
    fn file_with(name: &str, body: &[u8]) -> (TempFolder, PathBuf) {
        let dir = TempFolder::new(&format!("hashed-{name}"));
        let path = dir.join("model.bin");
        std::fs::write(&path, body).unwrap();
        (dir, path)
    }

    #[test]
    fn two_checks_at_once_hash_the_file_once() {
        let (_dir, path) = file_with("at-once", BODY);
        let sha256 = hex_of(BODY);
        let start = Arc::new(Barrier::new(2));
        let checks: Vec<_> = (0..2)
            .map(|_| {
                let (path, sha256, start) = (path.clone(), sha256.clone(), Arc::clone(&start));
                std::thread::spawn(move || {
                    start.wait();
                    matches_by(&path, BODY.len() as u64, &sha256, &slow_hash)
                })
            })
            .collect();
        for check in checks {
            assert!(check.join().unwrap());
        }
        // Where a remembered hash is not trusted, the second check waits, then reads too.
        let reads = if TRUSTS_REMEMBERED { 1 } else { 2 };
        assert_eq!(SLOW_HASHES.load(Ordering::SeqCst), reads);
    }

    #[test]
    fn a_file_not_hashed_yet_may_match_by_its_size_alone() {
        let (_dir, path) = file_with("by-size", b"another");
        assert!(
            may_match(&path, 7, &hex_of(BODY)),
            "the content is not read"
        );
        assert!(!may_match(&path, 8, &hex_of(BODY)), "the size is checked");
        assert!(!may_match(&path.with_extension("gone"), 7, &hex_of(BODY)));
    }

    #[cfg(unix)]
    #[test]
    fn a_file_that_cannot_be_read_may_match_as_nothing_is_read() {
        use std::os::unix::fs::PermissionsExt;
        let (_dir, path) = file_with("unreadable", BODY);
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o000)).unwrap();
        assert!(may_match(&path, BODY.len() as u64, &hex_of(BODY)));
        assert!(!matches(&path, BODY.len() as u64, &hex_of(BODY)));
    }

    #[test]
    fn a_file_hashed_to_another_sha256_no_longer_may_match() {
        let (_dir, path) = file_with("other-hash", b"another");
        assert!(!matches(&path, 7, &hex_of(BODY)));
        assert!(!may_match(&path, 7, &hex_of(BODY)));
    }

    #[test]
    fn a_file_hashed_to_its_sha256_may_match() {
        let (_dir, path) = file_with("right-hash", BODY);
        assert!(matches(&path, BODY.len() as u64, &hex_of(BODY)));
        assert!(may_match(&path, BODY.len() as u64, &hex_of(BODY)));
    }

    /// A hash function that fails the test: the file must not be read.
    fn never_hashed(_: &mut File, _: u64) -> Option<String> {
        panic!("the file was read again")
    }

    #[test]
    fn a_file_checked_by_its_download_is_not_read_again_once_renamed() {
        let (dir, part) = file_with("checked", BODY);
        let checked = std::fs::metadata(&part).unwrap();
        let path = dir.join("model.final");
        std::fs::rename(&part, &path).unwrap();
        remember_checked(&path, &checked, &hex_of(BODY));
        let now = Stamp::of(&std::fs::metadata(&path).unwrap());
        assert_eq!(remembered(&path, now), Some(hex_of(BODY)));
        // Where a remembered hash is not trusted (Windows), a full check reads the file again.
        let hash = if TRUSTS_REMEMBERED {
            never_hashed
        } else {
            hash_of
        };
        assert!(matches_by(&path, BODY.len() as u64, &hex_of(BODY), &hash));
    }

    #[test]
    fn another_file_in_the_checked_ones_place_is_not_remembered() {
        let (dir, part) = file_with("swapped", BODY);
        let checked = std::fs::metadata(&part).unwrap();
        let path = dir.join("model.final");
        std::fs::write(&path, b"a mode!").unwrap();
        remember_checked(&path, &checked, &hex_of(BODY));
        assert!(!matches(&path, BODY.len() as u64, &hex_of(BODY)));
        remember_checked(&dir.join("gone"), &checked, &hex_of(BODY));
    }

    #[test]
    fn a_file_changed_after_a_failed_hash_may_match_again() {
        let (_dir, path) = file_with("changed", b"another");
        assert!(!matches(&path, 7, &hex_of(BODY)));
        std::fs::write(&path, b"a model").unwrap();
        // Dated later, as a real change is: Windows can give two quick writes one time.
        let later = std::time::SystemTime::now() + Duration::from_secs(1);
        File::options()
            .write(true)
            .open(&path)
            .unwrap()
            .set_modified(later)
            .unwrap();
        assert!(may_match(&path, 7, &hex_of(BODY)));
    }
}
