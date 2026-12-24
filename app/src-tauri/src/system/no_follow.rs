//! Opening a file itself, never what a link in its place points to.

use std::fs::{File, OpenOptions};
use std::io;
use std::path::Path;

#[cfg(unix)]
use rustix::fs::OFlags;

/// Makes `options` never follow a link in the file's place: on Unix the open then fails, on
/// Windows it opens the link itself, which the caller has to refuse.
pub fn never_follow(options: &mut OpenOptions) {
    #[cfg(unix)]
    set_flags(options, OFlags::NOFOLLOW);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        /// Opens a link (reparse point) itself.
        const FILE_FLAG_OPEN_REPARSE_POINT: u32 = 0x0020_0000;
        options.custom_flags(FILE_FLAG_OPEN_REPARSE_POINT);
    }
    #[cfg(not(any(unix, windows)))]
    let _ = options;
}

/// Opens `path` with `options`, only if it is a regular file: a pipe or anything else in its
/// place is refused, on Unix without waiting for a pipe's other end and never through a
/// link. Windows still follows a link here.
pub fn open_regular(options: &mut OpenOptions, path: &Path) -> io::Result<File> {
    #[cfg(unix)]
    set_flags(options, OFlags::NOFOLLOW | OFlags::NONBLOCK);
    let file = options.open(path)?;
    if !file.metadata()?.is_file() {
        return Err(io::Error::other("it is not a regular file"));
    }
    Ok(file)
}

/// Sets the Unix `flags`, in place of any set before.
#[cfg(unix)]
fn set_flags(options: &mut OpenOptions, flags: OFlags) {
    use std::os::unix::fs::OpenOptionsExt;
    options.custom_flags(flags.bits().cast_signed());
}
