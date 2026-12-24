//! The download step: runs yt-dlp with the lecture's cookie file and reports progress.
//!
//! Building the arguments, reading yt-dlp's output and recognising failures are plain
//! functions, tested without running anything.

use std::path::{Component, Path, PathBuf};

use serde::{Deserialize, Serialize};

use lectern_cookie_reader::host_of_link;

use crate::steps::audio::MAX_LECTURE_HOURS;
use crate::system::process::{self, Cancel, Program, ToolError};
use crate::system::tool_output::mentions_any;

/// Marks yt-dlp's progress lines, set with `--progress-template`.
const PROGRESS_MARK: &str = "lectern-progress ";
/// Marks the line with the lecture's title and the downloaded file's path, set with
/// `--print` as one JSON object: JSON escapes a line break, so a title cannot add a line of
/// its own that looks like one of these marks.
const DONE_MARK: &str = "lectern-done ";

/// Words that mark a sign-in page on the lecture's own site when they stand alone in its
/// address (`/Login?`, `/cas/login`), in lower case: the usual names of sign-in pages and
/// single sign-on systems (SAML, OAuth, CAS, Shibboleth). General, not any one
/// university's; a sign-in on another site is recognised by the site alone.
const LOGIN_WORDS: &[&str] = &[
    "login",
    "logon",
    "signin",
    "sso",
    "saml",
    "saml2",
    "oauth",
    "oauth2",
    "cas",
    "shiblogin",
    "shibboleth",
    "idp",
    "auth",
    "authorize",
    "authenticate",
];
/// Which recording yt-dlp picks: audio alone if the site offers it, else the full
/// recording, never one sent over rtmp, which yt-dlp could only fetch by running an
/// `rtmpdump` found on the PATH.
const FORMAT: &str = "bestaudio[protocol!*=rtmp]/best[protocol!*=rtmp]";
/// What yt-dlp says when the site refuses a visitor who is not logged in. Lower case.
const UNAUTHORIZED: &[&str] = &["http error 401"];
/// How yt-dlp names a page it cannot read, followed by its address. Lower case.
const UNSUPPORTED_PAGE: &str = "unsupported url:";
/// What yt-dlp says when it has no way to read a site. Lower case.
const UNSUPPORTED_SITE: &[&str] = &["unsupported url"];
/// What yt-dlp says about a recording protected against downloading. Lower case; whole
/// words, so a link that happens to contain "drm" does not count.
const PROTECTED: &[&str] = &["drm protected", "drm-protected"];
/// What yt-dlp says when only ffmpeg could download the recording (for example an HLS
/// stream with features its own downloader lacks), and it has none. Lower case.
const NEEDS_FFMPEG: &[&str] = &["ffmpeg could not be found", "ffmpeg is not installed"];
/// What yt-dlp says when the site has no such page or recording (any more). Lower case.
const NOT_FOUND: &[&str] = &["http error 404", "http error 410"];
/// How yt-dlp ends an error its reader for a site did not expect: it asks to report it and to
/// update yt-dlp. It opened the page and could not read it, unless [`MAYBE_NETWORK`]. Lower case.
const REPORT_REQUEST: &str = "please report this issue on";
/// How yt-dlp starts the cause of an error, which repeats what stands before it. Lower case.
const CAUSE: &str = "(caused by";
/// What such an error also says when the network may be at fault: its cause, as yt-dlp 2026.08.19
/// does not expect a proxy's or a certificate's error either, or that there are no formats, which
/// is also all it says when a stream's own list did not load. Lower case.
const MAYBE_NETWORK: &[&str] = &[CAUSE, "no video formats found"];
/// How yt-dlp 2026.08.19 marks an error of the connection: the class it gives as the cause or,
/// while the recording downloads, the words before the error. Lower case.
const CONNECTION_ERROR: &[&str] = &[
    "(caused by transporterror(",
    "(caused by proxyerror(",
    "[download] got error: ",
    "unable to download video data: ",
];
/// What such an error says when the site was not reached or the connection was lost, first by
/// urllib3 and then by curl, the two libraries yt-dlp connects with. A certificate it does not
/// trust is not among them: a Wi-Fi login page causes that, but so do a wrong clock and the site
/// itself, and yt-dlp does not say which. Lower case.
const NOT_REACHED: &[&str] = &[
    "failed to resolve '",
    "failed to establish a new connection",
    "(connect timeout=",
    "read timed out.",
    "connectionreseterror(",
    "remotedisconnected(",
    "curl: (5) could not resolve proxy",
    "curl: (6) could not resolve host",
    "curl: (7) failed to connect",
    "curl: (28) ",
    "curl: (52) empty reply",
    "curl: (56) recv failure",
];
/// How yt-dlp starts the line it prints when it skips a file over `--max-filesize`, after
/// a carriage return. Only a line that starts so counts: `--no-quiet` also prints text the
/// site chooses.
const TOO_BIG: &str = "[download] File is larger than max-filesize";

/// Bytes an hour of a full video recording takes at most, as lecture sites send them
/// (about 4.4 Mbit/s, above a 1080p lecture).
const VIDEO_BYTES_PER_HOUR: u64 = 2_000_000_000;
/// The largest file yt-dlp downloads: a full video of the longest lecture the app
/// transcribes. yt-dlp checks it against the size the site states, before downloading.
pub const MAX_DOWNLOAD_BYTES: u64 = VIDEO_BYTES_PER_HOUR * MAX_LECTURE_HOURS as u64;
/// The `--ffmpeg-location` yt-dlp is given, in the work folder, where nothing creates it:
/// yt-dlp has no ffmpeg, so it can never hand a stream to one (with the cookies on its
/// command line), nor look for another copy on the PATH.
const NO_FFMPEG: &str = "no-ffmpeg";

/// How far the download is.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    /// Bytes downloaded so far.
    pub downloaded_bytes: u64,
    /// The size if the site says it, else yt-dlp's estimate, else `None`.
    pub total_bytes: Option<u64>,
}

/// Why the download failed.
#[derive(Debug, PartialEq, Eq)]
pub enum DownloadError {
    /// The site sent yt-dlp to the university login: the browser session has expired.
    SessionExpired,
    /// yt-dlp cannot read this site.
    UnsupportedSite,
    /// The recording is protected against downloading (DRM).
    ProtectedStream,
    /// The site sends the recording in a form only ffmpeg could download.
    UnsupportedStream,
    /// The recording is larger than [`MAX_DOWNLOAD_BYTES`].
    TooBig,
    /// The site has no such page, or no recording yt-dlp can read on it: how yt-dlp stopped, links
    /// shortened.
    NotFound(ToolError),
    /// The site could not be reached, or the connection to it was lost.
    Unreachable,
    /// yt-dlp ended without saying where it saved the file.
    NoFile,
    /// yt-dlp named a file outside the work folder; it is not used.
    FileOutside,
    /// yt-dlp did not run to the end, for a reason that is not the site's.
    Tool(ToolError),
}

impl std::fmt::Display for DownloadError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            DownloadError::SessionExpired => write!(f, "the site sent the download to its login"),
            DownloadError::UnsupportedSite => write!(f, "yt-dlp does not support this site"),
            DownloadError::ProtectedStream => write!(f, "the recording is DRM protected"),
            DownloadError::UnsupportedStream => write!(
                f,
                "the site sends the recording in a form only ffmpeg could download"
            ),
            DownloadError::TooBig => write!(
                f,
                "the recording is larger than {} GB",
                MAX_DOWNLOAD_BYTES / 1_000_000_000
            ),
            DownloadError::NoFile => write!(f, "yt-dlp did not say where it saved the file"),
            DownloadError::FileOutside => {
                write!(f, "yt-dlp named a file outside the work folder")
            }
            DownloadError::Unreachable => write!(f, "the lecture site could not be reached"),
            DownloadError::NotFound(e) | DownloadError::Tool(e) => write!(f, "{e}"),
        }
    }
}

impl std::error::Error for DownloadError {}

impl From<ToolError> for DownloadError {
    fn from(error: ToolError) -> Self {
        DownloadError::Tool(error)
    }
}

/// The arguments for one download into `work_dir`. yt-dlp is given no ffmpeg at all
/// ([`NO_FFMPEG`]), so it needs none: one file only (audio alone if the site offers it,
/// else the full recording), its own downloaders, and no repairs afterwards. A stream only
/// ffmpeg could fetch fails with [`DownloadError::UnsupportedStream`].
/// The user's own yt-dlp config files and plugins are never read: they could add options
/// such as `--exec`, which would run a command with the app's permissions. Nor does yt-dlp
/// run a JavaScript runtime (such as `deno`) found on the PATH, or keep a cache in the
/// user's folders. It writes UTF-8, not Windows' code page, so an accent in a message stays
/// readable. A file larger than [`MAX_DOWNLOAD_BYTES`] is skipped; yt-dlp is not
/// quiet, so it says so.
pub fn arguments(link: &str, cookie_file: &Path, work_dir: &Path) -> Vec<String> {
    vec![
        "--ignore-config".into(),
        "--no-plugin-dirs".into(),
        "--no-js-runtimes".into(),
        "--no-cache-dir".into(),
        "--encoding".into(),
        "utf-8".into(),
        "--cookies".into(),
        cookie_file.display().to_string(),
        "--ffmpeg-location".into(),
        work_dir.join(NO_FFMPEG).display().to_string(),
        "--max-filesize".into(),
        MAX_DOWNLOAD_BYTES.to_string(),
        "--format".into(),
        FORMAT.into(),
        "--downloader".into(),
        "native".into(),
        "--fixup".into(),
        "never".into(),
        "--no-playlist".into(),
        "--no-warnings".into(),
        "--no-quiet".into(),
        "--newline".into(),
        "--progress".into(),
        "--no-simulate".into(),
        "--progress-template".into(),
        format!(
            "download:{PROGRESS_MARK}%(progress.downloaded_bytes)s %(progress.total_bytes)s %(progress.total_bytes_estimate)s"
        ),
        "--print".into(),
        format!("after_move:{DONE_MARK}%(.{{title,filepath}})j"),
        "-o".into(),
        work_dir.join("media.%(ext)s").display().to_string(),
        "--".into(),
        link.into(),
    ]
}

/// Reads one progress line. yt-dlp writes `NA` for a value it does not know.
pub fn parse_progress(line: &str) -> Option<Progress> {
    let mut fields = line.strip_prefix(PROGRESS_MARK)?.split_whitespace();
    let number = |field: Option<&str>| field.and_then(|f| f.parse::<f64>().ok());
    let downloaded = number(fields.next())?;
    let total = number(fields.next());
    let estimate = number(fields.next());
    Some(Progress {
        downloaded_bytes: downloaded as u64,
        total_bytes: total.or(estimate).map(|t| t as u64),
    })
}

/// The line yt-dlp prints once the file is in place.
#[derive(Debug, Default, Deserialize, PartialEq, Eq)]
pub struct DoneLine {
    /// The lecture's title, if the site gives one.
    #[serde(default)]
    pub title: Option<String>,
    /// Where yt-dlp saved the file.
    #[serde(default)]
    pub filepath: Option<PathBuf>,
}

/// Reads the line with the lecture's title and the downloaded file's path.
pub fn parse_done(line: &str) -> Option<DoneLine> {
    serde_json::from_str(line.strip_prefix(DONE_MARK)?).ok()
}

/// The lecture's site, or an empty host when the link has none (then no page counts as the
/// lecture's own).
fn lecture_host(link: &str) -> String {
    host_of_link(link).unwrap_or_default()
}

/// Whether `file` is inside `dir`, with no `..` that could lead out of it.
fn is_inside(file: &Path, dir: &Path) -> bool {
    file.starts_with(dir) && !file.components().any(|c| c == Component::ParentDir)
}

/// Whether `file` has the extension of a recording (`app/shared/recordings.json`). The
/// site chooses it, and a kept recording keeps it, so nothing else is used.
fn is_recording(file: &Path) -> bool {
    file.extension()
        .and_then(|e| e.to_str())
        .is_some_and(crate::shared::is_recording_extension)
}

/// What a download leaves: the file, and the lecture's title if the site gives one.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Downloaded {
    /// The downloaded recording, in the work folder.
    pub file: PathBuf,
    /// The lecture's title, if the site gives one.
    pub title: Option<String>,
}

/// Where a download goes: the lecture's link, and the work folder the file must be in.
pub struct Target<'a> {
    /// The lecture's https link.
    pub link: &'a str,
    /// The private work folder.
    pub work_dir: &'a Path,
}

/// The site's reason for a failed download of a lecture on `lecture_host`, read from the
/// end of yt-dlp's error output, or `None` when the reason is not the site's. The login
/// check comes first: an expired session also makes yt-dlp say "Unsupported URL", about
/// the sign-in page it was sent to.
pub fn site_reason(stderr: &str, lecture_host: &str) -> Option<DownloadError> {
    let says = |phrases| mentions_any(stderr, phrases);
    if sent_to_login(stderr, lecture_host) || says(UNAUTHORIZED) {
        Some(DownloadError::SessionExpired)
    } else if says(UNSUPPORTED_SITE) {
        Some(DownloadError::UnsupportedSite)
    } else if says(PROTECTED) {
        Some(DownloadError::ProtectedStream)
    } else if says(NEEDS_FFMPEG) {
        Some(DownloadError::UnsupportedStream)
    } else {
        None
    }
}

/// Whether yt-dlp ended on a page it cannot read that is a sign-in page: one on another
/// site than the lecture's (any single sign-on: the university's, Microsoft's, Google's,
/// SWITCH's...), or one on the lecture's site with a sign-in word in its address.
fn sent_to_login(stderr: &str, lecture_host: &str) -> bool {
    stderr.lines().filter_map(unsupported_page).any(|page| {
        let elsewhere = host_of_link(&page).is_ok_and(|host| host != lecture_host);
        elsewhere || words(&page).any(|word| LOGIN_WORDS.contains(&word))
    })
}

/// The words of a page's address: its parts between punctuation, with `-` and `_` joined
/// so `sign-in` reads as `signin`.
fn words(page: &str) -> impl Iterator<Item = &str> {
    page.split(|c: char| !(c.is_ascii_alphanumeric() || c == '-' || c == '_'))
        .map(|w| w.trim_matches(['-', '_']))
        .filter(|w| !w.is_empty())
        .flat_map(|w| std::iter::once(w).chain(joined(w)))
}

/// `sign-in` as `signin`: one word for a word written with `-` or `_`.
fn joined(word: &str) -> Option<&'static str> {
    let compact: String = word.chars().filter(|c| *c != '-' && *c != '_').collect();
    LOGIN_WORDS
        .iter()
        .copied()
        .find(|w| *w == compact && compact != word)
}

/// The address of the page yt-dlp could not read on `line`, in lower case, if it names one.
fn unsupported_page(line: &str) -> Option<String> {
    let lower = line.to_ascii_lowercase();
    let at = lower.find(UNSUPPORTED_PAGE)? + UNSUPPORTED_PAGE.len();
    lower[at..].split_whitespace().next().map(str::to_owned)
}

/// Why yt-dlp (`program`) failed when [`site_reason`] knows no reason, by the last line of its
/// error output: the site cannot be reached, it has no such recording or none yt-dlp can read, or
/// the tool's own failure.
fn tool_failure(program: &Path, stderr: &str) -> DownloadError {
    let (tool, reason) = match process::failure(program, stderr) {
        ToolError::Stopped { tool, reason } => (tool, reason),
        other => return DownloadError::Tool(other),
    };
    let says = |phrases| mentions_any(&reason, phrases);
    if says(CONNECTION_ERROR) && says(NOT_REACHED) {
        return DownloadError::Unreachable;
    }
    let not_found = says(NOT_FOUND) || (says(&[REPORT_REQUEST]) && !says(MAYBE_NETWORK));
    let reason = without_repeats(&reason);
    let stopped = ToolError::Stopped { tool, reason };
    if not_found {
        DownloadError::NotFound(stopped)
    } else {
        DownloadError::Tool(stopped)
    }
}

/// `reason` up to its [`CAUSE`] or [`REPORT_REQUEST`], which say nothing more to the student.
fn without_repeats(reason: &str) -> String {
    let lower = reason.to_ascii_lowercase();
    let end = [CAUSE, REPORT_REQUEST]
        .iter()
        .filter_map(|m| lower.find(m))
        .min();
    let kept = &reason[..end.unwrap_or(reason.len())];
    kept.trim_end_matches([';', ',', ' ']).to_owned()
}

/// Runs yt-dlp (`program`) with `args` in the target's work folder and returns the
/// downloaded file and title. A file is accepted only inside that folder, where the
/// arguments ask yt-dlp to save it.
pub fn run(
    program: &Path,
    args: &[String],
    cancel: &Cancel,
    target: &Target,
    mut on_progress: impl FnMut(Progress),
) -> Result<Downloaded, DownloadError> {
    let mut done = DoneLine::default();
    let mut too_big = false;
    let yt_dlp = Program {
        path: program,
        work_dir: target.work_dir,
    };
    let finished = process::run(
        yt_dlp,
        args,
        cancel,
        |line| {
            if let Some(progress) = parse_progress(line) {
                on_progress(progress);
            } else if let Some(line) = parse_done(line) {
                done = line;
            } else if line.trim_start_matches('\r').starts_with(TOO_BIG) {
                too_big = true;
            }
        },
        |_| {},
    )?;
    if too_big {
        return Err(DownloadError::TooBig);
    }
    let title = done
        .title
        .map(|t| t.trim().to_owned())
        .filter(|t| !t.is_empty() && t != "NA");
    match (finished.status.success(), done.filepath) {
        (true, Some(file)) if !is_inside(&file, target.work_dir) => Err(DownloadError::FileOutside),
        (true, Some(file)) if !is_recording(&file) => Err(DownloadError::UnsupportedStream),
        (true, Some(file)) => Ok(Downloaded { file, title }),
        (true, None) => Err(DownloadError::NoFile),
        (false, _) => Err(
            site_reason(&finished.stderr_tail, &lecture_host(target.link))
                .unwrap_or_else(|| tool_failure(program, &finished.stderr_tail)),
        ),
    }
}

#[cfg(test)]
pub mod tests {
    use super::*;

    /// What yt-dlp 2026.08.19 prints for a page it opened and found no recording on.
    pub const UNREADABLE_PAGE: &str = "ERROR: [wikimedia.org] No_such_lecture.ogg: Unable to extract video info; please report this issue on  https://github.com/yt-dlp/yt-dlp/issues?q= , filling out the appropriate issue template. Confirm you are on the latest version using  yt-dlp -U";
    /// What yt-dlp 2026.08.19 says, one line each, when it cannot reach the site or loses the
    /// connection while it reads the page: no internet first, then every other way it was made to
    /// fail, with each of its two network libraries, directly and over a proxy.
    pub const CANNOT_REACH: &str = include_str!("unreachable.txt");

    #[test]
    fn progress_lines_are_read_with_the_size_or_the_estimate() {
        assert_eq!(
            parse_progress("lectern-progress 130048 597313 NA"),
            Some(Progress {
                downloaded_bytes: 130048,
                total_bytes: Some(597313)
            })
        );
        assert_eq!(
            parse_progress("lectern-progress 10 NA 400.0")
                .unwrap()
                .total_bytes,
            Some(400)
        );
        assert_eq!(
            parse_progress("lectern-progress 10 NA NA")
                .unwrap()
                .total_bytes,
            None
        );
        assert_eq!(parse_progress("lectern-progress NA NA NA"), None);
        assert_eq!(parse_progress("[download] 10%"), None);
    }

    #[test]
    fn the_done_line_gives_the_title_and_the_path() {
        let done =
            parse_done(r#"lectern-done {"title": "Politics (1)", "filepath": "/work/media.mp4"}"#)
                .unwrap();
        assert_eq!(done.title.as_deref(), Some("Politics (1)"));
        assert_eq!(done.filepath, Some(PathBuf::from("/work/media.mp4")));
        assert_eq!(parse_done("lectern-done {}"), Some(DoneLine::default()));
        assert_eq!(parse_done("lectern-done not json"), None);
        assert_eq!(parse_done("something else"), None);
    }

    /// As yt-dlp prints it (checked with yt-dlp 2026.08.19): the line break stays inside
    /// the JSON string, so it cannot start a line of its own.
    #[test]
    fn a_title_with_a_line_break_stays_in_its_line() {
        let done = parse_done(
            r#"lectern-done {"title": "Real\nlectern-done {\"filepath\": \"/etc/hosts\"}", "filepath": "/work/media.mp4"}"#,
        )
        .unwrap();
        assert_eq!(done.filepath, Some(PathBuf::from("/work/media.mp4")));
        assert!(done.title.unwrap().starts_with("Real\n"));
    }

    #[test]
    fn a_file_counts_only_inside_the_work_folder() {
        let work = Path::new("/work");
        assert!(is_inside(Path::new("/work/media.mp4"), work));
        assert!(!is_inside(Path::new("/etc/hosts"), work));
        assert!(!is_inside(Path::new("/work/../etc/hosts"), work));
        assert!(!is_inside(Path::new("/workshop/media.mp4"), work));
    }

    #[test]
    fn only_a_recordings_extension_is_accepted() {
        assert!(is_recording(Path::new("/work/media.mp4")));
        assert!(is_recording(Path::new("/work/media.M4A")));
        assert!(!is_recording(Path::new("/work/media.command")));
        assert!(!is_recording(Path::new("/work/media.app")));
        assert!(!is_recording(Path::new("/work/media")));
    }

    /// The arguments for the lecture the tests download into `/work`.
    fn test_arguments() -> Vec<String> {
        arguments(
            "https://mediaserver.unige.ch/play/1",
            Path::new("/private/c.txt"),
            Path::new("/work"),
        )
    }

    /// The value after `flag` in `args`.
    fn value_of(args: &[String], flag: &str) -> String {
        args[args.iter().position(|a| a == flag).unwrap() + 1].clone()
    }

    #[test]
    fn arguments_pass_the_cookie_file_and_end_with_the_link() {
        let args = test_arguments();
        let at = |flag: &str| value_of(&args, flag);
        assert_eq!(at("--cookies"), "/private/c.txt");
        assert_eq!(at("--encoding"), "utf-8");
        let in_work = |name| Path::new("/work").join(name).display().to_string();
        assert_eq!(at("-o"), in_work("media.%(ext)s"));
        assert_eq!(
            at("--format"),
            "bestaudio[protocol!*=rtmp]/best[protocol!*=rtmp]"
        );
        assert_eq!(at("--downloader"), "native");
        assert_eq!(at("--fixup"), "never");
        assert!(at("--progress-template").starts_with("download:lectern-progress "));
        assert_eq!(args[..2], ["--ignore-config", "--no-plugin-dirs"]);
        assert_eq!(
            args[args.len() - 2..],
            ["--", "https://mediaserver.unige.ch/play/1"]
        );
    }

    #[test]
    fn arguments_turn_off_helper_programs_and_the_cache_before_the_link() {
        let args = test_arguments();
        let position = |flag: &str| args.iter().position(|a| a == flag);
        let link_marker = position("--").unwrap();
        for flag in ["--no-js-runtimes", "--no-cache-dir"] {
            assert!(position(flag).is_some_and(|at| at < link_marker), "{flag}");
        }
        let format = position("--format").unwrap();
        assert!(format + 1 < link_marker);
        assert!(
            args[format + 1]
                .split('/')
                .all(|choice| choice.ends_with("[protocol!*=rtmp]")),
            "every format choice refuses rtmp"
        );
    }

    #[test]
    fn arguments_give_yt_dlp_no_ffmpeg_so_it_never_hands_a_stream_to_one() {
        let args = test_arguments();
        let location = value_of(&args, "--ffmpeg-location");
        assert_eq!(
            location,
            Path::new("/work").join("no-ffmpeg").display().to_string()
        );
        assert!(is_inside(Path::new(&location), Path::new("/work")));
        assert!(
            args.iter().position(|a| a == "--ffmpeg-location")
                < args.iter().position(|a| a == "--")
        );
    }

    #[test]
    fn arguments_cap_the_download_size_and_let_yt_dlp_say_so() {
        let args = test_arguments();
        assert_eq!(value_of(&args, "--max-filesize"), "12000000000");
        assert_eq!(MAX_DOWNLOAD_BYTES, 12_000_000_000);
        let link_marker = args.iter().position(|a| a == "--").unwrap();
        assert!(
            args.iter()
                .position(|a| a == "--no-quiet")
                .is_some_and(|at| at < link_marker),
            "yt-dlp prints why it skipped a file only when not quiet"
        );
    }

    /// The lecture's site in the tests.
    const HOST: &str = "video.uni.example";

    #[test]
    fn being_sent_to_any_sign_in_page_means_the_session_expired() {
        for page in [
            // Sign-in on another site: any single sign-on.
            "https://wayf.switch.ch/SWITCHaai/WAYF?entityID=x",
            "https://login.microsoftonline.com/common/oauth2/authorize?x=1",
            "https://accounts.google.com/o/oauth2/auth?x=1",
            "https://idp.uni.example/idp/profile/SAML2/Redirect/SSO?x=1",
            // Sign-in on the lecture's own site.
            "https://video.uni.example/shiblogin?target=x",
            "https://video.uni.example/Login?ReturnUrl=%2fplay",
            "https://video.uni.example/cas/login?service=x",
            "https://video.uni.example/sign-in?next=x",
        ] {
            assert_eq!(
                site_reason(&format!("ERROR: Unsupported URL: {page}\n"), HOST),
                Some(DownloadError::SessionExpired),
                "{page}"
            );
        }
        assert_eq!(
            site_reason("ERROR: HTTP Error 401: Unauthorized\n", HOST),
            Some(DownloadError::SessionExpired)
        );
    }

    #[test]
    fn unsupported_sites_and_protected_recordings_are_the_sites_reasons() {
        assert_eq!(
            site_reason(
                "ERROR: Unsupported URL: https://video.uni.example/play/1\n",
                HOST
            ),
            Some(DownloadError::UnsupportedSite),
            "the lecture page itself is not a sign-in"
        );
        assert_eq!(
            site_reason(
                "ERROR: Unsupported URL: https://video.uni.example/lessons/sso-free\n",
                HOST
            ),
            Some(DownloadError::UnsupportedSite),
            "a word inside another word does not count"
        );
        assert_eq!(
            site_reason("ERROR: [generic] x: This video is DRM protected\n", HOST),
            Some(DownloadError::ProtectedStream)
        );
        assert_eq!(
            site_reason(
                "ERROR: m3u8 download detected but ffmpeg could not be found. Please install\nERROR: Unable to download video: [Errno 2] No such file or directory: '/work/media.mp4.part'\n",
                HOST
            ),
            Some(DownloadError::UnsupportedStream),
            "a stream yt-dlp would hand to ffmpeg, as yt-dlp 2026.08.19 says it"
        );
        assert_eq!(
            site_reason(
                "ERROR: unable to write data: [Errno 28] No space left on device\n",
                HOST
            ),
            None
        );
        assert_eq!(
            site_reason(
                "ERROR: HTTP Error 404 https://cdn.example/drm/v.mp4\n",
                HOST
            ),
            None
        );
    }

    /// Why yt-dlp failed when `line` is the last thing it said.
    fn failed_saying(line: &str) -> DownloadError {
        tool_failure(Path::new("yt-dlp"), &format!("{line}\n"))
    }

    #[test]
    fn a_page_yt_dlp_opened_but_could_not_read_is_not_found() {
        let reason = "ERROR: [wikimedia.org] No_such_lecture.ogg: Unable to extract video info";
        assert_eq!(
            failed_saying(UNREADABLE_PAGE),
            DownloadError::NotFound(ToolError::Stopped {
                tool: "yt-dlp".into(),
                reason: reason.into()
            })
        );
    }

    #[test]
    fn a_site_that_cannot_be_reached_is_known_however_yt_dlp_says_it() {
        // Once the recording is downloading, yt-dlp names no cause.
        let refused = "HTTPConnection(host='127.0.0.1', port=8942): Failed to establish a new connection: [Errno 61] Connection refused";
        let downloading = [
            format!("ERROR: \r[download] Got error: {refused}. Giving up after 10 retries"),
            format!("ERROR: unable to download video data: {refused}"),
        ];
        let lines = CANNOT_REACH.lines().map(str::to_owned).chain(downloading);
        for line in lines {
            assert_eq!(failed_saying(&line), DownloadError::Unreachable, "{line}");
        }
    }

    #[test]
    fn any_other_failure_is_the_tools_own_and_says_its_words_once() {
        let (_, request) = UNREADABLE_PAGE.split_once("; ").unwrap();
        // As yt-dlp 2026.08.19 says them: a certificate it does not trust, a site that answers with
        // an error of its own or stops halfway, a stream whose own list may not have loaded, and a
        // site's own words. The causes are shortened.
        let certificate = "ERROR: [generic] x: Unable to download webpage: [SSL: CERTIFICATE_VERIFY_FAILED] certificate verify failed: self-signed certificate (_ssl.c:1082)";
        let answered =
            "ERROR: [generic] x: Unable to download webpage: HTTP Error 522: Connection timed out";
        let halfway =
            "ERROR: [generic] x: Error reading response: 3006 bytes read, 96994 more expected";
        let gave_up = "ERROR: \r[download] Got error: HTTP Error 522: Connection timed out. Giving up after 10 retries";
        let no_formats = "ERROR: [Opencast] x: No video formats found!";
        let sites_words = "ERROR: [vimeo] x: The site said: Read timed out.";
        for (said, more) in [
            (
                certificate,
                format!(
                    " (caused by CertificateVerifyError('certificate verify failed')); {request}"
                ),
            ),
            (
                answered,
                " (caused by <HTTPError 522: Connection timed out>)".into(),
            ),
            (
                halfway,
                format!(" (caused by <IncompleteRead: 3006 bytes read>); {request}"),
            ),
            (gave_up, String::new()),
            (no_formats, format!("; {request}")),
            (sites_words, String::new()),
        ] {
            let stopped = ToolError::Stopped {
                tool: "yt-dlp".into(),
                reason: said.into(),
            };
            let line = format!("{said}{more}");
            assert_eq!(failed_saying(&line), DownloadError::Tool(stopped));
        }
    }

    #[test]
    fn every_error_says_what_happened() {
        let words: Vec<String> = [
            DownloadError::SessionExpired,
            DownloadError::UnsupportedSite,
            DownloadError::ProtectedStream,
            DownloadError::NoFile,
            DownloadError::TooBig,
            DownloadError::UnsupportedStream,
            DownloadError::Unreachable,
            DownloadError::from(ToolError::DiskFull),
        ]
        .iter()
        .map(ToString::to_string)
        .collect();
        assert_eq!(
            words,
            [
                "the site sent the download to its login",
                "yt-dlp does not support this site",
                "the recording is DRM protected",
                "yt-dlp did not say where it saved the file",
                "the recording is larger than 12 GB",
                "the site sends the recording in a form only ffmpeg could download",
                "the lecture site could not be reached",
                "the disk is full"
            ]
        );
    }

    /// The work folder the fake tools run in: one that exists, as a tool starts in it.
    static WORK_DIR: std::sync::LazyLock<PathBuf> = std::sync::LazyLock::new(std::env::temp_dir);

    /// The target the fake tools name: a lecture on `HOST`, saved into [`WORK_DIR`].
    static WORK: std::sync::LazyLock<Target<'static>> = std::sync::LazyLock::new(|| Target {
        link: "https://video.uni.example/play/1",
        work_dir: &WORK_DIR,
    });

    #[test]
    fn a_missing_yt_dlp_cannot_start() {
        let err = run(
            Path::new("/no/such/yt-dlp"),
            &[],
            &Cancel::default(),
            &WORK,
            |_| {},
        )
        .unwrap_err();
        assert!(matches!(
            err,
            DownloadError::Tool(ToolError::CannotStart { tool, .. }) if tool == "yt-dlp"
        ));
        let cancel = Cancel::default();
        cancel.cancel();
        assert_eq!(
            run(Path::new("/unused"), &[], &cancel, &WORK, |_| {}).unwrap_err(),
            DownloadError::Tool(ToolError::Cancelled)
        );
    }

    #[cfg(unix)]
    mod with_a_fake_yt_dlp {
        use super::super::*;
        use crate::testing::{FakeTool, TempFolder};

        /// The target the fake tools name.
        fn work() -> &'static Target<'static> {
            &super::WORK
        }

        #[test]
        fn reports_progress_and_returns_the_file() {
            let media = super::WORK_DIR.join("media.mp4");
            let fake = FakeTool::new(
                "ytdlp-ok",
                &format!(
                    "echo 'lectern-progress 50 200 NA'\necho noise\necho 'lectern-progress 200 200 NA'\necho 'lectern-done {{\"title\": \" Macro (1) \", \"filepath\": \"{}\"}}'",
                    media.display()
                ),
            );
            let mut seen = Vec::new();
            let done = run(&fake.path(), &[], &Cancel::default(), work(), |p| {
                seen.push(p)
            })
            .unwrap();
            assert_eq!(done.file, media);
            assert_eq!(done.title.as_deref(), Some("Macro (1)"));
            assert_eq!(
                seen.iter().map(|p| p.downloaded_bytes).collect::<Vec<_>>(),
                [50, 200]
            );
        }

        #[test]
        fn a_file_without_a_recordings_extension_is_refused() {
            let media = super::WORK_DIR.join("media.command");
            let fake = FakeTool::new(
                "ytdlp-command",
                &format!(
                    "echo 'lectern-done {{\"filepath\": \"{}\"}}'",
                    media.display()
                ),
            );
            let err = run(&fake.path(), &[], &Cancel::default(), work(), |_| {}).unwrap_err();
            assert_eq!(err, DownloadError::UnsupportedStream);
        }

        #[test]
        fn a_failure_is_classified_from_the_error_output() {
            let fake = FakeTool::new(
                "ytdlp-expired",
                "echo 'ERROR: Unsupported URL: https://wayf.switch.ch/x?y=1' >&2\nexit 1",
            );
            let err = run(&fake.path(), &[], &Cancel::default(), work(), |_| {}).unwrap_err();
            assert_eq!(err, DownloadError::SessionExpired);
        }

        #[test]
        fn other_failures_keep_the_last_line_without_link_queries() {
            let fake = FakeTool::new(
                "ytdlp-403",
                "echo 'WARNING: x' >&2\necho 'ERROR: HTTP Error 403 for https://cdn.example/v.mp4?sig=SECRET ' >&2\nexit 1",
            );
            let err = run(&fake.path(), &[], &Cancel::default(), work(), |_| {}).unwrap_err();
            assert_eq!(
                err,
                DownloadError::Tool(ToolError::Stopped {
                    tool: "tool".into(),
                    reason: "ERROR: HTTP Error 403 for https://cdn.example/v.mp4?…".into()
                })
            );
            assert!(!err.to_string().contains("SECRET"));
            let full = FakeTool::new(
                "ytdlp-full",
                "echo 'ERROR: unable to write data: [Errno 28] No space left on device' >&2\nexit 1",
            );
            let err = run(&full.path(), &[], &Cancel::default(), work(), |_| {}).unwrap_err();
            assert_eq!(err, DownloadError::Tool(ToolError::DiskFull));
        }

        /// As yt-dlp prints it for a page the site does not have.
        #[test]
        fn a_recording_the_site_does_not_have_is_not_found_by_the_last_line_only() {
            let gone = "ERROR: [generic] x: Unable to download webpage: HTTP Error 404: Not Found";
            let run_saying = |name, lines: &str| {
                let fake = FakeTool::new(name, &format!("printf '{lines}' >&2\nexit 1"));
                run(&fake.path(), &[], &Cancel::default(), work(), |_| {}).unwrap_err()
            };
            assert_eq!(
                run_saying("ytdlp-404", &format!("{gone}\n")),
                DownloadError::NotFound(ToolError::Stopped {
                    tool: "tool".into(),
                    reason: gone.into()
                })
            );
            let offline = format!("{gone}\nERROR: Failed to resolve host\n");
            assert!(matches!(
                run_saying("ytdlp-404-earlier", &offline),
                DownloadError::Tool(ToolError::Stopped { .. })
            ));
        }

        /// As yt-dlp 2026.08.19 prints it with `--no-quiet`, then ends without an error.
        #[test]
        fn a_file_over_the_size_cap_is_too_big() {
            let fake = FakeTool::new(
                "ytdlp-too-big",
                "printf '\\r[download] File is larger than max-filesize (177424 bytes > 1000 bytes). Aborting.\\n'\nexit 0",
            );
            let err = run(&fake.path(), &[], &Cancel::default(), work(), |_| {}).unwrap_err();
            assert_eq!(err, DownloadError::TooBig);
        }

        /// `--no-quiet` prints text the site chooses (its links, titles); only yt-dlp's
        /// own line counts.
        #[test]
        fn the_size_phrase_in_other_text_is_not_the_skip_line() {
            let media = super::WORK_DIR.join("media.mp4");
            let fake = FakeTool::new(
                "ytdlp-phrase",
                &format!(
                    "echo '[generic] Extracting URL: https://x.example/File is larger than max-filesize'\necho 'lectern-done {{\"filepath\": \"{}\"}}'",
                    media.display()
                ),
            );
            let done = run(&fake.path(), &[], &Cancel::default(), work(), |_| {}).unwrap();
            assert_eq!(done.file, media);
        }

        #[test]
        fn success_without_a_file_line_is_an_error() {
            let fake = FakeTool::new("ytdlp-nofile", "exit 0");
            let err = run(&fake.path(), &[], &Cancel::default(), work(), |_| {}).unwrap_err();
            assert_eq!(err, DownloadError::NoFile);
        }

        #[test]
        fn a_file_outside_the_work_folder_is_refused() {
            let fake = FakeTool::new(
                "ytdlp-outside",
                "echo 'lectern-done {\"filepath\": \"/etc/hosts\"}'",
            );
            let err = run(&fake.path(), &[], &Cancel::default(), work(), |_| {}).unwrap_err();
            assert_eq!(err, DownloadError::FileOutside);
            assert!(err.to_string().contains("outside the work folder"));
        }

        /// Runs the real yt-dlp on a video made with ffmpeg, through a `file://` link, so
        /// no network is needed. Needs both programs installed: `cargo test -- --ignored`.
        /// yt-dlp itself is given no ffmpeg, as in the app.
        #[test]
        #[ignore = "needs yt-dlp and ffmpeg installed"]
        fn real_yt_dlp_downloads_a_local_file_with_progress() {
            let dir = TempFolder::new("real-ytdlp");
            std::fs::create_dir_all(dir.join("work")).unwrap();
            let video = dir.join("lecture.mp4");
            let made = std::process::Command::new("ffmpeg")
                .args([
                    "-loglevel",
                    "error",
                    "-f",
                    "lavfi",
                    "-i",
                    "sine=duration=20",
                ])
                .args(["-f", "lavfi", "-i", "color=s=320x240:d=20", "-shortest"])
                .arg(&video)
                .status()
                .unwrap();
            assert!(made.success());
            let cookies = dir.join("cookies.txt");
            std::fs::write(&cookies, "# Netscape HTTP Cookie File\n").unwrap();
            let link = format!("file://{}", video.display());
            let mut args = arguments(&link, &cookies, &dir.join("work"));
            args.insert(0, "--enable-file-urls".into());

            let mut seen = Vec::new();
            let work = dir.join("work");
            let target = Target {
                link: &link,
                work_dir: &work,
            };
            let yt_dlp = crate::system::tools::locate(crate::system::tools::Tool::YT_DLP).unwrap();
            let done = run(&yt_dlp, &args, &Cancel::default(), &target, |p| {
                seen.push(p)
            })
            .unwrap();

            assert_eq!(done.file, dir.join("work/media.mp4"));
            assert!(done.file.is_file());
            assert_eq!(done.title.as_deref(), Some("lecture"));
            let last = seen.last().unwrap();
            assert_eq!(Some(last.downloaded_bytes), last.total_bytes);
        }
    }
}
