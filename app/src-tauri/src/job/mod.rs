//! One job, run step by step on the Rust side: login, download, audio, silence,
//! transcription, save. Each step is a short function here that calls its module in
//! `steps/` and reports to the window through [`Events`].
//!
//! The caller gives the browser session and the tools, so a whole job runs in tests with
//! stand-in tools.

mod events;
mod failure;
mod transcript;
mod view;

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use lectern_cookie_reader::CookieFile;

use crate::system::time_left::TimeLeft;
pub use events::{Events, Sink};
pub use failure::{JobFailure, is_disk_full};
pub use transcript::{Saved, Transcript, duration};
pub use view::{JobView, StepId};

use crate::places;
use crate::steps::audio::{self, Silence};
use crate::steps::download::{self, DownloadError, Downloaded};
use crate::steps::save::{self, About, SavedFiles};
use crate::steps::session::{LoginSource, Reading, SessionError, SiteLogin};
use crate::steps::transcribe::{self, Audio, Segment, Whisper};
use crate::system::process::{Cancel, Program};

/// How often the session is read again while waiting for a new login, after the site said
/// the one read had expired.
pub const SESSION_POLL: Duration = Duration::from_secs(3);
/// How long to wait for the browser to save a new login. Chromium browsers write cookies to
/// disk in batches, about every 30 seconds, so a job started right after logging in may
/// first read the old login.
pub const SESSION_PATIENCE: Duration = Duration::from_secs(35);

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
    /// Where it is saved if `output_dir` does not take it, so hours of work are not lost.
    pub spare_dir: &'a Path,
    /// `spare_dir` as the window shows it.
    pub spare_shown: &'a str,
    /// `YYYY-MM-DD`, the first part of the file names.
    pub date: &'a str,
    /// Whether to keep the downloaded recording next to the transcript.
    pub keep_media: bool,
    /// Called once the transcript files are saved, before anything else that may fail, so
    /// the lecture is counted as soon as the user has its transcript.
    pub on_saved: &'a dyn Fn(),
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
    /// Reads the cookie file for a link from the browser profile logged in to its site,
    /// naming each login to the [`Reading`] before it reads it.
    pub login: L,
    /// How often to read it again when the site says it has expired ([`SESSION_POLL`] in
    /// the app).
    pub poll: Duration,
    /// How long to wait at most for a new login ([`SESSION_PATIENCE`] in the app).
    pub patience: Duration,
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

impl Context<'_> {
    /// `program` run in the job's work folder.
    fn in_work_dir<'p>(&'p self, program: &'p Path) -> Program<'p> {
        Program {
            path: program,
            work_dir: self.request.work_dir,
        }
    }
}

/// The audio ready for transcription: the WAV file and the long silences in it.
struct PreparedAudio {
    /// The 16 kHz mono WAV file in the work folder.
    wav: PathBuf,
    /// The long silences in it, in seconds from the start.
    silences: Vec<Silence>,
}

/// Runs every step of a job. The language and the processor are checked first, so neither
/// ever costs a download. Each cookie file the session gives is deleted as soon as its download has
/// ended, whatever the result.
pub fn run<L, F>(
    request: &Request,
    tools: &Tools,
    cancel: &Cancel,
    mut session: Session<L>,
    events: &mut Events<F>,
) -> Result<Transcript, JobFailure>
where
    L: FnMut(&str, Reading) -> Result<SiteLogin, SessionError>,
    F: Sink,
{
    let job = Context {
        request,
        tools,
        cancel,
    };
    transcribe::check_language(request.language)?;
    transcribe::check_processor()?;
    let login = log_in(&job, &mut session, events)?;
    let downloaded = download(&job, &mut session, login, events)?;
    let wav = prepare_audio(&job, &downloaded.file, events)?;
    let silences = find_silences(&job, &wav, events)?;
    let audio = PreparedAudio { wav, silences };
    let segments = transcribe(&job, &audio, events)?;
    let recording = &downloaded.file;
    let made = Made {
        title: downloaded.title.as_deref().unwrap_or(save::FALLBACK_TITLE),
        recording,
        segments: &segments,
        silences: &audio.silences,
    };
    let (kept, moved) = save_files(request, &made, events)?;
    (request.on_saved)();
    let (about, warnings) = keep_recording(request, recording, &kept.stem, &kept.files, kept.about);
    events.done(StepId::Save);
    let saved = Saved {
        about,
        folder: kept.folder.into(),
        files: kept.files,
        segments,
        silences: audio.silences,
    };
    Ok(Transcript::from_saved(saved).warned(moved).warned(warnings))
}

/// What the transcript of `made` says about itself, for its `.json` file and History. A kept
/// recording is named after `stem`, like the transcript files.
fn describe(request: &Request, made: &Made, stem: &str) -> About {
    let media = request
        .keep_media
        .then(|| save::kept_name(made.recording, stem));
    About {
        version: save::ABOUT_VERSION,
        made: made_now(),
        title: made.title.into(),
        language: request.language.into(),
        date: request.date.into(),
        duration: duration(made.segments, made.silences),
        media,
    }
}

/// Now, in milliseconds since 1970: when a transcript is made, and so its id in History. One
/// job runs at a time, so two transcripts never share it.
fn made_now() -> u64 {
    u64::try_from(places::since_1970().as_millis()).unwrap_or(u64::MAX)
}

/// What the steps before made of the lecture, for the save step.
struct Made<'a> {
    /// The lecture's title.
    title: &'a str,
    /// The downloaded recording.
    recording: &'a Path,
    /// The speech, one segment per stretch.
    segments: &'a [Segment],
    /// The long silences.
    silences: &'a [Silence],
}

/// A transcript in its folder.
struct Kept<'a> {
    /// The name its files share.
    stem: String,
    /// What it says about itself.
    about: About,
    /// Its four files.
    files: SavedFiles,
    /// Their folder, as the window shows it.
    folder: &'a str,
}

/// How a job ended, as the window is told: if the user pressed Cancel, the job counts as
/// cancelled whatever error the stopped tool gave. The final state goes to `events`.
pub fn settle<T, F: Sink>(
    result: Result<T, JobFailure>,
    cancel: &Cancel,
    events: &mut Events<F>,
) -> Result<T, JobFailure> {
    let result = result.map_err(|failure| {
        if cancel.is_cancelled() {
            JobFailure::cancelled()
        } else {
            failure
        }
    });
    events.end(&result);
    result
}

/// The login step: gets the cookie file for the lecture's site from the session; the login
/// it reads, and so the one it used, is the step's line.
fn log_in<L, F>(
    job: &Context,
    session: &mut Session<L>,
    events: &mut Events<F>,
) -> Result<SiteLogin, JobFailure>
where
    L: FnMut(&str, Reading) -> Result<SiteLogin, SessionError>,
    F: Sink,
{
    events.started(StepId::Login);
    let reading = &mut |source: &LoginSource, host: &str| events.reading_login(source, host);
    let login = (session.login)(job.request.link, reading)?;
    events.done(StepId::Login);
    Ok(login)
}

/// The download step. If the site says a browser's session has expired, the browser may
/// not have saved a login made just now: waits for a new one and downloads once more with
/// it. A login made inside Lectern is not polled: its expiry is reported at once.
fn download<L, F>(
    job: &Context,
    session: &mut Session<L>,
    login: SiteLogin,
    events: &mut Events<F>,
) -> Result<Downloaded, JobFailure>
where
    L: FnMut(&str, Reading) -> Result<SiteLogin, SessionError>,
    F: Sink,
{
    events.started(StepId::Download);
    let source = login.source.clone();
    let refused = login.fingerprint();
    let downloaded = match (fetch(job, login.cookies, events), &source) {
        (Err(DownloadError::SessionExpired), LoginSource::Browser(browser)) => {
            events.waiting_for_login(browser, session.patience);
            let again = new_login(job, session, refused)?
                .ok_or_else(|| JobFailure::of_download(DownloadError::SessionExpired, &source))?;
            fetch(job, again.cookies, events)
                .map_err(|e| JobFailure::of_download(e, &again.source))?
        }
        (result, _) => result.map_err(|e| JobFailure::of_download(e, &source))?,
    };
    events.titled(downloaded.title.as_deref());
    events.done(StepId::Download);
    Ok(downloaded)
}

/// Reads the session again every `session.poll` until it differs from the one the site
/// refused (`refused` is its fingerprint), for at most `session.patience`. `None` if the
/// browser saved no new login in that time. A login whose file cannot be compared counts
/// as new, so it is tried rather than ignored.
fn new_login<L>(
    job: &Context,
    session: &mut Session<L>,
    refused: Option<u64>,
) -> Result<Option<SiteLogin>, JobFailure>
where
    L: FnMut(&str, Reading) -> Result<SiteLogin, SessionError>,
{
    let deadline = Instant::now() + session.patience;
    loop {
        if !job.cancel.wait(session.poll) {
            return Err(JobFailure::cancelled());
        }
        // The download step's line stays the wait; the login step's is the first login's.
        let again = (session.login)(job.request.link, &mut |_, _| {})?;
        let unchanged = refused.is_some() && again.fingerprint() == refused;
        if !unchanged {
            return Ok(Some(again));
        }
        if Instant::now() >= deadline {
            return Ok(None);
        }
    }
}

/// One run of yt-dlp. Takes the cookie file by value, so it is deleted here as soon as
/// yt-dlp has ended.
fn fetch<F: Sink>(
    job: &Context,
    cookies: CookieFile,
    events: &mut Events<F>,
) -> Result<Downloaded, DownloadError> {
    let request = job.request;
    let args = download::arguments(request.link, cookies.path(), request.work_dir);
    let target = download::Target {
        link: request.link,
        work_dir: request.work_dir,
    };
    let result = download::run(&job.tools.yt_dlp, &args, job.cancel, &target, |p| {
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
    let ffmpeg = job.in_work_dir(&job.tools.ffmpeg);
    let wav = audio::make_wav(ffmpeg, media, job.cancel, |p| {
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
    let ffmpeg = job.in_work_dir(&job.tools.ffmpeg);
    let silences = audio::find_silences(ffmpeg, wav, job.cancel)?;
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
    events.finding_speech();
    let mut progress = events.clone();
    let mut time_left = TimeLeft::default();
    let heard = Audio {
        wav: &audio.wav,
        silences: &audio.silences,
        work_dir: job.request.work_dir,
    };
    let segments =
        job.tools
            .whisper
            .transcribe(heard, job.request.language, job.cancel, move |share| {
                progress.transcribing(share, time_left.minutes_at(share))
            })?;
    events.done(StepId::Transcribe);
    Ok(segments)
}

/// The save step's start: writes the transcript of `made` into the output folder. If that folder
/// does not take it, for example as its disk was taken out meanwhile, it goes to the spare one,
/// and the warning for the window comes with it. Fails only if neither takes it.
fn save_files<'a, F: Sink>(
    request: &Request<'a>,
    made: &Made,
    events: &mut Events<F>,
) -> Result<(Kept<'a>, Option<String>), JobFailure> {
    events.started(StepId::Save);
    let failed = match write_files(request, made, request.output_dir, request.output_shown) {
        Ok(kept) => return Ok((kept, None)),
        Err(error) => JobFailure::of_saving(&error, request.output_shown),
    };
    match write_files(request, made, request.spare_dir, request.spare_shown) {
        Ok(kept) => Ok((kept, Some(not_in(request.output_shown)))),
        Err(error) => {
            eprintln!("Nor in {}: {error}", request.spare_shown);
            Err(failed)
        }
    }
}

/// The warning that a transcript is not in `folder`, where the user expects it; the window writes
/// a folder without the `~/`.
fn not_in(folder: &str) -> String {
    let folder = folder.strip_prefix("~/").unwrap_or(folder);
    format!(
        "The transcript could not be saved in {folder}, so Lectern keeps it in a folder of its own. It is in your lectures, where you can save a copy"
    )
}

/// Writes the four files of `made` into `dir`, which the window shows as `folder`, under a name no
/// transcript there has.
fn write_files<'a>(
    request: &Request,
    made: &Made,
    dir: &Path,
    folder: &'a str,
) -> std::io::Result<Kept<'a>> {
    let keeping = request.keep_media.then_some(made.recording);
    let stem = save::file_stem(dir, request.date, made.title, keeping);
    let about = describe(request, made, &stem);
    let files = save::write(dir, &stem, &about, made.segments, made.silences)?;
    Ok(Kept {
        stem,
        about,
        files,
        folder,
    })
}

/// The end of the save step: if the user keeps recordings, moves the downloaded `media`
/// next to the transcript `files`, under their name `stem`. The transcript is saved by then, so a
/// recording that cannot be kept is a warning, in words for the window, not a failure; the
/// `.json` then stops naming it. Returns what the transcript says about itself now, from
/// `about`, and the warnings.
fn keep_recording(
    request: &Request,
    media: &Path,
    stem: &str,
    files: &SavedFiles,
    about: About,
) -> (About, Vec<String>) {
    let kept = if request.keep_media {
        save::keep_media(media, files.folder(), stem).map(drop)
    } else {
        Ok(())
    };
    let Err(e) = kept else {
        return (about, Vec::new());
    };
    let about = About {
        media: None,
        ..about
    };
    let renamed = save::add_about(files, &about).err().map(|e| {
        format!(
            "Your lectures may still show the recording as kept, as its file could not be changed: {e}"
        )
    });
    let kept = format!("The recording could not be kept: {e}");
    (about, std::iter::once(kept).chain(renamed).collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::steps::transcribe::{TranscribeError, tests::on_an_old_processor};
    use crate::system::models::Models;
    use parking_lot::Mutex;
    use std::sync::Arc;

    /// Collects the states a job sends.
    #[derive(Clone, Default)]
    struct Sent(Arc<Mutex<Vec<JobView>>>);

    impl Sent {
        fn events(&self) -> Events<impl Sink> {
            let sent = self.0.clone();
            Events::new(move |v| sent.lock().push(v))
        }

        /// Each state sent, as what it changed: a step's new state (`download:running`)
        /// or its new measure (`download:progress`).
        fn trail(&self) -> Vec<String> {
            let name = |value: serde_json::Value| value.as_str().unwrap_or_default().to_owned();
            let mut before = JobView::default();
            let mut trail = Vec::new();
            for view in self.0.lock().iter() {
                for (old, new) in before.steps.iter().zip(&view.steps) {
                    let id = name(serde_json::to_value(new.id).unwrap());
                    if old.state != new.state {
                        trail.push(format!(
                            "{id}:{}",
                            name(serde_json::to_value(new.state).unwrap())
                        ));
                    } else if old.measure != new.measure {
                        let measure = serde_json::to_value(&new.measure).unwrap();
                        trail.push(format!("{id}:{}", name(measure["kind"].clone())));
                    }
                }
                before = view.clone();
            }
            trail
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

    #[test]
    fn a_recording_that_cannot_be_kept_is_a_warning() {
        let out = crate::testing::TempFolder::new("job-keep-fails");
        let files = save::write(&out, "s", &save::about_of(1, "Hi"), &[], &[]).unwrap();
        let about = About {
            media: Some("s.mp4".into()),
            ..save::about_of(1, "Hi")
        };
        let gone = out.join("gone.mp4");
        let mut asked = request(&out, &out);
        let (kept, warnings) = keep_recording(&asked, &gone, "s", &files, about.clone());
        assert_eq!((kept.media.as_deref(), warnings.len()), (Some("s.mp4"), 0));
        asked.keep_media = true;
        let (kept, warnings) = keep_recording(&asked, &gone, "s", &files, about);
        assert_eq!(kept.media, None);
        assert_eq!(warnings.len(), 1);
        assert!(warnings[0].starts_with("The recording could not be kept: "));
        std::fs::remove_file(&files.json).unwrap();
        let (_, warnings) = keep_recording(&asked, &gone, "s", &files, kept);
        assert!(warnings[1].starts_with("Your lectures may still show the recording as kept"));
    }

    /// A request for a job in `work_dir`, saved in `output_dir` only.
    fn request<'a>(work_dir: &'a Path, output_dir: &'a Path) -> Request<'a> {
        Request {
            link: "https://a.ch/1",
            language: "en",
            work_dir,
            output_dir,
            date: "2026-10-14",
            output_shown: "~/out",
            spare_dir: output_dir,
            spare_shown: "~/out",
            keep_media: false,
            on_saved: &|| {},
        }
    }

    #[test]
    fn a_folder_lost_during_the_job_has_the_transcript_saved_in_the_spare_one() {
        let dir = crate::testing::TempFolder::new("job-spare");
        let [out, spare] = [dir.join("out"), dir.join("spare")];
        std::fs::create_dir(&out).unwrap();
        let _refused = crate::testing::Refused::new(&out);
        let made = Made {
            title: "Macro",
            recording: Path::new("/unused/media.mp4"),
            segments: &[],
            silences: &[],
        };
        let sent = Sent::default();
        let save = |asked: &Request| {
            save_files(asked, &made, &mut sent.events())
                .map(|(kept, warning)| (kept.files, kept.folder.to_owned(), warning))
        };
        let neither = save(&request(&dir, &out)).unwrap_err();
        let folder = "~/out".to_owned();
        assert_eq!(neither, JobFailure::FolderUnusable { folder });
        let asked = Request {
            spare_dir: &spare,
            spare_shown: "~/spare",
            ..request(&dir, &out)
        };
        let (files, folder, warning) = save(&asked).unwrap();
        assert_eq!(files.folder(), spare);
        assert!(files.all().iter().all(|f| f.is_file()));
        assert_eq!(folder, "~/spare");
        let said = warning.unwrap();
        assert!(said.starts_with("The transcript could not be saved in out, so Lectern keeps it"));
    }

    /// A login from Arc whose cookie file's path is added to `paths`, to check that it was
    /// deleted.
    #[cfg(unix)]
    fn remembered_login(paths: &mut Vec<PathBuf>) -> Result<SiteLogin, SessionError> {
        let cookies = CookieFile::create(&[]).unwrap();
        paths.push(cookies.path().to_owned());
        Ok(SiteLogin {
            cookies,
            source: LoginSource::Browser("Arc".into()),
        })
    }

    /// A session that reads the login again at once, and only once.
    fn session<L>(login: L) -> Session<L> {
        Session {
            login,
            poll: Duration::ZERO,
            patience: Duration::ZERO,
        }
    }

    /// A login whose cookie is `old` for the first `old_reads` reads, then `new`. Each
    /// cookie file's path is added to `paths`, to check that it was deleted.
    #[cfg(unix)]
    fn login_saved_late(
        paths: &mut Vec<PathBuf>,
        old_reads: usize,
    ) -> Result<SiteLogin, SessionError> {
        let value = if paths.len() < old_reads {
            "old"
        } else {
            "new"
        };
        let login = crate::testing::login_with(value);
        paths.push(login.cookies.path().to_owned());
        Ok(login)
    }

    #[test]
    fn after_cancel_any_failure_counts_as_cancelled_and_ends_the_state() {
        let sent = Sent::default();
        let mut events = sent.events();
        events.started(StepId::Login);
        let cancel = Cancel::default();
        cancel.cancel();
        let result = settle::<(), _>(Err(JobFailure::DiskFull), &cancel, &mut events);
        assert_eq!(result.unwrap_err(), JobFailure::cancelled());
        assert_eq!(sent.trail(), ["login:running", "login:cancelled"]);
        let kept = settle::<(), _>(Err(JobFailure::DiskFull), &Cancel::default(), &mut events);
        assert_eq!(kept.unwrap_err(), JobFailure::DiskFull);
        assert_eq!(settle(Ok(7), &cancel, &mut events), Ok(7));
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
            session(|_: &str, reading: Reading| {
                reading(&LoginSource::Browser("Arc".into()), "a.ch");
                Err(not_logged_in())
            }),
            &mut sent.events(),
        )
        .unwrap_err();
        assert_eq!(err, JobFailure::from(not_logged_in()));
        assert_eq!(
            sent.trail(),
            ["login:running", "login:login"],
            "the login read is named while the step runs"
        );
    }

    /// Runs `asked`, which must be refused before the login is read or a step starts, and
    /// returns why.
    fn refused_at_once(asked: &Request) -> JobFailure {
        let sent = Sent::default();
        let err = run(
            asked,
            &unused_tools(),
            &Cancel::default(),
            session(|_: &str, _: Reading| -> Result<SiteLogin, SessionError> {
                panic!("the login is not read")
            }),
            &mut sent.events(),
        )
        .unwrap_err();
        assert!(sent.trail().is_empty());
        err
    }

    #[test]
    fn a_language_not_offered_stops_the_job_before_the_login() {
        let asked = Request {
            language: "xx; rm -rf",
            on_saved: &|| panic!("a job that saved nothing is not counted"),
            ..request(Path::new("/unused"), Path::new("/unused"))
        };
        assert_eq!(
            refused_at_once(&asked),
            JobFailure::from(TranscribeError::UnknownLanguage("xx; rm -rf".into()))
        );
    }

    #[test]
    fn an_old_processor_stops_the_job_before_the_login() {
        let asked = request(Path::new("/unused"), Path::new("/unused"));
        assert_eq!(
            on_an_old_processor(|| refused_at_once(&asked)),
            JobFailure::ProcessorTooOld
        );
    }

    #[cfg(unix)]
    mod with_fake_tools {
        use super::super::view::JobState;
        use super::*;
        use crate::licence::{self, Cover, renewal::Renewals};
        use crate::testing::{FakeTool, TempFolder};

        /// Fake yt-dlp, ffmpeg and whisper.cpp that work in `work`, named after `test` so
        /// tests running side by side keep their own, kept alive by the returned list, and
        /// the tools that run them. yt-dlp leaves `media.mp4` there.
        fn fake_tools(test: &str, work: &Path) -> (Vec<FakeTool>, Tools) {
            fake_tools_leaving(test, work, "media.mp4")
        }

        /// [`fake_tools`] whose yt-dlp leaves the recording `media` in `work`.
        fn fake_tools_leaving(test: &str, work: &Path, media: &str) -> (Vec<FakeTool>, Tools) {
            let yt_dlp = FakeTool::new(
                &format!("{test}-ytdlp"),
                &format!(
                    "touch {w}/{media}\necho 'lectern-progress 100 100 NA'\necho 'lectern-done {{\"title\": \"Macro (1)\", \"filepath\": \"{w}/{media}\"}}'",
                    w = work.display()
                ),
            );
            let ffmpeg = FakeTool::new(
                &format!("{test}-ffmpeg"),
                "echo '  Duration: 00:01:00.00, x' >&2\necho out_time_us=60000000\necho '[s @ 0x1] silence_start: 10' >&2\necho '[s @ 0x1] silence_end: 50 | d' >&2",
            );
            let whisper = FakeTool::new(
                &format!("{test}-whisper"),
                &format!(
                    "echo 'whisper_print_progress_callback: progress = 100%' >&2\necho '{{\"transcription\":[{{\"offsets\":{{\"from\":30000,\"to\":55000}},\"text\":\" Hello.\"}}]}}' > {}/transcript.json",
                    work.display()
                ),
            );
            let mut tools = unused_tools();
            tools.yt_dlp = yt_dlp.path();
            tools.ffmpeg = ffmpeg.path();
            tools.whisper.program = whisper.path();
            (vec![yt_dlp, ffmpeg, whisper], tools)
        }

        #[test]
        fn a_kept_recording_moves_next_to_the_transcript() {
            let work = TempFolder::new("job-keep");
            let (_fakes, tools) = fake_tools("job-keep", &work);
            let out = work.join("out");
            let mut asked = request(&work, &out);
            asked.keep_media = true;
            let transcript = run(
                &asked,
                &tools,
                &Cancel::default(),
                session(|_: &str, _: Reading| remembered_login(&mut Vec::new())),
                &mut Sent::default().events(),
            )
            .unwrap();
            assert_eq!(
                transcript.media.as_deref(),
                Some("2026-10-14 Macro (1).mp4")
            );
            assert!(out.join("2026-10-14 Macro (1).mp4").is_file());
            assert!(!work.join("media.mp4").exists());
        }

        /// Runs a job with `tools` as `asked` and, as its count, notes each time whether the
        /// transcript's `.txt` existed then.
        fn run_counting(
            asked: Request,
            tools: &Tools,
        ) -> (Result<Transcript, JobFailure>, Vec<bool>) {
            let txt = asked.output_dir.join("2026-10-14 Macro (1).txt");
            let calls = std::cell::RefCell::new(Vec::new());
            let count = || calls.borrow_mut().push(txt.is_file());
            let result = run(
                &Request {
                    on_saved: &count,
                    ..asked
                },
                tools,
                &Cancel::default(),
                session(|_: &str, _: Reading| remembered_login(&mut Vec::new())),
                &mut Sent::default().events(),
            );
            (result, calls.into_inner())
        }

        #[test]
        fn the_lecture_is_counted_once_after_the_transcript_is_saved() {
            let work = TempFolder::new("job-counted");
            let (_fakes, tools) = fake_tools("job-counted", &work);
            let out = work.join("out");
            let (result, calls) = run_counting(request(&work, &out), &tools);
            assert!(result.is_ok());
            assert_eq!(calls, [true]);
        }

        #[test]
        fn a_transcript_that_cannot_be_saved_is_not_counted() {
            let work = TempFolder::new("job-not-saved");
            let (_fakes, tools) = fake_tools("job-not-saved", &work);
            let out = work.join("out");
            std::fs::write(&out, b"a file, not a folder").unwrap();
            let (result, calls) = run_counting(request(&work, &out), &tools);
            assert!(result.is_err());
            assert!(calls.is_empty());
        }

        #[test]
        fn a_lecture_whose_folder_went_away_is_kept_whole_in_the_spare_one_and_counted() {
            let work = TempFolder::new("job-rescued");
            let (_fakes, tools) = fake_tools("job-rescued", &work);
            let [out, spare] = [work.join("out"), work.join("spare")];
            std::fs::write(&out, b"a file, not a folder").unwrap();
            let counted = std::cell::Cell::new(0);
            let asked = Request {
                keep_media: true,
                spare_dir: &spare,
                spare_shown: "~/spare",
                on_saved: &|| counted.set(counted.get() + 1),
                ..request(&work, &out)
            };
            let transcript = run(
                &asked,
                &tools,
                &Cancel::default(),
                session(|_: &str, _: Reading| remembered_login(&mut Vec::new())),
                &mut Sent::default().events(),
            )
            .unwrap();
            assert_eq!(counted.get(), 1);
            assert_eq!(transcript.folder, "~/spare");
            assert_eq!(transcript.files.folder(), spare);
            assert!(spare.join("2026-10-14 Macro (1).mp4").is_file());
            assert_eq!(transcript.warnings.len(), 1);
            let listed = crate::history::rows(&[spare]);
            assert_eq!(listed.len(), 1, "it is in the user's lectures");
        }

        #[test]
        fn a_recording_named_like_the_transcripts_own_file_is_refused_and_not_counted() {
            let work = TempFolder::new("job-clash");
            let (_fakes, tools) = fake_tools_leaving("job-clash", &work, "media.json");
            let out = work.join("out");
            let asked = Request {
                keep_media: true,
                ..request(&work, &out)
            };
            let (result, calls) = run_counting(asked, &tools);
            assert_eq!(result.unwrap_err(), JobFailure::UnsupportedStream);
            assert!(calls.is_empty());
            assert!(!out.join("2026-10-14 Macro (1).json").exists());
        }

        #[test]
        fn a_recording_kept_earlier_under_the_same_name_still_lets_the_lecture_count() {
            let work = TempFolder::new("job-kept-before");
            let (_fakes, tools) = fake_tools("job-kept-before", &work);
            let out = work.join("out");
            std::fs::create_dir_all(&out).unwrap();
            let earlier = out.join("2026-10-14 Macro (1).mp4");
            std::fs::write(&earlier, b"earlier").unwrap();
            let app = crate::settings::tests::app();
            let count = || licence::count_lecture(app.handle(), Cover::Free).unwrap();
            let mut asked = request(&work, &out);
            asked.keep_media = true;
            asked.on_saved = &count;
            let transcript = run(
                &asked,
                &tools,
                &Cancel::default(),
                session(|_: &str, _: Reading| remembered_login(&mut Vec::new())),
                &mut Sent::default().events(),
            )
            .unwrap();
            assert_eq!(transcript.file_name, "2026-10-14 Macro (1) (2).txt");
            assert_eq!(
                transcript.media.as_deref(),
                Some("2026-10-14 Macro (1) (2).mp4")
            );
            assert_eq!(std::fs::read(&earlier).unwrap(), b"earlier");
            assert!(transcript.warnings.is_empty());
            let shown = licence::view(
                app.handle(),
                &Renewals::default(),
                licence::now(app.handle()),
            );
            assert_eq!(serde_json::to_value(shown).unwrap()["freeLeft"], 2);
        }

        #[test]
        fn the_steps_run_in_order_and_the_cookie_file_is_gone_afterwards() {
            let work = TempFolder::new("job");
            let (_fakes, tools) = fake_tools("job", &work);
            let out = work.join("out");
            let mut cookie_paths = Vec::new();
            let sent = Sent::default();

            let transcript = run(
                &request(&work, &out),
                &tools,
                &Cancel::default(),
                session(|_: &str, _: Reading| remembered_login(&mut cookie_paths)),
                &mut sent.events(),
            )
            .unwrap();

            assert_eq!(transcript.language, "en");
            assert_eq!(transcript.title, "Macro (1)");
            assert_eq!(transcript.files.txt, out.join("2026-10-14 Macro (1).txt"));
            assert_eq!(transcript.file_name, "2026-10-14 Macro (1).txt");
            let json = serde_json::to_value(&transcript).unwrap();
            assert!(json.get("files").is_none(), "paths stay in Rust");
            assert_eq!(
                transcript.media, None,
                "the recording is not kept by default"
            );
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
                sent.trail(),
                [
                    "login:running",
                    "login:done",
                    "download:running",
                    "download:progress",
                    "download:done",
                    "audio:running",
                    "audio:progress",
                    "audio:done",
                    "silence:running",
                    "silence:break",
                    "silence:done",
                    "transcribe:running",
                    "transcribe:findingSpeech",
                    "transcribe:progress",
                    "transcribe:done",
                    "save:running",
                    "save:done",
                ]
            );
            let last = sent.0.lock().last().cloned().unwrap();
            assert_eq!(last.state, JobState::Done);
            let titled: Vec<bool> = sent.0.lock().iter().map(|v| v.title.is_some()).collect();
            let known_from = titled.iter().position(|&t| t).unwrap();
            assert_eq!(
                sent.0.lock()[known_from].steps[1].state,
                view::StepState::Running
            );
            assert_eq!(last.title.as_deref(), Some("Macro (1)"));
        }

        #[test]
        fn a_failed_download_still_deletes_the_cookie_file() {
            let yt_dlp = FakeTool::new("job-ytdlp-fail", "echo 'ERROR: 404' >&2\nexit 1");
            let mut tools = unused_tools();
            tools.yt_dlp = yt_dlp.path();
            let mut cookie_paths = Vec::new();
            let work = TempFolder::new("job-ytdlp-fail");
            let err = run(
                &request(&work, Path::new("/unused")),
                &tools,
                &Cancel::default(),
                session(|_: &str, _: Reading| remembered_login(&mut cookie_paths)),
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
        fn after_an_expired_session_the_download_is_retried_once_the_login_changed() {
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
                Session {
                    login: |_: &str, _: Reading| login_saved_late(&mut cookie_paths, 2),
                    poll: Duration::ZERO,
                    patience: Duration::from_secs(5),
                },
                &mut sent.events(),
            )
            .unwrap_err();

            assert!(
                matches!(err, JobFailure::Other { .. }),
                "the job went on to the audio step: {err:?}"
            );
            assert_eq!(cookie_paths.len(), 3, "read until the login changed");
            assert!(cookie_paths.iter().all(|p| !p.exists()));
            assert_eq!(
                sent.trail(),
                [
                    "login:running",
                    "login:done",
                    "download:running",
                    "download:waitingForLogin",
                    "download:done",
                    "audio:running"
                ],
                "one download step, retried inside it"
            );
        }

        /// A fake yt-dlp that adds a line to `runs` each time it runs, then says the
        /// session expired.
        fn expired_yt_dlp(name: &str, runs: &Path) -> FakeTool {
            FakeTool::new(name, &format!("echo x >> {}\n{EXPIRED}", runs.display()))
        }

        /// How many times the fake yt-dlp of [`expired_yt_dlp`] ran.
        fn runs(file: &Path) -> usize {
            std::fs::read_to_string(file).map_or(0, |s| s.lines().count())
        }

        #[test]
        fn an_unchanged_login_names_the_browser_without_a_second_download() {
            let work = TempFolder::new("job-unchanged");
            let count = work.join("runs");
            let yt_dlp = expired_yt_dlp("job-ytdlp-expired", &count);
            let mut tools = unused_tools();
            tools.yt_dlp = yt_dlp.path();
            let mut cookie_paths = Vec::new();
            let err = run(
                &request(&work, Path::new("/unused")),
                &tools,
                &Cancel::default(),
                session(|_: &str, _: Reading| remembered_login(&mut cookie_paths)),
                &mut Sent::default().events(),
            )
            .unwrap_err();
            assert_eq!(
                err,
                JobFailure::SessionExpired {
                    browser: "Arc".into()
                }
            );
            assert_eq!(runs(&count), 1, "the same login is not tried twice");
            assert_eq!(cookie_paths.len(), 2);
            assert!(cookie_paths.iter().all(|p| !p.exists()));
        }

        #[test]
        fn an_expired_login_made_inside_is_reported_at_once_without_waiting() {
            let work = TempFolder::new("job-inside-expired");
            let count = work.join("runs");
            let yt_dlp = expired_yt_dlp("job-ytdlp-inside", &count);
            let mut tools = unused_tools();
            tools.yt_dlp = yt_dlp.path();
            let mut reads = 0;
            let started = std::time::Instant::now();
            let err = run(
                &request(&work, Path::new("/unused")),
                &tools,
                &Cancel::default(),
                Session {
                    login: |_: &str, _: Reading| {
                        reads += 1;
                        let mut login = crate::testing::login_with("old");
                        login.source = LoginSource::Inside;
                        Ok(login)
                    },
                    poll: Duration::from_secs(30),
                    patience: Duration::from_secs(60),
                },
                &mut Sent::default().events(),
            )
            .unwrap_err();
            assert_eq!(err, JobFailure::InsideLoginExpired);
            assert_eq!(reads, 1);
            assert_eq!(runs(&count), 1);
            assert!(started.elapsed() < Duration::from_secs(10));
        }

        #[test]
        fn the_login_is_read_again_until_the_patience_runs_out() {
            let work = TempFolder::new("job-patience");
            let count = work.join("runs");
            let yt_dlp = expired_yt_dlp("job-ytdlp-patience", &count);
            let mut tools = unused_tools();
            tools.yt_dlp = yt_dlp.path();
            let mut cookie_paths = Vec::new();
            let started = std::time::Instant::now();
            let err = run(
                &request(&work, Path::new("/unused")),
                &tools,
                &Cancel::default(),
                Session {
                    login: |_: &str, _: Reading| login_saved_late(&mut cookie_paths, usize::MAX),
                    poll: Duration::from_millis(20),
                    patience: Duration::from_millis(500),
                },
                &mut Sent::default().events(),
            )
            .unwrap_err();
            assert!(matches!(err, JobFailure::SessionExpired { .. }));
            assert!(started.elapsed() >= Duration::from_millis(500));
            // The first read, then at least two while waiting: a slow runner manages
            // fewer reads than 500 / 20 suggests, so only the repeat itself is checked.
            assert!(cookie_paths.len() >= 3, "read {} times", cookie_paths.len());
            assert_eq!(runs(&count), 1);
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
                    login: |_: &str, _: Reading| {
                        logins += 1;
                        remembered_login(&mut Vec::new())
                    },
                    poll: Duration::from_secs(30),
                    patience: Duration::from_secs(60),
                },
                &mut Sent::default().events(),
            )
            .unwrap_err();
            canceller.join().unwrap();
            assert_eq!(err, JobFailure::cancelled());
            assert_eq!(logins, 1);
            assert!(started.elapsed() < Duration::from_secs(10));
        }
    }
}
