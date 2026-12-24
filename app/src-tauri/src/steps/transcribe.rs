//! The transcription step: whisper.cpp with the large-v3-turbo model and its own voice
//! detection (docs/decisions/0001-whisper-engine.md).
//!
//! whisper.cpp sometimes starts a segment inside a long silence, so a subtitle would show
//! during the break. `fix_starts_in_silence` moves such starts to the end of the silence,
//! using the silences the audio step found.
//!
//! whisper.cpp uses the graphics chip when it finds one (Metal on a Mac, Vulkan on
//! Windows) and the CPU otherwise. When a run that used the chip fails, it runs once more
//! on the CPU alone: a chip that cannot hold the model or a driver that fails still gives a
//! transcript. A run that failed on the CPU is not repeated
//! (docs/decisions/0013-gpu-on-windows.md).

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use parking_lot::Mutex;

use serde::{Deserialize, Serialize};

use crate::shared::is_offered_language;
use crate::steps::audio::{Silence, wav_seconds};
use crate::system::cores;
use crate::system::models::Models;
use crate::system::process::{self, Cancel, Program, ToolError};

/// One stretch of speech, in seconds from the start of the recording.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Segment {
    /// Where the speech starts, in seconds.
    pub start: f64,
    /// Where it ends, in seconds.
    pub end: f64,
    /// What was said, without surrounding spaces.
    pub text: String,
}

/// Why the transcription failed.
#[derive(Debug, PartialEq, Eq)]
pub enum TranscribeError {
    /// The window asked for a language the app does not offer.
    UnknownLanguage(String),
    /// whisper.cpp ended without an output the app can read.
    Output(String),
    /// whisper.cpp did not run to the end.
    Tool(ToolError),
    /// The processor lacks AVX2, which the x86_64 builds of whisper.cpp need.
    ProcessorTooOld,
}

impl std::fmt::Display for TranscribeError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            TranscribeError::UnknownLanguage(l) => write!(f, "language {l:?} is not offered"),
            TranscribeError::Output(reason) => {
                write!(f, "the transcription could not be read: {reason}")
            }
            TranscribeError::Tool(e) => write!(f, "{e}"),
            TranscribeError::ProcessorTooOld => {
                write!(f, "the processor lacks AVX2, which the speech model needs")
            }
        }
    }
}

impl std::error::Error for TranscribeError {}

impl From<ToolError> for TranscribeError {
    fn from(error: ToolError) -> Self {
        TranscribeError::Tool(error)
    }
}

/// The thread count whisper.cpp picks when it is given none: this many, or fewer if the
/// computer has fewer logical processors.
const WHISPER_DEFAULT_THREADS: usize = 4;

/// The thread count for whisper.cpp on a computer with `physical` cores and `logical`
/// processors: one thread per core, so a 6 or 8 core laptop uses all its cores, but never
/// fewer than whisper.cpp's own default, so no computer gets slower than before. `None`
/// (whisper.cpp's default) when the cores are unknown, as on macOS, where Metal does the
/// work (docs/decisions/0014-windows-transcription-speed.md).
pub fn threads(physical: Option<usize>, logical: usize) -> Option<usize> {
    physical.map(|cores| cores.max(logical.min(WHISPER_DEFAULT_THREADS)))
}

/// Arguments for one transcription with `threads` (see [`threads`]). The output is
/// `<out_base>.json`.
pub fn arguments(
    models: &Models,
    wav: &Path,
    language: &str,
    out_base: &Path,
    threads: Option<usize>,
) -> Vec<String> {
    let mut args: Vec<String> = vec![
        "--model".into(),
        models.speech.display().to_string(),
        "--file".into(),
        wav.display().to_string(),
        "--language".into(),
        language.into(),
        "--vad".into(),
        "--vad-model".into(),
        models.voice_detection.display().to_string(),
        // No text from earlier segments as context: this is what stopped the loops.
        "--max-context".into(),
        "0".into(),
        "--suppress-nst".into(),
        "--print-progress".into(),
        "--output-json".into(),
        "--output-file".into(),
        out_base.display().to_string(),
    ];
    if let Some(threads) = threads {
        args.extend(["--threads".into(), threads.to_string()]);
    }
    args
}

/// `whisper_print_progress_callback: progress =  45%` gives 0.45.
pub fn parse_progress(line: &str) -> Option<f64> {
    let rest = &line[line.find("progress =")? + "progress =".len()..];
    let percent: f64 = rest.trim().trim_end_matches('%').trim().parse().ok()?;
    Some((percent / 100.0).clamp(0.0, 1.0))
}

/// Where a segment line whisper.cpp prints ends, in seconds:
/// `[00:01:02.500 --> 00:01:04.000]   text` gives 64.0.
pub fn parse_segment_end(line: &str) -> Option<f64> {
    let times = line.trim_start().strip_prefix('[')?.split(']').next()?;
    let (_, end) = times.split_once("-->")?;
    let mut parts = end.trim().split(':');
    let (hours, minutes, seconds) = (parts.next()?, parts.next()?, parts.next()?);
    let hours: f64 = hours.parse().ok()?;
    let minutes: f64 = minutes.parse().ok()?;
    let seconds: f64 = seconds.parse().ok()?;
    Some(hours * 3600.0 + minutes * 60.0 + seconds)
}

/// The furthest progress seen from whisper.cpp's two outputs: the segments it prints
/// (their end against the audio's length) and its 5% callback, which stays the floor.
/// Reported only when it moves forward, so the bar never goes back.
struct Furthest<F> {
    /// The furthest share reported so far, from 0 to 1.
    seen: f64,
    /// Where each new share goes.
    report: F,
}

impl<F: FnMut(f64)> Furthest<F> {
    /// Reports `share` if it is further than any before.
    fn offer(&mut self, share: f64) {
        let share = share.clamp(0.0, 1.0);
        if share > self.seen {
            self.seen = share;
            (self.report)(share);
        }
    }
}

/// The argument that keeps whisper.cpp off the graphics chip, for the run after a failed one.
const CPU_ONLY: &str = "--no-gpu";

/// Whether whisper.cpp's error output `line` says it chose a graphics chip for this run.
/// It prints this before setting the chip up, so a chip that then fails counts too.
pub fn uses_gpu(line: &str) -> bool {
    line.starts_with("whisper_backend_init_gpu: using ")
}

/// whisper.cpp's JSON output, only the parts the app reads.
#[derive(Deserialize)]
struct Output {
    /// One entry per segment.
    transcription: Vec<OutputSegment>,
}

/// One segment in whisper.cpp's JSON output.
#[derive(Deserialize)]
struct OutputSegment {
    /// Where the segment starts and ends.
    offsets: Offsets,
    /// The segment's text, with a leading space.
    text: String,
}

/// Start and end of a segment, in milliseconds.
#[derive(Deserialize)]
struct Offsets {
    /// Start, in milliseconds.
    from: u64,
    /// End, in milliseconds.
    to: u64,
}

/// Reads whisper.cpp's JSON output; empty segments are left out.
pub fn parse_output(json: &str) -> Result<Vec<Segment>, TranscribeError> {
    let output: Output =
        serde_json::from_str(json).map_err(|e| TranscribeError::Output(e.to_string()))?;
    Ok(output
        .transcription
        .into_iter()
        .map(|s| Segment {
            start: s.offsets.from as f64 / 1000.0,
            end: s.offsets.to as f64 / 1000.0,
            text: s.text.trim().to_owned(),
        })
        .filter(|s| !s.text.is_empty())
        .collect())
}

/// Moves the start of a segment that begins inside a long silence to the end of that
/// silence. Segments that end inside a silence keep their end: speech before a pause is
/// timed correctly.
pub fn fix_starts_in_silence(segments: Vec<Segment>, silences: &[Silence]) -> Vec<Segment> {
    segments
        .into_iter()
        .map(|mut segment| {
            let containing = silences
                .iter()
                .find(|s| segment.start >= s.start && s.end.is_some_and(|end| segment.start < end));
            if let Some(end) = containing.and_then(|s| s.end)
                && end < segment.end
            {
                segment.start = end;
            }
            segment
        })
        .collect()
}

/// [`threads`] for this computer.
fn computer_threads() -> Option<usize> {
    let logical = std::thread::available_parallelism().map_or(1, |n| n.get());
    threads(cores::physical(), logical)
}

/// whisper.cpp and the models it reads.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Whisper {
    /// The `whisper-cli` program.
    pub program: PathBuf,
    /// The speech and voice detection models it reads.
    pub models: Models,
}

/// The audio to transcribe: the WAV file, the long silences found in it, and the work
/// folder it is in.
#[derive(Debug, Clone, Copy)]
pub struct Audio<'a> {
    /// The 16 kHz mono WAV file.
    pub wav: &'a Path,
    /// The long silences in it, used to correct segment starts.
    pub silences: &'a [Silence],
    /// The job's work folder, where whisper.cpp runs.
    pub work_dir: &'a Path,
}

/// Refuses a language the app does not offer. The job checks it before anything runs.
pub fn check_language(language: &str) -> Result<(), TranscribeError> {
    if is_offered_language(language) {
        Ok(())
    } else {
        Err(TranscribeError::UnknownLanguage(language.into()))
    }
}

/// Refuses a processor whisper.cpp cannot run on: its x86_64 builds (Windows, Intel Macs)
/// need AVX2 and would crash without it. Checked before the models are downloaded, and by the
/// job before anything runs.
pub fn check_processor() -> Result<(), TranscribeError> {
    #[cfg(target_arch = "x86_64")]
    let can_run = std::arch::is_x86_feature_detected!("avx2");
    #[cfg(not(target_arch = "x86_64"))]
    let can_run = true;
    #[cfg(test)]
    let can_run = can_run && !tests::processor_is_old();
    if can_run {
        Ok(())
    } else {
        Err(TranscribeError::ProcessorTooOld)
    }
}

impl Whisper {
    /// Transcribes `audio` in `language` (one [`check_language`] accepts) and returns its
    /// segments, corrected with its silences.
    pub fn transcribe(
        &self,
        audio: Audio,
        language: &str,
        cancel: &Cancel,
        mut on_progress: impl FnMut(f64) + Send + 'static,
    ) -> Result<Vec<Segment>, TranscribeError> {
        let Audio {
            wav,
            silences,
            work_dir,
        } = audio;
        let whisper = Program {
            path: &self.program,
            work_dir,
        };
        let out_base = wav.with_file_name("transcript");
        let length = wav_seconds(wav).filter(|s| *s > 0.0);
        let furthest = Arc::new(Mutex::new(Furthest {
            seen: 0.0,
            report: move |share| on_progress(share),
        }));
        let args = arguments(&self.models, wav, language, &out_base, computer_threads());
        match run_once(whisper, &args, cancel, length, &furthest) {
            (Err(ToolError::Stopped { .. }), true) => {
                let cpu_only = [args, vec![CPU_ONLY.into()]].concat();
                run_once(whisper, &cpu_only, cancel, length, &furthest).0?
            }
            (result, _) => result?,
        }
        let json = std::fs::read_to_string(out_base.with_extension("json"))
            .map_err(|e| TranscribeError::Output(format!("no output file: {e}")))?;
        Ok(fix_starts_in_silence(parse_output(&json)?, silences))
    }
}

/// Runs whisper.cpp once with `args`, its progress going to `furthest`: the segments it
/// prints against the audio's `length` in seconds, and its percentage callback. Also
/// returns whether it chose a graphics chip ([`uses_gpu`]).
fn run_once<F: FnMut(f64) + Send + 'static>(
    whisper: Program,
    args: &[String],
    cancel: &Cancel,
    length: Option<f64>,
    furthest: &Arc<Mutex<Furthest<F>>>,
) -> (Result<(), ToolError>, bool) {
    let from_callback = furthest.clone();
    let used_gpu = Arc::new(AtomicBool::new(false));
    let from_stderr = used_gpu.clone();
    let result = process::run_to_success(
        whisper,
        args,
        cancel,
        |line| {
            if let (Some(end), Some(length)) = (parse_segment_end(line), length) {
                furthest.lock().offer(end / length);
            }
        },
        move |line| {
            if uses_gpu(line) {
                from_stderr.store(true, Ordering::Relaxed);
            }
            if let Some(fraction) = parse_progress(line) {
                from_callback.lock().offer(fraction);
            }
        },
    )
    .map(|_| ());
    (result, used_gpu.load(Ordering::Relaxed))
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    thread_local! {
        /// Whether [`check_processor`] finds an old processor on this test's thread.
        static OLD_PROCESSOR: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    }

    /// Whether this test's thread runs as on a processor without AVX2.
    pub(super) fn processor_is_old() -> bool {
        OLD_PROCESSOR.get()
    }

    /// Runs `run` as on a processor without AVX2.
    pub(crate) fn on_an_old_processor<T>(run: impl FnOnce() -> T) -> T {
        OLD_PROCESSOR.set(true);
        let result = run();
        OLD_PROCESSOR.set(false);
        result
    }

    fn segment(start: f64, end: f64) -> Segment {
        Segment {
            start,
            end,
            text: "x".into(),
        }
    }

    fn models() -> Models {
        Models {
            speech: "/m/ggml-large-v3-turbo.bin".into(),
            voice_detection: "/m/ggml-silero-v5.1.2.bin".into(),
        }
    }

    #[test]
    fn segment_lines_give_where_they_end() {
        assert_eq!(
            parse_segment_end("[00:01:02.500 --> 01:01:04.000]   Hello."),
            Some(3664.0)
        );
        assert_eq!(parse_segment_end("[00:00:00.000 --> soon]"), None);
        assert_eq!(parse_segment_end("whisper_init: loading"), None);
        assert_eq!(parse_segment_end("[x]"), None);
    }

    #[test]
    fn progress_only_moves_forward_and_stays_within_the_job() {
        let mut seen = Vec::new();
        let mut furthest = Furthest {
            seen: 0.0,
            report: |share| seen.push(share),
        };
        for share in [0.05, 0.03, 0.2, 0.2, 1.5] {
            furthest.offer(share);
        }
        assert_eq!(seen, [0.05, 0.2, 1.0]);
    }

    #[test]
    fn only_a_chosen_graphics_chip_counts_as_using_it() {
        assert!(uses_gpu("whisper_backend_init_gpu: using Vulkan0 backend"));
        assert!(uses_gpu("whisper_backend_init_gpu: using MTL0 backend"));
        assert!(!uses_gpu("whisper_backend_init_gpu: no GPU found"));
        assert!(!uses_gpu(
            "whisper_backend_init_gpu: device 0: CPU (type: 0)"
        ));
        assert!(!uses_gpu("whisper_backend_init: using BLAS backend"));
    }

    #[test]
    fn progress_lines_give_a_fraction() {
        assert_eq!(
            parse_progress("whisper_print_progress_callback: progress =  45%"),
            Some(0.45)
        );
        assert_eq!(
            parse_progress("whisper_print_progress_callback: progress = 100%"),
            Some(1.0)
        );
        assert_eq!(
            parse_progress("whisper_init_from_file: loading model"),
            None
        );
        assert_eq!(parse_progress("progress = soon"), None);
    }

    #[test]
    fn the_output_gives_segments_in_seconds_without_empty_ones() {
        let json = r#"{"transcription": [
            {"offsets": {"from": 0, "to": 4220}, "text": " Good morning."},
            {"offsets": {"from": 4540, "to": 4600}, "text": "  "},
            {"offsets": {"from": 38790, "to": 46530}, "text": " After the break."}
        ]}"#;
        assert_eq!(
            parse_output(json).unwrap(),
            [
                Segment {
                    start: 0.0,
                    end: 4.22,
                    text: "Good morning.".into()
                },
                Segment {
                    start: 38.79,
                    end: 46.53,
                    text: "After the break.".into()
                },
            ]
        );
        assert!(matches!(parse_output("{"), Err(TranscribeError::Output(_))));
    }

    /// The numbers measured on generated speech with a 35 s gap: the silence ends at
    /// 42.31 s, but whisper.cpp started the next segment at 38.79 s.
    #[test]
    fn a_segment_that_starts_inside_a_silence_starts_when_the_silence_ends() {
        let silences = [Silence {
            start: 7.09,
            end: Some(42.31),
        }];
        let fixed = fix_starts_in_silence(
            vec![
                segment(0.0, 4.22),
                segment(4.54, 6.92),
                segment(38.79, 46.53),
            ],
            &silences,
        );
        assert_eq!(
            fixed,
            [
                segment(0.0, 4.22),
                segment(4.54, 6.92),
                segment(42.31, 46.53)
            ]
        );
    }

    #[test]
    fn segments_outside_silences_or_inside_an_open_ending_one_are_kept() {
        let silences = [
            Silence {
                start: 10.0,
                end: Some(20.0),
            },
            Silence {
                start: 100.0,
                end: None,
            },
        ];
        let kept = vec![
            segment(5.0, 12.0),
            segment(20.0, 25.0),
            segment(101.0, 102.0),
        ];
        assert_eq!(fix_starts_in_silence(kept.clone(), &silences), kept);
        // A segment wholly inside a silence is kept as it is rather than made negative.
        assert_eq!(
            fix_starts_in_silence(vec![segment(12.0, 15.0)], &silences),
            [segment(12.0, 15.0)]
        );
    }

    #[test]
    fn arguments_use_the_models_the_language_and_no_previous_text() {
        let args = arguments(
            &models(),
            Path::new("/w/audio.wav"),
            "fr",
            Path::new("/w/transcript"),
            Some(6),
        );
        let at = |flag: &str| args[args.iter().position(|a| a == flag).unwrap() + 1].clone();
        assert_eq!(at("--threads"), "6");
        assert_eq!(at("--model"), "/m/ggml-large-v3-turbo.bin");
        assert_eq!(at("--vad-model"), "/m/ggml-silero-v5.1.2.bin");
        assert_eq!(at("--language"), "fr");
        assert_eq!(at("--max-context"), "0");
        assert_eq!(at("--output-file"), "/w/transcript");
    }

    #[test]
    fn without_a_thread_count_whisper_keeps_its_own() {
        let args = arguments(&models(), Path::new("/a.wav"), "fr", Path::new("/t"), None);
        assert!(!args.iter().any(|a| a == "--threads"));
    }

    #[test]
    fn one_thread_per_core_but_never_fewer_than_whisper_picks_itself() {
        assert_eq!(threads(Some(8), 16), Some(8), "8 cores, 16 threads");
        assert_eq!(threads(Some(6), 6), Some(6), "no hyper-threading");
        assert_eq!(threads(Some(4), 8), Some(4), "as before");
        assert_eq!(threads(Some(2), 4), Some(4), "2 cores keep whisper's 4");
        assert_eq!(threads(Some(1), 2), Some(2), "a small virtual machine");
        assert_eq!(threads(None, 10), None, "macOS");
    }

    #[test]
    fn only_the_offered_languages_are_accepted() {
        assert_eq!(check_language("fr"), Ok(()));
        assert_eq!(
            check_language("xx; rm -rf"),
            Err(TranscribeError::UnknownLanguage("xx; rm -rf".into()))
        );
    }

    #[test]
    fn errors_say_what_failed() {
        assert_eq!(
            TranscribeError::UnknownLanguage("xx".into()).to_string(),
            "language \"xx\" is not offered"
        );
        assert_eq!(
            TranscribeError::Output("x".into()).to_string(),
            "the transcription could not be read: x"
        );
        assert_eq!(
            TranscribeError::from(ToolError::DiskFull).to_string(),
            "the disk is full"
        );
        assert_eq!(
            TranscribeError::ProcessorTooOld.to_string(),
            "the processor lacks AVX2, which the speech model needs"
        );
    }

    #[test]
    fn the_processors_ci_runs_on_can_run_the_speech_model() {
        assert_eq!(check_processor(), Ok(()));
        assert_eq!(
            on_an_old_processor(check_processor),
            Err(TranscribeError::ProcessorTooOld)
        );
    }

    #[cfg(unix)]
    mod with_a_fake_whisper {
        use super::super::*;
        use crate::testing::{FakeTool, TempFolder};
        use parking_lot::Mutex;
        use std::sync::Arc;

        #[test]
        fn reports_progress_reads_the_output_and_fixes_starts() {
            let dir = TempFolder::new("transcribe-ok");
            let json =
                r#"{"transcription":[{"offsets":{"from":38790,"to":46530},"text":" After."}]}"#;
            let fake = FakeTool::new(
                "whisper-ok",
                &format!(
                    "echo 'whisper_print_progress_callback: progress =  50%' >&2\ncat > {}/transcript.json <<'JSON'\n{json}\nJSON",
                    dir.display()
                ),
            );
            let seen = Arc::new(Mutex::new(Vec::new()));
            let progress = seen.clone();
            let whisper = Whisper {
                program: fake.path(),
                models: Models {
                    speech: "/m/a".into(),
                    voice_detection: "/m/b".into(),
                },
            };
            let segments = whisper
                .transcribe(
                    Audio {
                        wav: &dir.join("audio.wav"),
                        silences: &[Silence {
                            start: 7.0,
                            end: Some(42.31),
                        }],
                        work_dir: &dir,
                    },
                    "en",
                    &Cancel::default(),
                    move |f| progress.lock().push(f),
                )
                .unwrap();
            assert_eq!(segments[0].start, 42.31);
            assert_eq!(*seen.lock(), [0.5]);
        }

        /// A fake whisper that prints `chip_line` and fails, but writes a transcript when
        /// run with `--no-gpu`. Returns what `transcribe` gave and the progress it reported.
        fn transcribe_with_failing_first_run(
            name: &str,
            chip_line: &str,
        ) -> (Result<Vec<Segment>, TranscribeError>, Vec<f64>) {
            let dir = TempFolder::new(name);
            let json = r#"{"transcription":[{"offsets":{"from":0,"to":1000},"text":" Hi."}]}"#;
            let fake = FakeTool::new(
                name,
                &format!(
                    "echo '{chip_line}' >&2\necho 'whisper_print_progress_callback: progress =  50%' >&2\ncase \" $* \" in\n*' --no-gpu '*) cat > {}/transcript.json <<'JSON'\n{json}\nJSON\n;;\n*) echo 'error: failed to initialize whisper context' >&2; exit 3;;\nesac",
                    dir.display()
                ),
            );
            let seen = Arc::new(Mutex::new(Vec::new()));
            let progress = seen.clone();
            let result = Whisper {
                program: fake.path(),
                models: Models {
                    speech: "/m/a".into(),
                    voice_detection: "/m/b".into(),
                },
            }
            .transcribe(
                Audio {
                    wav: &dir.join("audio.wav"),
                    silences: &[],
                    work_dir: &dir,
                },
                "en",
                &Cancel::default(),
                move |f| progress.lock().push(f),
            );
            let seen = seen.lock().clone();
            (result, seen)
        }

        #[test]
        fn a_run_that_fails_on_the_graphics_chip_is_run_again_on_the_cpu() {
            let (result, seen) = transcribe_with_failing_first_run(
                "whisper-gpu-fails",
                "whisper_backend_init_gpu: using Vulkan0 backend",
            );
            assert_eq!(result.unwrap()[0].text, "Hi.");
            // The second run's 50% is not reported again: the bar never goes back.
            assert_eq!(seen, [0.5]);
        }

        #[test]
        fn a_run_that_fails_without_a_graphics_chip_is_not_run_again() {
            let (result, _) = transcribe_with_failing_first_run(
                "whisper-cpu-fails",
                "whisper_backend_init_gpu: no GPU found",
            );
            assert!(result.is_err());
        }

        /// The real whisper.cpp on speech made with macOS `say`, a 35 s gap, and the same
        /// speech again. Needs ffmpeg, `LECTERN_WHISPER` (path to whisper-cli) and
        /// `LECTERN_MODELS_DIR` (folder with both models): `cargo test -- --ignored`.
        #[cfg(target_os = "macos")]
        #[test]
        #[ignore = "needs whisper.cpp, its models and ffmpeg"]
        fn real_whisper_transcribes_speech_and_the_start_after_the_gap_is_fixed() {
            let whisper = std::env::var("LECTERN_WHISPER").expect("set LECTERN_WHISPER");
            let models_dir = std::env::var("LECTERN_MODELS_DIR").expect("set LECTERN_MODELS_DIR");
            let models = crate::system::models::locate_in(&[PathBuf::from(models_dir)]).unwrap();
            let dir = TempFolder::new("transcribe-real");
            let speech = dir.join("speech.aiff");
            let said = std::process::Command::new("say")
                .args(["-o"])
                .arg(&speech)
                .arg("Good morning. Today we look at fixed exchange rates.")
                .status()
                .unwrap();
            assert!(said.success());
            let wav = dir.join("audio.wav");
            let joined = std::process::Command::new("ffmpeg")
                .args(["-loglevel", "error", "-i"])
                .arg(&speech)
                .args([
                    "-f",
                    "lavfi",
                    "-t",
                    "35",
                    "-i",
                    "anullsrc=r=22050:cl=mono",
                    "-i",
                ])
                .arg(&speech)
                .args(["-filter_complex", "[0][1][2]concat=n=3:v=0:a=1"])
                .args(["-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le"])
                .arg(&wav)
                .status()
                .unwrap();
            assert!(joined.success());
            let ffmpeg = crate::system::tools::locate(crate::system::tools::Tool::FFMPEG).unwrap();
            let ffmpeg = Program {
                path: &ffmpeg,
                work_dir: &dir,
            };
            let silences =
                crate::steps::audio::find_silences(ffmpeg, &wav, &Cancel::default()).unwrap();
            assert_eq!(silences.len(), 1);
            let silence_end = silences[0].end.unwrap();

            let whisper = Whisper {
                program: whisper.into(),
                models,
            };
            let segments = whisper
                .transcribe(
                    Audio {
                        wav: &wav,
                        silences: &silences,
                        work_dir: &dir,
                    },
                    "en",
                    &Cancel::default(),
                    |_| {},
                )
                .unwrap();

            let text: String = segments.iter().map(|s| s.text.as_str()).collect();
            assert!(text.to_lowercase().contains("exchange rates"), "{text}");
            let after_gap = segments.iter().find(|s| s.end > silence_end).unwrap();
            assert!(
                after_gap.start >= silence_end,
                "{after_gap:?} starts in the silence"
            );
        }

        #[test]
        fn a_failing_run_or_a_missing_output_is_an_error() {
            let dir = TempFolder::new("transcribe-bad");
            let models = Models {
                speech: "/m/a".into(),
                voice_detection: "/m/b".into(),
            };
            let failing = FakeTool::new("whisper-bad", "echo 'failed to load model' >&2\nexit 1");
            let err = Whisper {
                program: failing.path(),
                models: models.clone(),
            }
            .transcribe(
                Audio {
                    wav: &dir.join("audio.wav"),
                    silences: &[],
                    work_dir: &dir,
                },
                "en",
                &Cancel::default(),
                |_| {},
            )
            .unwrap_err();
            assert_eq!(
                err,
                TranscribeError::Tool(ToolError::Stopped {
                    tool: "tool".into(),
                    reason: "failed to load model".into()
                })
            );
            let full = FakeTool::new(
                "whisper-full",
                "echo 'failed to write: No space left on device' >&2\necho 'error: failed' >&2\nexit 1",
            );
            let err = Whisper {
                program: full.path(),
                models: models.clone(),
            }
            .transcribe(
                Audio {
                    wav: &dir.join("audio.wav"),
                    silences: &[],
                    work_dir: &dir,
                },
                "en",
                &Cancel::default(),
                |_| {},
            )
            .unwrap_err();
            assert_eq!(err, TranscribeError::Tool(ToolError::DiskFull));
            let silent = FakeTool::new("whisper-nofile", "exit 0");
            let err = Whisper {
                program: silent.path(),
                models,
            }
            .transcribe(
                Audio {
                    wav: &dir.join("audio.wav"),
                    silences: &[],
                    work_dir: &dir,
                },
                "en",
                &Cancel::default(),
                |_| {},
            )
            .unwrap_err();
            assert!(matches!(err, TranscribeError::Output(r) if r.starts_with("no output file")));
        }
    }
}
