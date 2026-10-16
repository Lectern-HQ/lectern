//! What the app does when it quits. A quit ends the process without dropping what the job
//! thread holds, so its cookie file would stay on disk unless it is removed here.

use std::time::Duration;

use crate::jobs::Jobs;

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

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicBool, Ordering};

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
    fn quitting_with_no_job_removes_the_cookie_files_at_once() {
        let mut removed = false;
        clean_up(&Jobs::default(), || removed = true);
        assert!(removed);
    }
}
