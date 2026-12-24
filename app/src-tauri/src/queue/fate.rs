//! What a failure means for the list: skip this lecture, or pause on it. The one place that
//! decides, with no default, so a new kind of failure must be sorted here.

use crate::job::JobFailure;

/// What the list does after a lecture failed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Fate {
    /// The lecture cannot be done, for a reason of its own: it goes to the list of those that
    /// did not work, and the rest go on.
    Skip,
    /// The next lectures would fail too, or it is not sure they would not: the list stops on
    /// this lecture and keeps it, so nothing is lost.
    Pause,
    /// The user stopped it: the lecture alone or the whole list.
    Stopped,
}

impl Fate {
    /// What `failure` means for the list.
    pub fn of(failure: &JobFailure) -> Self {
        match failure {
            JobFailure::UnsupportedSite
            | JobFailure::ProtectedStream
            | JobFailure::UnsupportedStream
            | JobFailure::TooBig { .. }
            | JobFailure::TooLong { .. }
            | JobFailure::NotFound { .. } => Fate::Skip,
            JobFailure::NotLoggedIn { .. }
            | JobFailure::NeedsAccess { .. }
            | JobFailure::BrowserOpen { .. }
            | JobFailure::AppBound { .. }
            | JobFailure::NotLoggedInInside { .. }
            | JobFailure::KeychainDenied { .. }
            | JobFailure::SessionExpired { .. }
            | JobFailure::InsideLoginExpired
            | JobFailure::Unreachable { .. }
            | JobFailure::DiskFull
            | JobFailure::NotEnoughSpace { .. }
            | JobFailure::FolderUnusable { .. }
            | JobFailure::ToolMissing { .. }
            | JobFailure::ProcessorTooOld
            | JobFailure::ModelMissing
            | JobFailure::ModelDownloadFailed { .. }
            | JobFailure::NoPlan
            | JobFailure::UpdateFailed { .. }
            // Anything not known to be the lecture's own; some of it may be the network too.
            | JobFailure::Other { .. } => Fate::Pause,
            JobFailure::Cancelled { .. } => Fate::Stopped,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_reason_of_the_lectures_own_skips_it() {
        let detail = String::new;
        for failure in [
            JobFailure::UnsupportedSite,
            JobFailure::ProtectedStream,
            JobFailure::UnsupportedStream,
            JobFailure::TooBig { max_bytes: 1 },
            JobFailure::TooLong { max_hours: 1 },
            JobFailure::NotFound {
                detail: detail(),
                files_deleted: false,
            },
        ] {
            assert_eq!(Fate::of(&failure), Fate::Skip, "{failure:?}");
        }
        for failure in [
            JobFailure::NotLoggedInInside { browser: None },
            JobFailure::InsideLoginExpired,
            JobFailure::KeychainDenied { browser: detail() },
            JobFailure::NeedsAccess { browser: detail() },
            JobFailure::BrowserOpen { browser: detail() },
            JobFailure::AppBound { browser: detail() },
            JobFailure::SessionExpired { browser: detail() },
            JobFailure::DiskFull,
            JobFailure::FolderUnusable { folder: detail() },
            JobFailure::ToolMissing { tool: detail() },
            JobFailure::ModelMissing,
            JobFailure::NoPlan,
            JobFailure::Unreachable {
                files_deleted: false,
            },
            JobFailure::other("yt-dlp stopped: ERROR: No video formats found!"),
        ] {
            assert_eq!(Fate::of(&failure), Fate::Pause, "{failure:?}");
        }
        assert_eq!(Fate::of(&JobFailure::cancelled()), Fate::Stopped);
    }
}
