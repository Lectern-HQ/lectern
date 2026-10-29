//! What the licence keeps outside the settings file, so deleting that file or reinstalling
//! the app gives no new free lectures and setting the clock back does not bring an ended
//! plan back: the free lectures used, the latest time Lectern has seen and the newest key
//! taken. On macOS it is one item in the user's Keychain, read and written through Apple's
//! Security framework. Elsewhere, until Windows has its own store, it is kept in the settings
//! file.
//!
//! It is not protected against the user: whoever owns the Keychain can rewrite or delete the
//! item. Spoiled bytes count every free lecture as used, but a record reset to valid empty
//! JSON, or deleted, also forgets the latest time seen and the newest key.

use std::sync::{Mutex, Once, PoisonError};

use chrono::{DateTime, TimeDelta, Utc};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Runtime};

use super::FREE_LECTURES;
use super::newest::Newest;

/// The Keychain item's service: the app's bundle id, so the user can find it by name.
#[cfg(all(target_os = "macos", not(test)))]
const SERVICE: &str = "com.lecternstudy.lectern";
/// The Keychain item's account.
#[cfg(all(target_os = "macos", not(test)))]
const ACCOUNT: &str = "licence";
/// How far the clock must move on before the latest time seen is saved again, so the
/// Keychain is not written on every look.
const SAVE_EVERY: TimeDelta = TimeDelta::hours(1);

/// Held while the record is read and written back, so a lecture counted while the time is
/// saved is never lost to the other's older copy.
static CHANGING: Mutex<()> = Mutex::new(());
/// Done once a spoiled record has been logged, so it is said once a run, not on every read.
static SPOILED_SAID: Once = Once::new();

/// What is kept: the free lectures used, the latest time seen and the newest key taken.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Record {
    /// How many lectures were transcribed free.
    pub free_used: u32,
    /// The latest time Lectern has seen, in seconds since 1970.
    pub latest_seen: i64,
    /// The newest key taken (`newest.rs`); none in a record from before keys were compared.
    #[serde(default)]
    pub newest: Option<Newest>,
}

/// The record as kept; none before the first lecture or look at the clock. Fails when the
/// store cannot be read, for example when the user refused the Keychain's question. A record
/// whose bytes cannot be read counts every free lecture as used, so spoiling it gives none
/// back; the next change writes it whole again.
pub fn read<R: Runtime>(app: &AppHandle<R>) -> Result<Record, String> {
    let Some(bytes) = backend::read(app)? else {
        return Ok(Record::default());
    };
    Ok(serde_json::from_slice(&bytes).unwrap_or_else(|e| {
        SPOILED_SAID.call_once(|| {
            eprintln!("The licence record could not be read, so no free lecture is left: {e}");
        });
        Record {
            free_used: FREE_LECTURES,
            ..Record::default()
        }
    }))
}

/// Reads the record, hands it to `edit` and keeps what `edit` returns, if anything, with no
/// other change in between. Returns the record as it now stands.
pub fn change<R: Runtime>(
    app: &AppHandle<R>,
    edit: impl FnOnce(Record) -> Option<Record>,
) -> Result<Record, String> {
    let _held = CHANGING.lock().unwrap_or_else(PoisonError::into_inner);
    let record = read(app)?;
    match edit(record.clone()) {
        Some(changed) => write(app, &changed).map(|()| changed),
        None => Ok(record),
    }
}

/// Keeps `record` in place of the earlier one.
fn write<R: Runtime>(app: &AppHandle<R>, record: &Record) -> Result<(), String> {
    let bytes = serde_json::to_vec(record).map_err(|e| e.to_string())?;
    backend::write(app, &bytes)
}

/// The time the licence goes by: the clock, or the latest time seen if the clock is earlier,
/// so turning it back gains nothing. Saves the clock's time once it is an hour past the last
/// one kept. A store that cannot be read leaves the clock as it is.
pub fn now<R: Runtime>(app: &AppHandle<R>, clock: DateTime<Utc>) -> DateTime<Utc> {
    let mut latest = DateTime::<Utc>::default();
    // Keeping the time is a safeguard; the licence works the same if it fails once.
    drop(change(app, |record| {
        latest = DateTime::from_timestamp(record.latest_seen, 0).unwrap_or_default();
        (clock - latest >= SAVE_EVERY).then_some(Record {
            latest_seen: clock.timestamp(),
            ..record
        })
    }));
    clock.max(latest)
}

/// The user's Keychain on macOS.
#[cfg(all(target_os = "macos", not(test)))]
mod backend {
    use tauri::{AppHandle, Runtime};

    /// The item's bytes, if it exists.
    pub fn read<R: Runtime>(_: &AppHandle<R>) -> Result<Option<Vec<u8>>, String> {
        super::keychain::read(super::SERVICE, super::ACCOUNT)
    }

    /// Writes the item, creating it the first time.
    pub fn write<R: Runtime>(_: &AppHandle<R>, bytes: &[u8]) -> Result<(), String> {
        super::keychain::write(super::SERVICE, super::ACCOUNT, bytes)
    }
}

/// The settings file, on systems without a store of their own yet, and in tests, where each
/// test thread has a settings file of its own and the user's Keychain is never touched.
#[cfg(any(test, not(target_os = "macos")))]
mod backend {
    use tauri::{AppHandle, Runtime};

    #[cfg(test)]
    thread_local! {
        /// Whether reads fail on this test thread, as when the user refuses the Keychain's
        /// question.
        pub static REFUSED: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    }

    /// The record's bytes, if any were saved.
    pub fn read<R: Runtime>(app: &AppHandle<R>) -> Result<Option<Vec<u8>>, String> {
        #[cfg(test)]
        if REFUSED.get() {
            return Err("the Keychain could not be read: refused".into());
        }
        Ok(crate::settings::licence_record(app).map(String::into_bytes))
    }

    /// Saves the record's bytes.
    pub fn write<R: Runtime>(app: &AppHandle<R>, bytes: &[u8]) -> Result<(), String> {
        let text = std::str::from_utf8(bytes).map_err(|e| e.to_string())?;
        crate::settings::save_licence_record(app, text)
    }
}

/// One generic password item in the user's Keychain, through Apple's Security framework.
#[cfg(target_os = "macos")]
mod keychain {
    use security_framework::passwords;

    /// What the Security framework answers when there is no such item (`errSecItemNotFound`).
    const NOT_FOUND: i32 = -25300;

    /// The item's bytes, or none if it does not exist.
    pub fn read(service: &str, account: &str) -> Result<Option<Vec<u8>>, String> {
        match passwords::get_generic_password(service, account) {
            Ok(bytes) => Ok(Some(bytes)),
            Err(e) if e.code() == NOT_FOUND => Ok(None),
            Err(e) => Err(format!("the Keychain could not be read: {e}")),
        }
    }

    /// Writes the item, creating it the first time.
    pub fn write(service: &str, account: &str, bytes: &[u8]) -> Result<(), String> {
        passwords::set_generic_password(service, account, bytes)
            .map_err(|e| format!("the Keychain could not be written: {e}"))
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        /// Uses the real Keychain, so it is run by hand: `cargo test -- --ignored keychain`.
        #[test]
        #[ignore = "writes to the user's Keychain"]
        fn an_item_is_written_read_back_and_missing_before() {
            let service = "com.lecternstudy.lectern.tests";
            // Left over from an earlier run, or not there at all: either way it is gone.
            let _ = passwords::delete_generic_password(service, "licence");
            assert_eq!(read(service, "licence"), Ok(None));
            write(service, "licence", b"{\"freeUsed\":2}").unwrap();
            assert_eq!(
                read(service, "licence"),
                Ok(Some(b"{\"freeUsed\":2}".to_vec()))
            );
            passwords::delete_generic_password(service, "licence").unwrap();
        }
    }
}

/// Makes reads of the record fail, or work again, on this test thread.
#[cfg(test)]
pub fn refuse_reads(refused: bool) {
    backend::REFUSED.set(refused);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::licence::key::tests::at;

    #[test]
    fn nothing_kept_reads_as_no_free_lecture_used() {
        let app = crate::settings::tests::app();
        assert_eq!(read(app.handle()), Ok(Record::default()));
    }

    #[test]
    fn a_record_that_cannot_be_read_counts_every_free_lecture_as_used() {
        let app = crate::settings::tests::app();
        let handle = app.handle();
        backend::write(handle, b"not json").unwrap();
        assert_eq!(read(handle).unwrap().free_used, FREE_LECTURES);
        change(handle, Some).unwrap();
        let mended = backend::read(handle).unwrap().unwrap();
        let mended: Record = serde_json::from_slice(&mended).unwrap();
        assert_eq!(mended.free_used, FREE_LECTURES, "written back whole");
    }

    #[test]
    fn a_record_from_before_keys_were_compared_keeps_its_count_and_time() {
        let app = crate::settings::tests::app();
        backend::write(app.handle(), br#"{"freeUsed":2,"latestSeen":5}"#).unwrap();
        let kept = read(app.handle()).unwrap();
        assert_eq!(
            (kept.free_used, kept.latest_seen, kept.newest),
            (2, 5, None)
        );
    }

    #[test]
    fn a_clock_set_back_goes_by_the_latest_time_seen() {
        let app = crate::settings::tests::app();
        let handle = app.handle();
        let real = at("2027-03-20T00:00:00Z");
        assert_eq!(now(handle, real), real);
        assert_eq!(now(handle, at("2027-01-01T00:00:00Z")), real);
        assert_eq!(read(handle).unwrap().latest_seen, real.timestamp());
    }

    #[test]
    fn the_time_is_kept_again_only_an_hour_later_and_the_count_stays() {
        let app = crate::settings::tests::app();
        let handle = app.handle();
        let record = Record {
            free_used: 2,
            ..Record::default()
        };
        write(handle, &record).unwrap();
        now(handle, at("2027-03-20T00:00:00Z"));
        now(handle, at("2027-03-20T00:30:00Z"));
        let kept = read(handle).unwrap();
        assert_eq!(kept.latest_seen, at("2027-03-20T00:00:00Z").timestamp());
        assert_eq!(kept.free_used, 2);
        now(handle, at("2027-03-20T01:00:00Z"));
        let later = read(handle).unwrap().latest_seen;
        assert_eq!(later, at("2027-03-20T01:00:00Z").timestamp());
    }
}
