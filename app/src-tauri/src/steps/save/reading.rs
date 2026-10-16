//! The transcript as the window shows it for reading: paragraphs with their start time, and
//! the skipped break between them. Built from the same lines as the `.txt`, so the screen
//! and the file agree.

use serde::Serialize;

use super::formats::{Line, clock, lines};
use crate::shared::break_skipped;
use crate::steps::audio::Silence;
use crate::steps::transcribe::Segment;

/// A pause between two segments at least this long starts a new paragraph.
const PARAGRAPH_PAUSE_SECONDS: f64 = 2.0;
/// A paragraph this long, in characters, ends at the next segment.
const PARAGRAPH_CHARS: usize = 600;

/// One piece of the reading view.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Passage {
    /// A paragraph of speech.
    Paragraph {
        /// Where it starts, in seconds.
        start: f64,
        /// `start` as the `.txt` writes it, for example `0:38:41`.
        clock: String,
        /// What was said.
        text: String,
    },
    /// A skipped break.
    Break {
        /// "Break skipped, 17 min", as the `.txt` says it.
        label: String,
    },
}

/// The transcript as paragraphs and breaks. A paragraph ends at a break, at a pause of
/// [`PARAGRAPH_PAUSE_SECONDS`], or once it reaches [`PARAGRAPH_CHARS`].
pub fn passages(segments: &[Segment], silences: &[Silence]) -> Vec<Passage> {
    let mut out: Vec<Passage> = Vec::new();
    let mut last_end: Option<f64> = None;
    for line in lines(segments, silences) {
        match line {
            Line::Break(b) => {
                out.push(Passage::Break {
                    label: break_skipped(b.minutes()),
                });
                last_end = None;
            }
            Line::Speech(s) => {
                let joins = last_end.is_some_and(|end| s.start - end < PARAGRAPH_PAUSE_SECONDS);
                match out.last_mut() {
                    Some(Passage::Paragraph { text, .. })
                        if joins && text.len() < PARAGRAPH_CHARS =>
                    {
                        text.push(' ');
                        text.push_str(&s.text);
                    }
                    _ => out.push(Passage::Paragraph {
                        start: s.start,
                        clock: clock(s.start),
                        text: s.text.clone(),
                    }),
                }
                last_end = Some(s.end);
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::super::formats::tests::seg;
    use super::*;

    /// The paragraphs' texts, with `|` for a break.
    fn texts(passages: &[Passage]) -> Vec<String> {
        passages
            .iter()
            .map(|p| match p {
                Passage::Paragraph { text, .. } => text.clone(),
                Passage::Break { .. } => "|".into(),
            })
            .collect()
    }

    #[test]
    fn close_segments_join_and_a_pause_or_the_break_starts_a_paragraph() {
        let segments = [
            seg(48.0, 50.0, "Good morning."),
            seg(50.5, 52.0, "Let us start."),
            seg(60.0, 62.0, "A new idea."),
            seg(3370.0, 3374.0, "Welcome back."),
        ];
        let silences = [Silence {
            start: 2321.2,
            end: Some(3370.0),
        }];
        let read = passages(&segments, &silences);
        assert_eq!(
            texts(&read),
            [
                "Good morning. Let us start.",
                "A new idea.",
                "|",
                "Welcome back."
            ]
        );
        assert_eq!(
            read[0],
            Passage::Paragraph {
                start: 48.0,
                clock: "0:00:48".into(),
                text: "Good morning. Let us start.".into()
            }
        );
        assert_eq!(
            read[2],
            Passage::Break {
                label: "Break skipped, 17 min".into()
            }
        );
    }

    #[test]
    fn a_long_paragraph_ends_at_the_next_segment() {
        let long = "x".repeat(PARAGRAPH_CHARS);
        let segments = [seg(0.0, 1.0, &long), seg(1.0, 2.0, "Next.")];
        assert_eq!(texts(&passages(&segments, &[])), [long, "Next.".into()]);
        assert!(passages(&[], &[]).is_empty());
    }

    #[test]
    fn passages_are_sent_in_the_shape_the_window_reads() {
        let read = passages(&[seg(1.0, 2.0, "Hi.")], &[]);
        assert_eq!(
            serde_json::to_value(&read).unwrap(),
            serde_json::json!([{"kind": "paragraph", "start": 1.0, "clock": "0:00:01", "text": "Hi."}])
        );
    }
}
