//! The download step: runs yt-dlp with the lecture's cookie file and reports progress.
//!
//! Building the arguments, reading yt-dlp's output and recognising failures are plain
//! functions, tested without running anything.

use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::system::process::{self, Cancel, RunError, ToolFailure};

/// Marks yt-dlp's progress lines, set with `--progress-template`.
const PROGRESS_MARK: &str = "lectern-progress ";
/// Marks the line with the downloaded file's path, set with `--print`.
const FILE_MARK: &str = "lectern-file ";
/// Marks the line with the lecture's title, set with `--print`.
const TITLE_MARK: &str = "lectern-title ";

/// Where a lecture site sends a visitor whose session has expired, in lower case: the
/// Swiss university login (SWITCH WAYF, then SWITCH edu-ID), Shibboleth's login page, and
/// UNIGE's own step before them (`/shiblogin`).
const LOGIN_PAGES: &[&str] = &[
    "wayf.switch.ch",
    "login.eduid.ch",
    "shibboleth.sso",
    "/shiblogin?",
];
/// What yt-dlp says when it has no way to read a site. Lower case.
const UNSUPPORTED_SITE: &str = "unsupported url";
/// What yt-dlp says about a recording protected against downloading. Lower case; whole
/// words, so a link that happens to contain "drm" does not count.
const PROTECTED: &[&str] = &["drm protected", "drm-protected"];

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
    /// The disk is full.
    DiskFull,
    /// The user pressed Cancel.
    Cancelled,
    /// yt-dlp could not be started; the reason from the operating system.
    CannotStart(String),
    /// yt-dlp stopped with an error; the reason is its last line, links shortened.
    Failed(String),
}

impl std::fmt::Display for DownloadError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            DownloadError::SessionExpired => write!(
                f,
                "your login has expired; open any lecture in your browser, then try again"
            ),
            DownloadError::UnsupportedSite => write!(f, "this site is not supported"),
            DownloadError::ProtectedStream => {
                write!(f, "this recording is protected against downloading")
            }
            DownloadError::DiskFull => write!(f, "the disk is full"),
            DownloadError::Cancelled => write!(f, "the download was cancelled"),
            DownloadError::CannotStart(reason) => write!(f, "yt-dlp could not start: {reason}"),
            DownloadError::Failed(reason) => write!(f, "the download failed: {reason}"),
        }
    }
}

impl std::error::Error for DownloadError {}

/// The arguments for one download into `work_dir`.
pub fn arguments(link: &str, cookie_file: &Path, work_dir: &Path) -> Vec<String> {
    vec![
        "--cookies".into(),
        cookie_file.display().to_string(),
        "--no-playlist".into(),
        "--no-warnings".into(),
        "--newline".into(),
        "--progress".into(),
        "--no-simulate".into(),
        "--progress-template".into(),
        format!(
            "download:{PROGRESS_MARK}%(progress.downloaded_bytes)s %(progress.total_bytes)s %(progress.total_bytes_estimate)s"
        ),
        "--print".into(),
        format!("after_move:{TITLE_MARK}%(title)s"),
        "--print".into(),
        format!("after_move:{FILE_MARK}%(filepath)s"),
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

/// Reads the line with the downloaded file's path.
pub fn parse_file(line: &str) -> Option<PathBuf> {
    line.strip_prefix(FILE_MARK).map(PathBuf::from)
}

/// Reads the line with the lecture's title.
pub fn parse_title(line: &str) -> Option<String> {
    line.strip_prefix(TITLE_MARK).map(|t| t.trim().to_owned())
}

/// What a download leaves: the file, and the lecture's title if the site gives one.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Downloaded {
    /// The downloaded recording, in the work folder.
    pub file: PathBuf,
    /// The lecture's title, if the site gives one.
    pub title: Option<String>,
}

/// Why yt-dlp failed, from the end of its error output. The login check comes first: an
/// expired session also makes yt-dlp say "Unsupported URL", about the login page.
pub fn classify_failure(stderr: &str) -> DownloadError {
    let lower = stderr.to_lowercase();
    let says = |words: &[&str]| words.iter().any(|w| lower.contains(w));
    if says(LOGIN_PAGES) {
        DownloadError::SessionExpired
    } else if says(&[UNSUPPORTED_SITE]) {
        DownloadError::UnsupportedSite
    } else if says(PROTECTED) {
        DownloadError::ProtectedStream
    } else {
        match process::failure(stderr) {
            ToolFailure::DiskFull => DownloadError::DiskFull,
            ToolFailure::Stopped(reason) => DownloadError::Failed(reason),
        }
    }
}

/// Runs yt-dlp (`program`) with `args` and returns the downloaded file and title.
pub fn run(
    program: &Path,
    args: &[String],
    cancel: &Cancel,
    mut on_progress: impl FnMut(Progress),
) -> Result<Downloaded, DownloadError> {
    let mut file = None;
    let mut title = None;
    let finished = process::run(
        program,
        args,
        cancel,
        |line| {
            if let Some(progress) = parse_progress(line) {
                on_progress(progress);
            } else if let Some(path) = parse_file(line) {
                file = Some(path);
            } else if let Some(t) = parse_title(line).filter(|t| !t.is_empty() && t != "NA") {
                title = Some(t);
            }
        },
        |_| {},
    )
    .map_err(|e| match e {
        RunError::Cancelled => DownloadError::Cancelled,
        RunError::CannotStart(reason) => DownloadError::CannotStart(reason),
    })?;
    match (finished.status.success(), file) {
        (true, Some(file)) => Ok(Downloaded { file, title }),
        (true, None) => Err(DownloadError::Failed(
            "yt-dlp did not say where it saved the file".into(),
        )),
        (false, _) => Err(classify_failure(&finished.stderr_tail)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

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
    fn the_file_line_gives_the_path() {
        assert_eq!(
            parse_file("lectern-file /work/media.mp4"),
            Some(PathBuf::from("/work/media.mp4"))
        );
        assert_eq!(parse_file("something else"), None);
        assert_eq!(
            parse_title("lectern-title Politics of International Economic Relations (1) "),
            Some("Politics of International Economic Relations (1)".into())
        );
    }

    #[test]
    fn arguments_pass_the_cookie_file_and_end_with_the_link() {
        let args = arguments(
            "https://mediaserver.unige.ch/play/1",
            Path::new("/private/c.txt"),
            Path::new("/work"),
        );
        let at = |flag: &str| args[args.iter().position(|a| a == flag).unwrap() + 1].clone();
        assert_eq!(at("--cookies"), "/private/c.txt");
        assert_eq!(at("-o"), "/work/media.%(ext)s");
        assert!(at("--progress-template").starts_with("download:lectern-progress "));
        assert_eq!(
            args[args.len() - 2..],
            ["--", "https://mediaserver.unige.ch/play/1"]
        );
    }

    #[test]
    fn a_redirect_to_the_university_login_means_the_session_expired() {
        let stderr = "ERROR: Unsupported URL: https://wayf.switch.ch/SWITCHaai/WAYF?entityID=x";
        assert_eq!(classify_failure(stderr), DownloadError::SessionExpired);
        for page in [
            "https://login.eduid.ch/idp/profile/SAML2/Redirect/SSO?x=1",
            "https://mediaserver.unige.ch/shiblogin?target=x",
        ] {
            assert_eq!(
                classify_failure(&format!("ERROR: Unsupported URL: {page}\n")),
                DownloadError::SessionExpired,
                "{page}"
            );
        }
    }

    #[test]
    fn unsupported_sites_protected_recordings_and_full_disks_are_recognised() {
        assert_eq!(
            classify_failure("ERROR: Unsupported URL: https://example.com/x\n"),
            DownloadError::UnsupportedSite
        );
        assert_eq!(
            classify_failure("ERROR: [generic] x: This video is DRM protected\n"),
            DownloadError::ProtectedStream
        );
        assert_eq!(
            classify_failure("ERROR: unable to write data: [Errno 28] No space left on device\n"),
            DownloadError::DiskFull
        );
        assert!(matches!(
            classify_failure("ERROR: HTTP Error 404 https://cdn.example/drm/v.mp4\n"),
            DownloadError::Failed(_)
        ));
    }

    #[test]
    fn other_failures_keep_the_last_line_without_link_queries() {
        let stderr =
            "WARNING: x\nERROR: HTTP Error 403 for https://cdn.example/v.mp4?sig=SECRET \n";
        let err = classify_failure(stderr);
        assert_eq!(
            err,
            DownloadError::Failed("ERROR: HTTP Error 403 for https://cdn.example/v.mp4?…".into())
        );
        assert!(!err.to_string().contains("SECRET"));
    }

    #[test]
    fn every_error_says_what_happened() {
        assert!(
            DownloadError::SessionExpired
                .to_string()
                .contains("expired")
        );
        assert!(DownloadError::Cancelled.to_string().contains("cancelled"));
        assert!(
            DownloadError::UnsupportedSite
                .to_string()
                .contains("not supported")
        );
        assert!(
            DownloadError::ProtectedStream
                .to_string()
                .contains("protected")
        );
        assert!(DownloadError::DiskFull.to_string().contains("disk"));
        assert!(
            DownloadError::CannotStart("x".into())
                .to_string()
                .contains("could not start")
        );
        assert!(
            DownloadError::Failed("x".into())
                .to_string()
                .contains("failed")
        );
    }

    #[test]
    fn a_missing_yt_dlp_cannot_start() {
        let err = run(
            Path::new("/no/such/yt-dlp"),
            &[],
            &Cancel::default(),
            |_| {},
        )
        .unwrap_err();
        assert!(matches!(err, DownloadError::CannotStart(_)));
        let cancel = Cancel::default();
        cancel.cancel();
        assert_eq!(
            run(Path::new("/unused"), &[], &cancel, |_| {}).unwrap_err(),
            DownloadError::Cancelled
        );
    }

    #[cfg(unix)]
    mod with_a_fake_yt_dlp {
        use super::super::*;
        use crate::testing::{FakeTool, TempFolder};

        #[test]
        fn reports_progress_and_returns_the_file() {
            let fake = FakeTool::new(
                "ytdlp-ok",
                "echo 'lectern-progress 50 200 NA'\necho noise\necho 'lectern-progress 200 200 NA'\necho 'lectern-title Macro (1)'\necho 'lectern-file /work/media.mp4'",
            );
            let mut seen = Vec::new();
            let done = run(&fake.path(), &[], &Cancel::default(), |p| seen.push(p)).unwrap();
            assert_eq!(done.file, PathBuf::from("/work/media.mp4"));
            assert_eq!(done.title.as_deref(), Some("Macro (1)"));
            assert_eq!(
                seen.iter().map(|p| p.downloaded_bytes).collect::<Vec<_>>(),
                [50, 200]
            );
        }

        #[test]
        fn a_failure_is_classified_from_the_error_output() {
            let fake = FakeTool::new(
                "ytdlp-expired",
                "echo 'ERROR: Unsupported URL: https://wayf.switch.ch/x?y=1' >&2\nexit 1",
            );
            let err = run(&fake.path(), &[], &Cancel::default(), |_| {}).unwrap_err();
            assert_eq!(err, DownloadError::SessionExpired);
        }

        #[test]
        fn success_without_a_file_line_is_an_error() {
            let fake = FakeTool::new("ytdlp-nofile", "exit 0");
            let err = run(&fake.path(), &[], &Cancel::default(), |_| {}).unwrap_err();
            assert!(matches!(err, DownloadError::Failed(_)));
        }

        /// Runs the real yt-dlp on a video made with ffmpeg, through a `file://` link, so
        /// no network is needed. Needs both programs installed: `cargo test -- --ignored`.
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
            let done = run(Path::new("yt-dlp"), &args, &Cancel::default(), |p| {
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
