//! Keeping a Monthly or Yearly key fresh. The licence service sets a key's end date the
//! grace days after the paid period ends, so from that many days before that date, when
//! the next payment is taken, Lectern asks the service for the key with the new end date.
//! Only the licence id is sent. An ended key is still renewed if the subscription was paid
//! after all.

use std::time::{Duration, Instant};

use chrono::{DateTime, TimeDelta, Utc};
use parking_lot::Mutex;
use serde::Deserialize;

use super::activation::Activation;
use super::key::{self, Licence, Plan};
use crate::shared::grace_days;
use crate::system::http::{Answer, Client};

/// The licence service's path that renews keys.
pub(super) const RENEW_PATH: &str = "/renew";
/// How long before its end date a key is renewed: the days the licence service adds after
/// the paid period (`graceDays` in `app/shared/plans.json` and `contract.json`, which a test
/// ties together).
pub(super) fn renew_before() -> TimeDelta {
    TimeDelta::days(grace_days().into())
}
/// How long before its end date the window asks the user to go online, when renewing
/// could not reach the licence service.
pub const WARN_BEFORE: TimeDelta = TimeDelta::days(3);
/// The shortest time between two requests about the same key.
const ASK_AGAIN_AFTER: Duration = Duration::from_secs(60 * 60);
/// What the licence service answers when the purchase behind a key lacks what a key needs
/// (its email address, or a plan it knows): only support can put that right.
const UNPROCESSABLE: u16 = 422;
/// What a network in front of the licence service answers when it blocks a request, and
/// what the service itself answers, with its own [`REVOKED`] error, for a revoked licence.
pub(super) const FORBIDDEN: u16 = 403;
/// The service's error for a licence the owner revoked.
pub(super) const REVOKED: &str = "revoked";

/// What the licence service said about renewing a key.
#[derive(Debug, PartialEq, Eq)]
pub enum Outcome {
    /// A key for the same licence with a later end date, checked and ready to save.
    Renewed(Licence),
    /// The same end date: the next payment is not taken yet. The key, checked, still says
    /// when it was issued, which keeps the licence's time right.
    NotYet(Licence),
    /// The subscription is cancelled, unpaid or unknown.
    Refused,
    /// The purchase lacks what a key needs; asked again later, but support has to help.
    NeedsSupport,
    /// The service could not be reached or gave no usable answer; asked again later.
    Unreachable,
}

/// What the last request about a key heard, without the new key itself.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Heard {
    /// See [`Outcome::Renewed`].
    Renewed,
    /// See [`Outcome::NotYet`].
    NotYet,
    /// See [`Outcome::Refused`].
    Refused,
    /// See [`Outcome::NeedsSupport`].
    NeedsSupport,
    /// See [`Outcome::Unreachable`].
    Unreachable,
}

impl Outcome {
    /// What is remembered of this answer.
    pub fn heard(&self) -> Heard {
        match self {
            Self::Renewed(_) => Heard::Renewed,
            Self::NotYet(_) => Heard::NotYet,
            Self::Refused => Heard::Refused,
            Self::NeedsSupport => Heard::NeedsSupport,
            Self::Unreachable => Heard::Unreachable,
        }
    }
}

/// Whether `licence` is renewed at `now`: Monthly or Yearly, from the grace days before its
/// end date, and still after it.
pub fn is_due(licence: &Licence, now: DateTime<Utc>) -> bool {
    licence.plan != Plan::Lifetime
        && licence
            .expires
            .is_some_and(|end| now >= end - renew_before())
}

/// Whether `licence` is asked about at `now`: it is due, and it was not asked about in the
/// last hour.
pub fn should_ask(licence: &Licence, renewals: &Renewals, now: DateTime<Utc>) -> bool {
    is_due(licence, now) && renewals.may_ask(&licence.id, Instant::now())
}

/// Asks the licence service at `service` to renew `licence`, sending only its id, and checks
/// a new key against `public_key`.
pub async fn ask(client: &Client, service: &str, licence: &Licence, public_key: &[u8]) -> Outcome {
    let body = serde_json::json!({ "licenceId": licence.id });
    let url = format!("{service}{RENEW_PATH}");
    match client.post_json(&url, &body).await {
        Ok(answer) => outcome(licence, &answer, public_key),
        Err(_) => Outcome::Unreachable,
    }
}

/// The licence service's reply when it has a key.
#[derive(Deserialize)]
struct Reply {
    /// The key with the subscription's current end date.
    key: String,
}

/// What `answer` means for `licence`. Too many requests, server errors, a 403 that is not
/// the service's own and a refusal whose body is not the service's JSON error (a page from
/// a network in between) pass; a purchase the service cannot process needs support; any
/// other refusal (cancelled, unknown, revoked) says the plan was not renewed.
fn outcome(licence: &Licence, answer: &Answer, public_key: &[u8]) -> Outcome {
    match answer.status {
        200 => renewed(licence, &answer.body, public_key),
        FORBIDDEN if service_error(&answer.body).as_deref() == Some(REVOKED) => Outcome::Refused,
        429 | FORBIDDEN => Outcome::Unreachable,
        400..=499 if !is_service_error(&answer.body) => Outcome::Unreachable,
        UNPROCESSABLE => Outcome::NeedsSupport,
        400..=499 => Outcome::Refused,
        _ => Outcome::Unreachable,
    }
}

/// Whether `body` is the licence service's own refusal, `{"error": "<what went wrong>"}`,
/// not some other server's page.
fn is_service_error(body: &[u8]) -> bool {
    service_error(body).is_some()
}

/// What went wrong, if `body` is the licence service's own refusal.
pub(super) fn service_error(body: &[u8]) -> Option<String> {
    let reply = serde_json::from_slice::<serde_json::Value>(body).ok()?;
    reply.get("error")?.as_str().map(str::to_owned)
}

/// The new key in `body`, if it is for the same licence and ends later. A key that does
/// not check out is no answer.
fn renewed(licence: &Licence, body: &[u8], public_key: &[u8]) -> Outcome {
    let Ok(Reply { key }) = serde_json::from_slice(body) else {
        return Outcome::Unreachable;
    };
    match key::read(&key, public_key) {
        Ok(new) if new.id != licence.id => Outcome::Unreachable,
        Ok(new) if new.expires > licence.expires => Outcome::Renewed(new),
        Ok(new) => Outcome::NotYet(new),
        Err(_) => Outcome::Unreachable,
    }
}

/// The last request about a key in this run, so the service is asked at most once an hour
/// per key and the window can say what it answered, and what activating the saved key at
/// start heard (`activation::at_start`), so that is asked once a run.
#[derive(Default)]
pub struct Renewals(Mutex<Option<Attempt>>, Mutex<Option<(String, Activation)>>);

/// One request about a key.
#[derive(Debug, Clone)]
struct Attempt {
    /// The licence asked about.
    id: String,
    /// When.
    at: Instant,
    /// What the service said.
    heard: Heard,
}

impl Renewals {
    /// Whether the licence `id` may be asked about at `now`.
    pub fn may_ask(&self, id: &str, now: Instant) -> bool {
        self.0.lock().as_ref().is_none_or(|last| {
            last.id != id || now.saturating_duration_since(last.at) >= ASK_AGAIN_AFTER
        })
    }

    /// Remembers that the licence `id` was asked about at `at` and what the service said.
    pub fn record(&self, id: &str, at: Instant, heard: Heard) {
        *self.0.lock() = Some(Attempt {
            id: id.to_owned(),
            at,
            heard,
        });
    }

    /// What the service said last about the licence `id`, if it was asked in this run.
    pub fn last(&self, id: &str) -> Option<Heard> {
        let last = self.0.lock();
        last.as_ref().filter(|a| a.id == id).map(|a| a.heard)
    }

    /// Remembers what activating the licence `id` at start heard.
    pub fn record_activation(&self, id: &str, heard: Activation) {
        *self.1.lock() = Some((id.to_owned(), heard));
    }

    /// What activating the licence `id` at start heard, if it was asked in this run.
    pub fn activation(&self, id: &str) -> Option<Activation> {
        let last = self.1.lock();
        last.as_ref()
            .filter(|(asked, _)| asked == id)
            .map(|(_, heard)| *heard)
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::licence::key::tests::{at, public_key, subscription};
    use crate::testing::server::{Behaviour, Server};

    /// The Monthly test licence `sub_1`, ending at `expires`.
    fn monthly(expires: &str) -> Licence {
        key::read(&subscription("monthly", "sub_1", expires), &public_key()).unwrap()
    }

    /// A refusal as the licence service sends it: `status` with its JSON error body.
    pub(crate) fn refusal(status: u16) -> Answer {
        Answer {
            status,
            body: br#"{"error":"subscription_inactive"}"#.to_vec(),
        }
    }

    /// A 200 reply carrying `key`.
    fn reply_with(key: &str) -> Answer {
        Answer {
            status: 200,
            body: serde_json::json!({ "key": key, "plan": "monthly" })
                .to_string()
                .into_bytes(),
        }
    }

    #[test]
    fn a_subscription_is_due_from_seven_days_before_its_end_and_after_it() {
        let licence = monthly("2027-03-19T10:00:00Z");
        assert!(!is_due(&licence, at("2027-03-12T09:59:59Z")));
        assert!(is_due(&licence, at("2027-03-12T10:00:00Z")));
        assert!(is_due(&licence, at("2027-05-01T00:00:00Z")));
        let lifetime = key::read(key::tests::FROM_SERVICE_LIFETIME, &public_key()).unwrap();
        assert!(!is_due(&lifetime, at("2127-01-01T00:00:00Z")));
    }

    #[test]
    fn a_later_key_for_the_same_licence_renews_it() {
        let licence = monthly("2027-03-19T10:00:00Z");
        let later = subscription("monthly", "sub_1", "2027-04-19T10:00:00Z");
        let Outcome::Renewed(new) = outcome(&licence, &reply_with(&later), &public_key()) else {
            panic!("not renewed");
        };
        assert_eq!(new.expires, Some(at("2027-04-19T10:00:00Z")));
        assert_eq!(new.text, later);
    }

    #[test]
    fn the_same_end_date_means_the_payment_is_not_taken_yet() {
        let licence = monthly("2027-03-19T10:00:00Z");
        let same = reply_with(&licence.text);
        assert_eq!(
            outcome(&licence, &same, &public_key()),
            Outcome::NotYet(licence.clone())
        );
    }

    #[test]
    fn a_key_for_another_licence_or_one_that_does_not_check_out_is_no_answer() {
        let licence = monthly("2027-03-19T10:00:00Z");
        let other = subscription("monthly", "sub_2", "2027-04-19T10:00:00Z");
        for answer in [
            reply_with(&other),
            reply_with("not.a key"),
            Answer {
                status: 200,
                body: b"{}".to_vec(),
            },
        ] {
            assert_eq!(
                outcome(&licence, &answer, &public_key()),
                Outcome::Unreachable
            );
        }
    }

    #[test]
    fn refusals_say_not_renewed_and_busy_or_broken_servers_are_asked_again() {
        let licence = monthly("2027-03-19T10:00:00Z");
        for status in [400, 404, 409] {
            assert_eq!(
                outcome(&licence, &refusal(status), &public_key()),
                Outcome::Refused
            );
        }
        for status in [202, 429, 500, 502] {
            assert_eq!(
                outcome(&licence, &refusal(status), &public_key()),
                Outcome::Unreachable
            );
        }
    }

    #[test]
    fn a_403_or_a_refusal_that_is_not_the_services_json_is_asked_again() {
        let licence = monthly("2027-03-19T10:00:00Z");
        let with = |status, body: &[u8]| Answer {
            status,
            body: body.to_vec(),
        };
        for answer in [
            refusal(403),
            with(403, b"<html>Access denied</html>"),
            with(409, b"<html>Blocked</html>"),
            with(404, b""),
            with(400, b"[]"),
            with(422, b"<html>Error</html>"),
        ] {
            assert_eq!(
                outcome(&licence, &answer, &public_key()),
                Outcome::Unreachable,
                "status {}",
                answer.status
            );
        }
    }

    #[test]
    fn a_revoked_licence_is_not_renewed() {
        let licence = monthly("2027-03-19T10:00:00Z");
        let revoked = Answer {
            status: 403,
            body: br#"{"error":"revoked"}"#.to_vec(),
        };
        assert_eq!(outcome(&licence, &revoked, &public_key()), Outcome::Refused);
    }

    #[test]
    fn a_purchase_the_service_cannot_process_needs_support() {
        let licence = monthly("2027-03-19T10:00:00Z");
        let unprocessable = Answer {
            status: 422,
            body: br#"{"error":"missing_email"}"#.to_vec(),
        };
        let heard = outcome(&licence, &unprocessable, &public_key());
        assert_eq!(heard, Outcome::NeedsSupport);
        assert_eq!(heard.heard(), Heard::NeedsSupport);
    }

    #[test]
    fn a_key_is_asked_about_when_due_and_not_asked_in_the_last_hour() {
        let licence = monthly("2027-03-19T10:00:00Z");
        let renewals = Renewals::default();
        assert!(!should_ask(&licence, &renewals, at("2027-03-01T00:00:00Z")));
        assert!(should_ask(&licence, &renewals, at("2027-03-14T00:00:00Z")));
        renewals.record("sub_1", Instant::now(), Heard::NotYet);
        assert!(!should_ask(&licence, &renewals, at("2027-03-14T00:00:00Z")));
        let lifetime = key::read(key::tests::FROM_SERVICE_LIFETIME, &public_key()).unwrap();
        assert!(!should_ask(
            &lifetime,
            &Renewals::default(),
            at("2127-01-01T00:00:00Z")
        ));
    }

    #[test]
    fn asking_sends_only_the_licence_id() {
        let licence = monthly("2027-03-19T10:00:00Z");
        let server = Server::new(refusal(409).body, Behaviour::Answer(409));
        let asked = |url: &str| {
            let key = public_key();
            tauri::async_runtime::block_on(ask(&Client::plain(), url, &licence, &key))
        };
        assert_eq!(asked(&server.url()), Outcome::Refused);
        assert_eq!(server.bodies(), [r#"{"licenceId":"sub_1"}"#]);
        assert_eq!(asked(&Server::closed_url()), Outcome::Unreachable);
    }

    #[test]
    fn the_service_is_asked_about_a_key_at_most_once_an_hour() {
        let renewals = Renewals::default();
        let start = Instant::now();
        assert!(renewals.may_ask("sub_1", start));
        assert_eq!(renewals.last("sub_1"), None);
        renewals.record("sub_1", start, Heard::Unreachable);
        assert!(!renewals.may_ask("sub_1", start + Duration::from_secs(60)));
        assert!(renewals.may_ask("sub_2", start));
        assert!(renewals.may_ask("sub_1", start + ASK_AGAIN_AFTER));
        assert_eq!(renewals.last("sub_1"), Some(Heard::Unreachable));
        assert_eq!(renewals.last("sub_2"), None);
        assert_eq!(Outcome::Refused.heard(), Heard::Refused);
        let licence = monthly("2027-03-19T10:00:00Z");
        assert_eq!(Outcome::NotYet(licence).heard(), Heard::NotYet);
    }
}
