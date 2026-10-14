//! The save step: writes the transcript as `.txt` (with timestamps), `.srt`, `.vtt` and
//! `.json` into the output folder, named `<date> <lecture title>`.
//!
//! Formatting is plain functions, tested with generated segments. Only writing the files
//! touches the disk.

use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::audio::Silence;
use crate::transcribe::Segment;

/// A silence at least this long is shown as one "Break skipped" line in the `.txt`.
const BREAK_MIN_SECONDS: f64 = 5.0 * 60.0;
/// File names are cut at this many characters.
const NAME_MAX_CHARS: usize = 120;

/// The files written for one transcript.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedFiles {
    pub txt: PathBuf,
    pub srt: PathBuf,
    pub vtt: PathBuf,
    pub json: PathBuf,
}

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

/// A title that is safe as a file name on macOS and Windows: letters, digits, spaces and
/// `( ) , -`; dots are left out so nothing looks like an extension.
pub fn safe_name(title: &str) -> String {
    let kept: String = title
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || " (),-".contains(c) {
                c
            } else {
                ' '
            }
        })
        .collect();
    let name = kept.split_whitespace().collect::<Vec<_>>().join(" ");
    let name: String = name.chars().take(NAME_MAX_CHARS).collect();
    let name = name.trim().to_owned();
    if name.is_empty() {
        "lecture".into()
    } else {
        name
    }
}

/// Days since 1970-01-01 as `YYYY-MM-DD` (proleptic Gregorian calendar, UTC).
pub fn date_from_days(days: i64) -> String {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!("{year:04}-{month:02}-{day:02}")
}

/// `<date> <title>`, with ` (2)`, ` (3)`... added if a transcript with that name exists.
pub fn file_stem(out_dir: &Path, date: &str, title: &str) -> String {
    let base = format!("{date} {}", safe_name(title));
    let taken = |stem: &str| {
        ["txt", "srt", "vtt", "json"]
            .iter()
            .any(|ext| out_dir.join(format!("{stem}.{ext}")).exists())
    };
    if !taken(&base) {
        return base;
    }
    (2..)
        .map(|n| format!("{base} ({n})"))
        .find(|stem| !taken(stem))
        .expect("some number is free")
}

/// Writes the four files into `out_dir` (created if needed).
pub fn write(
    out_dir: &Path,
    stem: &str,
    segments: &[Segment],
    silences: &[Silence],
) -> std::io::Result<SavedFiles> {
    std::fs::create_dir_all(out_dir)?;
    let path = |ext: &str| out_dir.join(format!("{stem}.{ext}"));
    let files = SavedFiles {
        txt: path("txt"),
        srt: path("srt"),
        vtt: path("vtt"),
        json: path("json"),
    };
    std::fs::write(&files.txt, to_txt(segments, silences))?;
    std::fs::write(&files.srt, to_srt(segments))?;
    std::fs::write(&files.vtt, to_vtt(segments))?;
    let json = serde_json::to_string_pretty(&serde_json::json!({
        "segments": segments,
        "silences": silences,
    }))
    .expect("segments always serialise");
    std::fs::write(&files.json, json)?;
    Ok(files)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seg(start: f64, end: f64, text: &str) -> Segment {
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

    #[test]
    fn titles_become_safe_file_names() {
        assert_eq!(
            safe_name("Mediaserver - Politics of International Economic Relations (1) [311754-1]"),
            "Mediaserver - Politics of International Economic Relations (1) 311754-1"
        );
        assert_eq!(
            safe_name("Macro 2.1: Keynes / IS-LM"),
            "Macro 2 1 Keynes IS-LM"
        );
        assert_eq!(safe_name("../.."), "lecture");
        assert_eq!(safe_name(&"a".repeat(300)).chars().count(), 120);
        assert_eq!(safe_name("Économie à l'UNIGE"), "Économie à l UNIGE");
    }

    #[test]
    fn days_become_dates() {
        assert_eq!(date_from_days(0), "1970-01-01");
        assert_eq!(date_from_days(20_740), "2026-10-14");
        assert_eq!(date_from_days(11_016), "2000-02-29");
        assert_eq!(date_from_days(-1), "1969-12-31");
    }

    #[test]
    fn writing_creates_four_files_and_never_overwrites() {
        let dir = std::env::temp_dir().join(format!("lectern-save-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let segments = [seg(1.0, 2.0, "Hello.")];
        let stem = file_stem(&dir, "2026-10-14", "Macro (1)");
        assert_eq!(stem, "2026-10-14 Macro (1)");
        let files = write(&dir, &stem, &segments, &[]).unwrap();
        assert_eq!(
            std::fs::read_to_string(&files.txt).unwrap(),
            "[0:00:01] Hello.\n"
        );
        assert!(files.srt.is_file() && files.vtt.is_file());
        let json: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&files.json).unwrap()).unwrap();
        assert_eq!(json["segments"][0]["text"], "Hello.");
        assert_eq!(
            file_stem(&dir, "2026-10-14", "Macro (1)"),
            "2026-10-14 Macro (1) (2)"
        );
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
