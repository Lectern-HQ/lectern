//! What a job produces, and the same view of a transcript saved earlier: one constructor,
//! so a new transcript and one opened from History are drawn alike.

use serde::Serialize;

use crate::places;
use crate::steps::audio::Silence;
use crate::steps::save::{self, About, SavedFiles};
use crate::steps::transcribe::Segment;

/// A transcript as the window draws it.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Transcript {
    /// The lecture's title from the site, or [`save::FALLBACK_TITLE`] when it gives none.
    pub title: String,
    /// The language the transcript was made in, a code from `app/shared/languages.json`.
    pub language: String,
    /// The long silences found, for the "Break skipped" marker.
    pub silences: Vec<Silence>,
    /// The transcript, one segment per stretch of speech.
    pub segments: Vec<Segment>,
    /// The four files the transcript was saved as. Kept by Rust for export and the Finder;
    /// the window gets only [`Transcript::file_name`].
    #[serde(skip)]
    pub files: SavedFiles,
    /// The `.txt` file's name, for the window.
    pub file_name: String,
    /// The kept recording's file name, if the user keeps recordings.
    pub media: Option<String>,
    /// The transcript for reading: paragraphs with their start time, and the break.
    pub passages: Vec<save::Passage>,
    /// The `.txt` text, for Copy all.
    pub text: String,
    /// The day of the job, `YYYY-MM-DD`.
    pub date: String,
    /// How long the recording runs, in seconds, as far as the speech and silences show.
    pub duration: f64,
    /// The folder they were saved in, as the window shows it (`~/Documents/...`).
    pub folder: String,
    /// Its id in History, when it was made, which export and Show in Finder name it by.
    pub history_id: u64,
    /// Why History may not find a new transcript after the output folder changes: its folder
    /// could not be remembered. The files are saved either way. The list tells it with the warnings.
    #[serde(skip)]
    pub history_error: Option<String>,
    /// What did not work after the files were saved, in words for the window: the recording
    /// could not be kept, or the work folder could not be emptied. The transcript is saved
    /// either way.
    pub warnings: Vec<String>,
}

/// What a transcript is made from: what Lectern knows about it, and the saved files.
pub struct Saved {
    /// What the job knew, as saved in the `.json`.
    pub about: About,
    /// The output folder as the window shows it.
    pub folder: String,
    /// The four saved files.
    pub files: SavedFiles,
    /// The speech.
    pub segments: Vec<Segment>,
    /// The long silences.
    pub silences: Vec<Silence>,
}

impl Transcript {
    /// The transcript the window draws for `saved`.
    pub fn from_saved(saved: Saved) -> Self {
        Self {
            passages: save::passages(&saved.segments, &saved.silences),
            text: save::to_txt(&saved.segments, &saved.silences),
            duration: saved.about.duration,
            file_name: places::file_name(&saved.files.txt),
            history_id: saved.about.made,
            title: saved.about.title,
            language: saved.about.language,
            date: saved.about.date,
            folder: saved.folder,
            media: saved.about.media,
            files: saved.files,
            segments: saved.segments,
            silences: saved.silences,
            history_error: None,
            warnings: Vec::new(),
        }
    }

    /// This transcript with `warnings` (none, one or several) added to its warnings.
    pub fn warned(self, warnings: impl IntoIterator<Item = String>) -> Self {
        let warnings = self.warnings.into_iter().chain(warnings).collect();
        Self { warnings, ..self }
    }
}

/// How long the recording runs, in seconds: the latest end among the speech and the
/// silences (a silence running to the end counts from its start).
pub fn duration(segments: &[Segment], silences: &[Silence]) -> f64 {
    let speech = segments.iter().map(|s| s.end);
    let quiet = silences.iter().map(|s| s.end.unwrap_or(s.start));
    speech.chain(quiet).fold(0.0, f64::max)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    #[test]
    fn the_duration_is_the_latest_end_of_speech_or_silence() {
        let speech = [Segment {
            start: 1.0,
            end: 9.0,
            text: "x".into(),
        }];
        let open_end = Silence {
            start: 12.0,
            end: None,
        };
        assert_eq!(duration(&speech, &[]), 9.0);
        assert_eq!(duration(&speech, &[open_end]), 12.0);
        assert_eq!(duration(&[], &[]), 0.0);
    }

    #[test]
    fn a_saved_transcript_is_drawn_from_its_files_names_and_speech() {
        let transcript = Transcript::from_saved(Saved {
            about: save::about_of(3, "Algebra"),
            folder: "~/Out".into(),
            files: SavedFiles::at(Path::new("/out"), "2026-10-14 Algebra"),
            segments: vec![Segment {
                start: 0.0,
                end: 4.0,
                text: "Hello.".into(),
            }],
            silences: vec![],
        });
        assert_eq!(transcript.file_name, "2026-10-14 Algebra.txt");
        assert_eq!(transcript.duration, 90.0, "the length saved in the block");
        assert_eq!(transcript.title, "Algebra");
        assert_eq!(transcript.passages.len(), 1);
        assert!(transcript.text.contains("Hello."));
        assert_eq!(transcript.history_id, 3);
        assert_eq!(transcript.history_error, None);
        assert!(transcript.warnings.is_empty());
        let warned = transcript.warned(None).warned(Some("first".into()));
        assert_eq!(
            warned.warned(Some("second".into())).warnings,
            ["first", "second"]
        );
    }
}
