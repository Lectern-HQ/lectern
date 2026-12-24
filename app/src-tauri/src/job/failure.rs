//! Why a job stopped, sent to the window tagged by `kind`. Every step's error is mapped to
//! one kind here, in one place. The kinds, what the window says for each and whether it
//! offers to try again are listed in `app/shared/failures.json`.

use serde::Serialize;

use crate::steps::audio::{AudioError, MAX_LECTURE_HOURS};
use crate::steps::download::{DownloadError, MAX_DOWNLOAD_BYTES};
use crate::steps::session::{LoginSource, Refusal, SessionError};
use crate::steps::transcribe::TranscribeError;
use crate::system::disk::NotEnoughSpace;
use crate::system::fetch::FetchError;
use crate::system::install::InstallError;
use crate::system::models::ModelsMissing;
use crate::system::process::ToolError;
use crate::system::tool_output::says_disk_full;
use crate::system::tools::ToolNotFound;
use crate::updates::download::UpdateError;
use crate::updates::{UpdateFailure, UpdateProblem};

/// Why a job stopped, tagged by `kind` in JSON.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum JobFailure {
    /// The chosen browser is not logged in to the lecture's site.
    NotLoggedIn {
        /// The lecture's site.
        host: String,
        /// The browser the user chose.
        browser: Option<String>,
        /// Browsers that could not be checked, by name.
        unreadable: Vec<String>,
        /// Browsers Lectern can check only with Full Disk Access, by name.
        needs_access: Vec<String>,
    },
    /// The system lets Lectern read the browser's login only with Full Disk Access.
    NeedsAccess {
        /// The browser logged in to the site.
        browser: String,
    },
    /// The running browser keeps its login locked; quitting it releases it.
    BrowserOpen {
        /// The browser logged in to the site.
        browser: String,
    },
    /// The browser keeps its login readable only by itself (app-bound encryption).
    AppBound {
        /// The browser logged in to the site.
        browser: String,
    },
    /// The user has not logged in to the site inside Lectern yet (`in_app_login`).
    NotLoggedInInside {
        /// The browser that was to be read but could not be; none when no browser is read.
        browser: Option<String>,
    },
    /// The user said no to the Keychain dialog.
    KeychainDenied {
        /// The browser whose key was asked for.
        browser: String,
    },
    /// The site sent the download to the university login, even after reading the session
    /// again.
    SessionExpired {
        /// The browser whose login has expired.
        browser: String,
    },
    /// The site refused the login made inside Lectern: it has expired.
    InsideLoginExpired,
    /// yt-dlp cannot read the lecture's site.
    UnsupportedSite,
    /// The recording is protected against downloading.
    ProtectedStream,
    /// The site sends the recording in a form the app does not download.
    UnsupportedStream,
    /// The recording's file is larger than the app downloads.
    TooBig {
        /// The largest file the app downloads, in bytes.
        max_bytes: u64,
    },
    /// The recording lasts, or says it lasts, longer than the app transcribes.
    TooLong {
        /// The longest recording the app transcribes, in hours.
        max_hours: u32,
    },
    /// The site has no such page (any more), or no recording yt-dlp can read on it.
    NotFound {
        /// What yt-dlp said, links shortened.
        detail: String,
        /// Whether the files the job made are known to be deleted.
        files_deleted: bool,
    },
    /// The lecture site could not be reached, or the connection to it was lost: no internet, or
    /// the site does not answer.
    Unreachable {
        /// Whether the files the job made are known to be deleted.
        files_deleted: bool,
    },
    /// The disk is full.
    DiskFull,
    /// The disk does not have room for the speech model or the recording's audio, checked
    /// before the download or the conversion.
    NotEnoughSpace {
        /// Bytes the download or the audio needs, with a margin.
        needed_bytes: u64,
        /// Bytes free.
        free_bytes: u64,
    },
    /// Transcripts cannot be saved in their folder: checked before the download, or found out as
    /// the transcript was saved.
    FolderUnusable {
        /// The folder, as the window shows it.
        folder: String,
    },
    /// A bundled tool is missing from the app.
    ToolMissing {
        /// The program's file name, for example `ffmpeg`.
        tool: String,
    },
    /// The processor is too old to run the speech model (an x86_64 one without AVX2).
    ProcessorTooOld,
    /// The speech model is not installed yet (the first run downloads it).
    ModelMissing,
    /// The speech model could not be downloaded; what was downloaded is kept for Retry.
    ModelDownloadFailed {
        /// What happened, in words without any link.
        detail: String,
    },
    /// No plan covers the lecture and the free lectures are used.
    NoPlan,
    /// The app's update could not be checked or installed (`updates::UpdateProblem`).
    UpdateFailed {
        /// Why, as the window words it.
        problem: UpdateProblem,
    },
    /// The user pressed Cancel.
    Cancelled {
        /// Whether a job had started and the files it made are known to be deleted.
        files_deleted: bool,
    },
    /// Anything else, in words from the step that failed. Never holds cookie values or
    /// signed links: the steps shorten links before they get here.
    Other {
        /// What happened.
        detail: String,
        /// Whether a job had started and the files it made are known to be deleted.
        files_deleted: bool,
    },
}

impl JobFailure {
    /// A failure with no kind of its own, described by `detail`.
    pub fn other(detail: impl std::fmt::Display) -> Self {
        JobFailure::Other {
            detail: detail.to_string(),
            files_deleted: false,
        }
    }

    /// The user pressed Cancel, and no file is known to be deleted.
    pub fn cancelled() -> Self {
        JobFailure::Cancelled {
            files_deleted: false,
        }
    }

    /// The failure of a job whose files are deleted, for the kinds whose text says so.
    pub fn with_files_deleted(self) -> Self {
        let files_deleted = true;
        match self {
            JobFailure::NotFound { detail, .. } => JobFailure::NotFound {
                detail,
                files_deleted,
            },
            JobFailure::Other { detail, .. } => JobFailure::Other {
                detail,
                files_deleted,
            },
            JobFailure::Unreachable { .. } => JobFailure::Unreachable { files_deleted },
            JobFailure::Cancelled { .. } => JobFailure::Cancelled { files_deleted },
            other => other,
        }
    }

    /// The download step's failure; `source` is where the login was read from.
    pub fn of_download(error: DownloadError, source: &LoginSource) -> Self {
        match (error, source) {
            (DownloadError::SessionExpired, LoginSource::Browser(browser)) => {
                JobFailure::SessionExpired {
                    browser: browser.clone(),
                }
            }
            (DownloadError::SessionExpired, LoginSource::Inside) => JobFailure::InsideLoginExpired,
            (DownloadError::UnsupportedSite, _) => JobFailure::UnsupportedSite,
            (DownloadError::ProtectedStream, _) => JobFailure::ProtectedStream,
            (DownloadError::UnsupportedStream, _) => JobFailure::UnsupportedStream,
            (DownloadError::TooBig, _) => JobFailure::TooBig {
                max_bytes: MAX_DOWNLOAD_BYTES,
            },
            (DownloadError::NotFound(e), _) => JobFailure::NotFound {
                detail: e.to_string(),
                files_deleted: false,
            },
            (DownloadError::Unreachable, _) => JobFailure::Unreachable {
                files_deleted: false,
            },
            (DownloadError::Tool(e), _) => e.into(),
            (other, _) => JobFailure::other(format!("the download failed: {other}")),
        }
    }

    /// The failure of writing in `folder`, as the window shows it, where transcripts are saved.
    pub fn of_saving(error: &std::io::Error, folder: &str) -> Self {
        if is_disk_full(error) {
            return JobFailure::DiskFull;
        }
        eprintln!("Transcripts cannot be saved in {folder}: {error}");
        JobFailure::FolderUnusable {
            folder: folder.into(),
        }
    }
}

/// Whether a file error means the disk is full.
pub fn is_disk_full(error: &std::io::Error) -> bool {
    error.kind() == std::io::ErrorKind::StorageFull || says_disk_full(&error.to_string())
}

impl From<SessionError> for JobFailure {
    fn from(error: SessionError) -> Self {
        match error {
            SessionError::NotLoggedIn {
                host,
                browser,
                unreadable,
                needs_access,
            } => JobFailure::NotLoggedIn {
                host,
                browser,
                unreadable,
                needs_access,
            },
            SessionError::Refused { browser, refusal } => match refusal {
                Refusal::NeedsAccess => JobFailure::NeedsAccess { browser },
                Refusal::BrowserOpen => JobFailure::BrowserOpen { browser },
                Refusal::AppBound => JobFailure::AppBound { browser },
                Refusal::KeychainDenied => JobFailure::KeychainDenied { browser },
            },
            SessionError::NotLoggedInInside { browser } => {
                JobFailure::NotLoggedInInside { browser }
            }
            other => JobFailure::other(other),
        }
    }
}

impl From<ToolError> for JobFailure {
    fn from(error: ToolError) -> Self {
        match error {
            ToolError::Cancelled => JobFailure::cancelled(),
            ToolError::DiskFull => JobFailure::DiskFull,
            other => JobFailure::other(other),
        }
    }
}

impl From<NotEnoughSpace> for JobFailure {
    fn from(error: NotEnoughSpace) -> Self {
        JobFailure::NotEnoughSpace {
            needed_bytes: error.needed,
            free_bytes: error.free,
        }
    }
}

impl From<AudioError> for JobFailure {
    fn from(error: AudioError) -> Self {
        match error {
            AudioError::TooLong => JobFailure::TooLong {
                max_hours: MAX_LECTURE_HOURS,
            },
            AudioError::NotEnoughSpace(e) => e.into(),
            AudioError::Tool(e) => e.into(),
        }
    }
}

impl From<TranscribeError> for JobFailure {
    fn from(error: TranscribeError) -> Self {
        match error {
            TranscribeError::Tool(e) => e.into(),
            TranscribeError::ProcessorTooOld => JobFailure::ProcessorTooOld,
            other => JobFailure::other(other),
        }
    }
}

impl From<ToolNotFound> for JobFailure {
    fn from(error: ToolNotFound) -> Self {
        JobFailure::ToolMissing {
            tool: error.tool.file_name(),
        }
    }
}

impl From<InstallError> for JobFailure {
    fn from(error: InstallError) -> Self {
        match error {
            InstallError::NotEnoughSpace(e) => e.into(),
            InstallError::Fetch(FetchError::Cancelled) => JobFailure::cancelled(),
            InstallError::Fetch(FetchError::File(e)) | InstallError::Folder(e)
                if is_disk_full(&e) =>
            {
                JobFailure::DiskFull
            }
            other => JobFailure::ModelDownloadFailed {
                detail: other.to_string(),
            },
        }
    }
}

impl From<ModelsMissing> for JobFailure {
    fn from(_: ModelsMissing) -> Self {
        JobFailure::ModelMissing
    }
}

impl From<UpdateError> for JobFailure {
    fn from(error: UpdateError) -> Self {
        match error {
            UpdateError::Cancelled => JobFailure::cancelled(),
            UpdateError::Failed(failure) => failure.into(),
            UpdateError::TooLarge => UpdateFailure::new(UpdateProblem::Other, error).into(),
        }
    }
}

impl From<UpdateFailure> for JobFailure {
    fn from(failure: UpdateFailure) -> Self {
        JobFailure::UpdateFailed {
            problem: failure.logged(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::system::tools::Tool;
    use serde_json::json;

    #[test]
    fn failures_are_sent_tagged_by_kind() {
        let not_logged_in = JobFailure::from(SessionError::NotLoggedIn {
            host: "a.ch".into(),
            browser: Some("Arc".into()),
            unreadable: vec!["Brave".into()],
            needs_access: vec!["Firefox".into()],
        });
        assert_eq!(
            serde_json::to_value(not_logged_in).unwrap(),
            json!({"kind": "notLoggedIn", "host": "a.ch", "browser": "Arc", "unreadable": ["Brave"], "needsAccess": ["Firefox"]})
        );
        let refused = |refusal| {
            let failure = JobFailure::from(SessionError::Refused {
                browser: "Arc".into(),
                refusal,
            });
            serde_json::to_value(failure).unwrap()
        };
        assert_eq!(
            refused(Refusal::NeedsAccess),
            json!({"kind": "needsAccess", "browser": "Arc"})
        );
        assert_eq!(refused(Refusal::BrowserOpen)["kind"], "browserOpen");
        assert_eq!(refused(Refusal::AppBound)["kind"], "appBound");
        assert_eq!(
            serde_json::to_value(JobFailure::from(SessionError::NotLoggedInInside {
                browser: Some("Dia".into())
            }))
            .unwrap(),
            json!({"kind": "notLoggedInInside", "browser": "Dia"})
        );
        assert_eq!(refused(Refusal::KeychainDenied)["kind"], "keychainDenied");
        assert_eq!(
            serde_json::to_value(JobFailure::other("x")).unwrap(),
            json!({"kind": "other", "detail": "x", "filesDeleted": false})
        );
        assert_eq!(
            serde_json::to_value(JobFailure::DiskFull).unwrap(),
            json!({"kind": "diskFull"})
        );
    }

    #[test]
    fn download_errors_map_to_their_kinds_with_the_browser() {
        let arc = LoginSource::Browser("Arc".into());
        let of = |e| JobFailure::of_download(e, &arc);
        assert_eq!(
            JobFailure::of_download(DownloadError::SessionExpired, &LoginSource::Inside),
            JobFailure::InsideLoginExpired
        );
        assert_eq!(
            of(DownloadError::SessionExpired),
            JobFailure::SessionExpired {
                browser: "Arc".into()
            }
        );
        assert_eq!(
            of(DownloadError::UnsupportedSite),
            JobFailure::UnsupportedSite
        );
        assert_eq!(
            of(DownloadError::ProtectedStream),
            JobFailure::ProtectedStream
        );
        assert_eq!(
            of(DownloadError::Tool(ToolError::DiskFull)),
            JobFailure::DiskFull
        );
        assert_eq!(
            of(DownloadError::Tool(ToolError::Cancelled)),
            JobFailure::cancelled()
        );
        assert_eq!(
            of(DownloadError::Tool(ToolError::Stopped {
                tool: "yt-dlp".into(),
                reason: "ERROR: 404".into()
            })),
            JobFailure::other("yt-dlp stopped: ERROR: 404")
        );
        assert_eq!(
            serde_json::to_value(of(DownloadError::NotFound(ToolError::Stopped {
                tool: "yt-dlp".into(),
                reason: "ERROR: HTTP Error 404".into()
            })))
            .unwrap(),
            json!({"kind": "notFound", "detail": "yt-dlp stopped: ERROR: HTTP Error 404", "filesDeleted": false})
        );
        assert_eq!(
            serde_json::to_value(of(DownloadError::Unreachable)).unwrap(),
            json!({"kind": "unreachable", "filesDeleted": false})
        );
        assert_eq!(
            of(DownloadError::UnsupportedStream),
            JobFailure::UnsupportedStream
        );
        assert_eq!(
            serde_json::to_value(of(DownloadError::TooBig)).unwrap(),
            json!({"kind": "tooBig", "maxBytes": 12_000_000_000_u64})
        );
        assert_eq!(
            of(DownloadError::NoFile),
            JobFailure::other("the download failed: yt-dlp did not say where it saved the file")
        );
    }

    #[test]
    fn only_the_kinds_whose_text_says_so_keep_that_the_files_are_deleted() {
        let deleted = |f: JobFailure| serde_json::to_value(f.with_files_deleted()).unwrap();
        assert_eq!(deleted(JobFailure::other("x"))["filesDeleted"], true);
        let gone = JobFailure::NotFound {
            detail: "x".into(),
            files_deleted: false,
        };
        assert_eq!(deleted(gone)["filesDeleted"], true);
        let unreachable = JobFailure::Unreachable {
            files_deleted: false,
        };
        assert_eq!(deleted(unreachable)["filesDeleted"], true);
        assert_eq!(deleted(JobFailure::cancelled())["filesDeleted"], true);
        assert_eq!(
            JobFailure::DiskFull.with_files_deleted(),
            JobFailure::DiskFull
        );
    }

    #[test]
    fn step_errors_map_to_their_kinds() {
        assert_eq!(
            JobFailure::from(SessionError::Cookies("denied".into())),
            JobFailure::other("your login could not be read: denied")
        );
        assert_eq!(JobFailure::from(ToolError::DiskFull), JobFailure::DiskFull);
        assert_eq!(
            JobFailure::from(ToolError::Cancelled),
            JobFailure::cancelled()
        );
        assert_eq!(
            JobFailure::from(ToolError::Stopped {
                tool: "ffmpeg".into(),
                reason: "Invalid data".into()
            }),
            JobFailure::other("ffmpeg stopped: Invalid data")
        );
        assert_eq!(
            JobFailure::from(TranscribeError::Tool(ToolError::DiskFull)),
            JobFailure::DiskFull
        );
        assert_eq!(
            serde_json::to_value(JobFailure::from(TranscribeError::ProcessorTooOld)).unwrap(),
            json!({"kind": "processorTooOld"})
        );
        assert_eq!(
            JobFailure::from(TranscribeError::Output("x".into())),
            JobFailure::other("the transcription could not be read: x")
        );
        assert_eq!(
            JobFailure::from(ModelsMissing {
                searched: Vec::new()
            }),
            JobFailure::ModelMissing
        );
        let missing = JobFailure::from(ToolNotFound {
            tool: Tool::FFMPEG,
            searched: Vec::new(),
        });
        assert_eq!(
            missing,
            JobFailure::ToolMissing {
                tool: Tool::FFMPEG.file_name()
            }
        );
        assert_eq!(
            serde_json::to_value(missing).unwrap(),
            json!({"kind": "toolMissing", "tool": Tool::FFMPEG.file_name()})
        );
    }

    #[test]
    fn audio_errors_map_to_their_kinds_with_the_limits() {
        assert_eq!(
            serde_json::to_value(JobFailure::from(AudioError::TooLong)).unwrap(),
            json!({"kind": "tooLong", "maxHours": 6})
        );
        assert_eq!(
            JobFailure::from(AudioError::NotEnoughSpace(NotEnoughSpace {
                needed: 2_000,
                free: 1_000
            })),
            JobFailure::NotEnoughSpace {
                needed_bytes: 2_000,
                free_bytes: 1_000
            }
        );
        assert_eq!(
            JobFailure::from(AudioError::Tool(ToolError::DiskFull)),
            JobFailure::DiskFull
        );
    }

    #[test]
    fn a_full_disk_while_saving_is_its_own_kind() {
        let of = |error| JobFailure::of_saving(&error, "~/Out");
        let full = std::io::Error::from(std::io::ErrorKind::StorageFull);
        assert_eq!(of(full), JobFailure::DiskFull);
        // ENOSPC on macOS and Linux; ERROR_DISK_FULL and ERROR_HANDLE_DISK_FULL on Windows.
        let codes: &[i32] = if cfg!(windows) { &[112, 39] } else { &[28] };
        for &code in codes {
            let os_full = std::io::Error::from_raw_os_error(code);
            assert_eq!(of(os_full), JobFailure::DiskFull);
        }
        let denied = std::io::Error::from(std::io::ErrorKind::PermissionDenied);
        assert_eq!(
            serde_json::to_value(of(denied)).unwrap(),
            json!({"kind": "folderUnusable", "folder": "~/Out"})
        );
    }

    #[test]
    fn model_download_errors_map_to_their_kinds() {
        let full = || std::io::Error::from(std::io::ErrorKind::StorageFull);
        let of = |e: InstallError| JobFailure::from(e);
        let short = of(InstallError::NotEnoughSpace(NotEnoughSpace {
            needed: 2_000,
            free: 1_000,
        }));
        assert_eq!(
            short,
            JobFailure::NotEnoughSpace {
                needed_bytes: 2_000,
                free_bytes: 1_000
            }
        );
        assert_eq!(
            serde_json::to_value(short).unwrap(),
            serde_json::json!({"kind": "notEnoughSpace", "neededBytes": 2_000, "freeBytes": 1_000})
        );
        assert_eq!(
            of(InstallError::Fetch(FetchError::Cancelled)),
            JobFailure::cancelled()
        );
        assert_eq!(
            of(InstallError::Fetch(FetchError::File(full()))),
            JobFailure::DiskFull
        );
        assert_eq!(of(InstallError::Folder(full())), JobFailure::DiskFull);
        assert_eq!(
            of(InstallError::Fetch(FetchError::Status(503))),
            JobFailure::ModelDownloadFailed {
                detail: "the server answered with error 503".into()
            }
        );
        assert_eq!(
            serde_json::to_value(of(InstallError::Fetch(FetchError::Stalled))).unwrap(),
            json!({"kind": "modelDownloadFailed", "detail": "the download stopped receiving data"})
        );
    }
}
