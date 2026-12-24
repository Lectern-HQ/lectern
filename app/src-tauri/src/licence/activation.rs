//! A key works on up to 3 Macs. Entering a key activates it on this Mac once, online: the
//! licence service counts the Macs by a random machine id kept in the Keychain record
//! (`vault.rs`), and only once it agrees is the key saved. After that the key works offline as
//! before. A key saved before activation existed is activated the same way once, at start
//! ([`at_start`]). Removing the key frees this Mac. Only the licence id and the machine id are
//! sent, never the key, which holds the buyer's email.

use serde_json::json;
use tauri::{AppHandle, Runtime};

use super::renewal::{FORBIDDEN, REVOKED, Renewals, service_error};
use super::{KEYCHAIN_LOCKED, NOT_VALID, vault};
use crate::shared::macs_per_key;
use crate::system::http::Client;

/// Where the licence service is.
pub const SERVICE: &str = "https://licence.lecternstudy.com";
/// Its path that activates a key on a Mac.
pub(super) const ACTIVATE_PATH: &str = "/activate";
/// Its path that frees a Mac.
pub(super) const DEACTIVATE_PATH: &str = "/deactivate";
/// What the licence service answers for a fourth Mac, with its error [`TOO_MANY_MACS`].
const CONFLICT: u16 = 409;
/// The service's error for a key already active on [`macs_per_key`] other Macs.
const TOO_MANY_MACS: &str = "too_many_macs";
/// What the window says for a revoked key.
const REVOKED_SAYS: &str = "This key has been revoked, so it cannot be activated.";
/// What the window says when the licence service could not be reached.
const OFFLINE: &str =
    "Activating a key needs the internet once. Check your connection, then try again.";
/// What the window says when the licence service answered but could not activate the key.
const BUSY: &str = "The licence service could not activate your key just now. Try again in a few \
     minutes.";

/// What the licence service said about activating a key on this Mac.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Activation {
    /// The key is active on this Mac: it may be saved.
    Active,
    /// The key is already active on as many other Macs as it may be.
    TooManyMacs,
    /// The owner revoked the licence.
    Revoked,
    /// The service did not read the request as one of its own.
    Invalid,
    /// The service answered, but busy or broken: try again later.
    Busy,
    /// No answer at all, usually no internet.
    Offline,
}

impl Activation {
    /// What the window says when the key cannot be saved; none when it is active.
    pub fn refusal(self) -> Option<String> {
        let says = match self {
            Self::Active => return None,
            Self::TooManyMacs => return Some(too_many_macs()),
            Self::Revoked => REVOKED_SAYS,
            Self::Invalid => NOT_VALID,
            Self::Busy => BUSY,
            Self::Offline => OFFLINE,
        };
        Some(says.to_owned())
    }
}

/// What the window says for a key already on [`macs_per_key`] other Macs, and how to free one.
fn too_many_macs() -> String {
    format!(
        "This key is already active on {} computers. To use it here, open Lectern on one \
         of them and remove the key in Settings, then try again.",
        macs_per_key()
    )
}

/// The JSON body that names the licence `licence_id` on the Mac `machine_id`.
fn body(licence_id: &str, machine_id: &str) -> serde_json::Value {
    json!({ "licenceId": licence_id, "machineId": machine_id })
}

/// Asks the licence service at `service` to activate the licence `licence_id` on this Mac,
/// `machine_id`.
pub async fn ask(client: &Client, service: &str, licence_id: &str, machine_id: &str) -> Activation {
    let url = format!("{service}{ACTIVATE_PATH}");
    let Ok(answer) = client.post_json(&url, &body(licence_id, machine_id)).await else {
        return Activation::Offline;
    };
    match (answer.status, service_error(&answer.body).as_deref()) {
        (200, _) => Activation::Active,
        (CONFLICT, Some(TOO_MANY_MACS)) => Activation::TooManyMacs,
        (FORBIDDEN, Some(REVOKED)) => Activation::Revoked,
        (400, Some(_)) => Activation::Invalid,
        _ => Activation::Busy,
    }
}

/// Asks the licence service at `service` to free this Mac, `machine_id`, from the licence
/// `licence_id`. Best effort: offline or refused, nothing else changes, and the Mac stays
/// counted until it is freed some other way.
pub async fn free(client: &Client, service: &str, licence_id: &str, machine_id: &str) {
    let url = format!("{service}{DEACTIVATE_PATH}");
    // Freeing is a courtesy to the buyer's other Macs; removing the key never waits on it.
    drop(client.post_json(&url, &body(licence_id, machine_id)).await);
}

/// Checks `text`, activates it on this Mac with the licence service at `service`, and saves it
/// only once the service agreed, with the words the window shows when it did not. A key with
/// another licence id saved before frees this Mac from that licence.
pub async fn activate<R: Runtime>(
    app: &AppHandle<R>,
    client: &Client,
    service: &str,
    text: &str,
) -> Result<(), String> {
    let licence = super::checked(app, text)?;
    let machine = vault::machine_id(app).map_err(|_| KEYCHAIN_LOCKED.to_owned())?;
    let before = super::saved(app);
    if let Some(refused) = ask(client, service, &licence.id, &machine).await.refusal() {
        return Err(refused);
    }
    super::keep(app, &licence)?;
    // Without the record, the next start only asks the service again, which agrees.
    drop(vault::set_activated(app, Some(&licence.id)));
    if let Some(old) = before.filter(|old| old.id != licence.id) {
        free(client, service, &old.id, &machine).await;
    }
    Ok(())
}

/// Removes the saved key, then frees this Mac from its licence with the licence service at
/// `service`. Offline, the key is removed all the same.
pub async fn remove<R: Runtime>(
    app: &AppHandle<R>,
    client: &Client,
    service: &str,
) -> Result<(), String> {
    let saved = super::saved(app);
    super::forget(app)?;
    // A record left behind names a licence no key is saved for, which asks nothing.
    drop(vault::set_activated(app, None));
    let machine = vault::read(app).ok().and_then(|record| record.machine_id);
    if let (Some(licence), Some(machine)) = (saved, machine) {
        free(client, service, &licence.id, &machine).await;
    }
    Ok(())
}

/// Activates the saved key on this Mac with the licence service at `service`, once a run, when
/// this Mac has no record of it: a key saved before activation existed, or one whose record was
/// lost. What the service said is kept in `renewals`, so a fourth Mac or a revoked licence
/// shows as a notice; offline or busy, nothing shows and the next start asks again. The key is
/// kept whatever the answer.
pub async fn at_start<R: Runtime>(
    app: &AppHandle<R>,
    renewals: &Renewals,
    client: &Client,
    service: &str,
) {
    let Some(licence) = super::saved(app) else {
        return;
    };
    let Ok(record) = vault::read(app) else {
        return;
    };
    let done = record.activated.as_deref() == Some(licence.id.as_str());
    if done || renewals.activation(&licence.id).is_some() {
        return;
    }
    let Ok(machine) = vault::machine_id(app) else {
        return;
    };
    // Marked first, so a second call while this one asks does not ask too; busy shows nothing.
    renewals.record_activation(&licence.id, Activation::Busy);
    let heard = ask(client, service, &licence.id, &machine).await;
    renewals.record_activation(&licence.id, heard);
    if heard == Activation::Active {
        super::mark_activated(app, &licence.id);
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::licence::key::Plan;
    use crate::licence::key::tests::{FROM_SERVICE_SEMESTER, subscription};
    use crate::licence::{save_key, saved};
    use crate::settings;
    use crate::testing::server::{Behaviour, Server};
    use tauri::async_runtime::block_on;

    /// A licence service that answers every request with `status` and the JSON `body`.
    pub(crate) fn service(status: u16, body: &str) -> Server {
        Server::new(body.as_bytes().to_vec(), Behaviour::Answer(status))
    }

    /// Activates `text` on the test app with the licence service `server`.
    fn activate_with(
        app: &AppHandle<tauri::test::MockRuntime>,
        server: &str,
        text: &str,
    ) -> Result<(), String> {
        block_on(activate(app, &Client::plain(), server, text))
    }

    #[test]
    fn each_answer_means_what_the_service_means_by_it() {
        let asked = |status, body: &str| {
            let server = service(status, body);
            block_on(ask(&Client::plain(), &server.url(), "sub_1", "m"))
        };
        assert_eq!(asked(200, r#"{"ok":true}"#), Activation::Active);
        assert_eq!(
            asked(409, r#"{"error":"too_many_macs"}"#),
            Activation::TooManyMacs
        );
        assert_eq!(asked(403, r#"{"error":"revoked"}"#), Activation::Revoked);
        assert_eq!(
            asked(400, r#"{"error":"invalid_request"}"#),
            Activation::Invalid
        );
        for (status, body) in [(429, "{}"), (502, "{}"), (403, "<html>"), (409, "<html>")] {
            assert_eq!(asked(status, body), Activation::Busy, "{status} {body}");
        }
        let offline = block_on(ask(&Client::plain(), &Server::closed_url(), "sub_1", "m"));
        assert_eq!(offline, Activation::Offline);
    }

    #[test]
    fn every_refusal_has_words_and_an_active_key_none() {
        assert_eq!(Activation::Active.refusal(), None);
        let says = |a: Activation| a.refusal().unwrap();
        assert!(
            says(Activation::TooManyMacs).starts_with("This key is already active on 3 computers.")
        );
        assert!(says(Activation::TooManyMacs).contains("remove the key in Settings"));
        assert!(says(Activation::Revoked).contains("revoked"));
        assert_eq!(says(Activation::Invalid), NOT_VALID);
        assert!(says(Activation::Offline).starts_with("Activating a key needs the internet once."));
        assert!(says(Activation::Busy).contains("Try again"));
    }

    #[test]
    fn a_key_is_saved_only_once_the_service_activated_it_sending_only_the_ids() {
        let app = settings::tests::app();
        let handle = app.handle();
        let refused = service(409, r#"{"error":"too_many_macs"}"#);
        let said = activate_with(handle, &refused.url(), FROM_SERVICE_SEMESTER);
        assert_eq!(said, Err(too_many_macs()));
        assert_eq!(saved(handle), None);
        let machine = vault::read(handle).unwrap().machine_id.unwrap();
        let sent = serde_json::json!({ "licenceId": "sub_1TestSemesterAbc", "machineId": machine });
        assert_eq!(refused.bodies(), [sent.to_string()]);
        let agreed = service(200, r#"{"ok":true}"#);
        activate_with(handle, &agreed.url(), FROM_SERVICE_SEMESTER).unwrap();
        assert_eq!(saved(handle).unwrap().plan, Plan::Semester);
        assert_eq!(agreed.bodies(), [sent.to_string()], "the same Mac");
    }

    #[test]
    fn a_key_that_does_not_check_out_or_a_revoked_or_offline_one_is_not_saved() {
        let app = settings::tests::app();
        let handle = app.handle();
        let revoked = service(403, r#"{"error":"revoked"}"#);
        assert_eq!(
            activate_with(handle, &revoked.url(), "not.a key"),
            Err(NOT_VALID.into())
        );
        assert!(
            revoked.bodies().is_empty(),
            "nothing asked for a key that does not check out"
        );
        let refused = activate_with(handle, &revoked.url(), FROM_SERVICE_SEMESTER);
        assert_eq!(refused, Err(REVOKED_SAYS.into()));
        let offline = activate_with(handle, &Server::closed_url(), FROM_SERVICE_SEMESTER);
        assert_eq!(offline, Err(OFFLINE.into()));
        assert_eq!(saved(handle), None);
    }

    #[test]
    fn a_key_cannot_be_activated_while_the_keychain_cannot_be_read() {
        let app = settings::tests::app();
        let agreed = service(200, "{}");
        vault::refuse_reads(true);
        let said = activate_with(app.handle(), &agreed.url(), FROM_SERVICE_SEMESTER);
        vault::refuse_reads(false);
        assert_eq!(said, Err(KEYCHAIN_LOCKED.into()));
        assert!(agreed.bodies().is_empty());
    }

    #[test]
    fn a_key_for_another_licence_frees_this_mac_from_the_old_one() {
        let app = settings::tests::app();
        let handle = app.handle();
        let agreed = service(200, "{}");
        let yearly = subscription("yearly", "sub_1", "2027-03-19T10:00:00Z");
        activate_with(handle, &agreed.url(), &yearly).unwrap();
        activate_with(handle, &agreed.url(), &yearly).unwrap();
        assert_eq!(agreed.bodies().len(), 2, "the same licence frees nothing");
        activate_with(handle, &agreed.url(), FROM_SERVICE_SEMESTER).unwrap();
        let freed: serde_json::Value = serde_json::from_str(&agreed.bodies()[3]).unwrap();
        assert_eq!(freed["licenceId"], "sub_1");
        assert_eq!(saved(handle).unwrap().plan, Plan::Semester);
    }

    #[test]
    fn removing_the_key_frees_this_mac_and_works_offline() {
        let app = settings::tests::app();
        let handle = app.handle();
        let agreed = service(200, "{}");
        activate_with(handle, &agreed.url(), FROM_SERVICE_SEMESTER).unwrap();
        block_on(remove(handle, &Client::plain(), &agreed.url())).unwrap();
        assert_eq!(agreed.bodies().len(), 2);
        assert_eq!(
            agreed.bodies()[0],
            agreed.bodies()[1],
            "the same ids, to free"
        );
        assert_eq!(saved(handle), None);
        save_key(handle, FROM_SERVICE_SEMESTER).unwrap();
        block_on(remove(handle, &Client::plain(), &Server::closed_url())).unwrap();
        assert_eq!(saved(handle), None, "removed offline too");
    }

    #[test]
    fn a_removal_that_cannot_be_saved_keeps_the_key_and_trying_again_frees_this_mac() {
        let app = settings::tests::app();
        let handle = app.handle();
        let agreed = service(200, "{}");
        activate_with(handle, &agreed.url(), FROM_SERVICE_SEMESTER).unwrap();
        let removing = || block_on(remove(handle, &Client::plain(), &agreed.url()));
        let failed = settings::tests::while_saves_fail(removing);
        assert!(failed.unwrap_err().contains("could not be saved"));
        assert_eq!(agreed.bodies().len(), 1, "nothing freed yet");
        assert_eq!(saved(handle).map(|key| key.plan), Some(Plan::Semester));
        removing().unwrap();
        assert_eq!(saved(handle), None);
        assert_eq!(agreed.bodies().len(), 2, "this Mac is freed");
        assert_eq!(agreed.bodies()[0], agreed.bodies()[1], "the same ids");
    }

    #[test]
    fn removing_asks_nothing_without_a_key_or_a_machine_id() {
        let app = settings::tests::app();
        let handle = app.handle();
        let server = service(200, "{}");
        block_on(remove(handle, &Client::plain(), &server.url())).unwrap();
        save_key(handle, FROM_SERVICE_SEMESTER).unwrap();
        block_on(remove(handle, &Client::plain(), &server.url())).unwrap();
        assert!(
            server.bodies().is_empty(),
            "a key saved before activation existed"
        );
    }

    /// Activates the saved key at start on the test app with the licence service `server`.
    fn at_start_with(app: &AppHandle<tauri::test::MockRuntime>, renewals: &Renewals, server: &str) {
        block_on(at_start(app, renewals, &Client::plain(), server));
    }

    /// The licence id this Mac's record says is activated.
    fn activated(app: &AppHandle<tauri::test::MockRuntime>) -> Option<String> {
        vault::read(app).unwrap().activated
    }

    /// The main screen's notice on the test app, with what `renewals` heard.
    fn notice(
        app: &AppHandle<tauri::test::MockRuntime>,
        renewals: &Renewals,
    ) -> Option<crate::licence::Notice> {
        crate::licence::view(app, renewals, crate::licence::now(app)).notice
    }

    #[test]
    fn a_key_saved_before_activation_is_activated_once_at_start_and_then_never_again() {
        let app = settings::tests::app();
        let handle = app.handle();
        save_key(handle, FROM_SERVICE_SEMESTER).unwrap();
        let agreed = service(200, r#"{"ok":true}"#);
        let renewals = Renewals::default();
        at_start_with(handle, &renewals, &agreed.url());
        let machine = vault::read(handle).unwrap().machine_id.unwrap();
        let sent = serde_json::json!({ "licenceId": "sub_1TestSemesterAbc", "machineId": machine });
        assert_eq!(agreed.bodies(), [sent.to_string()]);
        assert_eq!(activated(handle).as_deref(), Some("sub_1TestSemesterAbc"));
        at_start_with(handle, &renewals, &agreed.url());
        at_start_with(handle, &Renewals::default(), &agreed.url());
        assert_eq!(agreed.bodies().len(), 1, "not this run, nor the next start");
        assert_eq!(notice(handle, &renewals), None);
    }

    #[test]
    fn offline_or_busy_at_start_shows_nothing_and_asks_again_at_the_next_start() {
        let app = settings::tests::app();
        let handle = app.handle();
        save_key(handle, FROM_SERVICE_SEMESTER).unwrap();
        let renewals = Renewals::default();
        at_start_with(handle, &renewals, &Server::closed_url());
        assert_eq!(
            renewals.activation("sub_1TestSemesterAbc"),
            Some(Activation::Offline)
        );
        let busy = service(502, "{}");
        at_start_with(handle, &renewals, &busy.url());
        assert!(busy.bodies().is_empty(), "once a run");
        let next_start = Renewals::default();
        at_start_with(handle, &next_start, &busy.url());
        assert_eq!(busy.bodies().len(), 1, "asked again at the next start");
        assert_eq!(notice(handle, &renewals), None);
        assert_eq!(notice(handle, &next_start), None);
        assert_eq!(activated(handle), None);
        assert!(saved(handle).is_some(), "the key keeps working");
    }

    #[test]
    fn a_fourth_mac_or_a_revoked_licence_at_start_keeps_the_key_and_says_so() {
        let app = settings::tests::app();
        let handle = app.handle();
        save_key(handle, FROM_SERVICE_SEMESTER).unwrap();
        let full = service(409, r#"{"error":"too_many_macs"}"#);
        let renewals = Renewals::default();
        at_start_with(handle, &renewals, &full.url());
        assert_eq!(
            notice(handle, &renewals),
            Some(crate::licence::Notice::TooManyMacs)
        );
        let revoked = service(403, r#"{"error":"revoked"}"#);
        let next_start = Renewals::default();
        at_start_with(handle, &next_start, &revoked.url());
        assert_eq!(
            notice(handle, &next_start),
            Some(crate::licence::Notice::Revoked)
        );
        assert_eq!(
            saved(handle).unwrap().plan,
            Plan::Semester,
            "the key is kept"
        );
        assert_eq!(activated(handle), None);
        let agreed = service(200, "{}");
        activate_with(handle, &agreed.url(), FROM_SERVICE_SEMESTER).unwrap();
        assert_eq!(notice(handle, &next_start), None, "activated by hand since");
    }

    #[test]
    fn nothing_is_asked_at_start_without_a_key_or_while_the_keychain_cannot_be_read() {
        let app = settings::tests::app();
        let handle = app.handle();
        let server = service(200, "{}");
        at_start_with(handle, &Renewals::default(), &server.url());
        save_key(handle, FROM_SERVICE_SEMESTER).unwrap();
        vault::refuse_reads(true);
        at_start_with(handle, &Renewals::default(), &server.url());
        vault::refuse_reads(false);
        assert!(server.bodies().is_empty());
    }

    #[test]
    fn activating_records_the_licence_removing_clears_it_and_another_key_replaces_it() {
        let app = settings::tests::app();
        let handle = app.handle();
        let agreed = service(200, "{}");
        let yearly = subscription("yearly", "sub_1", "2027-03-19T10:00:00Z");
        activate_with(handle, &agreed.url(), &yearly).unwrap();
        assert_eq!(activated(handle).as_deref(), Some("sub_1"));
        activate_with(handle, &agreed.url(), FROM_SERVICE_SEMESTER).unwrap();
        assert_eq!(activated(handle).as_deref(), Some("sub_1TestSemesterAbc"));
        block_on(remove(handle, &Client::plain(), &agreed.url())).unwrap();
        assert_eq!(activated(handle), None);
    }

    #[test]
    fn a_key_removed_while_it_was_activated_at_start_is_not_recorded() {
        let app = settings::tests::app();
        let handle = app.handle();
        save_key(handle, FROM_SERVICE_SEMESTER).unwrap();
        crate::licence::forget(handle).unwrap();
        crate::licence::mark_activated(handle, "sub_1TestSemesterAbc");
        assert_eq!(activated(handle), None);
    }
}
