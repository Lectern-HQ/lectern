//! What the app does when it quits. While work runs, the window is asked first, so a
//! transcription is never thrown away without the user's word. A quit ends the process
//! without dropping what the job thread holds, so its cookie file would stay on disk unless
//! it is removed here. A crash or a forced end cannot be caught, so the app also removes, at
//! start, what an earlier run left behind.

use std::time::Duration;

use crate::jobs::Jobs;
use crate::listener::Listener;

/// The window's channel for "the user wants to quit while work runs", once it listens.
pub type QuitWatch = Listener<()>;

/// Whether a quit must wait for the user: work runs, and the window was asked to confirm.
/// With nothing running, or no window to ask, the app quits at once.
pub fn ask_first(jobs: &Jobs, watch: &QuitWatch) -> bool {
    jobs.is_busy() && watch.send(())
}

/// How long a quit waits for the running job to stop.
const STOP_WAIT: Duration = Duration::from_secs(5);

/// Stops the running job, then removes the cookie files with `remove` (in the app,
/// `lectern_cookie_reader::remove_work_folders`). The job is stopped first because yt-dlp
/// rewrites its cookie file when it exits, and fails if the folder is already gone.
pub fn clean_up<T>(jobs: &Jobs, remove: impl FnOnce() -> T) {
    // If the job did not stop in time, the files are removed anyway: the process is
    // ending, and a cookie file must not outlive it.
    jobs.stop_and_wait(STOP_WAIT);
    remove();
}

/// At start, before any cookie is read: removes the cookie folders an earlier run left
/// when it crashed or was ended (`remove_leftovers`), then has this run's folders removed
/// if a signal ends the app (`on_signals`). In the app, `lectern_cookie_reader`'s
/// `remove_leftovers` and `clean_up_on_signals`; the app handles no signal itself. If the
/// signal clean-up cannot be installed, the app still starts: a quit removes the folders.
pub fn clean_up_at_start<T>(
    remove_leftovers: impl FnOnce() -> T,
    on_signals: impl FnOnce() -> std::io::Result<()>,
) {
    remove_leftovers();
    if let Err(reason) = on_signals() {
        eprintln!("Cookie files will not be removed if the app is ended by a signal: {reason}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicBool, Ordering};
    use tauri::ipc::Channel;

    #[test]
    fn quitting_stops_the_job_before_removing_the_cookie_files() {
        let jobs = Jobs::default();
        let cancel = jobs.begin().unwrap();
        let ended = AtomicBool::new(false);
        let mut removed_after_end = None;
        // Ends the job as soon as it is cancelled, as the job thread does.
        std::thread::scope(|scope| {
            scope.spawn(|| {
                while cancel.wait(Duration::from_millis(10)) {}
                ended.store(true, Ordering::SeqCst);
                jobs.end();
            });
            clean_up(&jobs, || {
                removed_after_end = Some(ended.load(Ordering::SeqCst))
            });
        });
        assert_eq!(removed_after_end, Some(true));
    }

    #[test]
    fn a_quit_waits_for_the_user_only_while_work_runs_and_the_window_listens() {
        let jobs = Jobs::default();
        let watch = QuitWatch::default();
        assert!(!ask_first(&jobs, &watch), "idle: quit at once");
        let _job = jobs.begin().unwrap();
        assert!(!ask_first(&jobs, &watch), "no window to ask");
        let asked = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let count = asked.clone();
        watch.watch(Channel::new(move |_| {
            count.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            Ok(())
        }));
        assert!(ask_first(&jobs, &watch));
        assert_eq!(asked.load(std::sync::atomic::Ordering::SeqCst), 1);
        jobs.end();
        assert!(!ask_first(&jobs, &watch), "the work ended: quit at once");
    }

    #[test]
    fn quitting_with_no_job_removes_the_cookie_files_at_once() {
        let mut removed = false;
        clean_up(&Jobs::default(), || removed = true);
        assert!(removed);
    }

    #[test]
    fn at_start_old_cookie_folders_go_before_the_signal_clean_up_is_installed() {
        let steps = std::cell::RefCell::new(Vec::new());
        clean_up_at_start(
            || steps.borrow_mut().push("leftovers"),
            || {
                steps.borrow_mut().push("signals");
                Ok(())
            },
        );
        assert_eq!(*steps.borrow(), ["leftovers", "signals"]);
    }

    #[test]
    fn the_app_starts_even_if_the_signal_clean_up_cannot_be_installed() {
        let mut removed = false;
        clean_up_at_start(
            || removed = true,
            || Err(std::io::Error::other("no signals")),
        );
        assert!(removed);
    }
}
