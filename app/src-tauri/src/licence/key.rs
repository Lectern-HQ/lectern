//! Licence keys, checked on this computer only. A key is `base64url(payload).base64url(signature)`:
//! the licence service (Lectern-HQ/lectern-licence-worker) signs the payload's JSON with
//! Ed25519, and the app checks that signature with the public key built into it, then
//! reads what the payload says. Nothing is asked online to check a key.

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use chrono::{DateTime, Utc};
use ring::signature::{ED25519, UnparsedPublicKey};
use serde::{Deserialize, Serialize};

/// The longest text read as a key; a real key is about 250 characters.
const MAX_KEY_LENGTH: usize = 2048;
/// The payload version this app reads.
const VERSION: u8 = 1;

/// What a key was bought as.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Plan {
    /// Paid each month; the key ends unless it is renewed.
    Monthly,
    /// Paid each year; the key ends unless it is renewed.
    Yearly,
    /// Paid once; the key never ends.
    Lifetime,
}

/// A key whose signature checked out, and what it says.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Licence {
    /// The key itself, without spaces or line breaks, as it is saved.
    pub text: String,
    /// The subscription (Monthly, Yearly) or the purchase (Lifetime) it was issued for; the
    /// one thing ever sent, and only to renew.
    pub id: String,
    /// The buyer's email address, shown in Settings.
    pub email: String,
    /// What it was bought as.
    pub plan: Plan,
    /// When it stops working; never for Lifetime.
    pub expires: Option<DateTime<Utc>>,
}

impl Licence {
    /// Whether it has stopped working at `now`. A Lifetime key never does.
    pub fn has_ended(&self, now: DateTime<Utc>) -> bool {
        self.expires.is_some_and(|end| now >= end)
    }
}

/// Why a text is not a licence key. The window says the same for each; the kinds are for
/// the tests.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NotAKey {
    /// Not two base64url parts joined by a dot, or far too long.
    Shape,
    /// The signature does not match: the key was changed, or not made by the licence service.
    Signature,
    /// Signed, but not something this version reads.
    Content,
}

/// The payload as the licence service signs it.
#[derive(Deserialize)]
struct Payload {
    /// The payload's version.
    v: u8,
    /// See [`Licence::id`].
    id: String,
    /// See [`Licence::email`].
    email: String,
    /// See [`Licence::plan`].
    plan: Plan,
    /// When it ends, as an ISO date and time; none for Lifetime.
    expires: Option<String>,
}

/// Checks `text` against `public_key` (32 raw bytes) and reads it. Spaces and line breaks
/// a paste may add are left out first.
pub fn read(text: &str, public_key: &[u8]) -> Result<Licence, NotAKey> {
    let text: String = text.chars().filter(|c| !c.is_whitespace()).collect();
    if text.len() > MAX_KEY_LENGTH {
        return Err(NotAKey::Shape);
    }
    let (payload, signature) = text.split_once('.').ok_or(NotAKey::Shape)?;
    let decode = |part: &str| URL_SAFE_NO_PAD.decode(part).map_err(|_| NotAKey::Shape);
    let (payload, signature) = (decode(payload)?, decode(signature)?);
    // The signature covers the payload's bytes as sent, so they are checked before parsing.
    UnparsedPublicKey::new(&ED25519, public_key)
        .verify(&payload, &signature)
        .map_err(|_| NotAKey::Signature)?;
    let payload = serde_json::from_slice(&payload).map_err(|_| NotAKey::Content)?;
    licence(text, payload)
}

/// The licence a signed `payload` describes, if this version reads it: version 1, and an
/// end date for Monthly and Yearly but none for Lifetime.
fn licence(text: String, payload: Payload) -> Result<Licence, NotAKey> {
    if payload.v != VERSION {
        return Err(NotAKey::Content);
    }
    let expires = payload
        .expires
        .as_deref()
        .map(DateTime::parse_from_rfc3339)
        .transpose()
        .map_err(|_| NotAKey::Content)?
        .map(|end| end.with_timezone(&Utc));
    if expires.is_some() == (payload.plan == Plan::Lifetime) {
        return Err(NotAKey::Content);
    }
    Ok(Licence {
        text,
        id: payload.id,
        email: payload.email,
        plan: payload.plan,
        expires,
    })
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use ring::signature::{Ed25519KeyPair, KeyPair};

    /// The seed of the tests' own key pair; the real private key never leaves the licence
    /// service.
    const SEED: [u8; 32] = [7; 32];

    /// The tests' key pair.
    fn pair() -> Ed25519KeyPair {
        Ed25519KeyPair::from_seed_unchecked(&SEED).unwrap()
    }

    /// The tests' public key.
    pub fn public_key() -> Vec<u8> {
        pair().public_key().as_ref().to_vec()
    }

    /// A key for `payload`, signed with the tests' key pair the way the licence service signs.
    pub fn signed(payload: &serde_json::Value) -> String {
        let body = serde_json::to_vec(payload).unwrap();
        let signature = pair().sign(&body);
        format!(
            "{}.{}",
            URL_SAFE_NO_PAD.encode(&body),
            URL_SAFE_NO_PAD.encode(signature.as_ref())
        )
    }

    /// A key for `plan` with `id` that ends at `expires`.
    pub fn subscription(plan: &str, id: &str, expires: &str) -> String {
        signed(&serde_json::json!({
            "v": 1, "id": id, "email": "sam@example.com", "plan": plan, "expires": expires
        }))
    }

    /// Made by the licence service's own `signLicence` with the tests' seed, so the app and the
    /// service are checked to agree on the encoding, not only Rust with itself.
    pub const FROM_SERVICE_MONTHLY: &str = "eyJ2IjoxLCJpZCI6InN1Yl8xVGVzdE1vbnRobHlBYmMiLCJlbWFpbCI6InNhbS5rZWxsZXJAZXhhbXBsZS5jb20iLCJwbGFuIjoibW9udGhseSIsImV4cGlyZXMiOiIyMDI3LTAzLTE5VDEwOjE1OjMwLjAwMFoifQ.hw9W4SXge3-zZyCm1EtYz3qF_lyTBcZuJfJTKikRhVF7PN1460YHa67Fk6kvgn2A3gKM_vcqkrj8guN6JehoBw";
    /// As above, a Lifetime key with an accented email address.
    pub const FROM_SERVICE_LIFETIME: &str = "eyJ2IjoxLCJpZCI6ImNzX2xpdmVfYTFUZXN0TGlmZXRpbWUiLCJlbWFpbCI6IsOpbG9kaWVAZXhhbXBsZS5jb20iLCJwbGFuIjoibGlmZXRpbWUiLCJleHBpcmVzIjpudWxsfQ.fJ9VSIcYhcTXNc3UHTLrH3wvhMZ-rPDFw99cjqRiSjs3MMjYdDonYB2aWkT8QK1dgq1Qi9jK_SwIW8y2_a9cBw";

    /// `text` as a time.
    pub fn at(text: &str) -> DateTime<Utc> {
        DateTime::parse_from_rfc3339(text)
            .unwrap()
            .with_timezone(&Utc)
    }

    #[test]
    fn a_monthly_key_from_the_licence_service_is_read() {
        let licence = read(FROM_SERVICE_MONTHLY, &public_key()).unwrap();
        assert_eq!(licence.id, "sub_1TestMonthlyAbc");
        assert_eq!(licence.email, "sam.keller@example.com");
        assert_eq!(licence.plan, Plan::Monthly);
        assert_eq!(licence.expires, Some(at("2027-03-19T10:15:30Z")));
        assert_eq!(licence.text, FROM_SERVICE_MONTHLY);
    }

    #[test]
    fn a_lifetime_key_from_the_licence_service_never_ends() {
        let licence = read(FROM_SERVICE_LIFETIME, &public_key()).unwrap();
        assert_eq!(licence.plan, Plan::Lifetime);
        assert_eq!(licence.email, "élodie@example.com");
        assert_eq!(licence.expires, None);
        assert!(!licence.has_ended(at("2127-01-01T00:00:00Z")));
    }

    #[test]
    fn a_key_ends_at_its_end_date() {
        let licence = read(FROM_SERVICE_MONTHLY, &public_key()).unwrap();
        assert!(!licence.has_ended(at("2027-03-19T10:15:29Z")));
        assert!(licence.has_ended(at("2027-03-19T10:15:30Z")));
    }

    #[test]
    fn spaces_and_line_breaks_from_a_paste_are_left_out() {
        let (head, tail) = FROM_SERVICE_MONTHLY.split_at(40);
        let pasted = format!("  {head}\n {tail}\t");
        assert_eq!(
            read(&pasted, &public_key()).unwrap().text,
            FROM_SERVICE_MONTHLY
        );
    }

    #[test]
    fn a_changed_key_is_refused() {
        let (payload, signature) = FROM_SERVICE_MONTHLY.split_once('.').unwrap();
        let body = String::from_utf8(URL_SAFE_NO_PAD.decode(payload).unwrap()).unwrap();
        let changed = body.replace("monthly", "yearly!");
        let changed = format!("{}.{signature}", URL_SAFE_NO_PAD.encode(changed));
        assert_eq!(read(&changed, &public_key()), Err(NotAKey::Signature));
    }

    #[test]
    fn a_key_signed_with_another_key_pair_is_refused() {
        let other = Ed25519KeyPair::from_seed_unchecked(&[8; 32]).unwrap();
        let other_key = other.public_key().as_ref().to_vec();
        assert_eq!(
            read(FROM_SERVICE_MONTHLY, &other_key),
            Err(NotAKey::Signature)
        );
    }

    #[test]
    fn text_that_is_not_a_key_is_refused_for_its_shape() {
        let long = "a".repeat(MAX_KEY_LENGTH + 1);
        for text in ["", "no dot", "!!.??", "a.b!", long.as_str()] {
            assert_eq!(read(text, &public_key()), Err(NotAKey::Shape), "{text}");
        }
        assert_eq!(read("YQ.Yg", &public_key()), Err(NotAKey::Signature));
    }

    #[test]
    fn a_signed_payload_this_version_does_not_read_is_refused() {
        let payloads = [
            serde_json::json!({"v": 2, "id": "sub_1", "email": "a@b.c", "plan": "monthly", "expires": "2027-01-01T00:00:00Z"}),
            serde_json::json!({"v": 1, "id": "sub_1", "email": "a@b.c", "plan": "weekly", "expires": "2027-01-01T00:00:00Z"}),
            serde_json::json!({"v": 1, "id": "sub_1", "email": "a@b.c", "plan": "monthly", "expires": null}),
            serde_json::json!({"v": 1, "id": "cs_1", "email": "a@b.c", "plan": "lifetime", "expires": "2027-01-01T00:00:00Z"}),
            serde_json::json!({"v": 1, "id": "sub_1", "email": "a@b.c", "plan": "yearly", "expires": "next year"}),
            serde_json::json!("not an object"),
        ];
        for payload in payloads {
            assert_eq!(
                read(&signed(&payload), &public_key()),
                Err(NotAKey::Content),
                "{payload}"
            );
        }
    }

    #[test]
    fn a_yearly_key_made_here_is_read_and_extra_fields_are_ignored() {
        let key = signed(&serde_json::json!({
            "v": 1, "id": "sub_2", "email": "a@b.c", "plan": "yearly",
            "expires": "2027-03-19T10:15:30.000Z", "extra": "ignored"
        }));
        let licence = read(&key, &public_key()).unwrap();
        assert_eq!(licence.plan, Plan::Yearly);
        assert_eq!(licence.expires, Some(at("2027-03-19T10:15:30Z")));
    }
}
