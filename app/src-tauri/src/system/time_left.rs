//! How long a long step (the transcription, the model download) has left, from how fast it
//! went so far. In whole minutes, so the line never counts down by the second.
//!
//! The clock starts at the first share reported, not when the step starts: work done before
//! (an earlier download's bytes) took no time now, and a silent start (whisper.cpp's voice
//! detection, which reports nothing) would make the first guess far too long.

use std::time::{Duration, Instant};

/// No guess before this share of the work: the first percent swing too much.
const MIN_SHARE: f64 = 0.05;
/// No guess before this much time has passed, for the same reason.
const MIN_ELAPSED: Duration = Duration::from_secs(10);

/// The first share reported and when, to guess the time left from the speed since then.
#[derive(Default)]
pub struct TimeLeft {
    /// When the first share was reported, and that share.
    first: Option<(Instant, f64)>,
}

impl TimeLeft {
    /// The minutes left at `share` of the work (0 to 1), rounded up; `None` too early to
    /// tell, or once done. The first call starts the clock.
    pub fn minutes_at(&mut self, share: f64) -> Option<u32> {
        let (at, first) = *self.first.get_or_insert((Instant::now(), share));
        minutes_left(share_since(first, share), at.elapsed())
    }
}

/// The share of what was left at the `first` share that is done at `share`.
fn share_since(first: f64, share: f64) -> f64 {
    let left = 1.0 - first;
    if left <= 0.0 {
        return 1.0;
    }
    (share - first).max(0.0) / left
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
        assert_eq!(TimeLeft::default().minutes_at(0.5), None);
    }

    #[test]
    fn only_the_work_since_the_first_share_counts() {
        assert_eq!(share_since(0.5, 0.75), 0.5);
        assert_eq!(share_since(0.0, 0.25), 0.25);
        assert_eq!(share_since(1.0, 1.0), 1.0);
        assert_eq!(share_since(0.5, 0.4), 0.0, "never below nothing");
    }

    #[test]
    fn the_clock_starts_at_the_first_share() {
        let mut clock = TimeLeft::default();
        assert_eq!(clock.minutes_at(0.3), None);
        let (_, first) = clock.first.unwrap();
        assert_eq!(first, 0.3);
        assert_eq!(
            clock.minutes_at(0.9),
            None,
            "too soon after the first share"
        );
        assert_eq!(clock.first.unwrap().1, 0.3, "the first share is kept");
    }
}
