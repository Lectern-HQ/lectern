//! The licence: the first lectures are free, then a plan's key is needed. The key is saved
//! in the settings and checked again each time it is read, so editing the settings file
//! cannot make one, nor bring back a key older than the newest taken (`newest.rs`). The free
//! lectures used, the latest time seen and the newest key are kept apart from the settings
//! (`vault.rs`). The licence goes online only to activate a key on this Mac once when it is
//! entered or opened from a link (`links.rs`) (or once at start for a key saved before that), to free this Mac when it is removed (`activation.rs`), to list the key's Macs and
//! free another one in Settings (`macs.rs`), and to renew the key (`renewal.rs`).

pub mod activation;
#[cfg(test)]
mod contract;
pub mod key;
pub mod macs;
mod newest;
pub mod renewal;
mod vault;

use std::sync::{Mutex, PoisonError};
use std::time::Instant;

use chrono::{DateTime, Local, Utc};
use serde::Serialize;
use tauri::{AppHandle, Runtime};

use crate::settings;
use crate::shared::free_lectures;
use crate::system::http::Client;
use key::{Licence, Plan};
use renewal::{Heard, Outcome, Renewals};

/// What the window says for a key that does not check out, whatever the reason.
pub(crate) const NOT_VALID: &str =
    "This key is not valid. Check that you copied all of it, then try again.";
/// What the window says for a key issued before the newest one used on this computer.
const REPLACED: &str =
    "A newer key was used on this computer, so this one no longer works. Paste your newest key.";
/// What the window says when a key cannot be checked against the newest one taken, because
/// the Keychain could not be read.
#[cfg(not(windows))]
pub(crate) const KEYCHAIN_LOCKED: &str = "Lectern could not read its record in your Keychain, so the key \
     cannot be checked. Allow Lectern to use it when macOS asks, then try again.";
/// What the window says when a key cannot be checked, because Windows Credential Manager,
/// where Windows keeps the licence's record, could not be read.
#[cfg(windows)]
pub(crate) const KEYCHAIN_LOCKED: &str = "Lectern could not read its record in Windows Credential \
     Manager, so the key cannot be checked. Try again.";

/// Held while the saved key is changed, so a renewal that was still asking never writes
/// over a key removed or replaced in the meantime.
static KEY_CHANGING: Mutex<()> = Mutex::new(());

/// The public key the licence service signs with: `licence-key.public.txt`, 32 bytes in
/// standard base64, the same file as in the licence service's repository.
fn built_in_public_key() -> Vec<u8> {
    use base64::Engine;
    let text = include_str!("../../licence-key.public.txt").trim();
    base64::engine::general_purpose::STANDARD
        .decode(text)
        .expect("licence-key.public.txt is base64, checked by a test")
}

/// The key keys are checked against: the built-in one (the tests use their own).
#[cfg(not(test))]
fn public_key() -> Vec<u8> {
    built_in_public_key()
}

/// The tests' public key, so tests can make keys; the real one is checked by a test below.
#[cfg(test)]
fn public_key() -> Vec<u8> {
    key::tests::public_key()
}

/// The time the licence goes by: this computer's clock, but never earlier than the latest
/// time Lectern has seen, so setting the clock back does not bring an ended plan back.
pub fn now<R: Runtime>(app: &AppHandle<R>) -> DateTime<Utc> {
    vault::now(app, Utc::now())
}

/// How many lectures were transcribed free.
fn free_used<R: Runtime>(app: &AppHandle<R>) -> u32 {
    used_in(&vault::read(app))
}

/// How many lectures `record` says were transcribed free. A record that cannot be read
/// counts as all of them used, so refusing the Keychain's question gives no free lectures
/// back; the window then says Lectern needs the Keychain.
fn used_in(record: &Result<vault::Record, String>) -> u32 {
    record
        .as_ref()
        .map_or(free_lectures(), |record| record.free_used)
}

/// The saved key, if there is one, it checks out and it is not older than the newest taken.
/// A record that cannot be read refuses no saved key, so a paid plan keeps working while the
/// Keychain is locked, as the time does (`vault::now`); a new key is not taken then.
pub fn saved<R: Runtime>(app: &AppHandle<R>) -> Option<Licence> {
    saved_given(app, &vault::read(app))
}

/// [`saved`], given the `record` as just read.
fn saved_given<R: Runtime>(
    app: &AppHandle<R>,
    record: &Result<vault::Record, String>,
) -> Option<Licence> {
    let licence = key::read(&settings::licence_key(app)?, &public_key()).ok()?;
    admitted_by(record, &licence)
        .unwrap_or(true)
        .then_some(licence)
}

/// Whether `licence` is not older than the newest key taken (`newest.rs`). Fails when the
/// record cannot be read.
fn admitted<R: Runtime>(app: &AppHandle<R>, licence: &Licence) -> Result<bool, String> {
    admitted_by(&vault::read(app), licence)
}

/// [`admitted`], given the `record` as just read.
fn admitted_by(record: &Result<vault::Record, String>, licence: &Licence) -> Result<bool, String> {
    let record = record.as_ref().map_err(Clone::clone)?;
    Ok(newest::admits(record.newest.as_ref(), licence))
}

/// Runs `save`, and only once it has worked keeps `licence` as the newest key taken,
/// `from_service` when the licence service has just sent it, so a key that could not be
/// saved never makes the saved one read as older.
fn save_then_record<R: Runtime>(
    app: &AppHandle<R>,
    licence: &Licence,
    from_service: bool,
    save: impl FnOnce() -> Result<(), String>,
) -> Result<(), String> {
    save()?;
    // Keeping the newest key is a safeguard; the licence works the same if it fails once.
    drop(vault::change(app, |record| {
        newest::taken(&record, licence, from_service).ok().flatten()
    }));
    Ok(())
}

/// Whether a plan covers a lecture at `now`: a saved key that has not ended.
fn has_plan<R: Runtime>(app: &AppHandle<R>, now: DateTime<Utc>) -> bool {
    saved(app).is_some_and(|licence| !licence.has_ended(now))
}

/// What covers a lecture, decided once when its job starts.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Cover {
    /// A plan that had not ended: the lecture is not counted, even if the plan ends while
    /// the job runs.
    Plan,
    /// One of the free lectures, counted once the transcript is saved, even if a key is
    /// activated meanwhile.
    Free,
}

/// Runs `change` with no other change to the saved key in between.
fn changing_key<T>(change: impl FnOnce() -> T) -> T {
    let _held = KEY_CHANGING.lock().unwrap_or_else(PoisonError::into_inner);
    change()
}

/// What covers a lecture started at `now`: a plan, else a free lecture if one is left.
pub fn cover<R: Runtime>(app: &AppHandle<R>, now: DateTime<Utc>) -> Option<Cover> {
    if has_plan(app, now) {
        return Some(Cover::Plan);
    }
    (free_used(app) < free_lectures()).then_some(Cover::Free)
}

/// Counts a lecture whose transcript was saved as free, unless a plan covered it when its
/// job started (`cover`).
pub fn count_lecture<R: Runtime>(app: &AppHandle<R>, cover: Cover) -> Result<(), String> {
    if cover == Cover::Plan {
        return Ok(());
    }
    vault::change(app, |record| {
        Some(vault::Record {
            free_used: record.free_used.saturating_add(1),
            ..record
        })
    })
    .map(drop)
}

/// The licence `text` stands for, if it checks out and is not older than the newest taken.
/// Refuses it with the words the window shows.
pub(crate) fn checked<R: Runtime>(app: &AppHandle<R>, text: &str) -> Result<Licence, String> {
    let licence = key::read(text, &public_key()).map_err(|_| NOT_VALID.to_owned())?;
    admitted_word(app, &licence)?;
    Ok(licence)
}

/// Refuses `licence` with the words the window shows if it is older than the newest taken or
/// the Keychain cannot be read.
fn admitted_word<R: Runtime>(app: &AppHandle<R>, licence: &Licence) -> Result<(), String> {
    match admitted(app, licence) {
        Ok(true) => Ok(()),
        Ok(false) => Err(REPLACED.to_owned()),
        Err(_) => Err(KEYCHAIN_LOCKED.to_owned()),
    }
}

/// Saves `licence`, checked by [`checked`] and activated on this Mac, as the licence key in
/// place of any earlier one, if no newer key was taken in the meantime.
fn keep<R: Runtime>(app: &AppHandle<R>, licence: &Licence) -> Result<(), String> {
    changing_key(|| {
        admitted_word(app, licence)?;
        save_then_record(app, licence, false, || {
            settings::save_licence_key(app, &licence.text)
        })
    })
}

/// Checks `text` and saves it as the licence key without activating it online, for tests
/// that start from a saved key.
#[cfg(test)]
pub fn save_key<R: Runtime>(app: &AppHandle<R>, text: &str) -> Result<(), String> {
    keep(app, &checked(app, text)?)
}

/// Keeps `id` as the licence activated on this Mac if the saved key is still for it, so a key
/// removed or replaced while it was activated is left as it is.
fn mark_activated<R: Runtime>(app: &AppHandle<R>, id: &str) {
    changing_key(|| {
        if saved(app).is_some_and(|licence| licence.id == id) {
            // Without the record, the next start only asks the service again, which agrees.
            drop(vault::set_activated(app, Some(id)));
        }
    });
}

/// Removes the saved key: Lectern is back on the free lectures. `activation::remove` also
/// frees this Mac.
fn forget<R: Runtime>(app: &AppHandle<R>) -> Result<(), String> {
    changing_key(|| settings::forget_licence_key(app))
}

/// Renews the saved key if it is due at `now` and was not asked about in the last hour:
/// asks the licence service at `service` with `client`, saves a renewed key and remembers the
/// answer in `renewals`. A key with the same end date is not saved, but its issue time
/// still sets the time seen. A key removed or replaced while it asked is left as it is.
pub async fn renew<R: Runtime>(
    app: &AppHandle<R>,
    renewals: &Renewals,
    client: &Client,
    service: &str,
    now: DateTime<Utc>,
) -> Result<(), String> {
    let Some(licence) = saved(app) else {
        return Ok(());
    };
    if !renewal::should_ask(&licence, renewals, now) {
        return Ok(());
    }
    let outcome = renewal::ask(client, service, &licence, &public_key()).await;
    renewals.record(&licence.id, Instant::now(), outcome.heard());
    match outcome {
        Outcome::Renewed(new) => take_reply(app, &licence, &new, true),
        Outcome::NotYet(same) => take_reply(app, &licence, &same, false),
        _ => Ok(()),
    }
}

/// Takes `new`, the key the licence service sent for `old`, if `old` is still the saved key,
/// and saves it in place of `old` when it was `renewed`. Otherwise the reply changes nothing:
/// neither the saved key, nor the newest key taken, nor the time seen.
fn take_reply<R: Runtime>(
    app: &AppHandle<R>,
    old: &Licence,
    new: &Licence,
    renewed: bool,
) -> Result<(), String> {
    changing_key(|| {
        let unchanged = saved(app).is_some_and(|now| now.text == old.text);
        if !unchanged || !admitted(app, new).unwrap_or(true) {
            return Ok(());
        }
        save_then_record(app, new, true, || {
            if renewed {
                settings::save_licence_key(app, &new.text)
            } else {
                Ok(())
            }
        })
    })
}

/// What the window shows about the licence (`LicenceView` in `api/tauri.ts`).
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LicenceView {
    /// Free lectures left.
    free_left: u32,
    /// Free lectures in all.
    free_total: u32,
    /// Whether a lecture may be transcribed now.
    may_transcribe: bool,
    /// Whether the free lectures could not be counted because the Keychain could not be
    /// read, for example after the user refused its question. Lectures need a plan until
    /// it can be read.
    keychain_unreadable: bool,
    /// The saved key's plan, if a key is saved.
    plan: Option<PlanView>,
    /// A notice for the main screen: near the end of a plan, or when this
    /// Mac could not be activated at start.
    notice: Option<Notice>,
}

/// The saved key's plan, as Settings shows it.
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanView {
    /// What it was bought as.
    plan: Plan,
    /// The buyer's email address.
    email: String,
    /// The day it ends on this computer's calendar, `YYYY-MM-DD`.
    expires: String,
    /// Whether it has ended.
    ended: bool,
}

/// A notice for the main screen while a plan is due for renewal, or after the
/// licence service refused to activate the saved key on this Mac at start (the key is kept).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Notice {
    /// The licence service said the plan is cancelled or unpaid.
    NotRenewed,
    /// The licence service could not be reached, and the plan ends within 3 days.
    ConnectToRenew,
    /// The licence service could not process the purchase behind the key; support can.
    NeedsSupport,
    /// The key is already active on as many other Macs as it may be.
    TooManyMacs,
    /// The owner revoked the licence.
    Revoked,
}

/// The licence as the window shows it at `now`, with what `renewals` heard.
pub fn view<R: Runtime>(
    app: &AppHandle<R>,
    renewals: &Renewals,
    now: DateTime<Utc>,
) -> LicenceView {
    let record = vault::read(app);
    view_of(saved_given(app, &record), record, renewals, now)
}

/// The view of `licence`, the saved key if it checks out, with the free lectures as kept in
/// `record` and what `renewals` heard, at `now`.
fn view_of(
    licence: Option<Licence>,
    record: Result<vault::Record, String>,
    renewals: &Renewals,
    now: DateTime<Utc>,
) -> LicenceView {
    let used = used_in(&record);
    let heard = licence.as_ref().and_then(|l| renewals.last(&l.id));
    let active = licence.as_ref().is_some_and(|l| !l.has_ended(now));
    LicenceView {
        free_left: free_lectures().saturating_sub(used),
        free_total: free_lectures(),
        may_transcribe: active || used < free_lectures(),
        keychain_unreadable: record.is_err(),
        notice: licence.as_ref().and_then(|l| {
            refused_activation(l, &record, renewals).or_else(|| notice(l, heard, now))
        }),
        plan: licence.map(|l| PlanView {
            ended: l.has_ended(now),
            expires: local_day(l.expires),
            plan: l.plan,
            email: l.email,
        }),
    }
}

/// The day `at` falls on this computer's calendar, `YYYY-MM-DD`, as the window reads days.
fn local_day(at: DateTime<Utc>) -> String {
    at.with_timezone(&Local).format("%Y-%m-%d").to_string()
}

/// Whether renewing at `now` asks the licence service: the saved key is due and was not
/// asked about in the last hour. The window says it is renewing only then.
pub fn will_renew<R: Runtime>(app: &AppHandle<R>, renewals: &Renewals, now: DateTime<Utc>) -> bool {
    saved(app).is_some_and(|licence| renewal::should_ask(&licence, renewals, now))
}

/// The notice when activating `licence` at start was refused (`activation::at_start`), as
/// `renewals` heard it, while `record` still has no activation for it.
fn refused_activation(
    licence: &Licence,
    record: &Result<vault::Record, String>,
    renewals: &Renewals,
) -> Option<Notice> {
    let activated = record.as_ref().ok().and_then(|r| r.activated.as_deref());
    if activated == Some(licence.id.as_str()) {
        return None;
    }
    match renewals.activation(&licence.id)? {
        activation::Activation::TooManyMacs => Some(Notice::TooManyMacs),
        activation::Activation::Revoked => Some(Notice::Revoked),
        _ => None,
    }
}

/// The notice for `licence` at `now`, given what the last renewal `heard`: none until it is
/// due and none once it has ended (Settings and the main screen say so then).
fn notice(licence: &Licence, heard: Option<Heard>, now: DateTime<Utc>) -> Option<Notice> {
    if !renewal::is_due(licence, now) || licence.has_ended(now) {
        return None;
    }
    match heard? {
        Heard::Refused => Some(Notice::NotRenewed),
        Heard::NeedsSupport => Some(Notice::NeedsSupport),
        Heard::Unreachable if now >= licence.expires - renewal::WARN_BEFORE => {
            Some(Notice::ConnectToRenew)
        }
        _ => None,
    }
}

/// Marks every free lecture as used, for tests that start from there.
#[cfg(test)]
pub fn use_up_free_lectures<R: Runtime>(app: &AppHandle<R>) {
    vault::change(app, |record| {
        Some(vault::Record {
            free_used: free_lectures(),
            ..record
        })
    })
    .unwrap();
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::licence::key::tests::{FROM_SERVICE_SEMESTER, at, issued, subscription};
    use crate::licence::renewal::tests::refusal;
    use crate::testing::server::{Behaviour, Server};

    /// A Yearly key for `sub_1` that ends at `expires`.
    fn yearly(expires: &str) -> String {
        subscription("yearly", "sub_1", expires)
    }

    /// Renews at `now`, asking the licence service at `url`.
    fn renew_at(
        app: &AppHandle<tauri::test::MockRuntime>,
        renewals: &Renewals,
        url: &str,
        now: &str,
    ) {
        let client = Client::plain();
        tauri::async_runtime::block_on(renew(app, renewals, &client, url, at(now))).unwrap();
    }

    #[test]
    fn the_built_in_public_key_is_32_bytes_of_base64() {
        assert_eq!(built_in_public_key().len(), 32);
    }

    /// A shipped app that took the tests' key, or the contract's throwaway one, would read
    /// keys anyone can sign.
    #[test]
    fn the_built_in_public_key_is_not_a_test_key() {
        use base64::Engine;
        let contract: serde_json::Value =
            serde_json::from_str(include_str!("contract.json")).unwrap();
        let throwaway = base64::engine::general_purpose::STANDARD
            .decode(contract["publicKey"].as_str().unwrap())
            .unwrap();
        let shipped = built_in_public_key();
        assert_ne!(shipped, key::tests::public_key());
        assert_ne!(shipped, throwaway);
    }

    #[test]
    fn three_lectures_are_free_then_a_plan_is_needed() {
        let app = settings::tests::app();
        let handle = app.handle();
        let now = at("2027-01-01T00:00:00Z");
        for left in [3, 2, 1] {
            assert_eq!(view(handle, &Renewals::default(), now).free_left, left);
            assert_eq!(cover(handle, now), Some(Cover::Free));
            count_lecture(handle, Cover::Free).unwrap();
        }
        let used_up = view(handle, &Renewals::default(), now);
        assert_eq!((used_up.free_left, used_up.free_total), (0, 3));
        assert!(!used_up.may_transcribe);
        assert_eq!(used_up.plan, None);
    }

    #[test]
    fn a_lecture_covered_by_a_plan_is_not_counted() {
        let app = settings::tests::app();
        let handle = app.handle();
        let now = at("2027-01-01T00:00:00Z");
        save_key(handle, FROM_SERVICE_SEMESTER).unwrap();
        count_lecture(handle, cover(handle, now).unwrap()).unwrap();
        assert_eq!(free_used(handle), 0);
        let shown = view(handle, &Renewals::default(), now);
        let plan = shown.plan.unwrap();
        assert_eq!(
            (plan.plan, plan.expires.as_str(), plan.ended),
            (Plan::Semester, "2126-01-01", false)
        );
        assert_eq!(plan.email, "élodie@example.com");
    }

    #[test]
    fn a_lecture_started_under_a_plan_is_not_counted_when_the_plan_ends_during_it() {
        let app = settings::tests::app();
        let handle = app.handle();
        save_key(handle, &yearly("2027-03-19T10:00:00Z")).unwrap();
        let started = cover(handle, at("2027-03-19T09:00:00Z")).unwrap();
        assert_eq!(started, Cover::Plan);
        assert_eq!(cover(handle, at("2027-03-19T11:00:00Z")), Some(Cover::Free));
        count_lecture(handle, started).unwrap();
        assert_eq!(free_used(handle), 0);
    }

    #[test]
    fn a_key_that_does_not_check_out_is_refused_and_the_old_one_kept() {
        let app = settings::tests::app();
        let handle = app.handle();
        save_key(handle, FROM_SERVICE_SEMESTER).unwrap();
        assert_eq!(save_key(handle, "pasted.wrong"), Err(NOT_VALID.to_owned()));
        assert_eq!(saved(handle).unwrap().plan, Plan::Semester);
    }

    #[test]
    fn an_edited_settings_file_does_not_make_a_key() {
        let app = settings::tests::app();
        let handle = app.handle();
        settings::save_licence_key(handle, "forged.key").unwrap();
        assert_eq!(saved(handle), None);
        assert_eq!(
            view(handle, &Renewals::default(), at("2027-01-01T00:00:00Z")).plan,
            None
        );
    }

    #[test]
    fn an_ended_plan_is_back_on_the_used_free_lectures_until_removed() {
        let app = settings::tests::app();
        let handle = app.handle();
        let now = at("2027-03-20T00:00:00Z");
        use_up_free_lectures(handle);
        save_key(handle, &yearly("2027-03-19T10:00:00Z")).unwrap();
        let ended = view(handle, &Renewals::default(), now);
        assert!(!ended.may_transcribe);
        assert!(ended.plan.as_ref().unwrap().ended);
        assert_eq!(ended.notice, None);
        forget(handle).unwrap();
        assert_eq!(view(handle, &Renewals::default(), now).plan, None);
    }

    /// A version 2 Yearly key for `sub_1` that ends at `expires`, issued at `issued_at`.
    fn yearly_issued(expires: &str, issued_at: &str) -> String {
        issued("yearly", "sub_1", expires, at(issued_at).timestamp())
    }

    /// Renews at `now` with a licence service that answers `key`.
    fn renew_with(app: &AppHandle<tauri::test::MockRuntime>, key: &str, now: &str) {
        let reply = serde_json::json!({ "key": key }).to_string();
        let server = Server::new(reply.into_bytes(), Behaviour::Answer(200));
        renew_at(app, &Renewals::default(), &server.url(), now);
    }

    #[test]
    fn a_key_that_could_not_be_saved_leaves_the_saved_one_working() {
        let app = settings::tests::app();
        let handle = app.handle();
        let first = issued("semester", "sub_s1", "2126-01-01T00:00:00Z", 1_793_000_000);
        save_key(handle, &first).unwrap();
        let newer = issued("semester", "sub_s2", "2126-01-01T00:00:00Z", 1_794_000_000);
        let newer = key::read(&newer, &public_key()).unwrap();
        let failed = save_then_record(handle, &newer, false, || Err("disk full".into()));
        assert_eq!(failed, Err("disk full".to_owned()));
        assert_eq!(saved(handle).unwrap().text, first);
    }

    #[test]
    fn a_key_is_not_taken_while_the_keychain_cannot_be_read_but_the_saved_one_still_works() {
        let app = settings::tests::app();
        let handle = app.handle();
        save_key(handle, FROM_SERVICE_SEMESTER).unwrap();
        vault::refuse_reads(true);
        let pasted = save_key(handle, &yearly("2027-03-19T10:00:00Z"));
        let still_saved = saved(handle).map(|licence| licence.plan);
        vault::refuse_reads(false);
        assert_eq!(pasted, Err(KEYCHAIN_LOCKED.to_owned()));
        assert_eq!(still_saved, Some(Plan::Semester));
    }

    #[test]
    fn a_key_older_than_the_newest_taken_is_refused_pasted_or_saved_by_hand() {
        let app = settings::tests::app();
        let handle = app.handle();
        let refunded = issued("semester", "sub_s1", "2126-01-01T00:00:00Z", 1_793_000_000);
        let newer = issued("semester", "sub_s2", "2126-01-01T00:00:00Z", 1_794_000_000);
        save_key(handle, &refunded).unwrap();
        save_key(handle, &newer).unwrap();
        assert_eq!(save_key(handle, &refunded), Err(REPLACED.to_owned()));
        assert_eq!(saved(handle).unwrap().text, newer);
        settings::save_licence_key(handle, &refunded).unwrap();
        assert_eq!(saved(handle), None);
        save_key(handle, &newer).unwrap();
        assert_eq!(
            saved(handle).unwrap().text,
            newer,
            "the newest is taken again"
        );
    }

    #[test]
    fn the_key_from_the_thank_you_page_still_works_after_a_renewal() {
        let app = settings::tests::app();
        let handle = app.handle();
        let bought = yearly_issued("2027-03-19T10:00:00Z", "2026-03-12T10:00:00Z");
        save_key(handle, &bought).unwrap();
        let renewed = yearly_issued("2028-03-19T10:00:00Z", "2027-03-14T00:00:00Z");
        renew_with(handle, &renewed, "2027-03-14T00:00:00Z");
        assert_eq!(saved(handle).unwrap().text, renewed);
        assert_eq!(save_key(handle, &bought), Err(REPLACED.to_owned()));
        let thank_you_page = yearly_issued("2028-03-19T10:00:00Z", "2026-03-12T10:00:00Z");
        save_key(handle, &thank_you_page).unwrap();
        assert_eq!(saved(handle).unwrap().text, thank_you_page);
    }

    #[test]
    fn a_clock_once_set_ahead_is_put_right_by_the_next_renewal_reply() {
        let app = settings::tests::app();
        let handle = app.handle();
        let paid = yearly_issued("2027-03-19T10:00:00Z", "2026-03-12T10:00:00Z");
        save_key(handle, &paid).unwrap();
        let real = at("2026-11-01T00:00:00Z");
        assert_eq!(
            vault::now(handle, at("2030-01-01T00:00:00Z")),
            at("2030-01-01T00:00:00Z")
        );
        let stuck = vault::now(handle, real);
        assert!(
            view(handle, &Renewals::default(), stuck)
                .plan
                .unwrap()
                .ended
        );
        let reply = yearly_issued("2027-03-19T10:00:00Z", "2026-11-01T00:00:00Z");
        renew_with(handle, &reply, "2030-01-01T00:00:00Z");
        assert_eq!(
            saved(handle).unwrap().text,
            paid,
            "the same end date is not saved"
        );
        let now = vault::now(handle, real);
        assert_eq!(now, real);
        assert!(!view(handle, &Renewals::default(), now).plan.unwrap().ended);
    }

    #[test]
    fn a_clock_set_back_before_the_newest_key_was_issued_goes_by_its_issue_time() {
        let app = settings::tests::app();
        let handle = app.handle();
        save_key(
            handle,
            &yearly_issued("2027-03-19T10:00:00Z", "2027-03-01T00:00:00Z"),
        )
        .unwrap();
        let set_back = vault::now(handle, at("2026-01-01T00:00:00Z"));
        assert_eq!(set_back, at("2027-03-01T00:00:00Z"));
    }

    #[test]
    fn a_due_key_is_renewed_and_saved() {
        let app = settings::tests::app();
        let handle = app.handle();
        save_key(handle, &yearly("2027-03-19T10:00:00Z")).unwrap();
        let later = yearly("2028-03-19T10:00:00Z");
        let reply = serde_json::json!({ "key": later }).to_string();
        let server = Server::new(reply.into_bytes(), Behaviour::Answer(200));
        let renewals = Renewals::default();
        renew_at(handle, &renewals, &server.url(), "2027-03-14T00:00:00Z");
        assert_eq!(saved(handle).unwrap().text, later);
        assert_eq!(server.bodies(), [r#"{"licenceId":"sub_1"}"#]);
        renew_at(handle, &renewals, &server.url(), "2027-03-14T00:00:00Z");
        assert_eq!(server.bodies().len(), 1, "not due any more");
    }

    /// Renews a due Yearly key and, while the renewal waits for the licence
    /// service, runs `meanwhile` (as the window would on Remove or on a pasted key).
    fn change_during_renewal(app: &AppHandle<tauri::test::MockRuntime>, meanwhile: impl FnOnce()) {
        let (first, reply) = (
            yearly("2027-03-19T10:00:00Z"),
            yearly("2028-03-19T10:00:00Z"),
        );
        renew_meanwhile(app, &first, &reply, meanwhile);
    }

    /// As [`change_during_renewal`], renewing `first` with a licence service that answers
    /// `renewed`.
    fn renew_meanwhile(
        app: &AppHandle<tauri::test::MockRuntime>,
        first: &str,
        renewed: &str,
        meanwhile: impl FnOnce(),
    ) {
        save_key(app, first).unwrap();
        let reply = serde_json::json!({ "key": renewed }).to_string();
        let server = Server::new(reply.into_bytes(), Behaviour::Answer(200));
        let client = Client::plain();
        let (renewals, url) = (Renewals::default(), server.url());
        let renewing = renew(app, &renewals, &client, &url, at("2027-03-14T00:00:00Z"));
        // `join!` polls the renewal first: it reads the saved key and starts asking, then
        // `meanwhile` runs before the answer is read.
        let (renewed, ()) =
            tauri::async_runtime::block_on(async { tokio::join!(renewing, async { meanwhile() }) });
        renewed.unwrap();
        assert_eq!(server.bodies().len(), 1, "the renewal did ask");
    }

    #[test]
    fn a_key_removed_during_a_renewal_stays_removed() {
        let app = settings::tests::app();
        let handle = app.handle();
        change_during_renewal(handle, || forget(handle).unwrap());
        assert_eq!(saved(handle), None);
    }

    #[test]
    fn a_key_activated_during_a_renewal_is_not_replaced() {
        let app = settings::tests::app();
        let handle = app.handle();
        change_during_renewal(handle, || save_key(handle, FROM_SERVICE_SEMESTER).unwrap());
        assert_eq!(saved(handle).unwrap().plan, Plan::Semester);
    }

    #[test]
    fn a_newer_reply_for_a_key_replaced_during_the_renewal_does_not_refuse_the_new_key() {
        let app = settings::tests::app();
        let handle = app.handle();
        let first = yearly_issued("2027-03-19T10:00:00Z", "2026-03-12T10:00:00Z");
        let pasted = issued(
            "semester",
            "sub_s2",
            "2126-01-01T00:00:00Z",
            at("2026-06-01T00:00:00Z").timestamp(),
        );
        let renewed = yearly_issued("2028-03-19T10:00:00Z", "2027-03-14T00:00:00Z");
        renew_meanwhile(handle, &first, &renewed, || {
            save_key(handle, &pasted).unwrap()
        });
        assert_eq!(saved(handle).unwrap().text, pasted);
    }

    #[test]
    fn a_key_that_is_not_due_or_none_at_all_asks_nothing() {
        let app = settings::tests::app();
        let handle = app.handle();
        let server = Server::new(Vec::new(), Behaviour::Status(500));
        let renewals = Renewals::default();
        renew_at(handle, &renewals, &server.url(), "2027-03-01T00:00:00Z");
        save_key(handle, &yearly("2027-03-19T10:00:00Z")).unwrap();
        renew_at(handle, &renewals, &server.url(), "2027-03-01T00:00:00Z");
        save_key(handle, FROM_SERVICE_SEMESTER).unwrap();
        renew_at(handle, &renewals, &server.url(), "2027-03-18T00:00:00Z");
        assert!(server.bodies().is_empty());
    }

    #[test]
    fn a_refused_renewal_says_not_renewed_until_the_plan_ends() {
        let app = settings::tests::app();
        let handle = app.handle();
        save_key(handle, &yearly("2027-03-19T10:00:00Z")).unwrap();
        let server = Server::new(refusal(409).body, Behaviour::Answer(409));
        let renewals = Renewals::default();
        renew_at(handle, &renewals, &server.url(), "2027-03-13T00:00:00Z");
        let shown = view(handle, &renewals, at("2027-03-13T00:00:00Z"));
        assert_eq!(shown.notice, Some(Notice::NotRenewed));
        assert!(shown.may_transcribe);
        assert_eq!(
            view(handle, &renewals, at("2027-03-20T00:00:00Z")).notice,
            None
        );
    }

    #[test]
    fn an_unreachable_service_asks_to_connect_only_in_the_last_three_days() {
        let app = settings::tests::app();
        let handle = app.handle();
        save_key(handle, &yearly("2027-03-19T10:00:00Z")).unwrap();
        let renewals = Renewals::default();
        renew_at(
            handle,
            &renewals,
            &Server::closed_url(),
            "2027-03-13T00:00:00Z",
        );
        assert_eq!(
            view(handle, &renewals, at("2027-03-13T00:00:00Z")).notice,
            None
        );
        let soon = view(handle, &renewals, at("2027-03-17T00:00:00Z"));
        assert_eq!(soon.notice, Some(Notice::ConnectToRenew));
    }

    #[test]
    fn the_view_is_sent_in_the_shape_the_window_reads() {
        let app = settings::tests::app();
        let handle = app.handle();
        save_key(handle, &yearly("2027-03-19T10:00:00Z")).unwrap();
        let sent = serde_json::to_value(view(
            handle,
            &Renewals::default(),
            at("2027-01-01T00:00:00Z"),
        ))
        .unwrap();
        assert_eq!(sent["freeLeft"], 3);
        assert_eq!(sent["mayTranscribe"], true);
        assert_eq!(sent["plan"]["plan"], "yearly");
        assert!(
            sent["plan"]["expires"]
                .as_str()
                .unwrap()
                .starts_with("2027-03-1")
        );
        assert_eq!(sent["notice"], serde_json::Value::Null);
        assert_eq!(sent["keychainUnreadable"], false);
        assert_eq!(
            serde_json::to_value(Notice::ConnectToRenew).unwrap(),
            "connectToRenew"
        );
        assert_eq!(
            serde_json::to_value(Notice::NeedsSupport).unwrap(),
            "needsSupport"
        );
    }

    #[test]
    fn an_unreadable_keychain_needs_a_plan_and_says_so() {
        let now = at("2027-01-01T00:00:00Z");
        let renewals = Renewals::default();
        let refused = || Err("the Keychain could not be read".to_owned());
        let shown = view_of(None, refused(), &renewals, now);
        assert!(shown.keychain_unreadable);
        assert!(!shown.may_transcribe);
        assert_eq!(shown.free_left, 0);
        let semester = key::read(FROM_SERVICE_SEMESTER, &public_key()).ok();
        assert!(view_of(semester, refused(), &renewals, now).may_transcribe);
        let read = view_of(None, Ok(vault::Record::default()), &renewals, now);
        assert!(!read.keychain_unreadable);
        assert_eq!(read.free_left, free_lectures());
    }

    #[test]
    fn a_renewal_the_service_cannot_process_says_to_write_to_support() {
        let app = settings::tests::app();
        let handle = app.handle();
        save_key(handle, &yearly("2027-03-19T10:00:00Z")).unwrap();
        let server = Server::new(refusal(422).body, Behaviour::Answer(422));
        let renewals = Renewals::default();
        renew_at(handle, &renewals, &server.url(), "2027-03-13T00:00:00Z");
        let shown = view(handle, &renewals, at("2027-03-13T00:00:00Z"));
        assert_eq!(shown.notice, Some(Notice::NeedsSupport));
        assert!(shown.may_transcribe);
    }

    #[test]
    fn a_renewal_is_said_to_ask_only_for_a_due_key_not_asked_this_hour() {
        let app = settings::tests::app();
        let handle = app.handle();
        let renewals = Renewals::default();
        let due = at("2027-03-14T00:00:00Z");
        assert!(!will_renew(handle, &renewals, due), "no key");
        save_key(handle, &yearly("2027-03-19T10:00:00Z")).unwrap();
        assert!(!will_renew(handle, &renewals, at("2027-03-01T00:00:00Z")));
        assert!(will_renew(handle, &renewals, due));
        renewals.record("sub_1", Instant::now(), Heard::NotYet);
        assert!(!will_renew(handle, &renewals, due), "asked this hour");
    }
}
