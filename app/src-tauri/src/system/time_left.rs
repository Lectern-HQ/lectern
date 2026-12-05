//! How long a long step (the transcription, the model download) has left, from how fast it
//! went since its first progress report. What ran before that report (loading a model,
//! whisper.cpp's voice detection over the whole recording) moved no share, so it is not
//! counted as speed. In whole minutes, so the line never counts down by the second.

use std::time::{Duration, Instant};

/// No guess before the work moved this share since the first report: the first percent
/// swing too much.
const MIN_SHARE: f64 = 0.05;
/// No guess before this much time has passed since the first report, for the same reason.
const MIN_ELAPSED: Duration = Duration::from_secs(10);

/// Where a step was at its first progress report, to guess the time left from there.
#[derive(Default)]
pub struct TimeLeft {
    /// The share (0 to 1) of the first report, and when it came; `None` before it.
    first: Option<(f64, Instant)>,
}

impl TimeLeft {
    /// The minutes left at `share` of the work (0 to 1), rounded up; `None` too early to
    /// tell, or once done. The first call is where the speed is measured from.
    pub fn minutes_at(&mut self, share: f64) -> Option<u32> {
        self.minutes_then(share, Instant::now())
    }

    /// [`Self::minutes_at`] with `share` reached at `now`.
    fn minutes_then(&mut self, share: f64, now: Instant) -> Option<u32> {
        let (first_share, first_at) = *self.first.get_or_insert((share, now));
        minutes_left(first_share, share, now.saturating_duration_since(first_at))
    }
}

/// The minutes left at `share`, if the speed since `first_share`, `elapsed` ago, holds;
/// rounded up.
fn minutes_left(first_share: f64, share: f64, elapsed: Duration) -> Option<u32> {
    let moved = share - first_share;
    if moved < MIN_SHARE || share >= 1.0 || elapsed < MIN_ELAPSED {
        return None;
    }
    let seconds = elapsed.as_secs_f64() * (1.0 - share) / moved;
    Some((seconds / 60.0).ceil() as u32)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// `seconds` after `start`.
    fn at(start: Instant, seconds: u64) -> Instant {
        start + Duration::from_secs(seconds)
    }

    #[test]
    fn the_time_left_follows_the_speed_since_the_first_report_in_whole_minutes() {
        let three_minutes = Duration::from_secs(180);
        assert_eq!(minutes_left(0.0, 0.5, three_minutes), Some(3));
        assert_eq!(minutes_left(0.0, 0.62, three_minutes), Some(2));
        assert_eq!(
            minutes_left(0.0, 0.99, three_minutes),
            Some(1),
            "rounded up"
        );
        assert_eq!(minutes_left(0.25, 0.5, three_minutes), Some(6));
    }

    #[test]
    fn nothing_is_said_too_early_or_once_done() {
        let ten_minutes = Duration::from_secs(600);
        assert_eq!(minutes_left(0.0, 0.01, ten_minutes), None);
        assert_eq!(
            minutes_left(0.3, 0.34, ten_minutes),
            None,
            "too little since the first report"
        );
        assert_eq!(minutes_left(0.0, 0.5, Duration::from_secs(3)), None);
        assert_eq!(minutes_left(0.0, 1.0, ten_minutes), None);
        assert_eq!(
            TimeLeft::default().minutes_at(0.5),
            None,
            "the first report"
        );
    }

    /// Luca's Windows test: a 96 min lecture on an RTX 2080 (Vulkan). whisper.cpp spent
    /// about 92 s loading and finding the speech before its first percent, then
    /// transcribed the whole lecture in about 3 min. Timed from the step's start, 5% said
    /// "About 32 min left".
    #[test]
    fn a_fast_graphics_chip_is_timed_from_its_first_percent_not_from_its_silent_start() {
        let start = Instant::now();
        assert_eq!(
            minutes_left(0.0, 0.05, Duration::from_secs(101)),
            Some(32),
            "the old clock"
        );
        let mut clock = TimeLeft::default();
        assert_eq!(
            clock.minutes_then(0.01, at(start, 92)),
            None,
            "the first percent"
        );
        assert_eq!(
            clock.minutes_then(0.05, at(start, 101)),
            None,
            "too little to tell"
        );
        assert_eq!(clock.minutes_then(0.07, at(start, 103)), Some(3));
        assert_eq!(clock.minutes_then(0.5, at(start, 182)), Some(2));
        assert_eq!(clock.minutes_then(0.95, at(start, 263)), Some(1));
    }
}
