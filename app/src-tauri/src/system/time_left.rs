//! How long a long step (the transcription, the model download) has left, from how fast it
//! went so far. In whole minutes, so the line never counts down by the second.

use std::time::{Duration, Instant};

/// No guess before this share of the work: the first percent swing too much.
const MIN_SHARE: f64 = 0.05;
/// No guess before this much time has passed, for the same reason.
const MIN_ELAPSED: Duration = Duration::from_secs(10);

/// When the step started, to guess the time left.
pub struct TimeLeft {
    /// When the step began.
    started: Instant,
}

impl TimeLeft {
    /// Starts counting now.
    pub fn start() -> Self {
        Self {
            started: Instant::now(),
        }
    }

    /// The minutes left at `share` of the work (0 to 1), rounded up; `None` too early to
    /// tell, or once done.
    pub fn minutes_at(&self, share: f64) -> Option<u32> {
        minutes_left(share, self.started.elapsed())
    }
}

/// The minutes left at `share` after `elapsed`, if the speed so far holds; rounded up.
fn minutes_left(share: f64, elapsed: Duration) -> Option<u32> {
    if share < MIN_SHARE || share >= 1.0 || elapsed < MIN_ELAPSED {
        return None;
    }
    let seconds = elapsed.as_secs_f64() * (1.0 - share) / share;
    Some((seconds / 60.0).ceil() as u32)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_time_left_follows_the_speed_so_far_in_whole_minutes() {
        let three_minutes = Duration::from_secs(180);
        assert_eq!(minutes_left(0.5, three_minutes), Some(3));
        assert_eq!(minutes_left(0.62, three_minutes), Some(2));
        assert_eq!(minutes_left(0.99, three_minutes), Some(1), "rounded up");
    }

    #[test]
    fn nothing_is_said_too_early_or_once_done() {
        assert_eq!(minutes_left(0.01, Duration::from_secs(600)), None);
        assert_eq!(minutes_left(0.5, Duration::from_secs(3)), None);
        assert_eq!(minutes_left(1.0, Duration::from_secs(600)), None);
        assert_eq!(TimeLeft::start().minutes_at(0.5), None);
    }
}
