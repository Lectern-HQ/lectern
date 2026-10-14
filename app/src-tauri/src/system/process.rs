//! Running one tool (yt-dlp, ffmpeg, whisper.cpp): read its output line by line, keep the
//! end of its error output for the failure message, and stop it when the user cancels.

use std::io::{BufRead, BufReader};
use std::path::Path;
use std::process::{Child, Command, ExitStatus, Stdio};
use std::sync::{Arc, Mutex};

/// Keep only the end of a tool's error output: the reason is in the last lines.
const STDERR_KEEP: usize = 4096;

/// Stops the running tool from another thread. One `Cancel` covers a whole job: once
/// cancelled, no later step starts.
#[derive(Clone, Default, Debug)]
pub struct Cancel(Arc<Mutex<CancelState>>);

/// What `Cancel` shares between the job's thread and the window's command.
#[derive(Default, Debug)]
struct CancelState {
    /// Set once the user pressed Cancel; no later step starts.
    cancelled: bool,
    /// The tool that is running, so Cancel can stop it.
    child: Option<Child>,
}

impl Cancel {
    /// Stops the running tool, if any, and every later step.
    pub fn cancel(&self) {
        let mut state = self.lock();
        state.cancelled = true;
        if let Some(child) = state.child.as_mut() {
            // The tool may have ended on its own just now; nothing left to stop then.
            let _ = child.kill();
        }
    }

    /// Whether the user pressed Cancel.
    pub fn is_cancelled(&self) -> bool {
        self.lock().cancelled
    }

    /// The shared state, usable even if another thread panicked while holding it.
    fn lock(&self) -> std::sync::MutexGuard<'_, CancelState> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
}

/// Why a tool did not run to the end.
#[derive(Debug, PartialEq, Eq)]
pub enum RunError {
    /// The user pressed Cancel.
    Cancelled,
    /// The program could not be started; the reason from the operating system.
    CannotStart(String),
}

/// How a tool ended.
#[derive(Debug)]
pub struct Finished {
    /// The program's exit status.
    pub status: ExitStatus,
    /// The last few kilobytes of its error output.
    pub stderr_tail: String,
}

/// Runs `program` with `args`. Each line it writes to its output goes to `on_stdout`, each
/// line of its error output to `on_stderr` (which runs on another thread).
pub fn run(
    program: &Path,
    args: &[String],
    cancel: &Cancel,
    mut on_stdout: impl FnMut(&str),
    mut on_stderr: impl FnMut(&str) + Send + 'static,
) -> Result<Finished, RunError> {
    if cancel.is_cancelled() {
        return Err(RunError::Cancelled);
    }
    let mut child = Command::new(program)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| RunError::CannotStart(format!("{}: {e}", program.display())))?;
    let stdout = child.stdout.take().expect("stdout is piped");
    let stderr = child.stderr.take().expect("stderr is piped");
    let stderr_reader = std::thread::spawn(move || {
        let mut tail = String::new();
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            on_stderr(&line);
            tail.push_str(&line);
            tail.push('\n');
            if tail.len() > 2 * STDERR_KEEP {
                tail = keep_end(&tail, STDERR_KEEP);
            }
        }
        keep_end(&tail, STDERR_KEEP)
    });
    {
        let mut state = cancel.lock();
        if state.cancelled {
            // Cancelled between the check above and the start: stop it right away.
            let _ = child.kill();
        }
        state.child = Some(child);
    }

    for line in BufReader::new(stdout).lines().map_while(Result::ok) {
        on_stdout(&line);
    }

    let mut child = cancel
        .lock()
        .child
        .take()
        .expect("the child was stored above");
    let status = child
        .wait()
        .map_err(|e| RunError::CannotStart(e.to_string()))?;
    let stderr_tail = stderr_reader.join().unwrap_or_default();
    if cancel.is_cancelled() {
        return Err(RunError::Cancelled);
    }
    Ok(Finished {
        status,
        stderr_tail,
    })
}

/// The last `max` bytes of `text`, cut at a character boundary.
fn keep_end(text: &str, max: usize) -> String {
    let start = text.len().saturating_sub(max);
    let start = (start..=text.len())
        .find(|i| text.is_char_boundary(*i))
        .unwrap_or(text.len());
    text[start..].to_owned()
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

/// The last non-empty line of a tool's error output, links shortened.
pub fn last_line(stderr: &str) -> String {
    let line = stderr
        .lines()
        .rev()
        .find(|l| !l.trim().is_empty())
        .unwrap_or("no reason given")
        .trim();
    shorten_links(line)
}

#[cfg(test)]
pub(crate) mod fake {
    //! Stand-ins for the real tools: shell scripts in their own folder.

    use std::path::PathBuf;

    pub struct FakeTool {
        dir: PathBuf,
    }

    impl FakeTool {
        pub fn new(name: &str, script: &str) -> Self {
            let dir = std::env::temp_dir()
                .join(format!("lectern-fake-tool-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(&dir).unwrap();
            let path = dir.join("tool");
            std::fs::write(&path, format!("#!/bin/sh\n{script}\n")).unwrap();
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
            }
            Self { dir }
        }

        pub fn path(&self) -> PathBuf {
            self.dir.join("tool")
        }
    }

    impl Drop for FakeTool {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.dir);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn link_queries_are_cut_up_to_the_next_space_or_quote() {
        assert_eq!(
            shorten_links("a https://x/y?s=1 b 'https://z?k=2' c"),
            "a https://x/y?… b 'https://z?…' c"
        );
    }

    #[test]
    fn the_last_line_is_the_reason() {
        assert_eq!(
            last_line("x\nERROR: 403 https://a/b?sig=1\n\n"),
            "ERROR: 403 https://a/b?…"
        );
        assert_eq!(last_line(""), "no reason given");
    }

    #[test]
    fn only_the_end_of_long_output_is_kept() {
        assert_eq!(keep_end("abcdef", 3), "def");
        assert_eq!(keep_end("ab", 5), "ab");
        assert_eq!(keep_end("aéb", 2), "b");
    }

    #[test]
    fn a_cancelled_job_does_not_start_the_tool() {
        let cancel = Cancel::default();
        cancel.cancel();
        let result = run(Path::new("/unused"), &[], &cancel, |_| {}, |_| {});
        assert_eq!(result.unwrap_err(), RunError::Cancelled);
    }

    #[test]
    fn a_missing_program_cannot_start() {
        let result = run(
            Path::new("/no/such/tool"),
            &[],
            &Cancel::default(),
            |_| {},
            |_| {},
        );
        assert!(matches!(result.unwrap_err(), RunError::CannotStart(_)));
    }

    #[cfg(unix)]
    mod with_a_fake_tool {
        use super::super::fake::FakeTool;
        use super::super::*;
        use std::time::{Duration, Instant};

        #[test]
        fn output_lines_go_to_the_callbacks_and_the_error_tail_is_kept() {
            let tool = FakeTool::new("lines", "echo one\necho two\necho oops >&2\nexit 3");
            let mut lines = Vec::new();
            let err_lines = Arc::new(Mutex::new(Vec::new()));
            let seen = err_lines.clone();
            let finished = run(
                &tool.path(),
                &[],
                &Cancel::default(),
                |l| lines.push(l.to_owned()),
                move |l| seen.lock().unwrap().push(l.to_owned()),
            )
            .unwrap();
            assert_eq!(lines, ["one", "two"]);
            assert_eq!(*err_lines.lock().unwrap(), ["oops"]);
            assert_eq!(finished.stderr_tail, "oops\n");
            assert_eq!(finished.status.code(), Some(3));
        }

        #[test]
        fn cancel_stops_a_running_tool_quickly() {
            let tool = FakeTool::new("slow", "echo started\nexec sleep 30");
            let cancel = Cancel::default();
            let stopper = cancel.clone();
            let started = Instant::now();
            let result = run(&tool.path(), &[], &cancel, |_| stopper.cancel(), |_| {});
            assert_eq!(result.unwrap_err(), RunError::Cancelled);
            assert!(started.elapsed() < Duration::from_secs(10));
        }
    }
}
