//! The licence service's own answers, checked against this app. `contract.json` is written by
//! `scripts/contract-check.mjs` in Lectern-HQ/lectern-licence-worker: it runs the service's code
//! against mocked Stripe checkouts and keeps the keys and replies it gave, signed with a
//! throwaway key pair whose public half is in the file. When the service changes what it
//! answers, the file is written again there and copied here, and these tests say whether the
//! app still reads every key and reply the way the service means them.

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use chrono::TimeDelta;
use serde::Deserialize;

use super::activation::{self, ACTIVATE_PATH, Activation, DEACTIVATE_PATH, SERVICE};
use super::key::tests::at;
use super::key::{self, Licence, NotAKey, Plan};
use super::macs::{self, FREE_PATH, Holder, MACS_PATH, Refused};
use super::renewal::{self, Outcome, RENEW_PATH};
use crate::shared::{grace_days, macs_per_key};
use crate::system::http::Client;
use crate::testing::server::{Behaviour, Server};

/// The file, as the licence service wrote it.
const CONTRACT: &str = include_str!("contract.json");

/// What the licence service answered, as the file keeps it.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Contract {
    /// Where the service is, for example `https://licence.lecternstudy.com`.
    service: String,
    /// The throwaway public key the file's keys are signed with, 32 bytes in standard base64.
    public_key: String,
    /// The days the service adds after a paid period before a key ends.
    grace_days: i64,
    /// The limits the service keeps for each key.
    limits: Limits,
    /// The keys `/key` gave for a monthly, a yearly and a lifetime checkout.
    keys: Vec<Issued>,
    /// How `/renew` is asked and what it answered.
    renew: Route<Meaning>,
    /// How `/activate` is asked and what it answered, from a first Mac to a fourth one.
    activate: Route<ActivationMeaning>,
    /// How `/deactivate` is asked and what it answered.
    deactivate: Route<String>,
    /// How `/macs` is asked and what it answered.
    macs: Route<MacsMeaning>,
    /// How `/macs/free` is asked and what it answered, from a Mac not active to the yearly cap.
    macs_free: Route<MacsMeaning>,
    /// Keys that must be refused.
    tampered: Vec<Tampered>,
}

/// The limits the service keeps for each key, which `app/shared/plans.json` also writes in
/// its `licence` block for the app and the website.
#[derive(Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Limits {
    /// How many Macs one key works on (`MAX_MACS` in the service).
    macs_per_key: u32,
    /// How many Macs a key may free from Your Macs each year (`REMOTE_FREES_PER_YEAR`).
    frees_per_year: u32,
}

/// `app/shared/plans.json`, only its `licence` block.
#[derive(Deserialize)]
struct SharedPlans {
    /// The limits the app and the website show.
    licence: Limits,
}

/// One checkout's answer from `/key`.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Issued {
    /// Which checkout, for messages.
    case: String,
    /// The Checkout Session id the thank-you page asked with.
    session_id: String,
    /// When the subscription's paid period ends; none for Lifetime.
    period_end: Option<String>,
    /// The JSON the thank-you page receives.
    body: KeyReply,
    /// What the service signed into the key.
    payload: Payload,
}

/// The JSON `/key` and `/renew` send with a key.
#[derive(Deserialize)]
struct KeyReply {
    /// The licence key.
    key: String,
    /// Its plan.
    plan: Plan,
    /// When it ends; none for Lifetime.
    expires: Option<String>,
}

/// What a key says, as the service signed it.
#[derive(Deserialize)]
struct Payload {
    /// The subscription or the checkout.
    id: String,
    /// The buyer's email address.
    email: String,
    /// The plan.
    plan: Plan,
    /// When it ends; none for Lifetime.
    expires: Option<String>,
    /// Whether it was bought in Stripe's live mode.
    livemode: bool,
    /// When it was issued, in seconds since 1970.
    issued: i64,
}

/// How one route of the service is asked and what it answered, each answer labelled with an
/// `M` that says what it means.
#[derive(Deserialize)]
struct Route<M> {
    /// The HTTP method it takes.
    method: String,
    /// Its path on the service.
    path: String,
    /// Its answers, for `/renew` from a paid period not over yet to a busy service.
    answers: Vec<Asked<M>>,
}

/// One answer from a route.
#[derive(Deserialize)]
struct Asked<M> {
    /// What happened to the subscription, for messages.
    case: String,
    /// The JSON body it was asked with.
    sent: serde_json::Value,
    /// The HTTP status it answered.
    status: u16,
    /// The JSON body it answered.
    body: serde_json::Value,
    /// What the answer means.
    meaning: M,
}

/// What a `/renew` answer means for the saved key, in the service's words.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Meaning {
    /// The same key: the next payment is not taken yet.
    Same,
    /// A key for the same licence that ends later.
    Later,
    /// Cancelled, unpaid or unknown: the key runs out.
    Refused,
    /// The purchase lacks what a key needs: only support can help.
    Support,
    /// Busy or broken: asked again later.
    Retry,
}

/// What an `/activate` answer means for the key entered, in the service's words.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
enum ActivationMeaning {
    /// Active on this Mac: the key is saved.
    Active,
    /// Already on as many other Macs as a key may be.
    TooManyMacs,
    /// The licence was revoked.
    Revoked,
    /// Not a request the service reads.
    Invalid,
    /// Busy or broken: try again later.
    Retry,
}

/// What a `/macs` or `/macs/free` answer means for the list of Macs, in the service's words.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
enum MacsMeaning {
    /// The Macs and the frees left.
    List,
    /// The key freed as many Macs as it may this year.
    FreeLimit,
    /// The licence was revoked.
    Revoked,
    /// Not a key the service signed.
    InvalidKey,
    /// Busy or broken: try again shortly.
    Retry,
}

/// A key that must be refused, and why.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Tampered {
    /// How it was changed, for messages.
    case: String,
    /// The key.
    key: String,
    /// `signature` or `shape`.
    refused_for: String,
}

/// The file, read.
fn contract() -> Contract {
    serde_json::from_str(CONTRACT).expect("contract.json is the service's contract")
}

/// The file's throwaway public key.
fn public_key(contract: &Contract) -> Vec<u8> {
    STANDARD.decode(&contract.public_key).unwrap()
}

/// The Monthly key from `/key`, read: the one the renewal answers are about.
fn monthly(contract: &Contract) -> Licence {
    let issued = contract
        .keys
        .iter()
        .find(|k| k.payload.plan == Plan::Monthly);
    key::read(&issued.unwrap().body.key, &public_key(contract)).unwrap()
}

/// Whether `outcome` is what the service `meaning` says.
fn means(outcome: &Outcome, meaning: &Meaning) -> bool {
    matches!(
        (outcome, meaning),
        (Outcome::NotYet(_), Meaning::Same)
            | (Outcome::Renewed(_), Meaning::Later)
            | (Outcome::Refused, Meaning::Refused)
            | (Outcome::NeedsSupport, Meaning::Support)
            | (Outcome::Unreachable, Meaning::Retry)
    )
}

#[test]
fn every_key_the_service_issues_is_read_as_it_was_signed() {
    let contract = contract();
    assert_eq!(
        contract.keys.len(),
        3,
        "a monthly, a yearly and a lifetime key"
    );
    for issued in &contract.keys {
        let licence = key::read(&issued.body.key, &public_key(&contract)).unwrap();
        let signed = &issued.payload;
        assert_eq!(licence.id, signed.id, "{}", issued.case);
        assert_eq!(licence.email, signed.email, "{}", issued.case);
        assert_eq!((licence.plan, issued.body.plan), (signed.plan, signed.plan));
        assert_eq!(licence.expires, signed.expires.as_deref().map(at));
        assert_eq!(issued.body.expires, signed.expires, "{}", issued.case);
        assert_eq!(licence.issued.timestamp(), signed.issued, "{}", issued.case);
        let live = issued.session_id.starts_with("cs_live_");
        assert_eq!(
            signed.livemode, live,
            "{}: livemode follows the checkout",
            issued.case
        );
    }
}

#[test]
fn a_subscription_key_renews_from_the_end_of_its_paid_period_and_ends_after_the_grace_days() {
    let contract = contract();
    let second = TimeDelta::seconds(1);
    for issued in &contract.keys {
        let licence = key::read(&issued.body.key, &public_key(&contract)).unwrap();
        let Some(period_end) = issued.period_end.as_deref().map(at) else {
            assert_eq!((licence.plan, licence.expires), (Plan::Lifetime, None));
            assert!(!renewal::is_due(&licence, at("2127-01-01T00:00:00Z")));
            continue;
        };
        let end = licence.expires.unwrap();
        assert_eq!(end - period_end, TimeDelta::days(contract.grace_days));
        assert!(
            !renewal::is_due(&licence, period_end - second),
            "{}",
            issued.case
        );
        assert!(renewal::is_due(&licence, period_end), "{}", issued.case);
        assert!(!licence.has_ended(end - second) && licence.has_ended(end));
    }
}

#[test]
fn the_app_starts_renewing_as_many_days_before_the_end_as_the_service_adds() {
    assert_eq!(
        renewal::renew_before(),
        TimeDelta::days(contract().grace_days)
    );
}

#[test]
fn every_tampered_key_is_refused() {
    let contract = contract();
    assert!(!contract.tampered.is_empty());
    for tampered in &contract.tampered {
        let why = match tampered.refused_for.as_str() {
            "signature" => NotAKey::Signature,
            "shape" => NotAKey::Shape,
            other => panic!("{}: unknown reason {other}", tampered.case),
        };
        let read = key::read(&tampered.key, &public_key(&contract));
        assert_eq!(read, Err(why), "{}", tampered.case);
    }
}

#[test]
fn the_app_asks_renew_where_and_with_what_the_service_reads() {
    let contract = contract();
    assert_eq!(
        (SERVICE, RENEW_PATH),
        (contract.service.as_str(), contract.renew.path.as_str())
    );
    assert_eq!(contract.renew.method, "POST", "the app posts JSON");
    let licence = monthly(&contract);
    let server = Server::new(Vec::new(), Behaviour::Status(409));
    let key = public_key(&contract);
    tauri::async_runtime::block_on(renewal::ask(
        &Client::plain(),
        &server.url(),
        &licence,
        &key,
    ));
    let sent: serde_json::Value = serde_json::from_str(&server.bodies()[0]).unwrap();
    let with_a_key = contract.renew.answers.iter().filter(|a| a.status == 200);
    for answer in with_a_key {
        assert_eq!(
            answer.sent, sent,
            "{}: the service gave a key for this body",
            answer.case
        );
    }
}

#[test]
fn each_renew_answer_means_to_the_app_what_the_service_means_by_it() {
    let contract = contract();
    let licence = monthly(&contract);
    let key = public_key(&contract);
    for answer in &contract.renew.answers {
        let body = serde_json::to_vec(&answer.body).unwrap();
        let server = Server::new(body, Behaviour::Answer(answer.status));
        let outcome = tauri::async_runtime::block_on(renewal::ask(
            &Client::plain(),
            &server.url(),
            &licence,
            &key,
        ));
        let meant = &answer.meaning;
        assert!(
            means(&outcome, meant),
            "{}: {outcome:?}, not {meant:?}",
            answer.case
        );
    }
}

/// Whether `activation` is what the service `meaning` says.
fn activation_means(activation: Activation, meaning: &ActivationMeaning) -> bool {
    matches!(
        (activation, meaning),
        (Activation::Active, ActivationMeaning::Active)
            | (Activation::TooManyMacs, ActivationMeaning::TooManyMacs)
            | (Activation::Revoked, ActivationMeaning::Revoked)
            | (Activation::Invalid, ActivationMeaning::Invalid)
            | (
                Activation::Busy | Activation::Offline,
                ActivationMeaning::Retry
            )
    )
}

/// The names of the fields of a JSON object, sorted.
fn fields(value: &serde_json::Value) -> Vec<String> {
    let mut names: Vec<String> = value
        .as_object()
        .into_iter()
        .flatten()
        .map(|(k, _)| k.clone())
        .collect();
    names.sort();
    names
}

#[test]
fn the_app_activates_and_frees_a_mac_where_and_with_what_the_service_reads() {
    let contract = contract();
    assert_eq!(SERVICE, contract.service);
    let routes = [(
        &contract.activate.method,
        &contract.activate.path,
        ACTIVATE_PATH,
    )];
    let freeing = [(
        &contract.deactivate.method,
        &contract.deactivate.path,
        DEACTIVATE_PATH,
    )];
    for (method, path, ours) in routes.into_iter().chain(freeing) {
        assert_eq!((method.as_str(), path.as_str()), ("POST", ours));
    }
    let server = Server::new(Vec::new(), Behaviour::Status(200));
    let client = Client::plain();
    tauri::async_runtime::block_on(async {
        activation::ask(&client, &server.url(), "cs_live_1", "m").await;
        activation::free(&client, &server.url(), "cs_live_1", "m").await;
    });
    let sent: Vec<serde_json::Value> = server
        .bodies()
        .iter()
        .map(|b| serde_json::from_str(b).unwrap())
        .collect();
    let active = contract.activate.answers.iter().filter(|a| a.status == 200);
    let freed = contract.deactivate.answers.iter();
    let asked = active
        .map(|a| (&a.case, &a.sent))
        .chain(freed.map(|a| (&a.case, &a.sent)));
    for (case, body) in asked {
        assert_eq!(fields(body), fields(&sent[0]), "{case}");
    }
    assert_eq!(sent[0], sent[1], "freeing names the same ids");
}

#[test]
fn each_activate_answer_means_to_the_app_what_the_service_means_by_it() {
    let contract = contract();
    for answer in &contract.activate.answers {
        let body = serde_json::to_vec(&answer.body).unwrap();
        let server = Server::new(body, Behaviour::Answer(answer.status));
        let activation = tauri::async_runtime::block_on(activation::ask(
            &Client::plain(),
            &server.url(),
            "cs_live_1",
            "m",
        ));
        let meant = &answer.meaning;
        assert!(
            activation_means(activation, meant),
            "{}: {activation:?}, not {meant:?}",
            answer.case
        );
    }
}

#[test]
fn a_key_works_on_as_many_macs_as_the_service_allows() {
    let contract = contract();
    let answers = &contract.activate.answers;
    let refused = answers
        .iter()
        .position(|a| matches!(a.meaning, ActivationMeaning::TooManyMacs))
        .unwrap();
    let mut macs: Vec<&serde_json::Value> = answers[..refused]
        .iter()
        .map(|a| &a.sent["machineId"])
        .collect();
    macs.dedup();
    assert_eq!(macs.len(), macs_per_key() as usize);
}

/// Whether `said`, what the app made of an answer, is what the service `meaning` says.
fn macs_mean(said: &Result<macs::MacsView, Refused>, meaning: &MacsMeaning) -> bool {
    matches!(
        (said, meaning),
        (Ok(_), MacsMeaning::List)
            | (Err(Refused::FreeLimit(Some(_))), MacsMeaning::FreeLimit)
            | (Err(Refused::Revoked), MacsMeaning::Revoked)
            | (Err(Refused::InvalidKey), MacsMeaning::InvalidKey)
            | (
                Err(Refused::RateLimited | Refused::Busy),
                MacsMeaning::Retry
            )
    )
}

#[test]
fn each_macs_answer_means_to_the_app_what_the_service_means_by_it() {
    let contract = contract();
    let answers = contract.macs.answers.iter();
    for answer in answers.chain(&contract.macs_free.answers) {
        let body = serde_json::to_vec(&answer.body).unwrap();
        let server = Server::new(body, Behaviour::Answer(answer.status));
        let said = tauri::async_runtime::block_on(macs::ask(&Client::plain(), &server.url(), "k"));
        let meant = &answer.meaning;
        assert!(
            macs_mean(&said, meant),
            "{}: {said:?}, not {meant:?}",
            answer.case
        );
    }
}

#[test]
fn the_app_lists_and_frees_macs_where_and_with_what_the_service_reads() {
    let contract = contract();
    let routes = [
        (&contract.macs, MACS_PATH),
        (&contract.macs_free, FREE_PATH),
    ];
    for (route, ours) in routes {
        assert_eq!((route.method.as_str(), route.path.as_str()), ("POST", ours));
    }
    let server = Server::new(Vec::new(), Behaviour::Status(200));
    let holder = Holder::new("k", Some("here"));
    tauri::async_runtime::block_on(async {
        drop(macs::list(&Client::plain(), &server.url(), &holder).await);
        drop(macs::free(&Client::plain(), &server.url(), &holder, "there").await);
    });
    let sent: Vec<serde_json::Value> = server
        .bodies()
        .iter()
        .map(|b| serde_json::from_str(b).unwrap())
        .collect();
    for (route, ours) in [(&contract.macs, &sent[0]), (&contract.macs_free, &sent[1])] {
        for answer in &route.answers {
            assert_eq!(fields(&answer.sent), fields(ours), "{}", answer.case);
        }
    }
}

#[test]
fn the_service_keeps_the_limits_the_app_and_the_website_show() {
    let shared: SharedPlans =
        serde_json::from_str(include_str!("../../../shared/plans.json")).unwrap();
    let contract = contract();
    assert_eq!(contract.limits, shared.licence);
    assert_eq!(contract.grace_days, i64::from(grace_days()));
}
