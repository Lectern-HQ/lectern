//! The audio steps, both with ffmpeg: turn the recording into the 16 kHz mono WAV that
//! whisper.cpp reads, then find the long silences (the break, dead air before the start).
//! What ffmpeg is asked and how its output is read are in `ffmpeg.rs`.
//!
//! A small file can say it lasts a day, and its WAV would then fill the disk. So the length
//! it states is checked first, against the longest lecture and the free space, and ffmpeg
//! is told the most it may write (`-fs`).

mod ffmpeg;

use std::path::{Path, PathBuf};
use std::sync::Arc;

use parking_lot::Mutex;

use serde::{Deserialize, Serialize};

use ffmpeg::{
    parse_duration, parse_progress_seconds, parse_silences, probe_arguments, silence_arguments,
    wav_arguments,
};

use crate::system::disk::{NotEnoughSpace, SPACE_MARGIN, check_space, free_space};
use crate::system::process::{self, Cancel, Program, ToolError};

/// The WAV whisper.cpp reads: this many samples a second, one channel.
const SAMPLE_RATE: u32 = 16_000;
/// Bytes per sample in that WAV (16-bit PCM).
const BYTES_PER_SAMPLE: u64 = 2;
/// The size of the WAV header ffmpeg writes before the samples.
const WAV_HEADER_BYTES: u64 = 44;
/// The longest recording the app transcribes, in hours: a long day of lectures. Its WAV
/// (about 690 MB) is the most the audio step writes.
pub const MAX_LECTURE_HOURS: u32 = 6;
/// Seconds in an hour.
const SECONDS_PER_HOUR: f64 = 3600.0;
/// Seconds of audio the WAV may run past the longest lecture before it counts as cut:
/// ffmpeg writes a little past the length a file states, so a recording of exactly
/// [`MAX_LECTURE_HOURS`] still fits.
const CAP_SLACK_SECONDS: f64 = 60.0;
/// Why the recording was not converted.
#[derive(Debug, PartialEq, Eq)]
pub enum AudioError {
    /// The recording lasts, or says it lasts, longer than [`MAX_LECTURE_HOURS`].
    TooLong,
    /// The disk does not have room for the WAV, checked before converting.
    NotEnoughSpace(NotEnoughSpace),
    /// ffmpeg did not run to the end.
    Tool(ToolError),
}

impl std::fmt::Display for AudioError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            AudioError::TooLong => write!(
                f,
                "the recording lasts longer than {MAX_LECTURE_HOURS} hours"
            ),
            AudioError::NotEnoughSpace(e) => write!(f, "the audio {e}"),
            AudioError::Tool(e) => write!(f, "{e}"),
        }
    }
}

impl std::error::Error for AudioError {}

impl From<NotEnoughSpace> for AudioError {
    fn from(error: NotEnoughSpace) -> Self {
        AudioError::NotEnoughSpace(error)
    }
}

impl From<ToolError> for AudioError {
    fn from(error: ToolError) -> Self {
        AudioError::Tool(error)
    }
}

/// The longest recording the app transcribes, in seconds.
fn max_lecture_seconds() -> f64 {
    f64::from(MAX_LECTURE_HOURS) * SECONDS_PER_HOUR
}

/// The size of the WAV for `seconds` of audio, header included.
pub fn wav_bytes(seconds: f64) -> u64 {
    let samples = (seconds.max(0.0) * f64::from(SAMPLE_RATE)).ceil() as u64;
    WAV_HEADER_BYTES + samples * BYTES_PER_SAMPLE
}

/// Refuses a recording whose `stated` length (in seconds, if it states one) is over the
/// longest lecture, or whose WAV and the margin do not fit in `free` bytes (if known).
pub fn check_length(stated: Option<f64>, free: Option<u64>) -> Result<(), AudioError> {
    if stated.is_some_and(|seconds| seconds > max_lecture_seconds()) {
        return Err(AudioError::TooLong);
    }
    Ok(check_space(wav_bytes(stated.unwrap_or(0.0)), free)?)
}

/// The most bytes ffmpeg may write for the WAV (its `-fs`), and what reaching it means.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WavCap {
    /// The cap, in bytes.
    pub bytes: u64,
    /// Whether the free space set it, rather than the longest lecture.
    by_free_space: bool,
}

impl WavCap {
    /// The WAV of the longest lecture (with [`CAP_SLACK_SECONDS`]), or less when `free`
    /// bytes minus the margin are less.
    pub fn for_free_space(free: Option<u64>) -> Self {
        let longest = wav_bytes(max_lecture_seconds() + CAP_SLACK_SECONDS);
        match free.map(|free| free.saturating_sub(SPACE_MARGIN)) {
            Some(room) if room < longest => WavCap {
                bytes: room,
                by_free_space: true,
            },
            _ => WavCap {
                bytes: longest,
                by_free_space: false,
            },
        }
    }

    /// Refuses a WAV of `size` bytes that reached the cap: ffmpeg stopped there and ended
    /// without an error, so the recording was cut short.
    pub fn check(&self, size: u64) -> Result<(), AudioError> {
        match (size >= self.bytes, self.by_free_space) {
            (false, _) => Ok(()),
            (true, true) => Err(AudioError::Tool(ToolError::DiskFull)),
            (true, false) => Err(AudioError::TooLong),
        }
    }
}

/// How far the conversion is, in seconds of audio.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    /// Seconds of audio converted so far.
    pub done_seconds: f64,
    /// The recording's length, once ffmpeg has said it.
    pub total_seconds: Option<f64>,
}

/// A stretch of silence, in seconds from the start. `end` is `None` when the silence runs
/// to the end of the recording.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Silence {
    /// Where the silence starts, in seconds.
    pub start: f64,
    /// Where it ends, in seconds, or `None` when it runs to the end of the recording.
    pub end: Option<f64>,
}

/// A silence at least this long, ending before the recording does, is the lecture's break.
const BREAK_MIN_SECONDS: f64 = 5.0 * 60.0;

impl Silence {
    /// Whether this silence is a break: the one rule for the saved `.txt` and the window.
    pub fn is_break(&self) -> bool {
        self.seconds() >= BREAK_MIN_SECONDS
    }

    /// The silence's length in seconds; `0` when it runs to the end of the recording.
    fn seconds(&self) -> f64 {
        self.end.map_or(0.0, |end| end - self.start)
    }

    /// The silence's length in whole minutes; `0` when it runs to the end.
    pub fn minutes(&self) -> u32 {
        whole_minutes(self.seconds())
    }
}

/// The total length in minutes of the breaks among `silences`, or `None` when there is none.
pub fn break_minutes(silences: &[Silence]) -> Option<u32> {
    let breaks: Vec<&Silence> = silences.iter().filter(|s| s.is_break()).collect();
    (!breaks.is_empty()).then(|| whole_minutes(breaks.iter().map(|s| s.seconds()).sum()))
}

/// `seconds` rounded to whole minutes. A lecture lasts hours, far below `u32::MAX` minutes.
fn whole_minutes(seconds: f64) -> u32 {
    (seconds / 60.0).round() as u32
}

/// How long the WAV this step made lasts, in seconds, from its size: it is always 16 kHz
/// mono 16-bit, so no need to read it. `None` if the file cannot be read.
pub fn wav_seconds(wav: &Path) -> Option<f64> {
    let samples = std::fs::metadata(wav)
        .ok()?
        .len()
        .saturating_sub(WAV_HEADER_BYTES)
        / BYTES_PER_SAMPLE;
    Some(samples as f64 / f64::from(SAMPLE_RATE))
}

/// The length `media` says it has, in seconds, read by ffmpeg without converting it.
fn stated_seconds(
    ffmpeg: Program,
    media: &Path,
    cancel: &Cancel,
) -> Result<Option<f64>, ToolError> {
    let stated = Arc::new(Mutex::new(None));
    process::run(
        ffmpeg,
        &probe_arguments(media),
        cancel,
        |_| {},
        keep_duration(&stated),
    )?;
    let seconds = *stated.lock();
    Ok(seconds)
}

/// Reads ffmpeg's error output into `slot`: the first length it states, in seconds.
fn keep_duration(slot: &Arc<Mutex<Option<f64>>>) -> impl FnMut(&str) + Send + 'static {
    let slot = slot.clone();
    move |line| {
        if let Some(seconds) = parse_duration(line) {
            slot.lock().get_or_insert(seconds);
        }
    }
}

/// Converts `media` into a WAV next to it and returns the WAV's path. Refuses first a
/// recording that says it lasts too long for the longest lecture or the free space.
pub fn make_wav(
    ffmpeg: Program,
    media: &Path,
    cancel: &Cancel,
    on_progress: impl FnMut(Progress),
) -> Result<PathBuf, AudioError> {
    let free = media.parent().and_then(free_space);
    check_length(stated_seconds(ffmpeg, media, cancel)?, free)?;
    convert(
        ffmpeg,
        media,
        WavCap::for_free_space(free),
        cancel,
        on_progress,
    )
}

/// Converts `media` into a WAV next to it of at most `cap`, and returns its path.
fn convert(
    ffmpeg: Program,
    media: &Path,
    cap: WavCap,
    cancel: &Cancel,
    mut on_progress: impl FnMut(Progress),
) -> Result<PathBuf, AudioError> {
    let wav = media.with_file_name("audio.wav");
    let total = Arc::new(Mutex::new(None));
    let found = keep_duration(&total);
    process::run_to_success(
        ffmpeg,
        &wav_arguments(media, &wav, cap.bytes),
        cancel,
        |line| {
            if let Some(done_seconds) = parse_progress_seconds(line) {
                let total_seconds = *total.lock();
                on_progress(Progress {
                    done_seconds,
                    total_seconds,
                });
            }
        },
        found,
    )?;
    cap.check(std::fs::metadata(&wav).map_or(0, |meta| meta.len()))?;
    Ok(wav)
}

/// The long silences in `wav`.
pub fn find_silences(
    ffmpeg: Program,
    wav: &Path,
    cancel: &Cancel,
) -> Result<Vec<Silence>, ToolError> {
    let lines = Arc::new(Mutex::new(String::new()));
    let collected = lines.clone();
    process::run_to_success(
        ffmpeg,
        &silence_arguments(wav),
        cancel,
        |_| {},
        move |line| {
            if line.contains("silence_") {
                let mut text = collected.lock();
                text.push_str(line);
                text.push('\n');
            }
        },
    )?;
    let text = lines.lock();
    Ok(parse_silences(&text))
}

#[cfg(test)]
mod tests;
