//! The audio steps, both with ffmpeg: turn the recording into the 16 kHz mono WAV that
//! whisper.cpp reads, then find the long silences (the break, dead air before the start).
//!
//! The silence settings come from the command line pipeline, where they found the break of
//! lecture 311754 exactly: -45 dB for at least 30 seconds.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use serde::Serialize;

use crate::system::process::{self, Cancel, RunError, ToolFailure};

/// Below this level (in dB) the audio counts as silent.
const SILENCE_NOISE_DB: i32 = -45;
/// A silence must last at least this many seconds to be found.
const SILENCE_MIN_SECONDS: u32 = 30;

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
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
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

/// Why an audio step failed.
#[derive(Debug, PartialEq, Eq)]
pub enum AudioError {
    /// The user pressed Cancel.
    Cancelled,
    /// ffmpeg could not be started; the reason from the operating system.
    CannotStart(String),
    /// The disk is full.
    DiskFull,
    /// ffmpeg stopped with an error; its last line.
    Failed(String),
}

impl std::fmt::Display for AudioError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            AudioError::Cancelled => write!(f, "the audio step was cancelled"),
            AudioError::CannotStart(reason) => write!(f, "ffmpeg could not start: {reason}"),
            AudioError::DiskFull => write!(f, "the disk is full"),
            AudioError::Failed(reason) => write!(f, "the audio could not be prepared: {reason}"),
        }
    }
}

impl std::error::Error for AudioError {}

impl From<ToolFailure> for AudioError {
    fn from(failure: ToolFailure) -> Self {
        match failure {
            ToolFailure::DiskFull => AudioError::DiskFull,
            ToolFailure::Stopped(reason) => AudioError::Failed(reason),
        }
    }
}

impl From<RunError> for AudioError {
    fn from(error: RunError) -> Self {
        match error {
            RunError::Cancelled => AudioError::Cancelled,
            RunError::CannotStart(reason) => AudioError::CannotStart(reason),
        }
    }
}

/// Arguments to convert `media` into `wav`, with progress written to the output.
pub fn wav_arguments(media: &Path, wav: &Path) -> Vec<String> {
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
            "16000",
            "-c:a",
            "pcm_s16le",
            "-progress",
            "pipe:1",
            "-nostats",
        ]
        .map(String::from),
    );
    args.push(wav.display().to_string());
    args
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

/// `  Duration: 01:44:59.76, start: ...` gives the length in seconds.
pub fn parse_duration(line: &str) -> Option<f64> {
    let rest = line.trim_start().strip_prefix("Duration: ")?;
    let time = rest.split(',').next()?;
    let mut parts = time.split(':').map(|p| p.parse::<f64>().ok());
    let (h, m, s) = (parts.next()??, parts.next()??, parts.next()??);
    Some(h * 3600.0 + m * 60.0 + s)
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
        } else if let Some(end) = value(line, "silence_end: ") {
            if let Some(open) = silences.last_mut().filter(|s| s.end.is_none()) {
                open.end = Some(end);
            }
        }
    }
    silences
}

/// Converts `media` into a WAV next to it and returns the WAV's path.
pub fn make_wav(
    ffmpeg: &Path,
    media: &Path,
    cancel: &Cancel,
    mut on_progress: impl FnMut(Progress),
) -> Result<PathBuf, AudioError> {
    let wav = media.with_file_name("audio.wav");
    let total = Arc::new(Mutex::new(None));
    let found = total.clone();
    let finished = process::run(
        ffmpeg,
        &wav_arguments(media, &wav),
        cancel,
        |line| {
            if let Some(done_seconds) = parse_progress_seconds(line) {
                let total_seconds = *total.lock().unwrap_or_else(|e| e.into_inner());
                on_progress(Progress {
                    done_seconds,
                    total_seconds,
                });
            }
        },
        move |line| {
            if let Some(seconds) = parse_duration(line) {
                found
                    .lock()
                    .unwrap_or_else(|e| e.into_inner())
                    .get_or_insert(seconds);
            }
        },
    )?;
    if !finished.status.success() {
        return Err(process::failure(&finished.stderr_tail).into());
    }
    Ok(wav)
}

/// The long silences in `wav`.
pub fn find_silences(
    ffmpeg: &Path,
    wav: &Path,
    cancel: &Cancel,
) -> Result<Vec<Silence>, AudioError> {
    let lines = Arc::new(Mutex::new(String::new()));
    let collected = lines.clone();
    let finished = process::run(
        ffmpeg,
        &silence_arguments(wav),
        cancel,
        |_| {},
        move |line| {
            if line.contains("silence_") {
                let mut text = collected.lock().unwrap_or_else(|e| e.into_inner());
                text.push_str(line);
                text.push('\n');
            }
        },
    )?;
    if !finished.status.success() {
        return Err(process::failure(&finished.stderr_tail).into());
    }
    let text = lines.lock().unwrap_or_else(|e| e.into_inner());
    Ok(parse_silences(&text))
}

#[cfg(test)]
mod tests {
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
        let args = wav_arguments(Path::new("/w/media.mp4"), Path::new("/w/audio.wav"));
        let at = |flag: &str| args[args.iter().position(|a| a == flag).unwrap() + 1].clone();
        assert_eq!(at("-i"), "/w/media.mp4");
        assert_eq!(at("-ar"), "16000");
        assert_eq!(at("-ac"), "1");
        assert_eq!(args.last().unwrap(), "/w/audio.wav");
        let silence = silence_arguments(Path::new("/w/audio.wav"));
        assert!(silence.contains(&"silencedetect=noise=-45dB:d=30".to_string()));
    }

    #[test]
    fn errors_say_which_step_failed() {
        assert!(AudioError::Cancelled.to_string().contains("cancelled"));
        assert!(
            AudioError::CannotStart("x".into())
                .to_string()
                .contains("ffmpeg")
        );
        assert!(AudioError::Failed("x".into()).to_string().contains("audio"));
        assert_eq!(AudioError::from(RunError::Cancelled), AudioError::Cancelled);
        assert_eq!(
            AudioError::from(ToolFailure::DiskFull),
            AudioError::DiskFull
        );
        assert!(AudioError::DiskFull.to_string().contains("disk is full"));
    }

    #[cfg(unix)]
    mod with_a_fake_ffmpeg {
        use super::super::*;
        use crate::testing::{FakeTool, TempFolder};

        #[test]
        fn progress_uses_the_duration_from_the_error_output() {
            let fake = FakeTool::new(
                "ffmpeg-wav",
                "echo '  Duration: 00:01:20.00, start: 0' >&2\nsleep 0.2\necho out_time_us=40000000\necho progress=end",
            );
            let mut seen = Vec::new();
            let wav = make_wav(
                &fake.path(),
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
                &fake.path(),
                Path::new("/w/m.mp4"),
                &Cancel::default(),
                |_| {},
            )
            .unwrap_err();
            assert_eq!(err, AudioError::Failed("Invalid data found".into()));
            let err =
                find_silences(&fake.path(), Path::new("/w/a.wav"), &Cancel::default()).unwrap_err();
            assert_eq!(err, AudioError::Failed("Invalid data found".into()));
        }

        #[test]
        fn a_full_disk_is_recognised_above_ffmpegs_last_line() {
            let fake = FakeTool::new(
                "ffmpeg-full",
                "echo 'Error writing trailer: No space left on device' >&2\necho 'Conversion failed!' >&2\nexit 1",
            );
            let err = make_wav(
                &fake.path(),
                Path::new("/w/m.mp4"),
                &Cancel::default(),
                |_| {},
            )
            .unwrap_err();
            assert_eq!(err, AudioError::DiskFull);
        }

        #[test]
        fn silences_are_read_from_the_error_output() {
            let fake = FakeTool::new(
                "ffmpeg-silence",
                "echo '[s @ 0x1] silence_start: 20' >&2\necho '[s @ 0x1] silence_end: 60 | silence_duration: 40' >&2",
            );
            let silences =
                find_silences(&fake.path(), Path::new("/w/a.wav"), &Cancel::default()).unwrap();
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
            let ffmpeg = Path::new("ffmpeg");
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
