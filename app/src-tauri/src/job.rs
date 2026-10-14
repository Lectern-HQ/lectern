//! One job, run step by step on the Rust side. Each step sends events to the window; the
//! step names match the interface's job model (`app/src/job/model.ts`).
//!
//! The steps get the browser session and the tools' paths from the caller, so a whole job
//! runs in tests with stand-in tools.

use std::path::{Path, PathBuf};

use lectern_cookie_reader::CookieFile;
use serde::Serialize;

use crate::audio::{self, Silence};
use crate::download;
use crate::process::Cancel;

/// The steps done on this side so far; transcription and saving follow (#36).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum StepId {
    Login,
    Download,
    Audio,
    Silence,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum JobEvent {
    StepStarted {
        step: StepId,
    },
    /// `done` and `total` are bytes for the download and seconds of audio for the audio.
    Progress {
        step: StepId,
        done: f64,
        total: Option<f64>,
    },
    StepDone {
        step: StepId,
    },
    /// The long silences found, for the "Break skipped" marker in the transcript.
    Silences {
        silences: Vec<Silence>,
    },
}

/// Where the tools are.
pub struct Tools {
    pub yt_dlp: PathBuf,
    pub ffmpeg: PathBuf,
}

/// What the first steps leave in the work folder.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Prepared {
    pub media: PathBuf,
    pub wav: PathBuf,
    pub silences: Vec<Silence>,
}

/// Runs the steps up to the silence search. `cookie_file` gives the browser session for
/// the link; it is deleted as soon as the download has ended, whatever the result.
pub fn prepare(
    link: &str,
    work_dir: &Path,
    tools: &Tools,
    cancel: &Cancel,
    cookie_file: impl FnOnce(&str) -> Result<CookieFile, String>,
    mut emit: impl FnMut(JobEvent),
) -> Result<Prepared, String> {
    emit(JobEvent::StepStarted {
        step: StepId::Login,
    });
    let cookies = cookie_file(link)?;
    emit(JobEvent::StepDone {
        step: StepId::Login,
    });

    emit(JobEvent::StepStarted {
        step: StepId::Download,
    });
    let args = download::arguments(link, cookies.path(), work_dir);
    let media = download::run(&tools.yt_dlp, &args, cancel, |p| {
        emit(JobEvent::Progress {
            step: StepId::Download,
            done: p.downloaded_bytes as f64,
            total: p.total_bytes.map(|t| t as f64),
        })
    });
    drop(cookies);
    let media = media.map_err(|e| e.to_string())?;
    emit(JobEvent::StepDone {
        step: StepId::Download,
    });

    emit(JobEvent::StepStarted {
        step: StepId::Audio,
    });
    let wav = audio::make_wav(&tools.ffmpeg, &media, cancel, |p| {
        emit(JobEvent::Progress {
            step: StepId::Audio,
            done: p.done_seconds,
            total: p.total_seconds,
        })
    })
    .map_err(|e| e.to_string())?;
    emit(JobEvent::StepDone {
        step: StepId::Audio,
    });

    emit(JobEvent::StepStarted {
        step: StepId::Silence,
    });
    let silences = audio::find_silences(&tools.ffmpeg, &wav, cancel).map_err(|e| e.to_string())?;
    emit(JobEvent::Silences {
        silences: silences.clone(),
    });
    emit(JobEvent::StepDone {
        step: StepId::Silence,
    });

    Ok(Prepared {
        media,
        wav,
        silences,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn events_are_sent_in_the_shape_the_interface_reads() {
        let progress = JobEvent::Progress {
            step: StepId::Download,
            done: 5.0,
            total: None,
        };
        assert_eq!(
            serde_json::to_value(&progress).unwrap(),
            serde_json::json!({"kind": "progress", "step": "download", "done": 5.0, "total": null})
        );
        assert_eq!(
            serde_json::to_value(JobEvent::StepStarted {
                step: StepId::Silence
            })
            .unwrap(),
            serde_json::json!({"kind": "stepStarted", "step": "silence"})
        );
        let silences = JobEvent::Silences {
            silences: vec![Silence {
                start: 1.0,
                end: None,
            }],
        };
        assert_eq!(
            serde_json::to_value(&silences).unwrap(),
            serde_json::json!({"kind": "silences", "silences": [{"start": 1.0, "end": null}]})
        );
    }

    #[test]
    fn a_missing_login_stops_the_job_before_any_download() {
        let tools = Tools {
            yt_dlp: "/unused".into(),
            ffmpeg: "/unused".into(),
        };
        let mut events = Vec::new();
        let err = prepare(
            "https://a.ch/1",
            Path::new("/unused"),
            &tools,
            &Cancel::default(),
            |_| Err("no browser is logged in to a.ch".into()),
            |e| events.push(e),
        )
        .unwrap_err();
        assert_eq!(err, "no browser is logged in to a.ch");
        assert_eq!(
            events,
            [JobEvent::StepStarted {
                step: StepId::Login
            }]
        );
    }

    #[cfg(unix)]
    mod with_fake_tools {
        use super::super::*;
        use crate::process::fake::FakeTool;

        #[test]
        fn the_steps_run_in_order_and_the_cookie_file_is_gone_afterwards() {
            let yt_dlp = FakeTool::new(
                "job-ytdlp",
                "echo 'lectern-progress 100 100 NA'\necho 'lectern-file /w/media.mp4'",
            );
            let ffmpeg = FakeTool::new(
                "job-ffmpeg",
                "echo '  Duration: 00:01:00.00, x' >&2\necho out_time_us=60000000\necho '[s @ 0x1] silence_start: 10' >&2\necho '[s @ 0x1] silence_end: 50 | d' >&2",
            );
            let tools = Tools {
                yt_dlp: yt_dlp.path(),
                ffmpeg: ffmpeg.path(),
            };
            let mut cookie_path = None;
            let mut events = Vec::new();
            let prepared = prepare(
                "https://a.ch/1",
                Path::new("/w"),
                &tools,
                &Cancel::default(),
                |_| {
                    let file = CookieFile::create(&[]).map_err(|e| e.to_string())?;
                    cookie_path = Some(file.path().to_owned());
                    Ok(file)
                },
                |e| events.push(e),
            )
            .unwrap();

            assert_eq!(prepared.media, PathBuf::from("/w/media.mp4"));
            assert_eq!(prepared.wav, PathBuf::from("/w/audio.wav"));
            assert_eq!(
                prepared.silences,
                [Silence {
                    start: 10.0,
                    end: Some(50.0)
                }]
            );
            assert!(!cookie_path.unwrap().exists(), "the cookie file is deleted");
            let kinds: Vec<String> = events
                .iter()
                .map(|e| {
                    serde_json::to_value(e).unwrap()["kind"]
                        .as_str()
                        .unwrap()
                        .to_owned()
                })
                .collect();
            assert_eq!(
                kinds,
                [
                    "stepStarted",
                    "stepDone", // login
                    "stepStarted",
                    "progress",
                    "stepDone", // download
                    "stepStarted",
                    "progress",
                    "stepDone", // audio
                    "stepStarted",
                    "silences",
                    "stepDone", // silence
                ]
            );
        }

        #[test]
        fn a_failed_download_still_deletes_the_cookie_file() {
            let yt_dlp = FakeTool::new("job-ytdlp-fail", "echo 'ERROR: 404' >&2\nexit 1");
            let tools = Tools {
                yt_dlp: yt_dlp.path(),
                ffmpeg: "/unused".into(),
            };
            let mut cookie_path = None;
            let err = prepare(
                "https://a.ch/1",
                Path::new("/w"),
                &tools,
                &Cancel::default(),
                |_| {
                    let file = CookieFile::create(&[]).map_err(|e| e.to_string())?;
                    cookie_path = Some(file.path().to_owned());
                    Ok(file)
                },
                |_| {},
            )
            .unwrap_err();
            assert_eq!(err, "the download failed: ERROR: 404");
            assert!(!cookie_path.unwrap().exists());
        }
    }
}
