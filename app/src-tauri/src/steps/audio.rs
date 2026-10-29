//! The audio steps, both with ffmpeg: turn the recording into the 16 kHz mono WAV that
//! whisper.cpp reads, then find the long silences (the break, dead air before the start).
//!
//! The silence settings come from the command line pipeline, where they found the break of
//! lecture 311754 exactly: -45 dB for at least 30 seconds.
//!
//! A small file can say it lasts a day, and its WAV would then fill the disk. So the length
//! it states is checked first, against the longest lecture and the free space, and ffmpeg
//! is told the most it may write (`-fs`).

use std::path::{Path, PathBuf};
use std::sync::Arc;

use parking_lot::Mutex;

use serde::{Deserialize, Serialize};

use crate::system::install::{MEGABYTE, SPACE_MARGIN, free_space};
use crate::system::process::{self, Cancel, Program, ToolError};

/// Below this level (in dB) the audio counts as silent.
const SILENCE_NOISE_DB: i32 = -45;
/// A silence must last at least this many seconds to be found.
const SILENCE_MIN_SECONDS: u32 = 30;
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
/// Seconds in a minute.
const SECONDS_PER_MINUTE: f64 = 60.0;
/// Seconds of audio the WAV may run past the longest lecture before it counts as cut:
/// ffmpeg writes a little past the length a file states, so a recording of exactly
/// [`MAX_LECTURE_HOURS`] still fits.
const CAP_SLACK_SECONDS: f64 = 60.0;
/// How ffmpeg starts its own line with the input's length: two spaces, then this.
const DURATION_LINE: &str = "  Duration: ";
/// What follows the time on ffmpeg's own length line.
const DURATION_END: &str = ", start:";

/// Why the recording was not converted.
#[derive(Debug, PartialEq, Eq)]
pub enum AudioError {
    /// The recording lasts, or says it lasts, longer than [`MAX_LECTURE_HOURS`].
    TooLong,
    /// The disk does not have room for the WAV, checked before converting.
    NotEnoughSpace {
        /// Bytes the WAV needs, with the margin.
        needed: u64,
        /// Bytes free.
        free: u64,
    },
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
            AudioError::NotEnoughSpace { needed, free } => write!(
                f,
                "the audio needs {} MB of free space and the disk has {} MB",
                needed / MEGABYTE,
                free / MEGABYTE
            ),
            AudioError::Tool(e) => write!(f, "{e}"),
        }
    }
}

impl std::error::Error for AudioError {}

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
    let needed = wav_bytes(stated.unwrap_or(0.0)) + SPACE_MARGIN;
    match free {
        Some(free) if free < needed => Err(AudioError::NotEnoughSpace { needed, free }),
        _ => Ok(()),
    }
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
fn probe_arguments(media: &Path) -> Vec<String> {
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
mod tests {
    #[test]
    fn a_wavs_length_comes_from_its_size() {
        let dir = crate::testing::TempFolder::new("wav-seconds");
        let wav = dir.join("a.wav");
        std::fs::write(&wav, vec![0u8; 44 + 32_000 * 3]).unwrap();
        assert_eq!(wav_seconds(&wav), Some(3.0));
        assert_eq!(wav_seconds(&dir.join("none.wav")), None);
    }

    use super::*;

    #[test]
    fn progress_lines_give_seconds() {
        assert_eq!(parse_progress_seconds("out_time_us=80000000"), Some(80.0));
        assert_eq!(parse_progress_seconds("out_time_us=N/A"), None);
        assert_eq!(parse_progress_seconds("out_time_us=-1"), None);
        assert_eq!(parse_progress_seconds("progress=end"), None);
    }

    #[test]
    fn the_duration_line_gives_the_length() {
        assert_eq!(
            parse_duration("  Duration: 01:44:59.76, start: 0.000000, bitrate: 36 kb/s"),
            Some(6299.76)
        );
        assert_eq!(parse_duration("  Duration: N/A, bitrate: N/A"), None);
        assert_eq!(
            parse_duration("    Duration: 00:00:01.00: x"),
            None,
            "a metadata tag named like the line, as ffmpeg prints tags"
        );
        assert_eq!(
            parse_duration("  Duration: 00:00:01.00:9, start: 0.000000"),
            None,
            "a time with extra parts"
        );
        assert_eq!(parse_duration(" Duration: 00:00:01.00, start: 0"), None);
        assert_eq!(parse_duration("Stream #0:0"), None);
    }

    #[test]
    fn a_break_is_a_closed_silence_of_five_minutes_or_more() {
        let silence = |start, end| Silence { start, end };
        assert!(silence(100.0, Some(400.0)).is_break());
        assert!(!silence(100.0, Some(399.0)).is_break());
        assert!(!silence(100.0, None).is_break());
        assert_eq!(silence(2321.2, Some(3370.0)).minutes(), 17);
        assert_eq!(silence(1.0, None).minutes(), 0);
        assert_eq!(
            break_minutes(&[
                silence(0.0, Some(40.0)),
                silence(1000.0, Some(1600.0)),
                silence(3000.0, Some(3330.0)),
                silence(5000.0, None),
            ]),
            Some(16)
        );
        assert_eq!(break_minutes(&[silence(0.0, Some(40.0))]), None);
    }

    #[test]
    fn silences_pair_starts_with_ends() {
        let stderr = "\
[Parsed_silencedetect_0 @ 0x1] silence_start: 0
[Parsed_silencedetect_0 @ 0x1] silence_end: 47.5 | silence_duration: 47.5
[Parsed_silencedetect_0 @ 0x1] silence_start: 2321.2
[Parsed_silencedetect_0 @ 0x1] silence_end: 3370.000062 | silence_duration: 1048.8
[Parsed_silencedetect_0 @ 0x1] silence_start: 6263";
        assert_eq!(
            parse_silences(stderr),
            [
                Silence {
                    start: 0.0,
                    end: Some(47.5)
                },
                Silence {
                    start: 2321.2,
                    end: Some(3370.000062)
                },
                Silence {
                    start: 6263.0,
                    end: None
                },
            ]
        );
        assert_eq!(parse_silences("silence_end: 5 | x"), []);
    }

    #[test]
    fn arguments_make_16_khz_mono_and_use_the_pipeline_thresholds() {
        let args = wav_arguments(Path::new("/w/media.mp4"), Path::new("/w/audio.wav"), 1_000);
        let at = |flag: &str| args[args.iter().position(|a| a == flag).unwrap() + 1].clone();
        assert_eq!(at("-i"), "/w/media.mp4");
        assert_eq!(at("-ar"), "16000");
        assert_eq!(at("-ac"), "1");
        assert_eq!(args.last().unwrap(), "/w/audio.wav");
        assert_eq!(at("-fs"), "1000", "the WAV is capped");
        let silence = silence_arguments(Path::new("/w/audio.wav"));
        assert!(silence.contains(&"silencedetect=noise=-45dB:d=30".to_string()));
    }

    /// Bytes of one hour of the WAV: 16 kHz, 2 bytes a sample.
    const HOUR_BYTES: u64 = 16_000 * 2 * 3600;

    #[test]
    fn a_wavs_size_follows_its_length() {
        assert_eq!(wav_bytes(0.0), 44);
        assert_eq!(wav_bytes(3600.0), 44 + HOUR_BYTES);
        assert_eq!(wav_bytes(-1.0), 44);
    }

    #[test]
    fn a_recording_longer_than_the_longest_lecture_is_refused() {
        assert_eq!(MAX_LECTURE_HOURS, 6);
        let plenty = Some(u64::MAX);
        assert_eq!(check_length(Some(6.0 * 3600.0), plenty), Ok(()));
        assert_eq!(
            check_length(Some(6.0 * 3600.0 + 1.0), plenty),
            Err(AudioError::TooLong)
        );
        assert_eq!(
            check_length(Some(24.0 * 3600.0), None),
            Err(AudioError::TooLong),
            "even when the free space is not known"
        );
        assert_eq!(check_length(None, None), Ok(()), "no length stated");
    }

    #[test]
    fn the_wav_must_fit_in_the_free_space_with_the_margin() {
        let needed = 44 + HOUR_BYTES + SPACE_MARGIN;
        assert_eq!(check_length(Some(3600.0), Some(needed)), Ok(()));
        assert_eq!(
            check_length(Some(3600.0), Some(needed - 1)),
            Err(AudioError::NotEnoughSpace {
                needed,
                free: needed - 1
            })
        );
        assert_eq!(
            check_length(None, Some(SPACE_MARGIN)),
            Err(AudioError::NotEnoughSpace {
                needed: 44 + SPACE_MARGIN,
                free: SPACE_MARGIN
            }),
            "with no length stated, the margin must still be free"
        );
    }

    #[test]
    fn the_wav_is_capped_at_the_longest_lecture_or_the_free_space() {
        let longest = 44 + 6 * HOUR_BYTES + 60 * HOUR_BYTES / 3600;
        assert_eq!(WavCap::for_free_space(None).bytes, longest);
        assert_eq!(WavCap::for_free_space(Some(u64::MAX)).bytes, longest);
        assert_eq!(
            WavCap::for_free_space(Some(SPACE_MARGIN + 5_000)).bytes,
            5_000
        );
        assert_eq!(WavCap::for_free_space(Some(1)).bytes, 0);
    }

    #[test]
    fn a_recording_of_exactly_the_longest_length_fits_under_the_cap() {
        let six_hours = wav_bytes(6.0 * 3600.0);
        assert_eq!(check_length(Some(6.0 * 3600.0), None), Ok(()));
        assert_eq!(WavCap::for_free_space(None).check(six_hours), Ok(()));
        assert_eq!(
            WavCap::for_free_space(Some(u64::MAX)).check(six_hours + 1_000),
            Ok(()),
            "ffmpeg writes a little past the length it states"
        );
    }

    #[test]
    fn a_wav_that_reached_its_cap_was_cut_short() {
        let by_length = WavCap::for_free_space(None);
        assert_eq!(by_length.check(by_length.bytes - 1), Ok(()));
        assert_eq!(by_length.check(by_length.bytes), Err(AudioError::TooLong));
        let by_space = WavCap::for_free_space(Some(SPACE_MARGIN + 5_000));
        assert_eq!(by_space.check(4_999), Ok(()));
        assert_eq!(
            by_space.check(5_100),
            Err(AudioError::Tool(ToolError::DiskFull)),
            "ffmpeg writes a little past the cap"
        );
    }

    #[test]
    fn the_margin_is_counted_in_the_megabytes_the_messages_use() {
        let error = check_length(None, Some(0)).unwrap_err();
        assert_eq!(
            error.to_string(),
            "the audio needs 256 MB of free space and the disk has 0 MB"
        );
    }

    #[test]
    fn every_audio_error_says_what_happened() {
        let words: Vec<String> = [
            AudioError::TooLong,
            AudioError::NotEnoughSpace {
                needed: 2_000_000,
                free: 1_000_000,
            },
            AudioError::Tool(ToolError::DiskFull),
        ]
        .iter()
        .map(ToString::to_string)
        .collect();
        assert_eq!(
            words,
            [
                "the recording lasts longer than 6 hours",
                "the audio needs 2 MB of free space and the disk has 1 MB",
                "the disk is full"
            ]
        );
    }

    #[cfg(unix)]
    mod with_a_fake_ffmpeg {
        use super::super::*;
        use crate::testing::{FakeTool, TempFolder};

        /// How the fake ffmpeg (a program named `tool`) stops with `reason`.
        fn stopped(reason: &str) -> AudioError {
            AudioError::Tool(ToolError::Stopped {
                tool: "tool".into(),
                reason: reason.into(),
            })
        }

        #[test]
        fn progress_uses_the_duration_from_the_error_output() {
            let fake = FakeTool::new(
                "ffmpeg-wav",
                "echo '  Duration: 00:01:20.00, start: 0' >&2\nsleep 0.2\necho out_time_us=40000000\necho progress=end",
            );
            let mut seen = Vec::new();
            let wav = make_wav(
                fake.program(),
                Path::new("/w/media.mp4"),
                &Cancel::default(),
                |p| seen.push(p),
            )
            .unwrap();
            assert_eq!(wav, PathBuf::from("/w/audio.wav"));
            assert_eq!(
                seen,
                [Progress {
                    done_seconds: 40.0,
                    total_seconds: Some(80.0)
                }]
            );
        }

        #[test]
        fn a_failing_conversion_reports_ffmpegs_last_line() {
            let fake = FakeTool::new("ffmpeg-bad", "echo 'Invalid data found' >&2\nexit 1");
            let err = make_wav(
                fake.program(),
                Path::new("/w/m.mp4"),
                &Cancel::default(),
                |_| {},
            )
            .unwrap_err();
            assert_eq!(err, stopped("Invalid data found"));
            let err = find_silences(fake.program(), Path::new("/w/a.wav"), &Cancel::default())
                .unwrap_err();
            assert_eq!(AudioError::Tool(err), stopped("Invalid data found"));
        }

        #[test]
        fn a_full_disk_is_recognised_above_ffmpegs_last_line() {
            let fake = FakeTool::new(
                "ffmpeg-full",
                "echo 'Error writing trailer: No space left on device' >&2\necho 'Conversion failed!' >&2\nexit 1",
            );
            let err = make_wav(
                fake.program(),
                Path::new("/w/m.mp4"),
                &Cancel::default(),
                |_| {},
            )
            .unwrap_err();
            assert_eq!(err, AudioError::Tool(ToolError::DiskFull));
        }

        /// A tiny file that says it lasts a day is refused before any WAV is written: the
        /// fake ffmpeg leaves a mark when asked to convert (`-fs` is only in that run).
        #[test]
        fn a_recording_that_says_it_is_too_long_is_never_converted() {
            let dir = TempFolder::new("ffmpeg-too-long");
            let mark = dir.join("converted");
            let fake = FakeTool::new(
                "ffmpeg-too-long",
                &format!(
                    "echo '  Duration: 24:00:00.00, start: 0' >&2\ncase \"$*\" in *-fs*) touch '{}';; esac",
                    mark.display()
                ),
            );
            let err = make_wav(
                fake.program(),
                &dir.join("media.mp4"),
                &Cancel::default(),
                |_| {},
            )
            .unwrap_err();
            assert_eq!(err, AudioError::TooLong);
            assert!(!mark.exists(), "the conversion did not run");
        }

        /// Refuses the 24-hour recording a fake ffmpeg describes with `stderr` first.
        fn refuses_after(name: &str, stderr: &str) {
            let dir = TempFolder::new(name);
            let fake = FakeTool::new(
                name,
                &format!(
                    "{stderr}\necho '  Duration: 24:00:00.00, start: 0.000000, bitrate: 1 kb/s' >&2"
                ),
            );
            let err = make_wav(
                fake.program(),
                &dir.join("media.mp4"),
                &Cancel::default(),
                |_| {},
            )
            .unwrap_err();
            assert_eq!(err, AudioError::TooLong, "{name}");
        }

        /// A tag the site chose, printed before the real line, cannot set the length.
        #[test]
        fn a_tag_named_like_the_duration_line_is_not_the_length() {
            refuses_after("ffmpeg-forged", "echo '    Duration: 00:00:01.00: x' >&2");
        }

        /// A tag that is not UTF-8 (Latin-1 is common) does not hide the lines after it.
        #[test]
        fn a_line_that_is_not_utf8_does_not_hide_the_length() {
            refuses_after("ffmpeg-latin1", "printf '    title : Caf\\351\\n' >&2");
        }

        /// A file that says it is short but decodes to more than the cap: ffmpeg stops at
        /// `-fs` and ends without an error, so the size tells it was cut.
        #[test]
        fn a_wav_cut_at_the_cap_is_not_transcribed() {
            let dir = TempFolder::new("ffmpeg-cut");
            let cap = WavCap::for_free_space(Some(SPACE_MARGIN + 5_000));
            let fake = FakeTool::new(
                "ffmpeg-cut",
                &format!(
                    "head -c 5100 /dev/zero > '{}'",
                    dir.join("audio.wav").display()
                ),
            );
            let media = dir.join("media.mp4");
            let err = convert(fake.program(), &media, cap, &Cancel::default(), |_| {}).unwrap_err();
            assert_eq!(err, AudioError::Tool(ToolError::DiskFull));
            let short = FakeTool::new(
                "ffmpeg-short",
                &format!(
                    "head -c 4000 /dev/zero > '{}'",
                    dir.join("audio.wav").display()
                ),
            );
            assert_eq!(
                convert(short.program(), &media, cap, &Cancel::default(), |_| {}),
                Ok(dir.join("audio.wav"))
            );
        }

        #[test]
        fn silences_are_read_from_the_error_output() {
            let fake = FakeTool::new(
                "ffmpeg-silence",
                "echo '[s @ 0x1] silence_start: 20' >&2\necho '[s @ 0x1] silence_end: 60 | silence_duration: 40' >&2",
            );
            let silences =
                find_silences(fake.program(), Path::new("/w/a.wav"), &Cancel::default()).unwrap();
            assert_eq!(
                silences,
                [Silence {
                    start: 20.0,
                    end: Some(60.0)
                }]
            );
        }

        /// The real ffmpeg on 20 s of tone, 40 s of silence, 20 s of tone.
        /// Needs ffmpeg installed: `cargo test -- --ignored`.
        #[test]
        #[ignore = "needs ffmpeg installed"]
        fn real_ffmpeg_makes_the_wav_and_finds_the_silence() {
            let dir = TempFolder::new("real-ffmpeg");
            let media = dir.join("media.m4a");
            let made = std::process::Command::new("ffmpeg")
                .args([
                    "-loglevel",
                    "error",
                    "-f",
                    "lavfi",
                    "-i",
                    "sine=duration=20",
                ])
                .args(["-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono:d=40"])
                .args(["-f", "lavfi", "-i", "sine=duration=20"])
                .args(["-filter_complex", "[0][1][2]concat=n=3:v=0:a=1"])
                .arg(&media)
                .status()
                .unwrap();
            assert!(made.success());
            let ffmpeg = crate::system::tools::locate(crate::system::tools::Tool::FFMPEG).unwrap();
            let ffmpeg = Program {
                path: &ffmpeg,
                work_dir: &dir,
            };
            let mut seen = Vec::new();
            let wav = make_wav(ffmpeg, &media, &Cancel::default(), |p| seen.push(p)).unwrap();
            assert!(wav.is_file());
            let last = seen.last().unwrap();
            assert_eq!(last.total_seconds, Some(80.0));
            assert!(last.done_seconds > 79.0);

            let silences = find_silences(ffmpeg, &wav, &Cancel::default()).unwrap();
            assert_eq!(silences.len(), 1);
            assert!((silences[0].start - 20.0).abs() < 0.5);
            assert!((silences[0].end.unwrap() - 60.0).abs() < 0.5);
        }
    }
}
