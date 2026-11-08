//! A licence key opened from a `lectern://activate?key=...` link, which the website's Open in
//! Lectern button sends after a purchase. Rust reads the link, checks its key as a pasted key
//! is checked (`licence::checked`) and holds it; the window only asks "Activate this licence?"
//! and sends back the answer, which activates the key as pasting does (`activate_link` in
//! `commands/licence.rs`). Nothing is saved before the user says Activate, and never while a
//! job runs: a link that arrives then is held and asked about once the job ends. A second link
//! replaces the one held, and an answer names the link it is for, so a page cannot swap the
//! key while the question shows. Any other link is ignored.

use std::sync::atomic::{AtomicU64, Ordering};

use parking_lot::Mutex;
use serde::Serialize;
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, Runtime, Url};

use crate::jobs::Jobs;
use crate::licence::key::{Licence, MAX_KEY_LENGTH, Plan};
use crate::listener::Listener;

/// The scheme the app registers (`plugins.deep-link` in `tauri.conf.json`).
const SCHEME: &str = "lectern";
/// The one thing a link may ask: to activate a key.
const ACTIVATE: &str = "activate";
/// The link's one parameter, the key.
const KEY: &str = "key";
/// The longest link read: the longest key read, with every character URL-encoded.
const MAX_LINK_LENGTH: usize = 3 * MAX_KEY_LENGTH + 32;

/// The key in `link`, if `link` is exactly `lectern://activate?key=<key>`: no path, user,
/// port, fragment or other parameter, and a key no longer than any key read.
pub fn key_in(link: &Url) -> Option<String> {
    let plain = link.scheme() == SCHEME
        && link.host_str() == Some(ACTIVATE)
        && link.path().is_empty()
        && link.username().is_empty()
        && link.password().is_none()
        && link.port().is_none()
        && link.fragment().is_none()
        && link.as_str().len() <= MAX_LINK_LENGTH;
    let mut pairs = link.query_pairs();
    let (name, key) = pairs.next()?;
    let one_key = name == KEY && !key.is_empty() && key.len() <= MAX_KEY_LENGTH;
    (plain && one_key && pairs.next().is_none()).then(|| key.into_owned())
}

/// What the window asks about (`LinkKey` in `api/tauri.ts`): the plan and email the key says,
/// never the key itself.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingView {
    /// Which link it is; the answer names it.
    id: u64,
    /// What the key was bought as.
    plan: Plan,
    /// The buyer's email address.
    email: String,
    /// Whether a key for another licence is saved, which this one would replace.
    replaces: bool,
}

/// A key from a link, checked and waiting for the user's answer.
struct Pending {
    /// What the window is asked.
    view: PendingView,
    /// The key itself, activated only on the user's word.
    text: String,
}

/// The key the last link opened, until the user answers, and the window's channel to ask on.
#[derive(Default)]
pub struct Links {
    /// The key waiting for an answer, if any.
    held: Mutex<Option<Pending>>,
    /// The last link's number.
    last: AtomicU64,
    /// Where the question goes, once the window listens.
    window: Listener<PendingView>,
}

impl Links {
    /// Starts asking on `channel` (the window calls this once), at once for a key held from
    /// before unless a job runs (`busy`).
    pub fn watch(&self, channel: Channel<PendingView>, busy: bool) {
        self.window.watch(channel);
        self.ask(busy);
    }

    /// Holds `licence`, in place of any key held before, and asks about it unless a job runs
    /// (`busy`). `replaces` says whether a key for another licence is saved.
    pub fn hold(&self, licence: Licence, replaces: bool, busy: bool) {
        let view = PendingView {
            id: self.last.fetch_add(1, Ordering::SeqCst) + 1,
            plan: licence.plan,
            email: licence.email,
            replaces,
        };
        *self.held.lock() = Some(Pending {
            view,
            text: licence.text,
        });
        self.ask(busy);
    }

    /// Asks the window about the key held, if any, unless a job runs (`busy`). A window not
    /// listening yet is asked once it does.
    pub fn ask(&self, busy: bool) {
        if busy {
            return;
        }
        let view = self
            .held
            .lock()
            .as_ref()
            .map(|pending| pending.view.clone());
        if let Some(view) = view {
            self.window.send(view);
        }
    }

    /// The key the link `id` opened, no longer held, for the user said Activate. None once a
    /// newer link replaced it, which stays held.
    pub fn take(&self, id: u64) -> Option<String> {
        let mut held = self.held.lock();
        if held.as_ref()?.view.id != id {
            return None;
        }
        held.take().map(|pending| pending.text)
    }

    /// Drops the key the link `id` opened, for the user said Cancel; a newer one stays held.
    pub fn cancel(&self, id: u64) {
        drop(self.take(id));
    }
}

/// Listens for links: each one that opens the app while it runs, and the one it started with.
pub fn listen<R: Runtime>(app: &AppHandle<R>) {
    use tauri_plugin_deep_link::DeepLinkExt;
    let handle = app.clone();
    app.deep_link()
        .on_open_url(move |event| opened(&handle, event.urls()));
    if let Ok(Some(urls)) = app.deep_link().get_current() {
        opened(app, urls);
    }
}

/// Brings the window forward if any of `urls` is an activation link, and reads those in order
/// off the window's thread: checking a key reads the Keychain, whose question must not hold up
/// the window. Any other link does nothing at all.
fn opened<R: Runtime>(app: &AppHandle<R>, urls: Vec<Url>) {
    let urls: Vec<Url> = urls
        .into_iter()
        .filter(|url| key_in(url).is_some())
        .collect();
    if urls.is_empty() {
        return;
    }
    crate::window::show(app);
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        for url in &urls {
            arrive(&app, url);
        }
    });
}

/// Holds the key in `link` for the user's answer if it is an activation link and its key
/// checks out as a pasted key would; anything else is ignored.
fn arrive<R: Runtime>(app: &AppHandle<R>, link: &Url) {
    let Some(text) = key_in(link) else {
        return;
    };
    let Ok(licence) = crate::licence::checked(app, &text) else {
        return;
    };
    let replaces = crate::licence::saved(app).is_some_and(|saved| saved.id != licence.id);
    let busy = app.state::<Jobs>().is_busy();
    app.state::<Links>().hold(licence, replaces, busy);
}

/// After a job ends: asks about a key a link opened while it ran. Does nothing in an app
/// without links (the tests' own).
pub fn ask_after_job<R: Runtime>(app: &AppHandle<R>) {
    if let (Some(links), Some(jobs)) = (app.try_state::<Links>(), app.try_state::<Jobs>()) {
        links.ask(jobs.is_busy());
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::licence::key::tests::{FROM_SERVICE_MONTHLY, FROM_SERVICE_SEMESTER};
    use std::sync::Arc;
    use tauri::ipc::InvokeResponseBody;

    /// `lectern://activate?key=` and `key`, as a link.
    fn link_for(key: &str) -> Url {
        Url::parse(&format!("lectern://activate?key={key}")).unwrap()
    }

    /// What the window was asked, in order, and the channel that records it.
    pub(crate) fn asked() -> (Arc<Mutex<Vec<serde_json::Value>>>, Channel<PendingView>) {
        let got = Arc::new(Mutex::new(Vec::new()));
        let sink = got.clone();
        let channel = Channel::new(move |body| {
            if let InvokeResponseBody::Json(json) = body {
                sink.lock().push(serde_json::from_str(&json).unwrap());
            }
            Ok(())
        });
        (got, channel)
    }

    /// The licence `text` stands for.
    fn licence(text: &str) -> Licence {
        crate::licence::key::read(text, &crate::licence::key::tests::public_key()).unwrap()
    }

    /// A test app with the jobs and links the app manages.
    pub(crate) fn app() -> tauri::App<tauri::test::MockRuntime> {
        let app = crate::settings::tests::app();
        app.manage(Jobs::default());
        app.manage(Links::default());
        app
    }

    /// [`arrive`], for the commands' tests.
    pub(crate) fn arrive_for_tests(app: &AppHandle<tauri::test::MockRuntime>, link: &Url) {
        arrive(app, link);
    }

    #[test]
    fn an_activation_link_gives_its_key() {
        let link = link_for(FROM_SERVICE_MONTHLY);
        assert_eq!(key_in(&link).as_deref(), Some(FROM_SERVICE_MONTHLY));
        let encoded = Url::parse("lectern://activate?key=a%2Eb").unwrap();
        assert_eq!(key_in(&encoded).as_deref(), Some("a.b"), "URL-encoded");
    }

    #[test]
    fn any_other_link_is_ignored() {
        for text in [
            "https://activate?key=a.b",
            "other://activate?key=a.b",
            "lectern://remove?key=a.b",
            "lectern://ACTIVATE?key=a.b",
            "lectern://activate/?key=a.b",
            "lectern://activate/more?key=a.b",
            "lectern://user@activate?key=a.b",
            "lectern://activate:8080?key=a.b",
            "lectern://activate?key=a.b#more",
            "lectern://activate",
            "lectern://activate?",
            "lectern://activate?key=",
            "lectern://activate?licence=a.b",
            "lectern://activate?key=a.b&key=c.d",
            "lectern://activate?key=a.b&then=remove",
            "lectern://activate?then=remove&key=a.b",
            "lectern:activate?key=a.b",
        ] {
            assert_eq!(key_in(&Url::parse(text).unwrap()), None, "{text}");
        }
    }

    #[test]
    fn a_link_with_a_key_longer_than_any_real_key_is_ignored() {
        let long = "a".repeat(MAX_KEY_LENGTH + 1);
        assert_eq!(key_in(&link_for(&long)), None);
        let encoded = "%61".repeat(MAX_KEY_LENGTH + 1);
        assert_eq!(key_in(&link_for(&encoded)), None, "too long once decoded");
        let longest = "a".repeat(MAX_KEY_LENGTH);
        assert_eq!(key_in(&link_for(&longest)), Some(longest));
        let huge = "a".repeat(5 * 1024);
        assert_eq!(key_in(&link_for(&huge)), None, "a few KB");
    }

    #[test]
    fn a_link_whose_key_does_not_check_out_asks_nothing() {
        let app = app();
        let handle = app.handle();
        let (got, channel) = asked();
        handle.state::<Links>().watch(channel, false);
        for text in ["not.a key", "YQ.Yg", "lectern://activate?key=YQ.Yg"] {
            arrive(handle, &link_for(text));
        }
        arrive(handle, &Url::parse("lectern://remove?key=x").unwrap());
        assert!(got.lock().is_empty());
        assert_eq!(handle.state::<Links>().take(1), None, "nothing held");
    }

    #[test]
    fn a_link_with_a_good_key_asks_with_its_plan_and_email_never_the_key() {
        let app = app();
        let handle = app.handle();
        let (got, channel) = asked();
        handle.state::<Links>().watch(channel, false);
        arrive(handle, &link_for(FROM_SERVICE_SEMESTER));
        let expected = serde_json::json!({
            "id": 1, "plan": "semester", "email": "élodie@example.com", "replaces": false
        });
        assert_eq!(*got.lock(), [expected]);
        let links = handle.state::<Links>();
        assert_eq!(links.take(1).as_deref(), Some(FROM_SERVICE_SEMESTER));
        assert_eq!(links.take(1), None, "taken once");
    }

    #[test]
    fn a_link_says_when_it_replaces_another_licence_and_not_for_the_same_one() {
        let app = app();
        let handle = app.handle();
        let (got, channel) = asked();
        handle.state::<Links>().watch(channel, false);
        crate::licence::save_key(handle, FROM_SERVICE_MONTHLY).unwrap();
        arrive(handle, &link_for(FROM_SERVICE_SEMESTER));
        arrive(handle, &link_for(FROM_SERVICE_MONTHLY));
        let replaces: Vec<_> = got.lock().iter().map(|v| v["replaces"].clone()).collect();
        assert_eq!(replaces, [true, false]);
    }

    #[test]
    fn a_second_link_replaces_the_one_held_and_the_first_answer_does_nothing() {
        let links = Links::default();
        let (got, channel) = asked();
        links.watch(channel, false);
        links.hold(licence(FROM_SERVICE_SEMESTER), false, false);
        links.hold(licence(FROM_SERVICE_MONTHLY), false, false);
        let ids: Vec<_> = got.lock().iter().map(|v| v["id"].clone()).collect();
        assert_eq!(ids, [1, 2]);
        assert_eq!(links.take(1), None, "the first link was replaced");
        links.cancel(1);
        assert_eq!(links.take(2).as_deref(), Some(FROM_SERVICE_MONTHLY));
    }

    #[test]
    fn a_link_during_a_job_is_held_and_asked_about_when_the_job_ends() {
        let app = app();
        let handle = app.handle();
        let (got, channel) = asked();
        handle.state::<Links>().watch(channel, false);
        let _job = handle.state::<Jobs>().begin().unwrap();
        arrive(handle, &link_for(FROM_SERVICE_SEMESTER));
        ask_after_job(handle);
        assert!(got.lock().is_empty(), "not asked while the job runs");
        handle.state::<Jobs>().end();
        ask_after_job(handle);
        assert_eq!(got.lock().len(), 1);
        assert_eq!(got.lock()[0]["id"], 1);
    }

    #[test]
    fn a_link_held_before_the_window_listens_is_asked_once_it_does() {
        let links = Links::default();
        links.hold(licence(FROM_SERVICE_SEMESTER), false, false);
        let (got, channel) = asked();
        links.watch(channel, true);
        assert!(got.lock().is_empty(), "a job runs");
        let (got, channel) = asked();
        links.watch(channel, false);
        assert_eq!(got.lock().len(), 1);
    }

    #[test]
    fn cancel_drops_the_key_held() {
        let links = Links::default();
        links.hold(licence(FROM_SERVICE_SEMESTER), false, false);
        links.cancel(1);
        assert_eq!(links.take(1), None);
        let (got, channel) = asked();
        links.watch(channel, false);
        assert!(got.lock().is_empty(), "nothing left to ask about");
    }

    #[test]
    fn after_a_job_in_an_app_without_links_nothing_happens() {
        let app = crate::settings::tests::app();
        ask_after_job(app.handle());
    }
}
