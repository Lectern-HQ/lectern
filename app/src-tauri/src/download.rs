//! The download step: runs yt-dlp with the lecture's cookie file, reports progress line
//! by line, and stops it when the user cancels.
//!
//! Parsing yt-dlp's output and recognising failures are plain functions, tested without
//! running anything. The runner takes the program's path, so tests run a stand-in script.

use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};

use serde::Serialize;

/// Marks yt-dlp's progress lines, set with `--progress-template`.
const PROGRESS_MARK: &str = "lectern-progress ";
/// Marks the line with the downloaded file's path, set with `--print`.
const FILE_MARK: &str = "lectern-file ";
/// Keep only the end of yt-dlp's error output: the reason is in the last lines.
const STDERR_KEEP: usize = 4096;

/// How far the download is. Sent to the window as it changes.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    pub downloaded_bytes: u64,
    /// The size if the site says it, else yt-dlp's estimate, else `None`.
    pub total_bytes: Option<u64>,
}

#[derive(Debug, PartialEq, Eq)]
pub enum DownloadError {
    /// The site sent yt-dlp to the university login: the browser session has expired.
    SessionExpired,
    /// The user pressed Cancel.
    Cancelled,
    /// yt-dlp could not be started.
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

/// Why yt-dlp failed, from the end of its error output.
pub fn classify_failure(stderr: &str) -> DownloadError {
    let lower = stderr.to_ascii_lowercase();
    if lower.contains("wayf.switch.ch") || lower.contains("shibboleth.sso") {
        return DownloadError::SessionExpired;
    }
    let last = stderr
        .lines()
        .rev()
        .find(|l| !l.trim().is_empty())
        .unwrap_or("no reason given")
        .trim();
    DownloadError::Failed(shorten_links(last))
}

/// Removes everything after `?` in links: signed links work like short-lived passwords
/// and must never be shown or logged.
pub fn shorten_links(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut in_query = false;
    for c in text.chars() {
        if in_query {
            if c.is_whitespace() || c == '"' || c == '\'' {
                in_query = false;
                out.push(c);
            }
        } else if c == '?' {
            in_query = true;
            out.push_str("?…");
        } else {
            out.push(c);
        }
    }
    out
}

/// Stops a running download from another thread.
#[derive(Clone, Default, Debug)]
pub struct Cancel(Arc<Mutex<CancelState>>);

#[derive(Default, Debug)]
struct CancelState {
    cancelled: bool,
    child: Option<Child>,
}

impl Cancel {
    /// Stops the download if one is running, and makes a download that starts later stop
    /// at once.
    pub fn cancel(&self) {
        let mut state = self.0.lock().unwrap_or_else(|e| e.into_inner());
        state.cancelled = true;
        if let Some(child) = state.child.as_mut() {
            // The process may have ended on its own just now; nothing left to stop then.
            let _ = child.kill();
        }
    }

    pub fn is_cancelled(&self) -> bool {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).cancelled
    }
}

/// Runs `program` (yt-dlp) with `args`, calling `on_progress` for each progress line, and
/// returns the downloaded file's path.
pub fn run(
    program: &Path,
    args: &[String],
    cancel: &Cancel,
    mut on_progress: impl FnMut(Progress),
) -> Result<PathBuf, DownloadError> {
    if cancel.is_cancelled() {
        return Err(DownloadError::Cancelled);
    }
    let mut child = Command::new(program)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| DownloadError::CannotStart(e.to_string()))?;
    let stdout = child.stdout.take().expect("stdout is piped");
    let mut stderr = child.stderr.take().expect("stderr is piped");
    let stderr_reader = std::thread::spawn(move || {
        let mut text = String::new();
        let _ = stderr.read_to_string(&mut text);
        let cut = text.len().saturating_sub(STDERR_KEEP);
        let cut = (cut..=text.len())
            .find(|i| text.is_char_boundary(*i))
            .unwrap_or(0);
        text.split_off(cut)
    });
    cancel.0.lock().unwrap_or_else(|e| e.into_inner()).child = Some(child);

    let mut file = None;
    for line in BufReader::new(stdout).lines().map_while(Result::ok) {
        if let Some(progress) = parse_progress(&line) {
            on_progress(progress);
        } else if let Some(path) = parse_file(&line) {
            file = Some(path);
        }
    }

    let mut child = cancel
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .child
        .take()
        .expect("the child was stored above");
    let status = child
        .wait()
        .map_err(|e| DownloadError::Failed(e.to_string()))?;
    let stderr = stderr_reader.join().unwrap_or_default();
    if cancel.is_cancelled() {
        return Err(DownloadError::Cancelled);
    }
    match (status.success(), file) {
        (true, Some(path)) => Ok(path),
        (true, None) => Err(DownloadError::Failed(
            "yt-dlp did not say where it saved the file".into(),
        )),
        (false, _) => Err(classify_failure(&stderr)),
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
    }

    #[test]
    fn other_failures_keep_the_last_line_without_link_queries() {
        let stderr =
            "WARNING: x\nERROR: HTTP Error 403 for https://cdn.example/v.mp4?sig=SECRET&t=1 \n\n";
        let err = classify_failure(stderr);
        assert_eq!(
            err,
            DownloadError::Failed("ERROR: HTTP Error 403 for https://cdn.example/v.mp4?…".into())
        );
        assert!(!err.to_string().contains("SECRET"));
        assert_eq!(
            classify_failure(""),
            DownloadError::Failed("no reason given".into())
        );
    }

    #[test]
    fn link_queries_are_cut_up_to_the_next_space_or_quote() {
        assert_eq!(
            shorten_links("a https://x/y?s=1 b 'https://z?k=2' c"),
            "a https://x/y?… b 'https://z?…' c"
        );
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

    #[cfg(unix)]
    mod runner {
        use super::super::*;
        use std::os::unix::fs::PermissionsExt;
        use std::time::{Duration, Instant};

        /// A stand-in for yt-dlp: a shell script in its own folder.
        struct FakeYtDlp {
            dir: PathBuf,
        }

        impl FakeYtDlp {
            fn new(name: &str, script: &str) -> Self {
                let dir = std::env::temp_dir()
                    .join(format!("lectern-fake-ytdlp-{name}-{}", std::process::id()));
                let _ = std::fs::remove_dir_all(&dir);
                std::fs::create_dir_all(&dir).unwrap();
                let path = dir.join("yt-dlp");
                std::fs::write(&path, format!("#!/bin/sh\n{script}\n")).unwrap();
                std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
                Self { dir }
            }

            fn path(&self) -> PathBuf {
                self.dir.join("yt-dlp")
            }
        }

        impl Drop for FakeYtDlp {
            fn drop(&mut self) {
                let _ = std::fs::remove_dir_all(&self.dir);
            }
        }

        #[test]
        fn reports_progress_and_returns_the_file() {
            let fake = FakeYtDlp::new(
                "ok",
                "echo 'lectern-progress 50 200 NA'\necho noise\necho 'lectern-progress 200 200 NA'\necho 'lectern-file /work/media.mp4'",
            );
            let mut seen = Vec::new();
            let file = run(&fake.path(), &[], &Cancel::default(), |p| seen.push(p)).unwrap();
            assert_eq!(file, PathBuf::from("/work/media.mp4"));
            assert_eq!(
                seen.iter().map(|p| p.downloaded_bytes).collect::<Vec<_>>(),
                [50, 200]
            );
        }

        #[test]
        fn a_failure_is_classified_from_the_error_output() {
            let fake = FakeYtDlp::new(
                "expired",
                "echo 'ERROR: Unsupported URL: https://wayf.switch.ch/x?y=1' >&2\nexit 1",
            );
            let err = run(&fake.path(), &[], &Cancel::default(), |_| {}).unwrap_err();
            assert_eq!(err, DownloadError::SessionExpired);
        }

        #[test]
        fn success_without_a_file_line_is_an_error() {
            let fake = FakeYtDlp::new("nofile", "exit 0");
            let err = run(&fake.path(), &[], &Cancel::default(), |_| {}).unwrap_err();
            assert!(matches!(err, DownloadError::Failed(_)));
        }

        #[test]
        fn cancel_stops_a_running_download_quickly() {
            let fake = FakeYtDlp::new("slow", "echo 'lectern-progress 1 100 NA'\nexec sleep 30");
            let cancel = Cancel::default();
            let stopper = cancel.clone();
            let started = Instant::now();
            let handle = std::thread::spawn(move || {
                run(&fake.path(), &[], &cancel, |_| {
                    stopper.cancel();
                })
            });
            let result = handle.join().unwrap();
            assert_eq!(result, Err(DownloadError::Cancelled));
            assert!(started.elapsed() < Duration::from_secs(10));
        }

        #[test]
        fn a_cancelled_job_does_not_start_the_program() {
            let cancel = Cancel::default();
            cancel.cancel();
            let err = run(Path::new("/does/not/matter"), &[], &cancel, |_| {}).unwrap_err();
            assert_eq!(err, DownloadError::Cancelled);
        }

        /// Runs the real yt-dlp on a video made with ffmpeg, through a `file://` link, so
        /// no network is needed. Needs both programs installed: `cargo test -- --ignored`.
        #[test]
        #[ignore = "needs yt-dlp and ffmpeg installed"]
        fn real_yt_dlp_downloads_a_local_file_with_progress() {
            let dir =
                std::env::temp_dir().join(format!("lectern-real-ytdlp-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(dir.join("work")).unwrap();
            let video = dir.join("lecture.mp4");
            let made = Command::new("ffmpeg")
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
            let file = run(Path::new("yt-dlp"), &args, &Cancel::default(), |p| {
                seen.push(p)
            })
            .unwrap();

            assert_eq!(file, dir.join("work/media.mp4"));
            assert!(file.is_file());
            let last = seen.last().unwrap();
            assert_eq!(Some(last.downloaded_bytes), last.total_bytes);
            std::fs::remove_dir_all(&dir).unwrap();
        }

        #[test]
        fn a_missing_program_cannot_start() {
            let err = run(
                Path::new("/no/such/yt-dlp"),
                &[],
                &Cancel::default(),
                |_| {},
            )
            .unwrap_err();
            assert!(matches!(err, DownloadError::CannotStart(_)));
        }
    }
}
