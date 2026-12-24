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
mod tests;
