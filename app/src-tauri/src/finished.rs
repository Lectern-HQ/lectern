//! The last finished job's transcript files, kept by Rust, so the window can export one by
//! its format and never passes a path. A transcript in History is named by its id instead;
//! this is for one History could not take.

use std::path::PathBuf;
use std::sync::Mutex;

use crate::steps::save::SavedFiles;
use crate::system::lock::lock;

/// The files of the last transcript this run of the app made, if any.
#[derive(Default)]
pub struct Finished(Mutex<Option<SavedFiles>>);

impl Finished {
    /// Remembers `files` as the last transcript's.
    pub fn set(&self, files: SavedFiles) {
        *lock(&self.0) = Some(files);
    }

    /// The last transcript's file of `format` (`txt`, `srt` or `vtt`).
    pub fn file(&self, format: &str) -> Result<PathBuf, String> {
        let last = lock(&self.0);
        let files = last.as_ref().ok_or("no transcript has been made yet")?;
        file_of(files, format)
    }
}

/// The file of `format` among `files`, if it is a format to export.
pub fn file_of(files: &SavedFiles, format: &str) -> Result<PathBuf, String> {
    files
        .exported(format)
        .map(PathBuf::from)
        .ok_or_else(|| format!("{format} is not a format to export"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    #[test]
    fn exports_come_from_the_last_transcript_only() {
        let finished = Finished::default();
        assert_eq!(
            finished.file("txt").unwrap_err(),
            "no transcript has been made yet"
        );
        finished.set(SavedFiles::at(Path::new("/out"), "a"));
        finished.set(SavedFiles::at(Path::new("/out"), "b"));
        assert_eq!(finished.file("vtt").unwrap(), Path::new("/out/b.vtt"));
        assert_eq!(
            finished.file("json").unwrap_err(),
            "json is not a format to export"
        );
    }
}
