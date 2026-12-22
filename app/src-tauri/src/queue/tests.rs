use super::lecture::tests::lecture;
use super::*;
use crate::testing::TempFolder;
use serde_json::{Value, json};

/// A list saved in `dir`, as the app opens it.
pub fn opened(dir: &TempFolder) -> Queue {
    let queue = Queue::default();
    queue.open(Store::new(dir.join(FOLDER)));
    queue
}

/// A list saved in `dir` with the lectures `names`, numbered from 1.
fn list_of(dir: &TempFolder, names: &[&str]) -> Queue {
    let queue = opened(dir);
    for name in names {
        queue.add(lecture(name)).unwrap();
    }
    queue
}

/// The name [`lecture`] was given.
fn name(lecture: &Lecture) -> String {
    let link = lecture.link.as_str();
    let end = link.rsplit('/').next().unwrap();
    end.split('?').next().unwrap().to_owned()
}

/// The list as the window is sent it.
fn view(queue: &Queue) -> QueueView {
    queue.0.state.lock().view.clone()
}

/// The names of the lectures waiting.
fn waiting(queue: &Queue) -> Vec<String> {
    let view = view(queue);
    view.waiting.iter().map(|e| name(&e.lecture)).collect()
}

/// The names of the lectures on disk in `dir`, as a new start of the app finds them.
fn on_disk(dir: &TempFolder) -> Vec<String> {
    waiting(&opened(dir))
}

/// The transcript a job makes for `lecture`.
fn transcript(dir: &TempFolder, lecture: &Lecture) -> Transcript {
    crate::history::tests::saved(dir, 1, &name(lecture))
}

/// Runs `queue` as `start_queue` does, each lecture with `transcribe`.
fn drive(
    queue: &Queue,
    whole: &Cancel,
    transcribe: impl FnMut(&Turn) -> Result<Transcript, JobFailure>,
) {
    assert!(queue.begin());
    queue.run(whole, transcribe);
    assert!(!queue.end(None));
}

/// Runs `queue` with jobs that end as `end` says for each name; the names tried, in order.
fn run(
    queue: &Queue,
    dir: &TempFolder,
    end: impl Fn(&str) -> Result<(), JobFailure>,
) -> Vec<String> {
    let mut tried = Vec::new();
    drive(queue, &Cancel::default(), |turn| {
        let name = name(&turn.lecture);
        tried.push(name.clone());
        end(&name).map(|()| transcript(dir, &turn.lecture))
    });
    tried
}

/// How a job ends once its `cancel` was pressed, as `job::settle` says.
fn stopped(cancel: &Cancel) -> Result<Transcript, JobFailure> {
    assert!(cancel.is_cancelled());
    Err(JobFailure::cancelled())
}

#[test]
fn lectures_are_done_in_the_order_added_and_each_leaves_the_disk_at_once() {
    let dir = TempFolder::new("queue-order");
    let queue = list_of(&dir, &["one", "two", "three"]);
    let mut left = Vec::new();
    drive(&queue, &Cancel::default(), |turn| {
        left.push(on_disk(&dir));
        Ok(transcript(&dir, &turn.lecture))
    });
    assert_eq!(
        left,
        [
            vec!["one", "two", "three"],
            vec!["two", "three"],
            vec!["three"]
        ]
    );
    assert!(on_disk(&dir).is_empty());
    let view = view(&queue);
    let done: Vec<&str> = view.done.iter().map(|d| d.title.as_str()).collect();
    assert_eq!(done, ["one", "two", "three"]);
    assert!(!view.running && view.current.is_none() && view.waiting.is_empty());
}

#[test]
fn a_lecture_that_cannot_be_done_is_skipped_with_its_reason_and_the_rest_go_on() {
    let dir = TempFolder::new("queue-skip");
    let queue = list_of(&dir, &["one", "two"]);
    let tried = run(&queue, &dir, |name| match name {
        "one" => Err(JobFailure::ProtectedStream),
        _ => Ok(()),
    });
    assert_eq!(tried, ["one", "two"]);
    let view = view(&queue);
    assert_eq!(view.did_not_work.len(), 1);
    assert_eq!(view.did_not_work[0].failure, JobFailure::ProtectedStream);
    assert_eq!(name(&view.did_not_work[0].entry.lecture), "one");
    assert!(on_disk(&dir).is_empty(), "a skipped link leaves the disk");
    queue.remove(1).unwrap();
    assert!(self::view(&queue).did_not_work.is_empty());
}

#[test]
fn a_problem_for_every_lecture_pauses_on_that_one_and_going_on_starts_there() {
    let dir = TempFolder::new("queue-pause");
    let queue = list_of(&dir, &["one", "two", "three"]);
    let tried = run(&queue, &dir, |name| match name {
        "two" => Err(JobFailure::NoPlan),
        _ => Ok(()),
    });
    assert_eq!(tried, ["one", "two"]);
    let paused = view(&queue);
    assert_eq!(paused.paused_by, Some(JobFailure::NoPlan));
    assert!(!paused.running);
    assert_eq!(on_disk(&dir), ["two", "three"]);
    assert_eq!(run(&queue, &dir, |_| Ok(())), ["two", "three"]);
    assert_eq!(view(&queue).paused_by, None);
}

#[test]
fn a_list_paused_for_a_login_goes_on_with_all_its_lectures_once_logged_in_inside() {
    for missing in [
        JobFailure::NotLoggedInInside { browser: None },
        JobFailure::InsideLoginExpired,
    ] {
        let dir = TempFolder::new("queue-login");
        let queue = list_of(&dir, &["one", "two", "three"]);
        let tried = run(&queue, &dir, |_| Err(missing.clone()));
        assert_eq!(tried, ["one"], "one login is asked for, not three");
        assert_eq!(view(&queue).paused_by, Some(missing));
        assert_eq!(on_disk(&dir), ["one", "two", "three"], "nothing is lost");
        assert_eq!(run(&queue, &dir, |_| Ok(())), ["one", "two", "three"]);
        assert!(view(&queue).did_not_work.is_empty());
        assert!(on_disk(&dir).is_empty());
    }
}

#[test]
fn removing_the_lecture_the_list_paused_on_lets_the_next_one_go_first() {
    let dir = TempFolder::new("queue-remove");
    let queue = list_of(&dir, &["one", "two", "three"]);
    run(&queue, &dir, |_| Err(JobFailure::other("no internet")));
    queue.remove(3).unwrap();
    assert!(
        view(&queue).paused_by.is_some(),
        "still paused on the first"
    );
    queue.remove(1).unwrap();
    queue.remove(1).unwrap();
    assert_eq!(view(&queue).paused_by, None);
    assert_eq!(on_disk(&dir), ["two"]);
}

#[test]
fn removing_a_lecture_as_the_list_stops_never_starts_the_next() {
    for (names, left) in [(&["one", "two"][..], &["two"][..]), (&["one"], &[])] {
        let dir = TempFolder::new("queue-remove-stopping");
        let queue = list_of(&dir, names);
        let whole = Cancel::default();
        whole.cancel();
        assert!(queue.begin());
        queue.run(&whole, |_| panic!("the list was stopped"));
        // The list still holds the job slot here.
        queue.remove(1).unwrap();
        assert!(!queue.end(None), "nothing goes on");
        assert_eq!(on_disk(&dir), left);
        let why = (!left.is_empty()).then(JobFailure::cancelled);
        assert_eq!(view(&queue).paused_by, why);
    }
}

#[test]
fn stopping_one_lecture_drops_it_and_the_rest_go_on() {
    let dir = TempFolder::new("queue-stop-one");
    let queue = list_of(&dir, &["one", "two"]);
    let mut tried = Vec::new();
    drive(&queue, &Cancel::default(), |turn| {
        tried.push(name(&turn.lecture));
        // The first lecture's number both times: the second stop arrives too late.
        queue.stop(1);
        if turn.id == 1 {
            return stopped(&turn.cancel);
        }
        assert!(
            !turn.cancel.is_cancelled(),
            "a late stop is not the next one's"
        );
        Ok(transcript(&dir, &turn.lecture))
    });
    assert_eq!(tried, ["one", "two"]);
    let view = view(&queue);
    assert_eq!(view.done.len(), 1);
    assert!(view.did_not_work.is_empty());
    assert!(on_disk(&dir).is_empty());
}

#[test]
fn stopping_the_only_lecture_takes_its_link_off_the_disk_and_keeps_it_to_start_again() {
    let dir = TempFolder::new("queue-stop-only");
    let queue = list_of(&dir, &["one"]);
    drive(&queue, &Cancel::default(), |turn| {
        queue.stop(turn.id);
        stopped(&turn.cancel)
    });
    let view = view(&queue);
    assert!(view.waiting.is_empty() && view.paused_by.is_none());
    assert_eq!(view.did_not_work.len(), 1);
    assert_eq!(view.did_not_work[0].failure, JobFailure::cancelled());
    assert_eq!(name(&view.did_not_work[0].entry.lecture), "one");
    assert!(on_disk(&dir).is_empty());
}

#[test]
fn a_quit_keeps_the_link_of_the_only_lecture() {
    let dir = TempFolder::new("queue-quit-only");
    let queue = list_of(&dir, &["one"]);
    let whole = Cancel::default();
    drive(&queue, &whole, |turn| {
        whole.cancel();
        stopped(&turn.cancel)
    });
    assert_eq!(on_disk(&dir), ["one"]);
}

#[test]
fn stopping_all_keeps_every_lecture_not_done_and_says_the_user_stopped_it() {
    let dir = TempFolder::new("queue-stop-all");
    let queue = list_of(&dir, &["one", "two", "three"]);
    let whole = Cancel::default();
    drive(&queue, &whole, |turn| {
        if turn.id == 1 {
            return Ok(transcript(&dir, &turn.lecture));
        }
        // The lecture alone, then the whole list, as a quit right after: the quit counts.
        queue.stop(turn.id);
        whole.cancel();
        stopped(&turn.cancel)
    });
    let view = view(&queue);
    assert!(!view.running && view.current.is_none() && !view.reopened);
    assert_eq!(view.paused_by, Some(JobFailure::cancelled()));
    assert_eq!(waiting(&queue), ["two", "three"]);
}

#[test]
fn stopping_all_between_two_lectures_stops_before_the_next() {
    let dir = TempFolder::new("queue-stop-between");
    let queue = list_of(&dir, &["one", "two"]);
    let whole = Cancel::default();
    let mut tried = 0;
    drive(&queue, &whole, |turn| {
        tried += 1;
        whole.cancel();
        Ok(transcript(&dir, &turn.lecture))
    });
    assert_eq!(tried, 1);
    assert_eq!(view(&queue).paused_by, Some(JobFailure::cancelled()));
    assert_eq!(on_disk(&dir), ["two"]);
}

#[test]
fn a_lecture_added_as_the_list_ends_has_it_go_on() {
    let dir = TempFolder::new("queue-late");
    let queue = list_of(&dir, &["one"]);
    assert!(queue.begin());
    let done = |turn: &Turn| Ok(transcript(&dir, &turn.lecture));
    queue.run(&Cancel::default(), done);
    // Nothing waited any more, and the job slot is not free yet.
    queue.add(lecture("two")).unwrap();
    assert!(!queue.begin(), "its own start finds the list running");
    assert!(queue.end(None), "so this run goes on to it");
    queue.run(&Cancel::default(), done);
    assert!(!queue.end(None));
    assert_eq!(view(&queue).done.len(), 2);
}

#[test]
fn only_a_lecture_added_to_an_empty_list_that_does_not_run_starts_it() {
    let dir = TempFolder::new("queue-add-starts");
    let queue = opened(&dir);
    assert!(queue.add(lecture("one")).unwrap());
    assert!(!queue.add(lecture("two")).unwrap(), "one waits already");
    assert!(queue.begin());
    queue.run(&Cancel::default(), |_| Err(JobFailure::DiskFull));
    // Paused, and the window is not told yet: a start now would try the lecture again.
    assert!(!queue.add(lecture("three")).unwrap());
    assert!(!queue.end(None));
    assert!(!queue.add(lecture("four")).unwrap());
    assert_eq!(view(&queue).paused_by, Some(JobFailure::DiskFull));
}

#[test]
fn after_a_quit_the_running_lecture_and_the_rest_are_there_and_nothing_runs() {
    let dir = TempFolder::new("queue-reopen");
    let queue = list_of(&dir, &["one", "two"]);
    let whole = Cancel::default();
    drive(&queue, &whole, |turn| {
        whole.cancel();
        stopped(&turn.cancel)
    });
    drop(queue);
    let reopened = opened(&dir);
    assert_eq!(waiting(&reopened), ["one", "two"]);
    let view = view(&reopened);
    assert!(!view.running && view.current.is_none() && view.paused_by.is_none());
    assert!(view.reopened);
    reopened.add(lecture("three")).unwrap();
    let ids: Vec<u64> = self::view(&reopened).waiting.iter().map(|e| e.id).collect();
    assert_eq!(ids, [1, 2, 3]);
    assert_eq!(run(&reopened, &dir, |_| Ok(())), ["one", "two", "three"]);
    assert!(!self::view(&reopened).reopened);
}

#[test]
fn a_lecture_leaves_the_disk_once_its_transcript_is_saved_though_its_job_still_ends() {
    let dir = TempFolder::new("queue-saved");
    let queue = list_of(&dir, &["one", "two"]);
    drive(&queue, &Cancel::default(), |turn| {
        turn.saved();
        assert_eq!(waiting(&queue)[0], name(&turn.lecture), "still shown");
        assert!(!on_disk(&dir).contains(&name(&turn.lecture)));
        if turn.id == 1 {
            queue.add(lecture("three")).unwrap();
            assert_eq!(on_disk(&dir), ["two", "three"], "nor is it saved again");
        }
        Ok(transcript(&dir, &turn.lecture))
    });
    assert_eq!(
        view(&queue).done.len(),
        3,
        "one added meanwhile is done too"
    );
}

#[test]
fn a_running_list_is_not_cleared_nor_its_running_lecture_removed() {
    let dir = TempFolder::new("queue-clear");
    let queue = list_of(&dir, &["one", "two", "three"]);
    drive(&queue, &Cancel::default(), |turn| {
        assert_eq!(queue.clear().unwrap_err(), STOP_FIRST);
        assert_eq!(queue.remove(turn.id).unwrap_err(), STOP_LECTURE_FIRST);
        if turn.id == 1 {
            queue.remove(2).unwrap();
            return Err(JobFailure::UnsupportedSite);
        }
        Err(JobFailure::DiskFull)
    });
    assert_eq!(on_disk(&dir), ["three"]);
    queue.clear().unwrap();
    assert_eq!(view(&queue), QueueView::default());
    assert!(on_disk(&dir).is_empty());
}

#[test]
fn a_list_that_cannot_be_saved_says_so_and_never_loses_a_lecture() {
    let dir = TempFolder::new("queue-unsaved");
    assert!(
        Queue::default().add(lecture("one")).is_err(),
        "no folder yet"
    );
    let queue = list_of(&dir, &["one", "two"]);
    let folder = dir.join(FOLDER);
    let aside = dir.join("aside");
    // A file in the folder's place: nothing can be saved there.
    std::fs::rename(&folder, &aside).unwrap();
    std::fs::write(&folder, "x").unwrap();
    for refused in [queue.add(lecture("three")).map(drop), queue.remove(2)] {
        let reason = refused.unwrap_err();
        assert!(reason.starts_with("the list of lectures could not be saved"));
        assert!(!reason.contains("SECRET"));
    }
    assert_eq!(waiting(&queue), ["one", "two"], "nothing changed");
    drive(&queue, &Cancel::default(), |turn| match turn.id {
        1 => Ok(transcript(&dir, &turn.lecture)),
        _ => Err(JobFailure::DiskFull),
    });
    assert!(view(&queue).save_error.is_some(), "the window is told");
    std::fs::remove_file(&folder).unwrap();
    std::fs::rename(&aside, &folder).unwrap();
    queue.add(lecture("three")).unwrap();
    assert_eq!(view(&queue).save_error, None);
    assert_eq!(on_disk(&dir), ["two", "three"]);
}

#[test]
fn a_run_that_breaks_off_stops_on_its_lecture_with_the_reason() {
    let dir = TempFolder::new("queue-panic");
    let queue = list_of(&dir, &["one"]);
    assert!(queue.begin());
    let panicked = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        queue.run(&Cancel::default(), |_| panic!("a bug"));
    }));
    assert!(panicked.is_err());
    let broke_off = JobFailure::other("the work stopped unexpectedly");
    assert!(!queue.end(Some(broke_off.clone())));
    let view = view(&queue);
    assert!(!view.running && view.current.is_none());
    assert_eq!(view.paused_by, Some(broke_off));
    assert_eq!(on_disk(&dir), ["one"]);
}

#[test]
fn the_window_is_sent_the_whole_list_in_the_shape_it_reads() {
    let dir = TempFolder::new("queue-view");
    let queue = list_of(&dir, &["one", "two", "three"]);
    let sent = Arc::new(Mutex::new(Vec::<Value>::new()));
    let sink = sent.clone();
    queue.watch(Channel::new(move |body| {
        if let tauri::ipc::InvokeResponseBody::Json(json) = body {
            sink.lock().push(serde_json::from_str(&json).unwrap());
        }
        Ok(())
    }));
    let entry = |id: u64, name: &str| {
        let link = format!("https://no-such-site.invalid/{name}?token=SECRET");
        json!({"id": id, "link": link, "language": "en", "teacherAllows": true})
    };
    let [one, two, three] = [entry(1, "one"), entry(2, "two"), entry(3, "three")];
    assert_eq!(
        sent.lock()[0],
        json!({"running": false, "reopened": false, "waiting": [one, two, three], "current": null,
            "pausedBy": null, "didNotWork": [], "done": [], "saveError": null})
    );
    drive(&queue, &Cancel::default(), |turn| match turn.id {
        1 => {
            crate::job::Events::new(turn.show()).started(crate::job::StepId::Login);
            let made = transcript(&dir, &turn.lecture);
            let history_error = Some("no folder".to_owned());
            Ok(Transcript {
                history_error,
                ..made
            }
            .warned(["not kept".to_owned()]))
        }
        2 => Err(JobFailure::UnsupportedSite),
        _ => Err(JobFailure::DiskFull),
    });
    let running = sent.lock()[3].clone();
    assert_eq!(running["running"], true);
    assert_eq!(running["current"]["id"], 1);
    assert_eq!(running["current"]["job"]["steps"][0]["state"], "running");
    let mut skipped = two;
    skipped["failure"] = json!({"kind": "unsupportedSite"});
    let done = json!({"id": 1, "page": "https://no-such-site.invalid/one", "title": "one",
        "folder": "~/Out", "historyId": 1, "warnings": ["not kept",
            "Your lectures may not list it once the output folder changes: no folder"]});
    assert_eq!(
        *sent.lock().last().unwrap(),
        json!({"running": false, "reopened": false, "waiting": [three], "current": null,
            "pausedBy": {"kind": "diskFull"}, "didNotWork": [skipped], "done": [done],
            "saveError": null})
    );
}

#[test]
fn at_start_the_list_is_opened_in_the_apps_data_folder_and_nothing_runs() {
    let app = crate::settings::tests::app();
    app.manage(Queue::default());
    let queue = app.state::<Queue>();
    assert!(queue.clear().is_err(), "nowhere to save yet");
    open_at_start(app.handle());
    assert!(queue.clear().is_ok());
    assert_eq!(view(&queue), QueueView::default());
}
