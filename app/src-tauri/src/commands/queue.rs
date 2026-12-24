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
use crate::steps::save;

/// Sends `on_queue` the whole list now and each time it changes. The window calls it once, at
/// start.
#[tauri::command(async)]
pub fn watch_queue(queue: State<'_, Queue>, on_queue: Channel<QueueView>) {
    queue.watch(on_queue);
}

/// Adds the lecture at `link`, transcribed in `language`, at the end of the list, and saves
/// it. Starts nothing itself: true if the window is to call `start_queue` for it, which it is not
/// while the list runs or waits for the user. Refuses, with the reason and never the link, a link
/// or language a job would refuse, a lecture without the user's word that the teacher allows it,
/// and one that could not be saved.
#[tauri::command(async)]
pub fn add_to_queue(
    queue: State<'_, Queue>,
    link: String,
    language: String,
    teacher_allows: bool,
) -> Result<bool, String> {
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
/// decided as it starts, so a plan that ends while it runs still covers it. A folder that takes no
/// transcript stops it here, before hours of work.
fn transcribe<R: Runtime>(app: &AppHandle<R>, turn: &Turn) -> Result<Transcript, JobFailure> {
    let cover = licence::cover(app, licence::now(app)).ok_or(JobFailure::NoPlan)?;
    let places = Places::of(app).map_err(JobFailure::other)?;
    save::check_folder(&places.output)
        .map_err(|e| JobFailure::of_saving(&e, &places.output_shown))?;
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
    use crate::commands::job::tests::StandIn;
    use crate::history::tests::saved;
    use crate::licence::key::tests::FROM_SERVICE_SEMESTER;
    use crate::licence::renewal::Renewals;
    use crate::links::{Links, tests::arrive_for_tests};
    use crate::queue::tests::opened;
    use crate::testing::{Refused, TempFolder};
    use std::sync::Arc;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use tauri::async_runtime::block_on;

    /// A usable link no job here ever opens.
    const LINK: &str = "https://no-such-site.invalid/1?token=SECRET";

    /// A test app with the job slot and a list saved in `dir`, where its transcripts go too.
    fn app(dir: &TempFolder) -> tauri::App<tauri::test::MockRuntime> {
        let app = crate::settings::tests::app();
        crate::settings::choose_output_folder(app.handle(), dir).unwrap();
        app.manage(Jobs::default());
        app.manage(opened(dir));
        app
    }

    /// The last state sent on the returned channel.
    fn last_sent() -> (
        Arc<parking_lot::Mutex<serde_json::Value>>,
        Channel<QueueView>,
    ) {
        let last = Arc::new(parking_lot::Mutex::new(serde_json::Value::Null));
        let sink = last.clone();
        let channel = Channel::new(move |body| {
            if let tauri::ipc::InvokeResponseBody::Json(json) = body {
                *sink.lock() = serde_json::from_str(&json).unwrap();
            }
            Ok(())
        });
        (last, channel)
    }

    /// Runs `start_queue` on this thread until it ends.
    fn start(app: &tauri::App<tauri::test::MockRuntime>) {
        block_on(start_queue(app.handle().clone()));
    }

    /// Adds the lecture `name` to the list.
    fn add(queue: &Queue, name: &str) {
        let link = format!("https://no-such-site.invalid/{name}?token=SECRET");
        let lecture = Lecture::new(&link, "en".into(), true).unwrap();
        queue.add(lecture).unwrap();
    }

    /// How many free lectures are left in `app`, as the window is told.
    fn free_left(app: &tauri::App<tauri::test::MockRuntime>) -> serde_json::Value {
        let handle = app.handle();
        let shown = licence::view(handle, &Renewals::default(), licence::now(handle));
        serde_json::to_value(shown).unwrap()["freeLeft"].clone()
    }

    #[test]
    fn one_start_does_the_whole_list_in_one_slot_until_nothing_covers_the_next_lecture() {
        let _alone = crate::testing::TEST_APP_WORK_FOLDER.lock();
        let dir = TempFolder::new("queue-start");
        let app = app(&dir);
        let queue = app.state::<Queue>();
        let (last, channel) = last_sent();
        watch_queue(queue.clone(), channel);
        let made = saved(&dir, 1, "Algebra");
        app.manage(StandIn(Box::new(move |_, on_saved| {
            on_saved();
            Ok(made.clone())
        })));
        add(&queue, "one");
        add(&queue, "two");
        // The key a link opened is asked about each time the job slot is freed, which is before
        // the list ends: two more lectures are added then.
        let (late, freed) = (queue.inner().clone(), Arc::new(AtomicUsize::new(0)));
        let times = freed.clone();
        let asked = Channel::new(move |_| {
            if times.fetch_add(1, Ordering::Relaxed) == 0 {
                add(&late, "three");
                add(&late, "four");
            }
            Ok(())
        });
        app.manage(Links::default());
        let key = format!("lectern://activate?key={FROM_SERVICE_SEMESTER}");
        arrive_for_tests(app.handle(), &key.parse().unwrap());
        app.state::<Links>().watch(asked, true);
        start(&app);
        let ended = last.lock().clone();
        let done = ended["done"].as_array().unwrap();
        let pages: Vec<&str> = done.iter().map(|d| d["page"].as_str().unwrap()).collect();
        let page = |name: &str| format!("https://no-such-site.invalid/{name}");
        assert_eq!(pages, ["one", "two", "three"].map(page));
        assert_eq!(free_left(&app), 0, "each is counted once");
        assert_eq!(
            ended["pausedBy"]["kind"], "noPlan",
            "nor is the fourth free"
        );
        assert_eq!(ended["waiting"].as_array().unwrap().len(), 1);
        assert_eq!(ended["running"], false);
        let slots = freed.load(Ordering::Relaxed);
        assert_eq!(slots, 2, "one slot for the first two, one for those added");
    }

    /// The list `one`, `two`, `three` as `start_queue` leaves it when `two` is downloaded by a
    /// yt-dlp that stops saying `line`; the others are done.
    #[cfg(unix)]
    fn list_after_the_second_says(line: &str) -> serde_json::Value {
        use crate::steps::download::{self, Target};
        let _alone = crate::testing::TEST_APP_WORK_FOLDER.lock();
        let dir = TempFolder::new("queue-second");
        let script = format!("cat >&2 <<'END'\n{line}\nEND\nexit 1");
        let yt_dlp = crate::testing::FakeTool::new("queue-ytdlp", &script);
        let made = saved(&dir, 1, "Algebra");
        let app = app(&dir);
        app.manage(StandIn(Box::new(move |link, on_saved| {
            if !link.contains("/two") {
                on_saved();
                return Ok(made.clone());
            }
            let work_dir = yt_dlp.program().work_dir;
            let target = Target { link, work_dir };
            let ran = download::run(&yt_dlp.path(), &[], &Default::default(), &target, |_| {});
            let source = crate::steps::session::LoginSource::Inside;
            Err(JobFailure::of_download(ran.unwrap_err(), &source))
        })));
        let queue = app.state::<Queue>();
        let (last, channel) = last_sent();
        watch_queue(queue.clone(), channel);
        for name in ["one", "two", "three"] {
            add(&queue, name);
        }
        start(&app);
        last.lock().clone()
    }

    /// The names of the lectures in the part `list` of the list `sent` to the window.
    #[cfg(unix)]
    fn names(sent: &serde_json::Value, list: &str) -> Vec<String> {
        let link = |lecture: &serde_json::Value| lecture["link"].as_str().unwrap().to_owned();
        let name = |link: String| {
            link.rsplit('/')
                .next()
                .unwrap()
                .replace("?token=SECRET", "")
        };
        let lectures = sent[list].as_array().unwrap();
        lectures.iter().map(link).map(name).collect()
    }

    #[cfg(unix)]
    #[test]
    fn a_page_that_cannot_be_read_is_named_and_the_list_goes_on_past_it() {
        let sent = list_after_the_second_says(crate::steps::download::tests::UNREADABLE_PAGE);
        assert_eq!(sent["pausedBy"], serde_json::Value::Null);
        assert_eq!(sent["done"].as_array().unwrap().len(), 2);
        assert_eq!(names(&sent, "didNotWork"), ["two"]);
        let said = "tool stopped: ERROR: [wikimedia.org] No_such_lecture.ogg: Unable to extract video info";
        assert_eq!(
            sent["didNotWork"][0]["failure"],
            serde_json::json!({"kind": "notFound", "detail": said, "filesDeleted": true})
        );
    }

    #[cfg(unix)]
    #[test]
    fn a_site_that_cannot_be_reached_pauses_the_list_and_keeps_every_link() {
        let no_internet = crate::steps::download::tests::CANNOT_REACH.lines().next();
        let sent = list_after_the_second_says(no_internet.unwrap());
        assert_eq!(
            sent["pausedBy"],
            serde_json::json!({"kind": "unreachable", "filesDeleted": true})
        );
        assert_eq!(names(&sent, "didNotWork"), [""; 0]);
        assert_eq!(names(&sent, "waiting"), ["two", "three"]);
    }

    #[test]
    fn a_count_that_failed_as_the_transcript_was_saved_is_made_up_for_once() {
        let _alone = crate::testing::TEST_APP_WORK_FOLDER.lock();
        let dir = TempFolder::new("queue-count");
        let app = app(&dir);
        let queue = app.state::<Queue>();
        let (last, channel) = last_sent();
        watch_queue(queue.clone(), channel);
        let made = saved(&dir, 1, "Algebra");
        app.manage(StandIn(Box::new(move |_, on_saved| {
            crate::settings::tests::while_saves_fail(on_saved);
            Ok(made.clone())
        })));
        add(&queue, "one");
        assert_eq!(free_left(&app), 3);
        start(&app);
        assert_eq!(free_left(&app), 2);
        assert_eq!(last.lock()["done"][0]["warnings"], serde_json::json!([]));
    }

    #[test]
    fn a_stopped_lecture_says_its_files_are_deleted_once_the_work_folder_is_emptied() {
        let _alone = crate::testing::TEST_APP_WORK_FOLDER.lock();
        let dir = TempFolder::new("queue-stopped");
        let app = app(&dir);
        let queue = app.state::<Queue>();
        let (last, channel) = last_sent();
        watch_queue(queue.clone(), channel);
        let recording = Places::of(app.handle()).unwrap().work.join("media.mp4");
        let (list, left) = (queue.inner().clone(), recording.clone());
        app.manage(StandIn(Box::new(move |_, _| {
            std::fs::write(&recording, "x").unwrap();
            list.stop(1);
            Err(JobFailure::other("yt-dlp stopped"))
        })));
        add(&queue, "one");
        start(&app);
        assert_eq!(
            last.lock()["didNotWork"][0]["failure"],
            serde_json::json!({"kind": "cancelled", "filesDeleted": true})
        );
        assert!(!left.exists());
        assert_eq!(free_left(&app), 3, "a stopped lecture is not counted");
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
        start(&app);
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
    fn a_folder_that_refuses_transcripts_pauses_the_list_before_any_download_and_keeps_every_link()
    {
        let _alone = crate::testing::TEST_APP_WORK_FOLDER.lock();
        let dir = TempFolder::new("queue-refused-folder");
        let out = dir.join("out");
        std::fs::create_dir(&out).unwrap();
        let app = app(&dir);
        crate::settings::choose_output_folder(app.handle(), &out).unwrap();
        let queue = app.state::<Queue>();
        let (last, channel) = last_sent();
        watch_queue(queue.clone(), channel);
        let (jobs, made) = (Arc::new(AtomicUsize::new(0)), saved(&dir, 1, "Algebra"));
        let ran = jobs.clone();
        app.manage(StandIn(Box::new(move |_, on_saved| {
            ran.fetch_add(1, Ordering::Relaxed);
            on_saved();
            Ok(made.clone())
        })));
        add(&queue, "one");
        add(&queue, "two");
        let refused = Refused::new(&out);
        start(&app);
        let paused = last.lock().clone();
        let shown = crate::places::shown_path(app.handle(), &out);
        assert_eq!(
            paused["pausedBy"],
            serde_json::json!({"kind": "folderUnusable", "folder": shown})
        );
        assert_eq!(paused["waiting"].as_array().unwrap().len(), 2);
        assert_eq!(paused["didNotWork"], serde_json::json!([]));
        assert_eq!(jobs.load(Ordering::Relaxed), 0, "nothing is downloaded");
        assert_eq!(free_left(&app), 3, "nothing is counted");
        drop(refused);
        start(&app);
        assert_eq!(last.lock()["done"].as_array().unwrap().len(), 2);
    }

    #[test]
    fn a_lecture_waits_while_another_copy_of_the_app_uses_the_work_folder() {
        let _alone = crate::testing::TEST_APP_WORK_FOLDER.lock();
        let dir = TempFolder::new("queue-held");
        let app = app(&dir);
        let queue = app.state::<Queue>();
        let (last, channel) = last_sent();
        watch_queue(queue.clone(), channel);
        add_to_queue(queue.clone(), LINK.into(), "en".into(), true).unwrap();
        // So the job ends before it reads a browser or runs a tool.
        let work = Places::of(app.handle()).unwrap().work;
        let _held = crate::system::work_lock::try_hold(&work).unwrap().unwrap();
        start(&app);
        let sent = last.lock().clone();
        let detail = sent["pausedBy"]["detail"].as_str().unwrap();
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
