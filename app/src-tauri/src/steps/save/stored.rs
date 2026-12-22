//! The transcript's `.json`: the speech, the long silences and, under the key `lectern`, what
//! Lectern knows about the transcript. That block makes the transcript files themselves the
//! History, and marks a `.json` as Lectern's: one without it is never listed or deleted.

use std::borrow::Cow;
use std::io::Write;
use std::path::Path;

use serde::{Deserialize, Serialize};

use super::SavedFiles;
use crate::steps::audio::Silence;
use crate::steps::transcribe::Segment;
use crate::system::new_file;

/// The version of the [`About`] block this Lectern writes. A later version that changes the
/// block raises it, so it can still read the blocks written before.
pub const ABOUT_VERSION: u32 = 1;

/// What Lectern knows about a transcript, kept in its `.json`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct About {
    /// The block's format, [`ABOUT_VERSION`] when written by this Lectern.
    pub version: u32,
    /// When it was made, in milliseconds since 1970: its id in History.
    pub made: u64,
    /// The lecture's title.
    pub title: String,
    /// The language code it was made in.
    pub language: String,
    /// The day it was made, `YYYY-MM-DD`.
    pub date: String,
    /// How long the recording runs, in seconds.
    pub duration: f64,
    /// The kept recording's file name, if the user keeps recordings.
    pub media: Option<String>,
}

/// What the `.json` file holds. Unknown keys are ignored, so a file written by a later
/// Lectern is still read.
#[derive(Serialize, Deserialize)]
struct Stored<'a> {
    /// What Lectern knows about the transcript; missing in files from before History was
    /// read from the files.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    lectern: Option<Cow<'a, About>>,
    /// The speech, one segment per stretch.
    segments: Cow<'a, [Segment]>,
    /// The long silences.
    silences: Cow<'a, [Silence]>,
}

/// Only the `lectern` block of a `.json`, to list History without keeping the speech.
#[derive(Deserialize)]
struct Header {
    /// What Lectern knows about the transcript, if the file has the block.
    lectern: Option<About>,
}

/// Writes the new `.json` of `files` (see [`new_file::create`]) with `about`, the speech and
/// the silences.
pub fn write_json(
    files: &SavedFiles,
    about: &About,
    segments: &[Segment],
    silences: &[Silence],
) -> std::io::Result<()> {
    let stored = Stored {
        lectern: Some(Cow::Borrowed(about)),
        segments: Cow::Borrowed(segments),
        silences: Cow::Borrowed(silences),
    };
    new_file::write(&files.json, to_json(&stored))
}

/// The speech and silences of a saved transcript, read back from its `.json`.
pub fn read(files: &SavedFiles) -> std::io::Result<(Vec<Segment>, Vec<Silence>)> {
    let stored = load(files)?;
    Ok((stored.segments.into_owned(), stored.silences.into_owned()))
}

/// What the `.json` at `json` says about its transcript; `None` if it is missing, damaged,
/// or not Lectern's.
pub fn about(json: &Path) -> Option<About> {
    let text = std::fs::read_to_string(json).ok()?;
    serde_json::from_str::<Header>(&text).ok()?.lectern
}

/// Adds `about` to the `.json` of `files`, keeping its speech and silences, through
/// [`new_file::replace`] so a crash never leaves half a transcript.
pub fn add_about(files: &SavedFiles, about: &About) -> std::io::Result<()> {
    let stored = Stored {
        lectern: Some(Cow::Borrowed(about)),
        ..load(files)?
    };
    new_file::replace(&files.json, |mut fresh| {
        fresh.write_all(to_json(&stored).as_bytes())
    })
}

/// The whole `.json` of `files`.
fn load(files: &SavedFiles) -> std::io::Result<Stored<'static>> {
    let text = std::fs::read_to_string(&files.json)?;
    serde_json::from_str(&text).map_err(std::io::Error::other)
}

/// `stored` as the `.json` file's text.
fn to_json(stored: &Stored) -> String {
    serde_json::to_string_pretty(stored).expect("a transcript always serialises")
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::testing::TempFolder;

    /// What a transcript made at `made` and titled `title` says about itself.
    pub(crate) fn about_of(made: u64, title: &str) -> About {
        About {
            version: ABOUT_VERSION,
            made,
            title: title.into(),
            language: "fr".into(),
            date: "2026-10-14".into(),
            duration: 90.0,
            media: None,
        }
    }

    /// A `.json` as Lectern wrote it before History was read from the files.
    pub(crate) fn write_old_json(files: &SavedFiles) {
        std::fs::write(
            &files.json,
            r#"{"segments":[{"start":0.0,"end":90.0,"text":"Hello."}],"silences":[]}"#,
        )
        .unwrap();
    }

    #[test]
    fn the_block_about_a_transcript_is_written_first_and_read_back_alone() {
        let dir = TempFolder::new("stored-about");
        let files = SavedFiles::at(&dir, "s");
        let about = about_of(7, "Macro");
        write_json(&files, &about, &[], &[]).unwrap();
        let text = std::fs::read_to_string(&files.json).unwrap();
        assert!(text.find("\"lectern\"") < text.find("\"segments\""));
        assert_eq!(super::about(&files.json), Some(about));
    }

    #[test]
    fn a_json_without_the_block_damaged_or_missing_says_nothing() {
        let dir = TempFolder::new("stored-none");
        let files = SavedFiles::at(&dir, "s");
        assert_eq!(about(&files.json), None);
        write_old_json(&files);
        assert_eq!(about(&files.json), None);
        assert!(read(&files).is_ok());
        std::fs::write(&files.json, r#"{"lectern":{"made":1}}"#).unwrap();
        assert_eq!(about(&files.json), None);
        std::fs::write(&files.json, "not json").unwrap();
        assert_eq!(about(&files.json), None);
    }

    #[test]
    fn a_later_version_with_more_keys_is_still_read() {
        let dir = TempFolder::new("stored-later");
        let files = SavedFiles::at(&dir, "s");
        std::fs::write(
            &files.json,
            r#"{"lectern":{"version":2,"made":5,"title":"T","language":"en","date":"2027-01-01",
            "duration":3.0,"media":null,"course":"Macro"},"segments":[],"silences":[],"words":[]}"#,
        )
        .unwrap();
        assert_eq!(
            about(&files.json).map(|a| (a.version, a.made)),
            Some((2, 5))
        );
    }

    #[test]
    fn the_block_is_added_to_an_old_json_without_losing_its_speech() {
        let dir = TempFolder::new("stored-add");
        let files = SavedFiles::at(&dir, "s");
        write_old_json(&files);
        let before = read(&files).unwrap();
        add_about(&files, &about_of(9, "Old")).unwrap();
        assert_eq!(about(&files.json), Some(about_of(9, "Old")));
        assert_eq!(read(&files).unwrap(), before);
        assert_eq!(
            std::fs::read_dir(&*dir).unwrap().count(),
            1,
            "no new file left"
        );
        std::fs::write(&files.json, "not json").unwrap();
        assert!(add_about(&files, &about_of(9, "Old")).is_err());
        assert_eq!(std::fs::read_to_string(&files.json).unwrap(), "not json");
    }
}
