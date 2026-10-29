//! Checking a large file by its SHA-256 without reading it each time: the hash is computed
//! once and remembered, for the length of the run, with what identifies that version of
//! the file. Nothing is written to disk, so no other program can forge what was checked.
//! Only a regular file is read: a link or a pipe in a model's place is refused.

use std::collections::HashMap;
use std::fs::{File, Metadata};
use std::path::{Path, PathBuf};
use std::sync::LazyLock;
use std::time::SystemTime;

use parking_lot::Mutex;
use sha2::{Digest, Sha256};

use crate::system::fetch;
use crate::system::process::Cancel;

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

/// Whether `path` is a file of exactly `bytes` bytes whose SHA-256 is `sha256` (lower
/// case hex). The file is read only when this version of it was not hashed before.
pub fn matches(path: &Path, bytes: u64, sha256: &str) -> bool {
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
    if let Some(hash) = remembered(path, stamp) {
        return hash == sha256;
    }
    let Some(hash) = hash_of(&mut file, bytes) else {
        return false;
    };
    // A file that changed while it was read is hashed again next time.
    if file
        .metadata()
        .is_ok_and(|after| Stamp::of(&after) == stamp)
    {
        HASHED
            .lock()
            .insert(path.to_path_buf(), (stamp, hash.clone()));
    }
    hash == sha256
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
    (read == bytes).then(|| format!("{:x}", hasher.finalize()))
}
