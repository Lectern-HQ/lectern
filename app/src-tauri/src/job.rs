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
use crate::save::{self, SavedFiles};
use crate::transcribe::{self, Models, Segment};

/// The steps of a job, in order.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum StepId {
    Login,
    Download,
    Audio,
    Silence,
    Transcribe,
    Save,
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
    /// `done` and `total` are bytes for the download, seconds of audio for the audio step,
    /// and a share from 0 to 1 for the transcription.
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

/// Where the tools and models are.
pub struct Tools {
    pub yt_dlp: PathBuf,
    pub ffmpeg: PathBuf,
    pub whisper: PathBuf,
    pub models: Models,
}

/// What a job produces.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Transcript {
    pub title: String,
    pub language: String,
    pub silences: Vec<Silence>,
    pub segments: Vec<Segment>,
    pub files: SavedFiles,
}

/// Where and under which date the transcript is saved.
pub struct Output<'a> {
    pub folder: &'a Path,
    /// `YYYY-MM-DD`, the first part of the file names.
    pub date: &'a str,
}

/// Runs every step of a job. `cookie_file` gives the browser session for the link; it is
/// deleted as soon as the download has ended, whatever the result.
#[allow(clippy::too_many_arguments)]
pub fn run(
    link: &str,
    language: &str,
    work_dir: &Path,
    output: &Output,
    tools: &Tools,
    cancel: &Cancel,
    cookie_file: impl FnOnce(&str) -> Result<CookieFile, String>,
    mut emit: impl FnMut(JobEvent) + Send + Clone + 'static,
) -> Result<Transcript, String> {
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
    let downloaded = media.map_err(|e| e.to_string())?;
    let media = downloaded.file;
    let title = downloaded.title.unwrap_or_else(|| "lecture".into());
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

    emit(JobEvent::StepStarted {
        step: StepId::Transcribe,
    });
    let mut on_progress = emit.clone();
    let segments = transcribe::run(
        &tools.whisper,
        &tools.models,
        &wav,
        language,
        &silences,
        cancel,
        move |share| {
            on_progress(JobEvent::Progress {
                step: StepId::Transcribe,
                done: share,
                total: Some(1.0),
            })
        },
    )
    .map_err(|e| e.to_string())?;
    emit(JobEvent::StepDone {
        step: StepId::Transcribe,
    });

    emit(JobEvent::StepStarted { step: StepId::Save });
    let stem = save::file_stem(output.folder, output.date, &title);
    let files = save::write(output.folder, &stem, &segments, &silences).map_err(|e| {
        format!(
            "the transcript could not be saved in {}: {e}",
            output.folder.display()
        )
    })?;
    emit(JobEvent::StepDone { step: StepId::Save });

    Ok(Transcript {
        title,
        language: language.into(),
        silences,
        segments,
        files,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};

    /// Collects the events a job sends.
    #[derive(Clone, Default)]
    struct Events(Arc<Mutex<Vec<JobEvent>>>);

    impl Events {
        fn sink(&self) -> impl FnMut(JobEvent) + Send + Clone + 'static {
            let events = self.0.clone();
            move |e| events.lock().unwrap().push(e)
        }

        fn kinds(&self) -> Vec<String> {
            self.0
                .lock()
                .unwrap()
                .iter()
                .map(|e| {
                    serde_json::to_value(e).unwrap()["kind"]
                        .as_str()
                        .unwrap()
                        .to_owned()
                })
                .collect()
        }
    }

    fn unused_tools() -> Tools {
        Tools {
            yt_dlp: "/unused".into(),
            ffmpeg: "/unused".into(),
            whisper: "/unused".into(),
            models: Models {
                speech: "/unused".into(),
                voice_detection: "/unused".into(),
            },
        }
    }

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
                step: StepId::Transcribe
            })
            .unwrap(),
            serde_json::json!({"kind": "stepStarted", "step": "transcribe"})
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
        let events = Events::default();
        let err = run(
            "https://a.ch/1",
            "en",
            Path::new("/unused"),
            &Output {
                folder: Path::new("/unused"),
                date: "2026-10-14",
            },
            &unused_tools(),
            &Cancel::default(),
            |_| Err("no browser is logged in to a.ch".into()),
            events.sink(),
        )
        .unwrap_err();
        assert_eq!(err, "no browser is logged in to a.ch");
        assert_eq!(events.kinds(), ["stepStarted"]);
    }

    #[cfg(unix)]
    mod with_fake_tools {
        use super::super::*;
        use super::{Events, unused_tools};
        use crate::process::fake::FakeTool;

        #[test]
        fn the_steps_run_in_order_and_the_cookie_file_is_gone_afterwards() {
            let work = std::env::temp_dir().join(format!("lectern-job-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&work);
            std::fs::create_dir_all(&work).unwrap();
            let yt_dlp = FakeTool::new(
                "job-ytdlp",
                &format!(
                    "echo 'lectern-progress 100 100 NA'\necho 'lectern-title Macro (1)'\necho 'lectern-file {}/media.mp4'",
                    work.display()
                ),
            );
            let ffmpeg = FakeTool::new(
                "job-ffmpeg",
                "echo '  Duration: 00:01:00.00, x' >&2\necho out_time_us=60000000\necho '[s @ 0x1] silence_start: 10' >&2\necho '[s @ 0x1] silence_end: 50 | d' >&2",
            );
            let whisper = FakeTool::new(
                "job-whisper",
                &format!(
                    "echo 'whisper_print_progress_callback: progress = 100%' >&2\necho '{{\"transcription\":[{{\"offsets\":{{\"from\":30000,\"to\":55000}},\"text\":\" Hello.\"}}]}}' > {}/transcript.json",
                    work.display()
                ),
            );
            let tools = Tools {
                yt_dlp: yt_dlp.path(),
                ffmpeg: ffmpeg.path(),
                whisper: whisper.path(),
                ..unused_tools()
            };
            let mut cookie_path = None;
            let events = Events::default();
            let out = work.join("out");
            let transcript = run(
                "https://a.ch/1",
                "en",
                &work,
                &Output {
                    folder: &out,
                    date: "2026-10-14",
                },
                &tools,
                &Cancel::default(),
                |_| {
                    let file = CookieFile::create(&[]).map_err(|e| e.to_string())?;
                    cookie_path = Some(file.path().to_owned());
                    Ok(file)
                },
                events.sink(),
            )
            .unwrap();

            assert_eq!(transcript.language, "en");
            assert_eq!(transcript.title, "Macro (1)");
            assert_eq!(transcript.files.txt, out.join("2026-10-14 Macro (1).txt"));
            assert_eq!(
                std::fs::read_to_string(&transcript.files.txt).unwrap(),
                "[0:00:50] Hello.\n"
            );
            assert_eq!(
                transcript.silences,
                [Silence {
                    start: 10.0,
                    end: Some(50.0)
                }]
            );
            assert_eq!(transcript.segments.len(), 1);
            assert_eq!(
                transcript.segments[0].start, 50.0,
                "start moved out of the silence"
            );
            assert!(!cookie_path.unwrap().exists(), "the cookie file is deleted");
            assert_eq!(
                events.kinds(),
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
                    "stepStarted",
                    "progress",
                    "stepDone", // transcribe
                    "stepStarted",
                    "stepDone", // save
                ]
            );
            std::fs::remove_dir_all(&work).unwrap();
        }

        #[test]
        fn a_failed_download_still_deletes_the_cookie_file() {
            let yt_dlp = FakeTool::new("job-ytdlp-fail", "echo 'ERROR: 404' >&2\nexit 1");
            let tools = Tools {
                yt_dlp: yt_dlp.path(),
                ..unused_tools()
            };
            let mut cookie_path = None;
            let err = run(
                "https://a.ch/1",
                "en",
                Path::new("/w"),
                &Output {
                    folder: Path::new("/unused"),
                    date: "2026-10-14",
                },
                &tools,
                &Cancel::default(),
                |_| {
                    let file = CookieFile::create(&[]).map_err(|e| e.to_string())?;
                    cookie_path = Some(file.path().to_owned());
                    Ok(file)
                },
                Events::default().sink(),
            )
            .unwrap_err();
            assert_eq!(err, "the download failed: ERROR: 404");
            assert!(!cookie_path.unwrap().exists());
        }
    }
}
