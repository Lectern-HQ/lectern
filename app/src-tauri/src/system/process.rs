//! Running one tool (yt-dlp, ffmpeg, whisper.cpp): start it in the job's work folder with
//! only the allowed settings, read its output line by line, keep the end of its error
//! output for the failure message, and stop it when the user cancels.
//!
//! Each tool starts as the leader of its own process group, and Cancel stops the whole
//! group: yt-dlp runs as a launcher that starts the real yt-dlp as its child, and stopping
//! only the launcher left the child downloading.

use std::io::{BufRead, BufReader};
use std::path::Path;
use std::process::{Child, Command, ExitStatus, Stdio};
use std::sync::Arc;

use parking_lot::Mutex;
use std::time::{Duration, Instant};

/// Keep only the end of a tool's error output: the reason is in the last lines.
const STDERR_KEEP: usize = 4096;

/// How often a wait checks whether the user pressed Cancel: the one interval for every
/// wait that can be cancelled.
const CANCEL_CHECK: Duration = Duration::from_millis(100);

/// How long a tool gets to stop after Cancel asks it to, before it is killed: enough for
/// yt-dlp's launcher to stop its child and delete its unpacked copy, and well under the
/// time a quit waits for the job.
const STOP_GRACE: Duration = Duration::from_secs(2);

/// What the operating system says when the disk is full, in lower case: macOS and Linux,
/// then Windows.
const DISK_FULL: &[&str] = &[
    "no space left on device",
    "there is not enough space on the disk",
];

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
    /// The Cancel of the part of the job that runs now, if it has one of its own
    /// ([`Cancel::part`]).
    part: Option<Cancel>,
}

impl Cancel {
    /// A Cancel for one part of the job, in place of any earlier part's: pressing it stops
    /// that part only, and pressing this one stops the part too. Already pressed if this one
    /// is, so no part starts after it.
    pub fn part(&self) -> Self {
        let part = Self::default();
        let mut state = self.0.lock();
        part.0.lock().cancelled = state.cancelled;
        state.part = Some(part.clone());
        part
    }

    /// Stops the running tool, if any, and every later step. The tool's group is asked to
    /// stop first, and killed if anything of it is left after [`STOP_GRACE`].
    pub fn cancel(&self) {
        let mut state = self.0.lock();
        state.cancelled = true;
        if let Some(part) = &state.part {
            part.cancel();
        }
        if let Some(child) = state.child.as_mut() {
            signal_group(child, Stop::Ask);
            let cancel = self.clone();
            std::thread::spawn(move || cancel.kill_after(STOP_GRACE));
        }
    }

    /// Kills what is left of the running tool's group after `grace`. Once [`run`] has
    /// taken the tool back to collect its exit, it is no longer here, and [`run`] kills
    /// the group itself.
    fn kill_after(&self, grace: Duration) {
        std::thread::sleep(grace);
        if let Some(child) = self.0.lock().child.as_mut() {
            signal_group(child, Stop::Kill);
        }
    }

    /// Whether the user pressed Cancel.
    pub fn is_cancelled(&self) -> bool {
        self.0.lock().cancelled
    }

    /// The output of `work`, or `None` as soon as the user presses Cancel: the async
    /// counterpart of [`Cancel::wait`], for a download that awaits the network.
    pub async fn or<T>(&self, work: impl std::future::Future<Output = T>) -> Option<T> {
        tokio::select! {
            output = work => Some(output),
            () = self.pressed() => None,
        }
    }

    /// Ends once the user has pressed Cancel.
    async fn pressed(&self) {
        while !self.is_cancelled() {
            tokio::time::sleep(CANCEL_CHECK).await;
        }
    }

    /// Waits `time` unless the user presses Cancel first. Returns `false` if cancelled.
    pub fn wait(&self, time: Duration) -> bool {
        let end = Instant::now() + time;
        while !self.is_cancelled() {
            let left = end.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return true;
            }
            std::thread::sleep(left.min(CANCEL_CHECK));
        }
        false
    }
}

/// Why a tool did not do its work. The one error for every step that runs a tool; a step
/// with reasons of its own (the download) wraps it.
#[derive(Debug, PartialEq, Eq)]
pub enum ToolError {
    /// The user pressed Cancel.
    Cancelled,
    /// The program could not be started.
    CannotStart {
        /// The program's name, for example `ffmpeg`.
        tool: String,
        /// The reason from the operating system.
        reason: String,
    },
    /// The disk is full.
    DiskFull,
    /// The tool stopped with an error.
    Stopped {
        /// The program's name, for example `ffmpeg`.
        tool: String,
        /// The last line of its error output, links shortened.
        reason: String,
    },
}

impl std::fmt::Display for ToolError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ToolError::Cancelled => write!(f, "cancelled"),
            ToolError::CannotStart { tool, reason } => {
                write!(f, "{tool} could not start: {reason}")
            }
            ToolError::DiskFull => write!(f, "the disk is full"),
            ToolError::Stopped { tool, reason } => write!(f, "{tool} stopped: {reason}"),
        }
    }
}

impl std::error::Error for ToolError {}

/// How a tool ended.
#[derive(Debug)]
pub struct Finished {
    /// The program's exit status.
    pub status: ExitStatus,
    /// The last few kilobytes of its error output.
    pub stderr_tail: String,
}

/// A tool's program and the job's work folder it runs in.
#[derive(Debug, Clone, Copy)]
pub struct Program<'a> {
    /// The program, by its full path.
    pub path: &'a Path,
    /// The job's private work folder: the tool's current, home and temporary folder.
    pub work_dir: &'a Path,
}

/// Runs `program` with `args` and fails if it ends with an error, read with [`failure`].
/// For a step that reads the tool's error output itself, see [`run`].
pub fn run_to_success(
    program: Program,
    args: &[String],
    cancel: &Cancel,
    on_stdout: impl FnMut(&str),
    on_stderr: impl FnMut(&str) + Send + 'static,
) -> Result<Finished, ToolError> {
    let finished = run(program, args, cancel, on_stdout, on_stderr)?;
    if !finished.status.success() {
        return Err(failure(program.path, &finished.stderr_tail));
    }
    Ok(finished)
}

/// Runs `program` with `args`. Each line it writes to its output goes to `on_stdout`, each
/// line of its error output to `on_stderr` (which runs on another thread). Fails only when
/// it cannot start or the user cancels; how it ended is in [`Finished`].
pub fn run(
    program: Program,
    args: &[String],
    cancel: &Cancel,
    on_stdout: impl FnMut(&str),
    mut on_stderr: impl FnMut(&str) + Send + 'static,
) -> Result<Finished, ToolError> {
    if cancel.is_cancelled() {
        return Err(ToolError::Cancelled);
    }
    let cannot_start = |e: std::io::Error| ToolError::CannotStart {
        tool: tool_name(program.path),
        reason: e.to_string(),
    };
    let mut child = command(program)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(cannot_start)?;
    let stdout = child.stdout.take().expect("stdout is piped");
    let stderr = child.stderr.take().expect("stderr is piped");
    let stderr_reader = std::thread::spawn(move || read_stderr(stderr, &mut on_stderr));
    hand_to_cancel(cancel, child);

    read_lines(stdout, on_stdout);

    let mut child = cancel
        .0
        .lock()
        .child
        .take()
        .expect("the child was stored above");
    if cancel.is_cancelled() {
        // What is left of the group after its output closed. Its leader is not collected
        // yet, so the group's id cannot have been given to another program.
        signal_group(&mut child, Stop::Kill);
    }
    let status = child.wait().map_err(cannot_start)?;
    let stderr_tail = stderr_reader.join().unwrap_or_default();
    if cancel.is_cancelled() {
        return Err(ToolError::Cancelled);
    }
    Ok(Finished {
        status,
        stderr_tail,
    })
}

/// The command that starts `program`: in its work folder, with only the allowed settings
/// ([`super::tool_env`]), as the leader of its own process group, at the lower priority,
/// with no console window. The one place a tool is started.
fn command(program: Program) -> Command {
    let mut command = Command::new(program.path);
    super::tool_env::isolate(&mut command, program.work_dir);
    own_group(&mut command);
    no_window(&mut command);
    super::priority::lower(&mut command);
    command
}

/// Passes each line of a tool's output to `on_line`, without its line end. Bytes that are
/// not UTF-8 (a tag in Latin-1, a name in Windows' code page) are replaced, so reading never
/// stops early and the pipe is always drained.
fn read_lines(output: impl std::io::Read, mut on_line: impl FnMut(&str)) {
    let mut reader = BufReader::new(output);
    let mut bytes = Vec::new();
    while reader
        .read_until(b'\n', &mut bytes)
        .is_ok_and(|read| read > 0)
    {
        let text = String::from_utf8_lossy(&bytes);
        on_line(text.trim_end_matches(['\n', '\r']));
        bytes.clear();
    }
}

/// Reads a tool's error output with [`read_lines`] and returns its last [`STDERR_KEEP`]
/// bytes for the failure message.
fn read_stderr(stderr: impl std::io::Read, on_line: &mut impl FnMut(&str)) -> String {
    let mut tail = String::new();
    read_lines(stderr, |line| {
        on_line(line);
        tail.push_str(line);
        tail.push('\n');
        if tail.len() > 2 * STDERR_KEEP {
            tail = keep_end(&tail, STDERR_KEEP);
        }
    });
    keep_end(&tail, STDERR_KEEP)
}

/// Gives the started `child` to `cancel`, so Cancel can stop it. If the user cancelled
/// between the check before the start and now, it is stopped right away.
fn hand_to_cancel(cancel: &Cancel, mut child: std::process::Child) {
    let mut state = cancel.0.lock();
    if state.cancelled {
        signal_group(&mut child, Stop::Kill);
    }
    state.child = Some(child);
}

/// How Cancel stops a tool's group.
#[derive(Debug, Clone, Copy)]
enum Stop {
    /// Asks it to stop (`SIGTERM`), so yt-dlp's launcher can stop its child and clean up.
    Ask,
    /// Kills it (`SIGKILL`).
    Kill,
}

/// Makes `command` start its program as the leader of a new process group, so Cancel
/// reaches the programs it starts too.
#[cfg(unix)]
fn own_group(command: &mut Command) -> &mut Command {
    use std::os::unix::process::CommandExt;
    command.process_group(0)
}

/// Windows support comes with the Windows build; until then Cancel stops only the tool.
#[cfg(not(unix))]
fn own_group(command: &mut Command) -> &mut Command {
    command
}

/// Windows' `CREATE_NO_WINDOW` process creation flag. `windows-sys` has it only behind its
/// `Win32_System_Threading` feature, which Lectern does not enable.
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// The process creation flags every tool starts with on Windows: no console window.
/// Lectern has no console for a tool to share, so Windows would open one for each tool.
#[cfg(windows)]
fn creation_flags() -> u32 {
    CREATE_NO_WINDOW
}

/// Makes `command` start its program with no console window. Its output is still read
/// through the pipes.
#[cfg(windows)]
fn no_window(command: &mut Command) -> &mut Command {
    use std::os::windows::process::CommandExt;
    command.creation_flags(creation_flags())
}

/// Only Windows opens a console window for a tool.
#[cfg(not(windows))]
fn no_window(command: &mut Command) -> &mut Command {
    command
}

/// Sends `stop` to every process in the group `child` leads.
#[cfg(unix)]
fn signal_group(child: &mut Child, stop: Stop) {
    use rustix::process::{Pid, Signal, kill_process_group};
    let signal = match stop {
        Stop::Ask => Signal::TERM,
        Stop::Kill => Signal::KILL,
    };
    // The group may have ended on its own just now; nothing left to stop then.
    let _ = kill_process_group(Pid::from_child(child), signal);
}

/// Windows support comes with the Windows build; until then the tool alone is killed.
#[cfg(not(unix))]
fn signal_group(child: &mut Child, _stop: Stop) {
    // The tool may have ended on its own just now; nothing left to stop then.
    let _ = child.kill();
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

/// Why `program` failed, from the end of its error output. The whole tail is searched for
/// a full disk, because tools such as ffmpeg end with a general line ("Conversion failed!")
/// under the real reason.
pub fn failure(program: &Path, stderr: &str) -> ToolError {
    if says_disk_full(stderr) {
        ToolError::DiskFull
    } else {
        ToolError::Stopped {
            tool: tool_name(program),
            reason: last_line(stderr),
        }
    }
}

/// The program's name for messages: its file name without folder or `.exe`.
fn tool_name(program: &Path) -> String {
    program.file_stem().map_or_else(
        || program.display().to_string(),
        |n| n.to_string_lossy().into_owned(),
    )
}

/// Whether `text` (a tool's error output or an error message) says the disk is full.
pub fn says_disk_full(text: &str) -> bool {
    mentions_any(text, DISK_FULL)
}

/// Whether `text` contains one of `phrases`, ignoring case. `phrases` are lower case. The
/// one way the app recognises what a tool or the system says.
pub fn mentions_any(text: &str, phrases: &[&str]) -> bool {
    let lower = text.to_lowercase();
    phrases.iter().any(|phrase| lower.contains(phrase))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_parts_cancel_stops_only_that_part_and_the_whole_stops_every_part() {
        let whole = Cancel::default();
        let first = whole.part();
        first.cancel();
        assert!(first.is_cancelled());
        assert!(!whole.is_cancelled(), "the rest goes on");
        let second = whole.part();
        assert!(!second.is_cancelled());
        whole.cancel();
        assert!(second.is_cancelled());
        assert!(whole.part().is_cancelled(), "no part starts after it");
    }

    #[cfg(windows)]
    #[test]
    fn tools_start_with_no_console_window_on_windows() {
        assert_eq!(creation_flags() & 0x0800_0000, 0x0800_0000);
    }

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
    fn a_full_disk_is_found_above_the_last_line() {
        let ffmpeg =
            "[out#0/wav] Error writing trailer: No space left on device\nConversion failed!\n";
        let program = Path::new("/app/ffmpeg");
        assert_eq!(failure(program, ffmpeg), ToolError::DiskFull);
        assert!(says_disk_full("There is not enough space on the disk."));
        let stopped = failure(Path::new("/app/yt-dlp"), "ERROR: 403 https://a/b?sig=1\n");
        assert_eq!(
            stopped,
            ToolError::Stopped {
                tool: "yt-dlp".into(),
                reason: "ERROR: 403 https://a/b?…".into()
            }
        );
        assert_eq!(
            stopped.to_string(),
            "yt-dlp stopped: ERROR: 403 https://a/b?…"
        );
    }

    #[test]
    fn errors_name_the_tool() {
        let words: Vec<String> = [
            ToolError::Cancelled,
            ToolError::CannotStart {
                tool: "ffmpeg".into(),
                reason: "not found".into(),
            },
            ToolError::DiskFull,
        ]
        .iter()
        .map(ToString::to_string)
        .collect();
        assert_eq!(
            words,
            [
                "cancelled",
                "ffmpeg could not start: not found",
                "the disk is full"
            ]
        );
        assert_eq!(
            tool_name(Path::new("C:/app/whisper-cli.exe")),
            "whisper-cli"
        );
        assert_eq!(tool_name(Path::new("/")), "/");
    }

    #[test]
    fn a_wait_ends_on_time_or_at_cancel() {
        let cancel = Cancel::default();
        assert!(cancel.wait(Duration::ZERO));
        assert!(cancel.wait(Duration::from_millis(1)));
        let stopper = cancel.clone();
        let waiter = std::thread::spawn(move || cancel.wait(Duration::from_secs(30)));
        stopper.cancel();
        assert!(!waiter.join().unwrap());
    }

    #[test]
    fn error_output_is_read_to_its_end_past_bytes_that_are_not_utf8() {
        let mut lines = Vec::new();
        let tail = read_stderr(&b"title: Caf\xe9\nDuration: 1\n"[..], &mut |line| {
            lines.push(line.to_owned())
        });
        assert_eq!(lines, ["title: Caf\u{fffd}", "Duration: 1"]);
        assert_eq!(tail, "title: Caf\u{fffd}\nDuration: 1\n");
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
        let unused = Program {
            path: Path::new("/unused"),
            work_dir: Path::new("/unused"),
        };
        let result = run(unused, &[], &cancel, |_| {}, |_| {});
        assert_eq!(result.unwrap_err(), ToolError::Cancelled);
    }

    #[test]
    fn a_missing_program_cannot_start() {
        let missing = Program {
            path: Path::new("/no/such/tool"),
            work_dir: &std::env::temp_dir(),
        };
        let result = run(missing, &[], &Cancel::default(), |_| {}, |_| {});
        assert!(matches!(
            result.unwrap_err(),
            ToolError::CannotStart { tool, .. } if tool == "tool"
        ));
    }

    #[cfg(unix)]
    mod with_a_fake_tool {
        use super::super::*;
        use crate::testing::{FakeTool, TempFolder};

        #[test]
        fn output_lines_go_to_the_callbacks_and_the_error_tail_is_kept() {
            let tool = FakeTool::new("lines", "echo one\necho two\necho oops >&2\nexit 3");
            let mut lines = Vec::new();
            let err_lines = Arc::new(Mutex::new(Vec::new()));
            let seen = err_lines.clone();
            let finished = run(
                tool.program(),
                &[],
                &Cancel::default(),
                |l| lines.push(l.to_owned()),
                move |l| seen.lock().push(l.to_owned()),
            )
            .unwrap();
            assert_eq!(lines, ["one", "two"]);
            assert_eq!(*err_lines.lock(), ["oops"]);
            assert_eq!(finished.stderr_tail, "oops\n");
            assert_eq!(finished.status.code(), Some(3));
        }

        #[test]
        fn an_output_line_that_is_not_utf8_does_not_end_the_output() {
            let tool = FakeTool::new("latin1", "printf 'Jos\\351\\nnext\\n'");
            assert_eq!(
                output_of(&tool.path().to_string_lossy(), tool.program().work_dir),
                ["Jos\u{fffd}", "next"]
            );
        }

        /// Whether the process `pid` still runs.
        fn is_running(pid: &str) -> bool {
            std::process::Command::new("/bin/kill")
                .args(["-0", pid])
                .stderr(Stdio::null())
                .status()
                .unwrap()
                .success()
        }

        /// Runs `script`, which starts a child and prints its process id, presses Cancel
        /// once the id is printed, and returns how long the run took and whether the child
        /// is gone soon after.
        fn cancel_a_tool_with_a_child(name: &str, script: &str) -> (Duration, bool) {
            let tool = FakeTool::new(name, script);
            let cancel = Cancel::default();
            let stopper = cancel.clone();
            let mut child = String::new();
            let started = Instant::now();
            let result = run(
                tool.program(),
                &[],
                &cancel,
                |line| {
                    child = line.to_owned();
                    stopper.cancel();
                },
                |_| {},
            );
            let took = started.elapsed();
            assert_eq!(result.unwrap_err(), ToolError::Cancelled);
            (took, is_gone_soon(&child))
        }

        /// Whether the process `pid` is gone within a second. A killed child is cleaned up
        /// by the system shortly after its parent is gone.
        fn is_gone_soon(pid: &str) -> bool {
            (0..50).any(|_| {
                std::thread::sleep(Duration::from_millis(20));
                !is_running(pid)
            })
        }

        #[test]
        fn cancel_stops_the_tool_and_its_child_quickly() {
            let (took, gone) =
                cancel_a_tool_with_a_child("with-child", "sleep 30 &\necho $!\nwait");
            assert!(took < STOP_GRACE, "stopped by the polite signal");
            assert!(gone, "the child is stopped too");
        }

        #[test]
        fn a_child_that_ignores_the_polite_signal_is_killed_after_the_grace() {
            let script = "trap '' TERM\nsleep 30 &\necho $!\nwait";
            let (took, gone) = cancel_a_tool_with_a_child("stubborn-child", script);
            assert!(took >= STOP_GRACE, "it was given the grace first");
            // Well under the child's 30 s, so it was killed rather than left to end.
            assert!(took < STOP_GRACE + Duration::from_secs(20));
            assert!(gone, "the child is killed too");
        }

        #[test]
        fn what_is_left_once_the_output_closed_is_killed_at_once() {
            let script = "trap '' TERM\nsleep 30 >/dev/null 2>&1 &\necho $!\nexec >&- 2>&-\nwait";
            let (took, gone) = cancel_a_tool_with_a_child("closed-output", script);
            assert!(
                took < STOP_GRACE,
                "killed once its output closed, not after the grace"
            );
            assert!(gone, "the child is killed too");
        }

        #[test]
        fn a_tool_handed_over_after_cancel_is_killed_with_its_child() {
            let tool = FakeTool::new("late", "sleep 30 &\necho $!\nwait");
            let mut child = command(tool.program())
                .stdout(Stdio::piped())
                .spawn()
                .unwrap();
            let mut pid = String::new();
            BufReader::new(child.stdout.take().unwrap())
                .read_line(&mut pid)
                .unwrap();
            let cancel = Cancel::default();
            cancel.cancel();
            hand_to_cancel(&cancel, child);
            let mut child = cancel.0.lock().child.take().unwrap();
            assert!(!child.wait().unwrap().success(), "the tool was killed");
            assert!(is_gone_soon(pid.trim()), "the child is killed too");
        }

        #[test]
        fn a_tool_that_ends_with_an_error_fails_with_its_reason() {
            let tool = FakeTool::new("fails", "echo bad input >&2\nexit 1");
            let result = run_to_success(tool.program(), &[], &Cancel::default(), |_| {}, |_| {});
            assert_eq!(
                result.unwrap_err(),
                ToolError::Stopped {
                    tool: "tool".into(),
                    reason: "bad input".into()
                }
            );
            let ok = FakeTool::new("succeeds", "echo fine");
            let mut lines = Vec::new();
            run_to_success(
                ok.program(),
                &[],
                &Cancel::default(),
                |l| lines.push(l.to_owned()),
                |_| {},
            )
            .unwrap();
            assert_eq!(lines, ["fine"]);
        }

        /// The lines `program` writes, run in `work_dir`.
        fn output_of(program: &str, work_dir: &Path) -> Vec<String> {
            let mut lines = Vec::new();
            let program = Program {
                path: Path::new(program),
                work_dir,
            };
            run(
                program,
                &[],
                &Cancel::default(),
                |l| lines.push(l.to_owned()),
                |_| {},
            )
            .unwrap();
            lines
        }

        #[test]
        fn a_tool_sees_only_the_allowed_settings() {
            let work = TempFolder::new("tool-env");
            let settings = crate::system::tool_env::allowed(&work, std::env::var_os("LANG"));
            assert!(
                std::env::vars_os().any(|(name, _)| settings.iter().all(|(n, _)| name != *n)),
                "the tests run with settings a tool must not see"
            );
            let mut seen = output_of("/usr/bin/env", &work);
            seen.sort();
            let mut allowed: Vec<String> = settings
                .into_iter()
                .map(|(name, value)| format!("{name}={}", value.to_string_lossy()))
                .collect();
            allowed.sort();
            assert_eq!(seen, allowed);
        }

        #[test]
        fn a_tool_runs_in_the_work_folder() {
            let work = TempFolder::new("tool-cwd");
            let seen = output_of("/bin/pwd", &work);
            let expected = work.canonicalize().unwrap();
            assert_eq!(seen, [expected.display().to_string()]);
        }

        #[test]
        fn a_tool_runs_at_the_lower_priority() {
            let tool = FakeTool::new("nice", "ps -o nice= -p $$");
            let mut lines = Vec::new();
            run(
                tool.program(),
                &[],
                &Cancel::default(),
                |l| lines.push(l.trim().to_owned()),
                |_| {},
            )
            .unwrap();
            assert_eq!(lines, [crate::system::priority::TOOL_NICE.to_string()]);
        }
    }
}
