//! One job at a time: the running job's Cancel, shared between the commands and the quit
//! handler.

use std::sync::{Condvar, Mutex, MutexGuard};
use std::time::Duration;

use crate::system::lock::{lock, recover};
use crate::system::process::Cancel;

/// The job that is running, if any.
#[derive(Default)]
pub struct Jobs {
    /// The running job's Cancel, if a job is running.
    running: Mutex<Option<Cancel>>,
    /// Signalled when the running job ends.
    ended: Condvar,
}

impl Jobs {
    /// Registers a new job, or refuses if one is already running.
    pub fn begin(&self) -> Result<Cancel, String> {
        let mut running = self.lock();
        if running.is_some() {
            return Err("a job is already running".into());
        }
        let cancel = Cancel::default();
        *running = Some(cancel.clone());
        Ok(cancel)
    }

    /// Makes room for the next job.
    pub fn end(&self) {
        *self.lock() = None;
        self.ended.notify_all();
    }

    /// Whether a job or a model download is running.
    pub fn is_busy(&self) -> bool {
        self.lock().is_some()
    }

    /// Stops the running job, if any.
    pub fn cancel(&self) {
        if let Some(cancel) = self.lock().as_ref() {
            cancel.cancel();
        }
    }

    /// Stops the running job and waits up to `time` for it to end, so its tools have exited
    /// and its files are gone. True when no job is left running.
    pub fn stop_and_wait(&self, time: Duration) -> bool {
        self.cancel();
        let waited = self
            .ended
            .wait_timeout_while(self.lock(), time, |running| running.is_some());
        let (running, _) = recover(waited);
        running.is_none()
    }

    /// The running job, also after a thread panicked while holding it.
    fn lock(&self) -> MutexGuard<'_, Option<Cancel>> {
        lock(&self.running)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_one_job_runs_at_a_time() {
        let jobs = Jobs::default();
        let first = jobs.begin().unwrap();
        assert_eq!(jobs.begin().unwrap_err(), "a job is already running");
        jobs.cancel();
        assert!(first.is_cancelled());
        jobs.end();
        assert!(!jobs.begin().unwrap().is_cancelled());
    }

    #[test]
    fn stopping_waits_until_the_job_has_ended() {
        let jobs = std::sync::Arc::new(Jobs::default());
        let cancel = jobs.begin().unwrap();
        let worker = {
            let jobs = jobs.clone();
            std::thread::spawn(move || {
                while cancel.wait(Duration::from_millis(10)) {}
                jobs.end();
            })
        };
        assert!(jobs.stop_and_wait(Duration::from_secs(5)));
        worker.join().unwrap();
    }

    #[test]
    fn stopping_gives_up_after_the_time() {
        let jobs = Jobs::default();
        let _stuck = jobs.begin().unwrap();
        assert!(!jobs.stop_and_wait(Duration::from_millis(20)));
        assert!(Jobs::default().stop_and_wait(Duration::ZERO));
    }

    #[test]
    fn cancelling_with_no_job_does_nothing() {
        Jobs::default().cancel();
    }
}
