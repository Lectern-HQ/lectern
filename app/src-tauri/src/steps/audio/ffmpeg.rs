//! What the audio steps ask ffmpeg, and reading what it answers: plain functions that run
//! nothing.
//!
//! The silence settings come from the command line pipeline, where they found the break of
//! lecture 311754 exactly: -45 dB for at least 30 seconds.

use std::path::Path;

use super::{SAMPLE_RATE, SECONDS_PER_HOUR, Silence};

/// Below this level (in dB) the audio counts as silent.
const SILENCE_NOISE_DB: i32 = -45;
/// A silence must last at least this many seconds to be found.
const SILENCE_MIN_SECONDS: u32 = 30;
/// Seconds in a minute.
const SECONDS_PER_MINUTE: f64 = 60.0;
/// How ffmpeg starts its own line with the input's length: two spaces, then this.
const DURATION_LINE: &str = "  Duration: ";
/// What follows the time on ffmpeg's own length line.
const DURATION_END: &str = ", start:";

/// Arguments to convert `media` into `wav`, at most `max_bytes` of it, with progress
/// written to the output.
pub fn wav_arguments(media: &Path, wav: &Path, max_bytes: u64) -> Vec<String> {
    let mut args: Vec<String> = ["-hide_banner", "-nostdin", "-y", "-i"]
        .map(String::from)
        .into();
    args.push(media.display().to_string());
    args.extend(
        [
            "-vn",
            "-ac",
            "1",
            "-ar",
            &SAMPLE_RATE.to_string(),
            "-c:a",
            "pcm_s16le",
            "-progress",
            "pipe:1",
            "-nostats",
            "-fs",
            &max_bytes.to_string(),
        ]
        .map(String::from),
    );
    args.push(wav.display().to_string());
    args
}

/// Arguments to read what `media` says about itself, its length among it, and convert
/// nothing (ffmpeg then ends with an error, which is expected).
pub fn probe_arguments(media: &Path) -> Vec<String> {
    vec![
        "-hide_banner".into(),
        "-nostdin".into(),
        "-i".into(),
        media.display().to_string(),
    ]
}

/// Arguments to list the long silences of `wav` (ffmpeg writes them to its error output).
pub fn silence_arguments(wav: &Path) -> Vec<String> {
    vec![
        "-hide_banner".into(),
        "-nostdin".into(),
        "-i".into(),
        wav.display().to_string(),
        "-af".into(),
        format!("silencedetect=noise={SILENCE_NOISE_DB}dB:d={SILENCE_MIN_SECONDS}"),
        "-f".into(),
        "null".into(),
        "-".into(),
    ]
}

/// `out_time_us=80000000` gives 80 seconds.
pub fn parse_progress_seconds(line: &str) -> Option<f64> {
    let micros: f64 = line.strip_prefix("out_time_us=")?.trim().parse().ok()?;
    (micros >= 0.0).then_some(micros / 1_000_000.0)
}

/// `  Duration: 01:44:59.76, start: ...` gives the length in seconds. Only ffmpeg's own
/// line counts: two spaces, the time in three parts, then `, start:`. The file's tags
/// are printed further indented, so a tag named like the line does not count.
pub fn parse_duration(line: &str) -> Option<f64> {
    let rest = line.strip_prefix(DURATION_LINE)?;
    let (time, _) = rest.split_once(DURATION_END)?;
    let parts: Vec<f64> = time
        .split(':')
        .map(|p| p.parse::<f64>().ok())
        .collect::<Option<_>>()?;
    let [h, m, s] = parts[..] else {
        return None;
    };
    Some(h * SECONDS_PER_HOUR + m * SECONDS_PER_MINUTE + s)
}

/// Reads ffmpeg's `silence_start` and `silence_end` lines into stretches of silence.
pub fn parse_silences(stderr: &str) -> Vec<Silence> {
    let value = |line: &str, key: &str| -> Option<f64> {
        let rest = &line[line.find(key)? + key.len()..];
        rest.split_whitespace().next()?.parse().ok()
    };
    let mut silences: Vec<Silence> = Vec::new();
    for line in stderr.lines() {
        if let Some(start) = value(line, "silence_start: ") {
            silences.push(Silence { start, end: None });
        } else if let Some(end) = value(line, "silence_end: ")
            && let Some(open) = silences.last_mut().filter(|s| s.end.is_none())
        {
            open.end = Some(end);
        }
    }
    silences
}
