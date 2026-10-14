//! One job, run step by step on the Rust side: login, download, audio, silence,
//! transcription, save. Each step is a short function here that calls its module in
//! `steps/` and reports to the window through [`Events`].
//!
//! The caller gives the browser session and the tools, so a whole job runs in tests with
//! stand-in tools.

mod events;

use std::path::{Path, PathBuf};

use lectern_cookie_reader::CookieFile;
use serde::Serialize;

pub use events::{Events, JobEvent, StepId};

use crate::steps::audio::{self, Silence};
use crate::steps::download::{self, Downloaded};
use crate::steps::save::{self, SavedFiles};
use crate::steps::transcribe::{Segment, Whisper};
use crate::system::process::Cancel;

/// What the user asked for, and where the job works and saves.
pub struct Request<'a> {
    /// The lecture's https link, as the user pasted it.
    pub link: &'a str,
    /// `en`, `fr`, `de`, `it` or `auto`.
    pub language: &'a str,
    /// The private work folder, emptied after the job.
    pub work_dir: &'a Path,
    /// Where the transcript is saved.
    pub output_dir: &'a Path,
    /// `YYYY-MM-DD`, the first part of the file names.
    pub date: &'a str,
}

/// The programs a job runs.
pub struct Tools {
    /// yt-dlp, which downloads the recording.
    pub yt_dlp: PathBuf,
    /// ffmpeg, which converts the audio and finds the silences.
    pub ffmpeg: PathBuf,
    /// whisper.cpp with its two models.
    pub whisper: Whisper,
}

/// The audio ready for transcription: the WAV file and the long silences in it.
struct PreparedAudio {
    /// The 16 kHz mono WAV file in the work folder.
    wav: PathBuf,
    /// The long silences in it, in seconds from the start.
    silences: Vec<Silence>,
}

/// What a job produces.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Transcript {
    /// The lecture's title from the site, or "lecture" when it gives none.
    pub title: String,
    /// The language the transcript was made in (`en`, `fr`, `de`, `it` or `auto`).
    pub language: String,
    /// The long silences found, for the "Break skipped" marker.
    pub silences: Vec<Silence>,
    /// The transcript, one segment per stretch of speech.
    pub segments: Vec<Segment>,
    /// The four files the transcript was saved as.
    pub files: SavedFiles,
}

/// Runs every step of a job. `session` gives the browser session's cookie file for the
/// link; it is deleted as soon as the download has ended, whatever the result.
pub fn run<F: FnMut(JobEvent) + Send + Clone + 'static>(
    request: &Request,
    tools: &Tools,
    cancel: &Cancel,
    session: impl FnOnce(&str) -> Result<CookieFile, String>,
    events: &mut Events<F>,
) -> Result<Transcript, String> {
    let cookies = login(request, session, events)?;
    let downloaded = download(request, tools, cancel, cookies, events)?;
    let wav = prepare_audio(tools, &downloaded.file, cancel, events)?;
    let silences = find_silences(tools, &wav, cancel, events)?;
    let audio = PreparedAudio { wav, silences };
    let segments = transcribe(request, tools, &audio, cancel, events)?;
    let title = downloaded.title.unwrap_or_else(|| "lecture".into());
    let files = save_files(request, &title, &segments, &audio.silences, events)?;
    Ok(Transcript {
        title,
        language: request.language.into(),
        silences: audio.silences,
        segments,
        files,
    })
}

/// The login step: gets the cookie file for the lecture's site from `session`.
fn login<F: FnMut(JobEvent) + Send + Clone + 'static>(
    request: &Request,
    session: impl FnOnce(&str) -> Result<CookieFile, String>,
    events: &mut Events<F>,
) -> Result<CookieFile, String> {
    events.started(StepId::Login);
    let cookies = session(request.link)?;
    events.done(StepId::Login);
    Ok(cookies)
}

/// Takes the cookie file by value, so it is deleted here as soon as yt-dlp has ended.
fn download<F: FnMut(JobEvent) + Send + Clone + 'static>(
    request: &Request,
    tools: &Tools,
    cancel: &Cancel,
    cookies: CookieFile,
    events: &mut Events<F>,
) -> Result<Downloaded, String> {
    events.started(StepId::Download);
    let args = download::arguments(request.link, cookies.path(), request.work_dir);
    let result = download::run(&tools.yt_dlp, &args, cancel, |p| {
        events.progress(
            StepId::Download,
            p.downloaded_bytes as f64,
            p.total_bytes.map(|t| t as f64),
        )
    });
    drop(cookies);
    let downloaded = result.map_err(|e| e.to_string())?;
    events.done(StepId::Download);
    Ok(downloaded)
}

/// The audio step: converts the downloaded recording into a WAV file.
fn prepare_audio<F: FnMut(JobEvent) + Send + Clone + 'static>(
    tools: &Tools,
    media: &Path,
    cancel: &Cancel,
    events: &mut Events<F>,
) -> Result<PathBuf, String> {
    events.started(StepId::Audio);
    let wav = audio::make_wav(&tools.ffmpeg, media, cancel, |p| {
        events.progress(StepId::Audio, p.done_seconds, p.total_seconds)
    })
    .map_err(|e| e.to_string())?;
    events.done(StepId::Audio);
    Ok(wav)
}

/// The silence step: finds the long silences in the WAV file.
fn find_silences<F: FnMut(JobEvent) + Send + Clone + 'static>(
    tools: &Tools,
    wav: &Path,
    cancel: &Cancel,
    events: &mut Events<F>,
) -> Result<Vec<Silence>, String> {
    events.started(StepId::Silence);
    let silences = audio::find_silences(&tools.ffmpeg, wav, cancel).map_err(|e| e.to_string())?;
    events.silences(&silences);
    events.done(StepId::Silence);
    Ok(silences)
}

/// The transcription step: runs whisper.cpp and reports its progress as a share from 0 to 1.
fn transcribe<F: FnMut(JobEvent) + Send + Clone + 'static>(
    request: &Request,
    tools: &Tools,
    audio: &PreparedAudio,
    cancel: &Cancel,
    events: &mut Events<F>,
) -> Result<Vec<Segment>, String> {
    events.started(StepId::Transcribe);
    let mut progress = events.clone();
    let segments = tools
        .whisper
        .transcribe(
            &audio.wav,
            request.language,
            &audio.silences,
            cancel,
            move |share| progress.progress(StepId::Transcribe, share, Some(1.0)),
        )
        .map_err(|e| e.to_string())?;
    events.done(StepId::Transcribe);
    Ok(segments)
}

/// The save step: writes the four transcript files, never over an existing transcript.
fn save_files<F: FnMut(JobEvent) + Send + Clone + 'static>(
    request: &Request,
    title: &str,
    segments: &[Segment],
    silences: &[Silence],
    events: &mut Events<F>,
) -> Result<SavedFiles, String> {
    events.started(StepId::Save);
    let stem = save::file_stem(request.output_dir, request.date, title);
    let files = save::write(request.output_dir, &stem, segments, silences).map_err(|e| {
        format!(
            "the transcript could not be saved in {}: {e}",
            request.output_dir.display()
        )
    })?;
    events.done(StepId::Save);
    Ok(files)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::system::models::Models;
    use std::sync::{Arc, Mutex};

    /// Collects the events a job sends.
    #[derive(Clone, Default)]
    struct Sent(Arc<Mutex<Vec<JobEvent>>>);

    impl Sent {
        fn events(&self) -> Events<impl FnMut(JobEvent) + Send + Clone + 'static> {
            let sent = self.0.clone();
            Events::new(move |e| sent.lock().unwrap().push(e))
        }

        fn kinds(&self) -> Vec<String> {
            self.0
                .lock()
                .unwrap()
                .iter()
                .map(|e| {
                    serde_json::to_value(e).unwrap()["kind"]
                        .as_str()
                        .unwrap()
                        .to_owned()
                })
                .collect()
        }
    }

    fn unused_tools() -> Tools {
        Tools {
            yt_dlp: "/unused".into(),
            ffmpeg: "/unused".into(),
            whisper: Whisper {
                program: "/unused".into(),
                models: Models {
                    speech: "/unused".into(),
                    voice_detection: "/unused".into(),
                },
            },
        }
    }

    fn request<'a>(work_dir: &'a Path, output_dir: &'a Path) -> Request<'a> {
        Request {
            link: "https://a.ch/1",
            language: "en",
            work_dir,
            output_dir,
            date: "2026-10-14",
        }
    }

    /// A cookie file whose path is remembered, to check that it was deleted.
    fn remembered_cookie_file(path: &mut Option<PathBuf>) -> Result<CookieFile, String> {
        let file = CookieFile::create(&[]).map_err(|e| e.to_string())?;
        *path = Some(file.path().to_owned());
        Ok(file)
    }

    #[test]
    fn a_missing_login_stops_the_job_before_any_download() {
        let sent = Sent::default();
        let err = run(
            &request(Path::new("/unused"), Path::new("/unused")),
            &unused_tools(),
            &Cancel::default(),
            |_| Err("no browser is logged in to a.ch".into()),
            &mut sent.events(),
        )
        .unwrap_err();
        assert_eq!(err, "no browser is logged in to a.ch");
        assert_eq!(sent.kinds(), ["stepStarted"]);
    }

    #[cfg(unix)]
    mod with_fake_tools {
        use super::*;
        use crate::system::process::fake::FakeTool;

        #[test]
        fn the_steps_run_in_order_and_the_cookie_file_is_gone_afterwards() {
            let work = std::env::temp_dir().join(format!("lectern-job-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&work);
            std::fs::create_dir_all(&work).unwrap();
            let yt_dlp = FakeTool::new(
                "job-ytdlp",
                &format!(
                    "echo 'lectern-progress 100 100 NA'\necho 'lectern-title Macro (1)'\necho 'lectern-file {}/media.mp4'",
                    work.display()
                ),
            );
            let ffmpeg = FakeTool::new(
                "job-ffmpeg",
                "echo '  Duration: 00:01:00.00, x' >&2\necho out_time_us=60000000\necho '[s @ 0x1] silence_start: 10' >&2\necho '[s @ 0x1] silence_end: 50 | d' >&2",
            );
            let whisper = FakeTool::new(
                "job-whisper",
                &format!(
                    "echo 'whisper_print_progress_callback: progress = 100%' >&2\necho '{{\"transcription\":[{{\"offsets\":{{\"from\":30000,\"to\":55000}},\"text\":\" Hello.\"}}]}}' > {}/transcript.json",
                    work.display()
                ),
            );
            let mut tools = unused_tools();
            tools.yt_dlp = yt_dlp.path();
            tools.ffmpeg = ffmpeg.path();
            tools.whisper.program = whisper.path();
            let out = work.join("out");
            let mut cookie_path = None;
            let sent = Sent::default();

            let transcript = run(
                &request(&work, &out),
                &tools,
                &Cancel::default(),
                |_| remembered_cookie_file(&mut cookie_path),
                &mut sent.events(),
            )
            .unwrap();

            assert_eq!(transcript.language, "en");
            assert_eq!(transcript.title, "Macro (1)");
            assert_eq!(transcript.files.txt, out.join("2026-10-14 Macro (1).txt"));
            assert_eq!(
                std::fs::read_to_string(&transcript.files.txt).unwrap(),
                "[0:00:50] Hello.\n"
            );
            assert_eq!(
                transcript.silences,
                [Silence {
                    start: 10.0,
                    end: Some(50.0)
                }]
            );
            assert_eq!(transcript.segments.len(), 1);
            assert_eq!(
                transcript.segments[0].start, 50.0,
                "start moved out of the silence"
            );
            assert!(!cookie_path.unwrap().exists(), "the cookie file is deleted");
            assert_eq!(
                sent.kinds(),
                [
                    "stepStarted",
                    "stepDone", // login
                    "stepStarted",
                    "progress",
                    "stepDone", // download
                    "stepStarted",
                    "progress",
                    "stepDone", // audio
                    "stepStarted",
                    "silences",
                    "stepDone", // silence
                    "stepStarted",
                    "progress",
                    "stepDone", // transcribe
                    "stepStarted",
                    "stepDone", // save
                ]
            );
            std::fs::remove_dir_all(&work).unwrap();
        }

        #[test]
        fn a_failed_download_still_deletes_the_cookie_file() {
            let yt_dlp = FakeTool::new("job-ytdlp-fail", "echo 'ERROR: 404' >&2\nexit 1");
            let mut tools = unused_tools();
            tools.yt_dlp = yt_dlp.path();
            let mut cookie_path = None;
            let err = run(
                &request(Path::new("/w"), Path::new("/unused")),
                &tools,
                &Cancel::default(),
                |_| remembered_cookie_file(&mut cookie_path),
                &mut Sent::default().events(),
            )
            .unwrap_err();
            assert_eq!(err, "the download failed: ERROR: 404");
            assert!(!cookie_path.unwrap().exists());
        }
    }
}
