//! The free space on a disk, and whether a download or a WAV fits in it.

use std::path::Path;

/// Bytes in a megabyte, as the messages and the window count them.
pub const MEGABYTE: u64 = 1_000_000;
/// Space kept free on top of a download or a WAV, so the disk is never filled to the last
/// byte.
pub const SPACE_MARGIN: u64 = 256 * MEGABYTE;

/// The disk does not have room for what is about to be written.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct NotEnoughSpace {
    /// Bytes needed, with the margin.
    pub needed: u64,
    /// Bytes free.
    pub free: u64,
}

impl std::fmt::Display for NotEnoughSpace {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            f,
            "needs {} MB of free space and the disk has {} MB",
            self.needed / MEGABYTE,
            self.free / MEGABYTE
        )
    }
}

/// Free space on the disk that holds `dir` (or its nearest existing parent).
pub fn free_space(dir: &Path) -> Option<u64> {
    dir.ancestors()
        .find(|d| d.exists())
        .and_then(|d| fs4::available_space(d).ok())
}

/// Refuses `bytes` that do not fit, with the margin, in the `free` ones (if known).
pub fn check_space(bytes: u64, free: Option<u64>) -> Result<(), NotEnoughSpace> {
    let needed = bytes + SPACE_MARGIN;
    match free {
        Some(free) if free < needed => Err(NotEnoughSpace { needed, free }),
        _ => Ok(()),
    }
}
