//! One job at a time: the running job's Cancel, shared between the commands.

use std::sync::Mutex;

use crate::system::process::Cancel;

/// The job that is running, if any.
#[derive(Default)]
pub struct Jobs(Mutex<Option<Cancel>>);

impl Jobs {
    /// Registers a new job, or refuses if one is already running.
    pub fn begin(&self) -> Result<Cancel, String> {
        let mut running = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if running.is_some() {
            return Err("a job is already running".into());
        }
        let cancel = Cancel::default();
        *running = Some(cancel.clone());
        Ok(cancel)
    }

    /// Makes room for the next job.
    pub fn end(&self) {
        *self.0.lock().unwrap_or_else(|e| e.into_inner()) = None;
    }

    /// Stops the running job, if any.
    pub fn cancel(&self) {
        if let Some(cancel) = self.0.lock().unwrap_or_else(|e| e.into_inner()).as_ref() {
            cancel.cancel();
        }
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
    fn cancelling_with_no_job_does_nothing() {
        Jobs::default().cancel();
    }
}
