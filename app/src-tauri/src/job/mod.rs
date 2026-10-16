//! One job, run step by step on the Rust side: login, download, audio, silence,
//! transcription, save. Each step is a short function here that calls its module in
//! `steps/` and reports to the window through [`Events`].
//!
//! The caller gives the browser session and the tools, so a whole job runs in tests with
//! stand-in tools.

mod events;
mod failure;

use std::path::{Path, PathBuf};
use std::time::Duration;

use lectern_cookie_reader::CookieFile;
use serde::Serialize;

pub use events::{Events, JobEvent, Sink, StepId};
pub use failure::JobFailure;

use crate::steps::audio::{self, Silence};
use crate::steps::download::{self, DownloadError, Downloaded};
use crate::steps::save::{self, SavedFiles};
use crate::steps::session::{BrowserLogin, SessionError};
use crate::steps::transcribe::{Segment, Whisper};
use crate::system::process::Cancel;

/// How long to wait before reading the session again when the site says it has expired. A
/// browser saves new cookies to disk a few seconds after the user logs in, so a job started
/// right after logging in may first read the old ones.
pub const SESSION_SETTLE: Duration = Duration::from_secs(5);

/// What the user asked for, and where the job works and saves.
pub struct Request<'a> {
    /// The lecture's https link, as the user pasted it.
    pub link: &'a str,
    /// A language code from `app/shared/languages.json`.
    pub language: &'a str,
    /// The private work folder, emptied after the job.
    pub work_dir: &'a Path,
    /// Where the transcript is saved.
    pub output_dir: &'a Path,
    /// `output_dir` as the window shows it (`~/Documents/...`).
    pub output_shown: &'a str,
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

/// Where a job gets the browser session for its link.
pub struct Session<L> {
    /// Reads the cookie file for a link from the browser profile logged in to its site.
    pub login: L,
    /// How long to wait before reading it again when the site says it has expired
    /// ([`SESSION_SETTLE`] in the app).
    pub settle: Duration,
}

/// What every step of one job uses: the request, the tools and the job's Cancel.
struct Context<'a> {
    /// What the user asked for.
    request: &'a Request<'a>,
    /// The programs the steps run.
    tools: &'a Tools,
    /// Stops the running tool and every later step.
    cancel: &'a Cancel,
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
    /// The lecture's title from the site, or [`save::FALLBACK_TITLE`] when it gives none.
    pub title: String,
    /// The language the transcript was made in, a code from `app/shared/languages.json`.
    pub language: String,
    /// The long silences found, for the "Break skipped" marker.
    pub silences: Vec<Silence>,
    /// The transcript, one segment per stretch of speech.
    pub segments: Vec<Segment>,
    /// The four files the transcript was saved as.
    pub files: SavedFiles,
    /// The folder they were saved in, as the window shows it (`~/Documents/...`).
    pub folder: String,
}

/// Runs every step of a job. Each cookie file the session gives is deleted as soon as its
/// download has ended, whatever the result.
pub fn run<L, F>(
    request: &Request,
    tools: &Tools,
    cancel: &Cancel,
    mut session: Session<L>,
    events: &mut Events<F>,
) -> Result<Transcript, JobFailure>
where
    L: FnMut(&str) -> Result<BrowserLogin, SessionError>,
    F: Sink,
{
    let job = Context {
        request,
        tools,
        cancel,
    };
    let login = log_in(&job, &mut session, events)?;
    let downloaded = download(&job, &mut session, login, events)?;
    let wav = prepare_audio(&job, &downloaded.file, events)?;
    let silences = find_silences(&job, &wav, events)?;
    let audio = PreparedAudio { wav, silences };
    let segments = transcribe(&job, &audio, events)?;
    let title = downloaded
        .title
        .unwrap_or_else(|| save::FALLBACK_TITLE.into());
    let files = save_files(request, &title, &segments, &audio.silences, events)?;
    Ok(Transcript {
        title,
        language: request.language.into(),
        silences: audio.silences,
        segments,
        files,
        folder: request.output_shown.into(),
    })
}

/// The login step: gets the cookie file for the lecture's site from the session.
fn log_in<L, F>(
    job: &Context,
    session: &mut Session<L>,
    events: &mut Events<F>,
) -> Result<BrowserLogin, JobFailure>
where
    L: FnMut(&str) -> Result<BrowserLogin, SessionError>,
    F: Sink,
{
    events.started(StepId::Login);
    let login = (session.login)(job.request.link)?;
    events.done(StepId::Login);
    Ok(login)
}

/// The download step. If the site says the session has expired, the browser may not have
/// saved a login made just now: waits, reads the session again and downloads once more.
fn download<L, F>(
    job: &Context,
    session: &mut Session<L>,
    login: BrowserLogin,
    events: &mut Events<F>,
) -> Result<Downloaded, JobFailure>
where
    L: FnMut(&str) -> Result<BrowserLogin, SessionError>,
    F: Sink,
{
    events.started(StepId::Download);
    let downloaded = match fetch(job, login.cookies, events) {
        Err(DownloadError::SessionExpired) => {
            if !job.cancel.wait(session.settle) {
                return Err(JobFailure::Cancelled);
            }
            let again = (session.login)(job.request.link)?;
            fetch(job, again.cookies, events)
                .map_err(|e| JobFailure::of_download(e, &again.browser))?
        }
        result => result.map_err(|e| JobFailure::of_download(e, &login.browser))?,
    };
    events.done(StepId::Download);
    Ok(downloaded)
}

/// One run of yt-dlp. Takes the cookie file by value, so it is deleted here as soon as
/// yt-dlp has ended.
fn fetch<F: Sink>(
    job: &Context,
    cookies: CookieFile,
    events: &mut Events<F>,
) -> Result<Downloaded, DownloadError> {
    let request = job.request;
    let args = download::arguments(
        request.link,
        cookies.path(),
        request.work_dir,
        &job.tools.ffmpeg,
    );
    let work_dir = job.request.work_dir;
    let result = download::run(&job.tools.yt_dlp, &args, job.cancel, work_dir, |p| {
        events.progress(
            StepId::Download,
            p.downloaded_bytes as f64,
            p.total_bytes.map(|t| t as f64),
        )
    });
    drop(cookies);
    result
}

/// The audio step: converts the downloaded recording into a WAV file.
fn prepare_audio<F: Sink>(
    job: &Context,
    media: &Path,
    events: &mut Events<F>,
) -> Result<PathBuf, JobFailure> {
    events.started(StepId::Audio);
    let wav = audio::make_wav(&job.tools.ffmpeg, media, job.cancel, |p| {
        events.progress(StepId::Audio, p.done_seconds, p.total_seconds)
    })?;
    events.done(StepId::Audio);
    Ok(wav)
}

/// The silence step: finds the long silences in the WAV file.
fn find_silences<F: Sink>(
    job: &Context,
    wav: &Path,
    events: &mut Events<F>,
) -> Result<Vec<Silence>, JobFailure> {
    events.started(StepId::Silence);
    let silences = audio::find_silences(&job.tools.ffmpeg, wav, job.cancel)?;
    events.silences(&silences);
    events.done(StepId::Silence);
    Ok(silences)
}

/// The transcription step: runs whisper.cpp and reports its progress as a share from 0 to 1.
fn transcribe<F: Sink>(
    job: &Context,
    audio: &PreparedAudio,
    events: &mut Events<F>,
) -> Result<Vec<Segment>, JobFailure> {
    events.started(StepId::Transcribe);
    let mut progress = events.clone();
    let segments = job.tools.whisper.transcribe(
        &audio.wav,
        job.request.language,
        &audio.silences,
        job.cancel,
        move |share| progress.progress(StepId::Transcribe, share, Some(1.0)),
    )?;
    events.done(StepId::Transcribe);
    Ok(segments)
}

/// The save step: writes the four transcript files, never over an existing transcript.
fn save_files<F: Sink>(
    request: &Request,
    title: &str,
    segments: &[Segment],
    silences: &[Silence],
    events: &mut Events<F>,
) -> Result<SavedFiles, JobFailure> {
    events.started(StepId::Save);
    let stem = save::file_stem(request.output_dir, request.date, title);
    let files = save::write(request.output_dir, &stem, segments, silences)
        .map_err(|e| JobFailure::of_saving(e, request.output_dir))?;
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
        fn events(&self) -> Events<impl Sink> {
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
            output_shown: "~/out",
        }
    }

    /// A login from Arc whose cookie file's path is added to `paths`, to check that it was
    /// deleted.
    fn remembered_login(paths: &mut Vec<PathBuf>) -> Result<BrowserLogin, SessionError> {
        let cookies = CookieFile::create(&[]).unwrap();
        paths.push(cookies.path().to_owned());
        Ok(BrowserLogin {
            cookies,
            browser: "Arc".into(),
        })
    }

    /// A session that does not wait before reading the login again.
    fn session<L>(login: L) -> Session<L> {
        Session {
            login,
            settle: Duration::ZERO,
        }
    }

    #[test]
    fn a_missing_login_stops_the_job_before_any_download() {
        let sent = Sent::default();
        let not_logged_in = || SessionError::NotLoggedIn {
            host: "a.ch".into(),
            browser: Some("Arc".into()),
            unreadable: Vec::new(),
            needs_access: Vec::new(),
        };
        let err = run(
            &request(Path::new("/unused"), Path::new("/unused")),
            &unused_tools(),
            &Cancel::default(),
            session(|_: &str| Err(not_logged_in())),
            &mut sent.events(),
        )
        .unwrap_err();
        assert_eq!(err, JobFailure::from(not_logged_in()));
        assert_eq!(sent.kinds(), ["stepStarted"]);
    }

    #[cfg(unix)]
    mod with_fake_tools {
        use super::*;
        use crate::testing::{FakeTool, TempFolder};

        #[test]
        fn the_steps_run_in_order_and_the_cookie_file_is_gone_afterwards() {
            let work = TempFolder::new("job");
            let yt_dlp = FakeTool::new(
                "job-ytdlp",
                &format!(
                    "echo 'lectern-progress 100 100 NA'\necho 'lectern-done {{\"title\": \"Macro (1)\", \"filepath\": \"{}/media.mp4\"}}'",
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
            let mut cookie_paths = Vec::new();
            let sent = Sent::default();

            let transcript = run(
                &request(&work, &out),
                &tools,
                &Cancel::default(),
                session(|_: &str| remembered_login(&mut cookie_paths)),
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
            assert_eq!(cookie_paths.len(), 1);
            assert!(!cookie_paths[0].exists(), "the cookie file is deleted");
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
        }

        #[test]
        fn a_failed_download_still_deletes_the_cookie_file() {
            let yt_dlp = FakeTool::new("job-ytdlp-fail", "echo 'ERROR: 404' >&2\nexit 1");
            let mut tools = unused_tools();
            tools.yt_dlp = yt_dlp.path();
            let mut cookie_paths = Vec::new();
            let err = run(
                &request(Path::new("/w"), Path::new("/unused")),
                &tools,
                &Cancel::default(),
                session(|_: &str| remembered_login(&mut cookie_paths)),
                &mut Sent::default().events(),
            )
            .unwrap_err();
            // The fake yt-dlp is a program named `tool`.
            assert_eq!(err, JobFailure::other("tool stopped: ERROR: 404"));
            assert_eq!(cookie_paths.len(), 1, "no retry for other failures");
            assert!(!cookie_paths[0].exists());
        }

        /// The sign that the site sent yt-dlp to the university login.
        const EXPIRED: &str =
            "echo 'ERROR: Unsupported URL: https://wayf.switch.ch/x?y=1' >&2\nexit 1";

        #[test]
        fn an_expired_session_is_read_again_and_the_download_retried_once() {
            let work = TempFolder::new("job-retry");
            let marker = work.join("tried");
            let yt_dlp = FakeTool::new(
                "job-ytdlp-retry",
                &format!(
                    "if [ ! -e {m} ]; then touch {m}; {EXPIRED}; fi\necho 'lectern-done {{\"filepath\": \"{w}/media.mp4\"}}'",
                    m = marker.display(),
                    w = work.display()
                ),
            );
            let ffmpeg = FakeTool::new("job-retry-ffmpeg", "exit 1");
            let mut tools = unused_tools();
            tools.yt_dlp = yt_dlp.path();
            tools.ffmpeg = ffmpeg.path();
            let mut cookie_paths = Vec::new();
            let sent = Sent::default();

            let err = run(
                &request(&work, Path::new("/unused")),
                &tools,
                &Cancel::default(),
                session(|_: &str| remembered_login(&mut cookie_paths)),
                &mut sent.events(),
            )
            .unwrap_err();

            assert!(
                matches!(err, JobFailure::Other { .. }),
                "the job went on to the audio step: {err:?}"
            );
            assert_eq!(cookie_paths.len(), 2, "the session was read again");
            assert!(cookie_paths.iter().all(|p| !p.exists()));
            assert_eq!(
                sent.kinds(),
                [
                    "stepStarted",
                    "stepDone",
                    "stepStarted",
                    "stepDone",
                    "stepStarted"
                ],
                "one download step, retried inside it"
            );
        }

        #[test]
        fn a_session_still_expired_after_the_retry_names_the_browser() {
            let yt_dlp = FakeTool::new("job-ytdlp-expired", EXPIRED);
            let mut tools = unused_tools();
            tools.yt_dlp = yt_dlp.path();
            let mut cookie_paths = Vec::new();
            let err = run(
                &request(Path::new("/w"), Path::new("/unused")),
                &tools,
                &Cancel::default(),
                session(|_: &str| remembered_login(&mut cookie_paths)),
                &mut Sent::default().events(),
            )
            .unwrap_err();
            assert_eq!(
                err,
                JobFailure::SessionExpired {
                    browser: "Arc".into()
                }
            );
            assert_eq!(cookie_paths.len(), 2);
            assert!(cookie_paths.iter().all(|p| !p.exists()));
        }

        #[test]
        fn cancel_during_the_wait_stops_the_job_without_reading_the_session_again() {
            let work = TempFolder::new("job-wait");
            let marker = work.join("ran");
            let yt_dlp = FakeTool::new(
                "job-ytdlp-wait",
                &format!("touch {}\n{EXPIRED}", marker.display()),
            );
            let mut tools = unused_tools();
            tools.yt_dlp = yt_dlp.path();
            let cancel = Cancel::default();
            let stopper = cancel.clone();
            // Cancels once yt-dlp has run and ended, while the job waits for the browser.
            let canceller = std::thread::spawn(move || {
                while !marker.exists() {
                    std::thread::sleep(Duration::from_millis(10));
                }
                std::thread::sleep(Duration::from_millis(500));
                stopper.cancel();
            });
            let mut logins = 0;
            let started = std::time::Instant::now();
            let err = run(
                &request(&work, Path::new("/unused")),
                &tools,
                &cancel,
                Session {
                    login: |_: &str| {
                        logins += 1;
                        remembered_login(&mut Vec::new())
                    },
                    settle: Duration::from_secs(30),
                },
                &mut Sent::default().events(),
            )
            .unwrap_err();
            canceller.join().unwrap();
            assert_eq!(err, JobFailure::Cancelled);
            assert_eq!(logins, 1);
            assert!(started.elapsed() < Duration::from_secs(10));
        }
    }
}
