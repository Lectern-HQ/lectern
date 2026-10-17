//! What a job produces, and the same view of a transcript saved earlier: one constructor,
//! so a new transcript and one opened from History are drawn alike.

use serde::Serialize;

use crate::places;
use crate::steps::audio::Silence;
use crate::steps::save::{self, SavedFiles};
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
    /// Its id in History, which export and Show in Finder name it by; `None` if History
    /// could not take it.
    pub history_id: Option<u64>,
    /// Why a new transcript could not be added to History, if it could not. The files are
    /// saved either way.
    pub history_error: Option<String>,
}

/// What a transcript is made from: what the job knew, and the saved files.
pub struct Saved {
    /// The lecture's title.
    pub title: String,
    /// The language code.
    pub language: String,
    /// The day of the job, `YYYY-MM-DD`.
    pub date: String,
    /// The output folder as the window shows it.
    pub folder: String,
    /// The kept recording's file name, if any.
    pub media: Option<String>,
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
            duration: duration(&saved.segments, &saved.silences),
            file_name: places::file_name(&saved.files.txt),
            title: saved.title,
            language: saved.language,
            date: saved.date,
            folder: saved.folder,
            media: saved.media,
            files: saved.files,
            segments: saved.segments,
            silences: saved.silences,
            history_id: None,
            history_error: None,
        }
    }
}

/// How long the recording runs, in seconds: the latest end among the speech and the
/// silences (a silence running to the end counts from its start).
fn duration(segments: &[Segment], silences: &[Silence]) -> f64 {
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
            title: "Algebra".into(),
            language: "en".into(),
            date: "2026-10-14".into(),
            folder: "~/Out".into(),
            media: None,
            files: SavedFiles::at(Path::new("/out"), "2026-10-14 Algebra"),
            segments: vec![Segment {
                start: 0.0,
                end: 4.0,
                text: "Hello.".into(),
            }],
            silences: vec![],
        });
        assert_eq!(transcript.file_name, "2026-10-14 Algebra.txt");
        assert_eq!(transcript.duration, 4.0);
        assert_eq!(transcript.passages.len(), 1);
        assert!(transcript.text.contains("Hello."));
        assert_eq!(transcript.history_id, None);
        assert_eq!(transcript.history_error, None);
    }
}
