//! The Macs the saved key is active on, for Settings, and freeing one the user no
//! longer has. Like the website's Your Macs page, this sends the saved key itself, which
//! proves the purchase; the licence service reads only its licence id and keeps nothing of it.
//! Frees from here are capped by the service at a few a year; this Mac is never freed here,
//! since removing the key frees it without counting (`activation.rs`).

use chrono::{DateTime, Local, Utc};
use serde::{Deserialize, Serialize};
use serde_json::json;
use tauri::{AppHandle, Runtime};

use super::renewal::{FORBIDDEN, REVOKED, service_error};
use super::{KEYCHAIN_LOCKED, local_day, vault};
use crate::shared::macs_per_key;
use crate::system::http::{Answer, Client};

/// The service's path that lists a key's Macs.
pub(super) const MACS_PATH: &str = "/macs";
/// The service's path that frees one of them.
pub(super) const FREE_PATH: &str = "/macs/free";
/// What the service answers when a key is not one it signed, with [`INVALID_KEY`].
const BAD_REQUEST: u16 = 400;
/// What the service answers past the yearly cap on frees, or to too many requests.
const TOO_MANY: u16 = 429;
/// The service's error for a key that is not one it signed.
const INVALID_KEY: &str = "invalid_key";
/// The service's error once the key freed as many Macs as it may this year.
const FREE_LIMIT: &str = "free_limit";
/// The rate limiter's error, whatever the route.
const TOO_MANY_REQUESTS: &str = "too_many_requests";
/// What the window says when no key is saved.
const NO_KEY: &str = "No key is saved on this computer.";
/// What the window says when the licence service could not be reached.
const OFFLINE: &str =
    "They could not be loaded without the internet. Check your connection, then try again.";
/// What the window says when it could not be reached to remove one.
const REMOVE_OFFLINE: &str =
    "It could not be removed without the internet. Check your connection, then try again.";
/// What the window says for a revoked key.
const REVOKED_SAYS: &str = "This key has been revoked, so it has no computers to show.";
/// What the window says when the service did not take the key as one of its own.
const INVALID_SAYS: &str =
    "The licence service did not accept this key. Paste your newest key, then try again.";
/// What the window says when the rate limiter refused.
const RATE_LIMITED: &str = "Too many tries just now. Try again in a minute.";
/// What the window says when the service answered, but busy or broken.
const BUSY: &str = "The licence service could not answer just now. Try again in a few minutes.";
/// What the window says when it was asked to free this computer.
const THIS_MAC: &str =
    "To remove this computer, remove the key above. That does not count as a removal.";
/// What the window says once the key freed as many Macs as it may this year.
const FREE_LIMIT_SAYS: &str = "No removals left this year.";
/// The way out past the cap, when the day a free is possible again is not known.
const REMOVE_INSTEAD: &str = "Remove the key on the computer itself instead: that does not count.";

/// The saved key and this Mac's machine id: what listing and freeing need from this Mac.
pub struct Holder {
    /// The saved key, as it was pasted.
    key: String,
    /// This Mac's machine id; none for a key saved before keys were activated.
    machine: Option<String>,
}

impl Holder {
    /// A holder of `key` on the Mac `machine`, for tests that ask a fake service.
    #[cfg(test)]
    pub(super) fn new(key: &str, machine: Option<&str>) -> Self {
        Self {
            key: key.to_owned(),
            machine: machine.map(str::to_owned),
        }
    }
}

/// The saved key and this Mac's machine id, read from the settings and the Keychain record.
/// Refuses with the words to show when no key is saved or the record cannot be read.
pub fn holder<R: Runtime>(app: &AppHandle<R>) -> Result<Holder, String> {
    let key = super::saved(app).ok_or_else(|| NO_KEY.to_owned())?.text;
    let record = vault::read(app).map_err(|_| KEYCHAIN_LOCKED.to_owned())?;
    Ok(Holder {
        key,
        machine: record.machine_id,
    })
}

/// One Mac as the service lists it.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Mac {
    /// Its random machine id.
    machine_id: String,
    /// When the key was activated on it, in Unix seconds.
    activated_at: i64,
}

/// The service's answer from both routes: the Macs, newest first, and the frees left.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Reply {
    /// The Macs the key is active on.
    macs: Vec<Mac>,
    /// Frees left in the last 365 days.
    frees_left: u32,
    /// When a free is possible again, in Unix seconds; none while some are left.
    next_free_at: Option<i64>,
}

/// What the window shows of the key's Macs (`MacsView` in `api/tauri.ts`).
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MacsView {
    /// This Mac, then the others, newest first.
    macs: Vec<MacView>,
    /// How many Macs one key works on.
    macs_per_key: u32,
    /// How many more Macs may be freed from here this year.
    frees_left: u32,
    /// The day a free is possible again, `YYYY-MM-DD`; none while some are left.
    next_free_on: Option<String>,
}

/// One Mac, as the window shows it.
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MacView {
    /// Its machine id, which the window passes back to free it.
    machine_id: String,
    /// The day the key was activated on it, `YYYY-MM-DD`.
    activated_on: String,
    /// Whether it is this Mac, which is freed by removing the key instead.
    this_mac: bool,
}

/// Why the Macs could not be listed or one freed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Refused {
    /// No answer at all, usually no internet.
    Offline,
    /// The owner revoked the licence.
    Revoked,
    /// The service did not take the key as one it signed.
    InvalidKey,
    /// The key freed as many Macs as it may this year; another can be freed at this time.
    FreeLimit(Option<DateTime<Utc>>),
    /// The rate limiter refused: try again shortly.
    RateLimited,
    /// The service answered, but busy, broken or not in its own words.
    Busy,
}

impl Refused {
    /// What the window says about it.
    pub fn says(self) -> String {
        let says = match self {
            Self::FreeLimit(next) => return free_limit(next),
            Self::Offline => OFFLINE,
            Self::Revoked => REVOKED_SAYS,
            Self::InvalidKey => INVALID_SAYS,
            Self::RateLimited => RATE_LIMITED,
            Self::Busy => BUSY,
        };
        says.to_owned()
    }
}

/// What the window says past the cap, with the day another free is possible, if known.
fn free_limit(next: Option<DateTime<Utc>>) -> String {
    let day = next.map(|at| at.with_timezone(&Local).format("%-d %B %Y").to_string());
    match day {
        Some(day) => format!(
            "{FREE_LIMIT_SAYS} You can remove another on {day}. Until then, remove the key on the \
             computer itself: that does not count."
        ),
        None => format!("{FREE_LIMIT_SAYS} {REMOVE_INSTEAD}"),
    }
}

/// The time `seconds` after 1970, if it is one.
fn time_of(seconds: i64) -> Option<DateTime<Utc>> {
    DateTime::from_timestamp(seconds, 0)
}

/// Why the service refused, from its `answer`.
fn refusal(answer: &Answer) -> Refused {
    let error = service_error(&answer.body);
    match (answer.status, error.as_deref()) {
        (FORBIDDEN, Some(REVOKED)) => Refused::Revoked,
        (BAD_REQUEST, Some(INVALID_KEY)) => Refused::InvalidKey,
        (TOO_MANY, Some(FREE_LIMIT)) => Refused::FreeLimit(next_free(&answer.body)),
        (TOO_MANY, Some(TOO_MANY_REQUESTS)) => Refused::RateLimited,
        _ => Refused::Busy,
    }
}

/// When a free is possible again, from a `free_limit` answer's `nextFreeAt`.
fn next_free(body: &[u8]) -> Option<DateTime<Utc>> {
    let reply = serde_json::from_slice::<serde_json::Value>(body).ok()?;
    time_of(reply.get("nextFreeAt")?.as_i64()?)
}

/// Posts `body` to `path` on the service at `service` and reads the list it answers.
async fn post(
    client: &Client,
    service: &str,
    path: &str,
    body: &serde_json::Value,
) -> Result<Reply, Refused> {
    let url = format!("{service}{path}");
    let answer = client
        .post_json(&url, body)
        .await
        .map_err(|_| Refused::Offline)?;
    if answer.status != 200 {
        return Err(refusal(&answer));
    }
    serde_json::from_slice(&answer.body).map_err(|_| Refused::Busy)
}

/// The view of `reply`, with `machine` marked as this Mac and first. A time that is none is
/// the service's mistake: busy or broken.
fn view_of(reply: Reply, machine: Option<&str>) -> Result<MacsView, Refused> {
    let mac = |mac: Mac| {
        Some(MacView {
            activated_on: local_day(time_of(mac.activated_at)?),
            this_mac: machine == Some(mac.machine_id.as_str()),
            machine_id: mac.machine_id,
        })
    };
    let macs = reply.macs.into_iter().map(mac).collect::<Option<Vec<_>>>();
    let mut macs = macs.ok_or(Refused::Busy)?;
    // Stable, so the others stay in the service's order.
    macs.sort_by_key(|mac| !mac.this_mac);
    let next_free_on = reply
        .next_free_at
        .map(|at| time_of(at).map(local_day).ok_or(Refused::Busy))
        .transpose()?;
    Ok(MacsView {
        macs,
        macs_per_key: macs_per_key(),
        frees_left: reply.frees_left,
        next_free_on,
    })
}

/// Asks the service at `service` for the Macs `key` is active on, for the tests that read
/// the service's answers.
#[cfg(test)]
pub(super) async fn ask(client: &Client, service: &str, key: &str) -> Result<MacsView, Refused> {
    let reply = post(client, service, MACS_PATH, &json!({ "key": key })).await?;
    view_of(reply, None)
}

/// The Macs `holder`'s key is active on, this Mac marked, from the service at `service`,
/// or the words to show when they could not be listed.
pub async fn list(client: &Client, service: &str, holder: &Holder) -> Result<MacsView, String> {
    let body = json!({ "key": holder.key });
    let reply = post(client, service, MACS_PATH, &body).await;
    reply
        .and_then(|reply| view_of(reply, holder.machine.as_deref()))
        .map_err(Refused::says)
}

/// Frees the Mac `machine_id` from `holder`'s key with the service at `service`, and returns
/// the Macs as they now stand, or the words to show when it was not freed. This Mac is not
/// freed here: removing the key does that, without counting.
pub async fn free(
    client: &Client,
    service: &str,
    holder: &Holder,
    machine_id: &str,
) -> Result<MacsView, String> {
    let machine = holder.machine.as_deref();
    if machine == Some(machine_id) {
        return Err(THIS_MAC.to_owned());
    }
    let body = json!({ "key": holder.key, "machineId": machine_id });
    let reply = post(client, service, FREE_PATH, &body).await;
    reply
        .and_then(|reply| view_of(reply, machine))
        .map_err(|refused| match refused {
            Refused::Offline => REMOVE_OFFLINE.to_owned(),
            refused => refused.says(),
        })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::licence::activation::tests::service;
    use crate::licence::key::tests::FROM_SERVICE_SEMESTER;
    use crate::licence::save_key;
    use crate::settings;
    use crate::testing::server::Server;
    use tauri::async_runtime::block_on;

    /// Noon UTC on 6 November 2026 and 27 September 2026, the same day in every time zone
    /// the tests run in.
    const NOV_6: i64 = 1_793_966_400;
    /// See [`NOV_6`].
    const SEP_27: i64 = 1_790_510_400;
    /// This Mac's machine id in the tests.
    const HERE: &str = "6f1c2a3b-8d4e-4f50-9a6b-7c8d9e0f1a21";
    /// Another Mac's.
    const THERE: &str = "6f1c2a3b-8d4e-4f50-9a6b-7c8d9e0f1a22";

    /// The service's list of this Mac and another one, with `left` frees left.
    fn two_macs(left: u32) -> String {
        json!({
            "macs": [
                { "machineId": HERE, "activatedAt": NOV_6 },
                { "machineId": THERE, "activatedAt": SEP_27 },
            ],
            "freesLeft": left,
            "nextFreeAt": null,
        })
        .to_string()
    }

    /// A holder of the key `key` on this Mac.
    fn here(key: &str) -> Holder {
        Holder::new(key, Some(HERE))
    }

    #[test]
    fn the_macs_are_listed_newest_first_with_this_mac_marked_sending_the_key() {
        let server = service(200, &two_macs(2));
        let view = block_on(list(&Client::plain(), &server.url(), &here("k.s"))).unwrap();
        let rows: Vec<_> = view
            .macs
            .iter()
            .map(|m| (m.machine_id.as_str(), m.activated_on.as_str(), m.this_mac))
            .collect();
        assert_eq!(
            rows,
            [(HERE, "2026-11-06", true), (THERE, "2026-09-27", false)]
        );
        assert_eq!((view.macs_per_key, view.frees_left), (3, 2));
        assert_eq!(view.next_free_on, None);
        assert_eq!(server.bodies(), [json!({ "key": "k.s" }).to_string()]);
    }

    #[test]
    fn this_mac_comes_first_and_the_others_stay_newest_first() {
        let ids = ["newest", HERE, "oldest"];
        let macs = ids.map(|id| json!({ "machineId": id, "activatedAt": NOV_6 }));
        let answer = json!({ "macs": macs, "freesLeft": 2, "nextFreeAt": null }).to_string();
        let server = service(200, &answer);
        let view = block_on(list(&Client::plain(), &server.url(), &here("k.s"))).unwrap();
        let listed: Vec<_> = view.macs.iter().map(|m| m.machine_id.as_str()).collect();
        assert_eq!(listed, [HERE, "newest", "oldest"]);
    }

    #[test]
    fn another_mac_is_freed_and_the_new_list_returned() {
        let server = service(200, &two_macs(1));
        let view = block_on(free(&Client::plain(), &server.url(), &here("k.s"), THERE)).unwrap();
        assert_eq!(view.frees_left, 1);
        let sent = json!({ "key": "k.s", "machineId": THERE }).to_string();
        assert_eq!(server.bodies(), [sent]);
    }

    #[test]
    fn this_mac_is_not_freed_from_the_list() {
        let server = service(200, &two_macs(2));
        let said = block_on(free(&Client::plain(), &server.url(), &here("k.s"), HERE));
        assert_eq!(said, Err(THIS_MAC.to_owned()));
        assert!(server.bodies().is_empty(), "nothing asked online");
    }

    #[test]
    fn a_removal_without_internet_says_nothing_was_removed() {
        let said = block_on(free(
            &Client::plain(),
            &Server::closed_url(),
            &here("k.s"),
            THERE,
        ));
        assert_eq!(said, Err(REMOVE_OFFLINE.to_owned()));
    }

    #[test]
    fn without_a_machine_id_no_mac_is_this_one() {
        let server = service(200, &two_macs(2));
        let holder = Holder::new("k.s", None);
        let view = block_on(list(&Client::plain(), &server.url(), &holder)).unwrap();
        assert!(view.macs.iter().all(|m| !m.this_mac));
    }

    #[test]
    fn each_refusal_means_what_the_service_means_by_it() {
        let asked = |status, body: &str| {
            let server = service(status, body);
            block_on(ask(&Client::plain(), &server.url(), "k.s")).unwrap_err()
        };
        assert_eq!(asked(403, r#"{"error":"revoked"}"#), Refused::Revoked);
        assert_eq!(
            asked(400, r#"{"error":"invalid_key"}"#),
            Refused::InvalidKey
        );
        let limit = format!(r#"{{"error":"free_limit","nextFreeAt":{NOV_6}}}"#);
        assert_eq!(asked(429, &limit), Refused::FreeLimit(time_of(NOV_6)));
        assert_eq!(
            asked(429, r#"{"error":"free_limit","nextFreeAt":null}"#),
            Refused::FreeLimit(None)
        );
        let limited = asked(429, r#"{"error":"too_many_requests"}"#);
        assert_eq!(limited, Refused::RateLimited);
        for (status, body) in [
            (400, r#"{"error":"invalid_request"}"#),
            (502, "{}"),
            (403, "<html>"),
            (200, "not json"),
            (
                200,
                r#"{"macs":[{"machineId":"m","activatedAt":1e300}],"freesLeft":1}"#,
            ),
        ] {
            assert_eq!(asked(status, body), Refused::Busy, "{status} {body}");
        }
        let offline = block_on(ask(&Client::plain(), &Server::closed_url(), "k.s"));
        assert_eq!(offline, Err(Refused::Offline));
    }

    #[test]
    fn a_time_out_of_range_is_the_services_mistake() {
        let body = json!({ "macs": [], "freesLeft": 0, "nextFreeAt": i64::MAX }).to_string();
        let server = service(200, &body);
        let said = block_on(ask(&Client::plain(), &server.url(), "k.s"));
        assert_eq!(said, Err(Refused::Busy));
    }

    #[test]
    fn past_the_cap_the_day_of_the_next_free_is_given() {
        let body = json!({ "macs": [], "freesLeft": 0, "nextFreeAt": NOV_6 }).to_string();
        let server = service(200, &body);
        let view = block_on(ask(&Client::plain(), &server.url(), "k.s")).unwrap();
        assert_eq!(view.next_free_on.as_deref(), Some("2026-11-06"));
        let says = Refused::FreeLimit(time_of(NOV_6)).says();
        assert_eq!(
            says,
            "No removals left this year. You can remove another on 6 November 2026. Until then, \
             remove the key on the computer itself: that does not count."
        );
        assert!(
            !Refused::FreeLimit(None)
                .says()
                .contains("You can remove another")
        );
    }

    #[test]
    fn every_refusal_has_words() {
        let says = |r: Refused| r.says();
        assert!(says(Refused::Offline).contains("Check your connection"));
        assert!(says(Refused::Revoked).contains("revoked"));
        assert!(says(Refused::InvalidKey).contains("did not accept this key"));
        assert!(says(Refused::RateLimited).contains("Try again in a minute"));
        assert!(says(Refused::Busy).contains("Try again in a few minutes"));
    }

    #[test]
    fn the_holder_is_the_saved_key_and_this_macs_id() {
        let app = settings::tests::app();
        let handle = app.handle();
        assert_eq!(holder(handle).err().as_deref(), Some(NO_KEY));
        save_key(handle, FROM_SERVICE_SEMESTER).unwrap();
        let none = holder(handle).unwrap();
        assert_eq!(
            (none.key.as_str(), none.machine),
            (FROM_SERVICE_SEMESTER, None)
        );
        let machine = vault::machine_id(handle).unwrap();
        assert_eq!(holder(handle).unwrap().machine, Some(machine));
        vault::refuse_reads(true);
        let locked = holder(handle).err();
        vault::refuse_reads(false);
        assert_eq!(locked.as_deref(), Some(KEYCHAIN_LOCKED));
    }
}
