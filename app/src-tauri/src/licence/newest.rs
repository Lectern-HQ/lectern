//! The newest key Lectern has taken, kept with the free lectures (`vault.rs`), so a key issued
//! before it is refused: an older key, for example one from before a refund, cannot be pasted
//! back or written into the settings file. A key for the same licence that ends no earlier is
//! always taken, so the key from the thank-you page still works after a renewal.
//!
//! A key's issue time comes from the licence service's clock, so it also keeps the licence's
//! time right: the latest time seen is never earlier than the newest key's issue time, and a
//! key the licence service has just sent sets it, which puts right a clock once set ahead.

use serde::{Deserialize, Serialize};

use super::key::Licence;
use super::vault::Record;

/// The newest key taken: when it was issued, its licence and its end date.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Newest {
    /// When it was issued, in seconds since 1970; 0 for a version 1 key.
    pub issued: i64,
    /// Its licence id.
    pub id: String,
    /// When it ends, in seconds since 1970; none for Lifetime.
    pub expires: Option<i64>,
}

impl Newest {
    /// What is kept of `licence`.
    fn of(licence: &Licence) -> Self {
        Self {
            issued: licence.issued.timestamp(),
            id: licence.id.clone(),
            expires: licence.expires.map(|end| end.timestamp()),
        }
    }

    /// Whether `licence` may be used while this is the newest key taken: issued no earlier, or
    /// for the same licence and plan kind (with or without an end date) and ending no earlier.
    fn admits(&self, licence: &Licence) -> bool {
        let candidate = Self::of(licence);
        candidate.issued >= self.issued
            || (candidate.id == self.id
                && candidate.expires.is_some() == self.expires.is_some()
                && candidate.expires >= self.expires)
    }
}

/// Whether `licence` may be used while `newest` is the newest key taken, if any is.
pub fn admits(newest: Option<&Newest>, licence: &Licence) -> bool {
    newest.is_none_or(|newest| newest.admits(licence))
}

/// A key issued before the newest one taken, and not for the same licence ending no earlier.
#[derive(Debug, PartialEq, Eq)]
pub struct Older;

/// What taking `licence` makes of `record`, `from_service` when the licence service has just
/// sent it: the record to keep, none when nothing changes, or [`Older`] when it is refused.
/// A key issued no earlier than the newest becomes the newest, and the latest time seen
/// becomes at least its issue time, or exactly that when the service has just sent it and
/// it is newer than any key taken before.
pub fn taken(
    record: &Record,
    licence: &Licence,
    from_service: bool,
) -> Result<Option<Record>, Older> {
    let newest = record.newest.as_ref();
    if !admits(newest, licence) {
        return Err(Older);
    }
    let issued = licence.issued.timestamp();
    if newest.is_some_and(|newest| issued < newest.issued) {
        return Ok(None);
    }
    // Only a reply newer than any key taken may turn the time back: the same reply sent again
    // must not. A version 1 key says no time, so it leaves the time seen as it is.
    let fresh = newest.is_none_or(|newest| issued > newest.issued);
    let latest_seen = if from_service && fresh && issued > 0 {
        issued
    } else {
        record.latest_seen.max(issued)
    };
    let changed = Record {
        latest_seen,
        newest: Some(newer(newest, licence)),
        ..record.clone()
    };
    Ok((changed != *record).then_some(changed))
}

/// What is kept of `licence`, taken after `newest`: a reply for the same licence that ends
/// earlier keeps the later end date already taken, so the saved key still passes.
fn newer(newest: Option<&Newest>, licence: &Licence) -> Newest {
    let candidate = Newest::of(licence);
    match newest {
        Some(newest) if newest.id == candidate.id => Newest {
            expires: candidate.expires.max(newest.expires),
            ..candidate
        },
        _ => candidate,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::licence::key::tests::{issued, public_key, subscription};
    use crate::licence::key::{self};

    /// Seconds since 1970 of the tests' first issue time.
    const ISSUED: i64 = 1_793_000_000;
    /// A day, in seconds.
    const DAY: i64 = 24 * 60 * 60;

    /// The licence a version 2 Yearly key for `id`, ending at `expires` and issued at
    /// `issued_at`, describes.
    fn yearly(id: &str, expires: &str, issued_at: i64) -> Licence {
        key::read(
            &issued("yearly", id, Some(expires), issued_at),
            &public_key(),
        )
        .unwrap()
    }

    /// The licence a version 2 Lifetime key for `id`, issued at `issued_at`, describes.
    fn issued_lifetime(id: &str, issued_at: i64) -> Licence {
        key::read(&issued("lifetime", id, None, issued_at), &public_key()).unwrap()
    }

    /// A record whose newest key is `licence`, last seen at `latest_seen`.
    fn holding(licence: &Licence, latest_seen: i64) -> Record {
        Record {
            free_used: 2,
            latest_seen,
            newest: Some(Newest::of(licence)),
            ..Record::default()
        }
    }

    #[test]
    fn the_first_key_becomes_the_newest_and_raises_the_time_seen() {
        let licence = yearly("sub_1", "2027-12-01T00:00:00Z", ISSUED);
        let kept = taken(&Record::default(), &licence, false).unwrap().unwrap();
        assert_eq!(kept.newest, Some(Newest::of(&licence)));
        assert_eq!(kept.latest_seen, ISSUED);
        assert!(admits(None, &licence));
    }

    #[test]
    fn a_key_issued_earlier_for_another_licence_is_refused() {
        let newer = yearly("sub_2", "2027-12-01T00:00:00Z", ISSUED);
        let older = yearly("sub_1", "2028-12-01T00:00:00Z", ISSUED - DAY);
        let record = holding(&newer, ISSUED);
        assert_eq!(taken(&record, &older, false), Err(Older));
        assert!(!admits(record.newest.as_ref(), &older));
        let version_1 = subscription("yearly", "sub_1", "2028-12-01T00:00:00Z");
        let version_1 = key::read(&version_1, &public_key()).unwrap();
        assert!(!admits(record.newest.as_ref(), &version_1));
    }

    #[test]
    fn a_key_for_the_same_licence_ending_no_earlier_is_taken_but_changes_nothing() {
        let renewed = yearly("sub_1", "2027-12-01T00:00:00Z", ISSUED);
        let record = holding(&renewed, ISSUED);
        let from_thank_you_page = yearly("sub_1", "2027-12-01T00:00:00Z", ISSUED - DAY);
        assert_eq!(taken(&record, &from_thank_you_page, true), Ok(None));
        assert!(admits(record.newest.as_ref(), &from_thank_you_page));
        let ending_earlier = yearly("sub_1", "2027-11-01T00:00:00Z", ISSUED - DAY);
        assert_eq!(taken(&record, &ending_earlier, false), Err(Older));
    }

    #[test]
    fn a_key_with_an_end_date_and_one_without_are_different_plans() {
        let monthly = yearly("same_id", "2027-12-01T00:00:00Z", ISSUED);
        let lifetime = issued("lifetime", "same_id", None, ISSUED - DAY);
        let lifetime = key::read(&lifetime, &public_key()).unwrap();
        assert!(!admits(Some(&Newest::of(&monthly)), &lifetime));
        let monthly_earlier = yearly("same_id", "2027-12-01T00:00:00Z", ISSUED - DAY);
        let lifetime_newest = Newest::of(&issued_lifetime("same_id", ISSUED));
        assert!(!admits(Some(&lifetime_newest), &monthly_earlier));
    }

    #[test]
    fn a_newer_reply_ending_earlier_keeps_the_later_end_date() {
        let renewed = yearly("sub_1", "2027-12-01T00:00:00Z", ISSUED);
        let ending_earlier = yearly("sub_1", "2027-11-01T00:00:00Z", ISSUED + DAY);
        let kept = taken(&holding(&renewed, ISSUED), &ending_earlier, true);
        let newest = kept.unwrap().unwrap().newest.unwrap();
        assert_eq!(newest.issued, ISSUED + DAY);
        assert_eq!(newest.expires, Newest::of(&renewed).expires);
    }

    #[test]
    fn a_pasted_key_never_turns_the_time_seen_back() {
        let first = yearly("sub_1", "2027-12-01T00:00:00Z", ISSUED);
        let later = ISSUED + 30 * DAY;
        let pasted = yearly("sub_2", "2028-12-01T00:00:00Z", ISSUED + DAY);
        let kept = taken(&holding(&first, later), &pasted, false)
            .unwrap()
            .unwrap();
        assert_eq!(kept.latest_seen, later);
        assert_eq!(kept.newest, Some(Newest::of(&pasted)));
        assert_eq!(kept.free_used, 2);
    }

    #[test]
    fn a_key_just_sent_by_the_service_sets_the_time_seen_both_ways() {
        let first = yearly("sub_1", "2027-12-01T00:00:00Z", ISSUED);
        let reply = yearly("sub_1", "2027-12-01T00:00:00Z", ISSUED + DAY);
        let set_ahead = taken(&holding(&first, ISSUED + 1000 * DAY), &reply, true);
        assert_eq!(set_ahead.unwrap().unwrap().latest_seen, ISSUED + DAY);
        let set_back = taken(&holding(&first, ISSUED), &reply, true);
        assert_eq!(set_back.unwrap().unwrap().latest_seen, ISSUED + DAY);
    }

    #[test]
    fn an_older_reply_sent_again_cannot_turn_the_time_back() {
        let newest = yearly("sub_1", "2027-12-01T00:00:00Z", ISSUED + DAY);
        let replayed = yearly("sub_1", "2027-12-01T00:00:00Z", ISSUED);
        let record = holding(&newest, ISSUED + 10 * DAY);
        assert_eq!(taken(&record, &replayed, true), Ok(None));
    }

    #[test]
    fn the_newest_reply_sent_again_cannot_turn_the_time_back() {
        let newest = yearly("sub_1", "2027-12-01T00:00:00Z", ISSUED);
        let record = holding(&newest, ISSUED + 10 * DAY);
        assert_eq!(taken(&record, &newest, true), Ok(None));
    }

    #[test]
    fn a_version_1_reply_says_no_time_and_leaves_the_time_seen() {
        let version_1 = subscription("yearly", "sub_1", "2027-12-01T00:00:00Z");
        let version_1 = key::read(&version_1, &public_key()).unwrap();
        let record = Record {
            latest_seen: ISSUED,
            ..Record::default()
        };
        let kept = taken(&record, &version_1, true).unwrap().unwrap();
        assert_eq!(kept.latest_seen, ISSUED);
        assert_eq!(
            taken(&kept, &version_1, true),
            Ok(None),
            "already the newest"
        );
    }
}
