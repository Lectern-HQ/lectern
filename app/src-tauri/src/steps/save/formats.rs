//! The transcript's text formats: `.txt` with timestamps and the break, `.srt` and `.vtt`.
//! Plain functions, tested with generated segments.

use crate::steps::audio::Silence;
use crate::steps::transcribe::Segment;

/// A silence at least this long is shown as one "Break skipped" line in the `.txt`.
const BREAK_MIN_SECONDS: f64 = 5.0 * 60.0;

/// `3725.5` seconds as `1:02:05`, for the `.txt`.
pub fn clock(seconds: f64) -> String {
    let s = seconds.max(0.0) as u64;
    format!("{}:{:02}:{:02}", s / 3600, s / 60 % 60, s % 60)
}

/// `3725.5` seconds as `01:02:05,500` (`.srt`) or `01:02:05.500` (`.vtt`).
pub fn subtitle_time(seconds: f64, decimal_mark: char) -> String {
    let ms = (seconds.max(0.0) * 1000.0).round() as u64;
    format!(
        "{:02}:{:02}:{:02}{decimal_mark}{:03}",
        ms / 3_600_000,
        ms / 60_000 % 60,
        ms / 1000 % 60,
        ms % 1000
    )
}

/// One line per segment with its start time, and one line for each long break.
pub fn to_txt(segments: &[Segment], silences: &[Silence]) -> String {
    let mut breaks: Vec<&Silence> = silences
        .iter()
        .filter(|s| s.end.is_some_and(|end| end - s.start >= BREAK_MIN_SECONDS))
        .collect();
    breaks.sort_by(|a, b| a.start.total_cmp(&b.start));
    let mut breaks = breaks.into_iter().peekable();
    let mut out = String::new();
    for segment in segments {
        while let Some(b) = breaks.next_if(|b| b.start <= segment.start) {
            let minutes = ((b.end.unwrap_or(b.start) - b.start) / 60.0).round();
            out.push_str(&format!(
                "[{}] Break skipped, {minutes} min\n",
                clock(b.start)
            ));
        }
        out.push_str(&format!("[{}] {}\n", clock(segment.start), segment.text));
    }
    out
}

/// Numbered `.srt` subtitles, times as `HH:MM:SS,mmm`.
pub fn to_srt(segments: &[Segment]) -> String {
    segments
        .iter()
        .enumerate()
        .map(|(i, s)| {
            format!(
                "{}\n{} --> {}\n{}\n",
                i + 1,
                subtitle_time(s.start, ','),
                subtitle_time(s.end, ','),
                s.text
            )
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// `.vtt` subtitles (WebVTT), times as `HH:MM:SS.mmm`.
pub fn to_vtt(segments: &[Segment]) -> String {
    let mut out = String::from("WEBVTT\n");
    for s in segments {
        out.push_str(&format!(
            "\n{} --> {}\n{}\n",
            subtitle_time(s.start, '.'),
            subtitle_time(s.end, '.'),
            s.text
        ));
    }
    out
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    pub(crate) fn seg(start: f64, end: f64, text: &str) -> Segment {
        Segment {
            start,
            end,
            text: text.into(),
        }
    }

    #[test]
    fn times_are_formatted_past_one_hour() {
        assert_eq!(clock(3725.9), "1:02:05");
        assert_eq!(clock(-3.0), "0:00:00");
        assert_eq!(subtitle_time(3725.5, ','), "01:02:05,500");
        assert_eq!(subtitle_time(6299.76, '.'), "01:44:59.760");
        assert_eq!(subtitle_time(0.0004, ','), "00:00:00,000");
    }

    #[test]
    fn the_txt_has_timestamps_and_one_line_for_the_break() {
        let segments = [
            seg(48.0, 52.0, "Good morning."),
            seg(3370.0, 3374.0, "Okay, let's continue."),
        ];
        let silences = [
            Silence {
                start: 0.0,
                end: Some(47.5),
            },
            Silence {
                start: 2321.2,
                end: Some(3370.0),
            },
            Silence {
                start: 6263.0,
                end: None,
            },
        ];
        assert_eq!(
            to_txt(&segments, &silences),
            "[0:00:48] Good morning.\n[0:38:41] Break skipped, 17 min\n[0:56:10] Okay, let's continue.\n"
        );
    }

    #[test]
    fn subtitles_are_numbered_srt_and_valid_vtt() {
        let segments = [seg(1.0, 2.5, "One."), seg(3661.0, 3662.0, "Two.")];
        assert_eq!(
            to_srt(&segments),
            "1\n00:00:01,000 --> 00:00:02,500\nOne.\n\n2\n01:01:01,000 --> 01:01:02,000\nTwo.\n"
        );
        assert_eq!(
            to_vtt(&segments),
            "WEBVTT\n\n00:00:01.000 --> 00:00:02.500\nOne.\n\n01:01:01.000 --> 01:01:02.000\nTwo.\n"
        );
        assert_eq!(to_srt(&[]), "");
        assert_eq!(to_vtt(&[]), "WEBVTT\n");
    }
}
