//! The list of lectures transcribed one after another (`queue/`). `cancel_job` stops all of
//! it; every command's change comes back as the state `watch_queue` sends.
//!
//! The commands run off the window's thread, as they save the list.

use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, Runtime, State};

use super::exclusive;
use super::job::{Asked, run_lecture};
use crate::job::{Events, JobFailure, Transcript};
use crate::jobs::Jobs;
use crate::licence;
use crate::places::Places;
use crate::queue::{Lecture, Queue, QueueView, Turn};

/// Sends `on_queue` the whole list now and each time it changes. The window calls it once, at
/// start.
#[tauri::command(async)]
pub fn watch_queue(queue: State<'_, Queue>, on_queue: Channel<QueueView>) {
    queue.watch(on_queue);
}

/// Adds the lecture at `link`, transcribed in `language`, at the end of the list, and saves
/// it. Starts nothing; a list that runs goes on to it. Refuses, with the reason and never the
/// link, a link or language a job would refuse, a lecture without the user's word that the
/// teacher allows it, and one that could not be saved.
#[tauri::command(async)]
pub fn add_to_queue(
    queue: State<'_, Queue>,
    link: String,
    language: String,
    teacher_allows: bool,
) -> Result<(), String> {
    queue.add(Lecture::new(&link, language, teacher_allows)?)
}

/// Removes the lecture `id`, waiting or one that did not work, and its link. Refused for the
/// one being transcribed, and when the list could not be saved.
#[tauri::command(async)]
pub fn remove_from_queue(queue: State<'_, Queue>, id: u64) -> Result<(), String> {
    queue.remove(id)
}

/// Empties the list and deletes every link. Refused while the list runs, and when the links
/// could not be deleted.
#[tauri::command(async)]
pub fn clear_queue(queue: State<'_, Queue>) -> Result<(), String> {
    queue.clear()
}

/// Stops the lecture `id` if it is the one being transcribed; the rest go on.
#[tauri::command(async)]
pub fn stop_lecture(queue: State<'_, Queue>, id: u64) {
    queue.stop(id);
}

/// Transcribes the lectures of the list in order, from the first, until none waits, one pauses
/// the list or `cancel_job` stops it; ends then. Does nothing while the list runs. When another
/// job runs, the list pauses with that reason. It holds the one job slot from its first lecture
/// to its last, and the computer stays awake.
#[tauri::command]
pub async fn start_queue<R: Runtime>(app: AppHandle<R>) {
    let (queue, jobs) = (app.state::<Queue>().inner().clone(), app.state::<Jobs>());
    let mut goes_on = queue.begin();
    while goes_on {
        let (list, running) = (queue.clone(), app.clone());
        let ran = exclusive(&app, &jobs, move |_, cancel| {
            list.run(&cancel, |turn| transcribe(&running, turn));
            Ok(())
        });
        goes_on = queue.end(ran.await.err());
    }
}

/// Transcribes the lecture whose `turn` it is. Whether a plan covers it and the folders are
/// decided as it starts, so a plan that ends while it runs still covers it.
fn transcribe<R: Runtime>(app: &AppHandle<R>, turn: &Turn) -> Result<Transcript, JobFailure> {
    let cover = licence::cover(app, licence::now(app)).ok_or(JobFailure::NoPlan)?;
    let places = Places::of(app).map_err(JobFailure::other)?;
    let asked = Asked {
        link: turn.lecture.link.as_str(),
        language: &turn.lecture.language,
        cover,
        on_saved: &|| turn.saved(),
    };
    let mut events = Events::new(turn.show());
    run_lecture(app, &places, &turn.cancel, &asked, &mut events)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::queue::tests::{drive, opened};
    use crate::system::process::Cancel;
    use crate::testing::TempFolder;
    use tauri::async_runtime::block_on;

    /// A usable link no job here ever opens.
    const LINK: &str = "https://no-such-site.invalid/1?token=SECRET";

    /// A test app with the job slot and a list saved in `dir`.
    fn app(dir: &TempFolder) -> tauri::App<tauri::test::MockRuntime> {
        let app = crate::settings::tests::app();
        app.manage(Jobs::default());
        app.manage(opened(dir));
        app
    }

    /// The last state sent on the returned channel.
    fn last_sent() -> (
        std::sync::Arc<parking_lot::Mutex<serde_json::Value>>,
        Channel<QueueView>,
    ) {
        let last = std::sync::Arc::new(parking_lot::Mutex::new(serde_json::Value::Null));
        let sink = last.clone();
        let channel = Channel::new(move |body| {
            if let tauri::ipc::InvokeResponseBody::Json(json) = body {
                *sink.lock() = serde_json::from_str(&json).unwrap();
            }
            Ok(())
        });
        (last, channel)
    }

    #[test]
    fn a_lecture_no_plan_covers_pauses_the_list_before_anything_is_read() {
        let dir = TempFolder::new("queue-no-plan");
        let app = app(&dir);
        licence::use_up_free_lectures(app.handle());
        let queue = app.state::<Queue>();
        let (last, channel) = last_sent();
        watch_queue(queue.clone(), channel);
        add_to_queue(queue.clone(), LINK.into(), "en".into(), true).unwrap();
        // On this thread, whose settings file the test app reads.
        drive(&queue, &Cancel::default(), |turn| {
            transcribe(app.handle(), turn)
        });
        let sent = last.lock().clone();
        assert_eq!(sent["pausedBy"]["kind"], "noPlan");
        assert_eq!(sent["waiting"][0]["link"], LINK);
        assert_eq!(crate::settings::last_site(app.handle()), None);
        stop_lecture(queue.clone(), 1);
        remove_from_queue(queue.clone(), 1).unwrap();
        assert_eq!(last.lock()["waiting"], serde_json::json!([]));
        clear_queue(queue).unwrap();
        assert_eq!(last.lock()["pausedBy"], serde_json::Value::Null);
    }

    #[test]
    fn a_lecture_runs_as_a_single_job_does_with_its_job_shown_in_the_list() {
        let _alone = crate::testing::TEST_APP_WORK_FOLDER.lock();
        let dir = TempFolder::new("queue-one-path");
        let app = app(&dir);
        let queue = app.state::<Queue>();
        add_to_queue(queue.clone(), LINK.into(), "en".into(), true).unwrap();
        // Another copy of the app holds the work folder, so the job ends before it reads a
        // browser or runs a tool.
        let work = Places::of(app.handle()).unwrap().work;
        let _held = crate::system::work_lock::try_hold(&work).unwrap().unwrap();
        let mut ended = None;
        drive(&queue, &Cancel::default(), |turn| {
            let result = transcribe(app.handle(), turn);
            ended = result.as_ref().err().cloned();
            result
        });
        let Some(JobFailure::Other { detail, .. }) = ended else {
            panic!("the job was refused");
        };
        assert!(detail.starts_with("another copy of Lectern"), "{detail}");
        let site = crate::settings::last_site(app.handle());
        assert_eq!(site.as_deref(), Some("no-such-site.invalid"));
    }

    #[test]
    fn a_link_that_is_refused_is_not_added_nor_repeated_in_the_reason() {
        let dir = TempFolder::new("queue-refused");
        let app = app(&dir);
        let queue = app.state::<Queue>();
        let (last, channel) = last_sent();
        watch_queue(queue.clone(), channel);
        let http = LINK.replace("https", "http");
        for (link, language, allows) in [
            (&*http, "en", true),
            (LINK, "xx", true),
            (LINK, "en", false),
        ] {
            let refused = add_to_queue(queue.clone(), link.into(), language.into(), allows);
            assert!(!refused.unwrap_err().contains("SECRET"));
        }
        assert_eq!(last.lock()["waiting"], serde_json::json!([]));
    }

    /// Runs `start_queue` on this thread until it ends.
    fn start(app: &tauri::App<tauri::test::MockRuntime>) {
        block_on(start_queue(app.handle().clone()));
    }

    #[test]
    fn a_list_that_cannot_start_as_another_job_runs_says_so_and_can_go_on_after() {
        let dir = TempFolder::new("queue-slot");
        let app = app(&dir);
        let (jobs, queue) = (app.state::<Jobs>(), app.state::<Queue>());
        let (last, channel) = last_sent();
        watch_queue(queue.clone(), channel);
        let _download = jobs.begin().unwrap();
        add_to_queue(queue.clone(), LINK.into(), "en".into(), true).unwrap();
        start(&app);
        let refused = last.lock().clone();
        assert_eq!(refused["running"], false);
        assert_eq!(refused["pausedBy"]["detail"], "a job is already running");
        assert_eq!(refused["waiting"][0]["link"], LINK, "nothing is lost");
        jobs.end();
        clear_queue(queue.clone()).unwrap();
        start(&app);
        assert_eq!(last.lock()["running"], false, "an empty list ends at once");
        assert!(jobs.begin().is_ok(), "the slot is free again");
    }

    #[test]
    fn the_list_holds_the_job_slot_from_its_first_lecture_to_its_last() {
        let dir = TempFolder::new("queue-holds");
        let app = app(&dir);
        let (jobs, queue) = (app.state::<Jobs>(), app.state::<Queue>());
        let (list, handle) = (queue.inner().clone(), app.handle().clone());
        for name in ["one", "two"] {
            add_to_queue(queue.clone(), format!("{LINK}{name}"), "en".into(), true).unwrap();
        }
        let tries = block_on(exclusive(app.handle(), &jobs, move |_, cancel| {
            let mut tries = Vec::new();
            drive(&list, &cancel, |_| {
                tries.push(handle.state::<Jobs>().begin().is_err());
                Err(JobFailure::UnsupportedSite)
            });
            Ok(tries)
        }));
        assert_eq!(tries.unwrap(), [true, true]);
    }

    #[test]
    fn starting_a_list_that_runs_does_nothing() {
        let dir = TempFolder::new("queue-started-twice");
        let app = app(&dir);
        let queue = app.state::<Queue>();
        add_to_queue(queue.clone(), LINK.into(), "en".into(), true).unwrap();
        assert!(queue.begin());
        start(&app);
        assert!(app.state::<Jobs>().begin().is_ok(), "the slot is not taken");
        assert!(queue.end(None), "the lecture is still to be done");
    }
}
