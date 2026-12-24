//! What the licence keeps outside the settings file, so deleting that file or reinstalling
//! the app gives no new free lectures and setting the clock back does not bring an ended
//! plan back: the free lectures used, the latest time Lectern has seen and the newest key
//! taken. It also holds this Mac's random machine id, which the licence service counts a key's
//! Macs by (`activation.rs`). On macOS it is one item in the user's Keychain, read and written through Apple's
//! Security framework. On Windows it is one generic credential in the user's Credential
//! Manager; a record an earlier version left in the settings file is moved there once.
//! Elsewhere it is kept in the settings file.
//!
//! It is not protected against the user: whoever owns the Keychain or Credential Manager can
//! rewrite or delete the item. Spoiled bytes count every free lecture as used, but a record
//! reset to valid empty JSON, or deleted, also forgets the latest time seen and the newest
//! key, and gives this Mac a new machine id, which then takes a key's place on another of its
//! 3 Macs.

use std::sync::{Mutex, Once, PoisonError};

use chrono::{DateTime, TimeDelta, Utc};
use ring::rand::{SecureRandom, SystemRandom};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Runtime};

use crate::shared::free_lectures;

/// The Keychain item's service: the app's bundle id, so the user can find it by name.
#[cfg(all(target_os = "macos", not(test)))]
const SERVICE: &str = "com.lecternstudy.lectern";
/// The Keychain item's account.
#[cfg(all(target_os = "macos", not(test)))]
const ACCOUNT: &str = "licence";
/// The Credential Manager credential's target name, so the user can find it by name.
#[cfg(all(windows, not(test)))]
const TARGET: &str = "com.lecternstudy.lectern/licence";
/// How far the clock must move on before the latest time seen is saved again, so the
/// Keychain is not written on every look.
const SAVE_EVERY: TimeDelta = TimeDelta::hours(1);

/// Held while the record is read and written back, so a lecture counted while the time is
/// saved is never lost to the other's older copy.
static CHANGING: Mutex<()> = Mutex::new(());
/// Done once a spoiled record has been logged, so it is said once a run, not on every read.
static SPOILED_SAID: Once = Once::new();

/// What is kept: the free lectures used, the latest time seen, the newest key taken, this
/// Mac's machine id and the licence activated with it.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Record {
    /// How many lectures were transcribed free.
    pub free_used: u32,
    /// The latest time Lectern has seen, in seconds since 1970.
    pub latest_seen: i64,
    /// The newest key taken; none in a record from before keys were compared.
    #[serde(default)]
    pub newest: Option<Newest>,
    /// This Mac's random id for the licence service (a version 4 UUID); none in a record from
    /// before keys were activated, or until a key is first activated.
    #[serde(default)]
    pub machine_id: Option<String>,
    /// The licence id of the key activated on this Mac; none in a record from before keys were
    /// activated, and none once the key is removed, so a saved key without it is activated at
    /// start (`activation::at_start`).
    #[serde(default)]
    pub activated: Option<String>,
}

/// The newest key taken: when it was issued, its licence and its end date. `newest.rs`
/// decides by it which keys are refused.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Newest {
    /// When it was issued, in seconds since 1970; 0 for a version 1 key.
    pub issued: i64,
    /// Its licence id.
    pub id: String,
    /// When it ends, in seconds since 1970.
    pub expires: i64,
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
            free_used: free_lectures(),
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

/// This Mac's machine id: the one kept, or a new random one, kept from now on. Fails when the
/// store cannot be read or written.
pub fn machine_id<R: Runtime>(app: &AppHandle<R>) -> Result<String, String> {
    let fresh = random_machine_id()?;
    let record = change(app, |record| {
        record.machine_id.is_none().then_some(Record {
            machine_id: Some(fresh),
            ..record
        })
    })?;
    record
        .machine_id
        .ok_or_else(|| "the machine id was not kept".to_owned())
}

/// Keeps `licence_id` as the licence activated on this Mac, or none once its key is removed.
pub fn set_activated<R: Runtime>(
    app: &AppHandle<R>,
    licence_id: Option<&str>,
) -> Result<(), String> {
    let activated = licence_id.map(str::to_owned);
    change(app, |record| {
        (record.activated != activated).then_some(Record {
            activated,
            ..record
        })
    })
    .map(drop)
}

/// A random version 4 UUID in lowercase, the shape the licence service takes as a machine id.
fn random_machine_id() -> Result<String, String> {
    let mut bytes = [0_u8; 16];
    SystemRandom::new()
        .fill(&mut bytes)
        .map_err(|_| "this computer gave no random bytes".to_owned())?;
    // The version (4: random) and the variant (RFC 9562) take these bits.
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    let hex: String = bytes.iter().map(|byte| format!("{byte:02x}")).collect();
    let parts = [
        &hex[..8],
        &hex[8..12],
        &hex[12..16],
        &hex[16..20],
        &hex[20..],
    ];
    Ok(parts.join("-"))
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

/// The user's Credential Manager on Windows.
#[cfg(all(windows, not(test)))]
mod backend {
    use tauri::{AppHandle, Runtime};

    /// The credential's bytes, moved from the settings file the first time.
    pub fn read<R: Runtime>(app: &AppHandle<R>) -> Result<Option<Vec<u8>>, String> {
        super::read_moving_settings(app, super::TARGET)
    }

    /// Writes the credential, creating it the first time.
    pub fn write<R: Runtime>(_: &AppHandle<R>, bytes: &[u8]) -> Result<(), String> {
        super::credential::write(super::TARGET, bytes)
    }
}

/// The settings file, on systems without a store of their own, and in tests, where each test
/// thread has a settings file of its own and the user's Keychain is never touched.
#[cfg(any(test, not(any(target_os = "macos", windows))))]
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

/// The credential named `target`. When there is none, a record an earlier version kept in the
/// settings file is written to it and only then removed from the settings, so it is moved
/// once and never lost.
#[cfg(windows)]
fn read_moving_settings<R: Runtime>(
    app: &AppHandle<R>,
    target: &str,
) -> Result<Option<Vec<u8>>, String> {
    if let Some(bytes) = credential::read(target)? {
        return Ok(Some(bytes));
    }
    let Some(text) = crate::settings::licence_record(app) else {
        return Ok(None);
    };
    credential::write(target, text.as_bytes())?;
    crate::settings::forget_licence_record(app)?;
    Ok(Some(text.into_bytes()))
}

/// One generic credential in the user's Credential Manager, through the Windows API.
#[cfg(windows)]
mod credential {
    use std::io::Error;
    use std::ptr;

    use windows_sys::Win32::Foundation::ERROR_NOT_FOUND;
    use windows_sys::Win32::Security::Credentials::{
        CRED_MAX_CREDENTIAL_BLOB_SIZE, CRED_PERSIST_LOCAL_MACHINE, CRED_TYPE_GENERIC, CREDENTIALW,
        CredFree, CredReadW, CredWriteW,
    };

    /// `text` as the Windows API takes it: UTF-16, ending with a zero.
    fn wide(text: &str) -> Vec<u16> {
        text.encode_utf16().chain([0]).collect()
    }

    /// The credential's bytes, or none if it does not exist.
    pub fn read(target: &str) -> Result<Option<Vec<u8>>, String> {
        let name = wide(target);
        let mut found: *mut CREDENTIALW = ptr::null_mut();
        // SAFETY: `name` is UTF-16 ending with a zero and lives past the call; `found` is a
        // valid place for the pointer CredReadW writes.
        if unsafe { CredReadW(name.as_ptr(), CRED_TYPE_GENERIC, 0, &raw mut found) } == 0 {
            let error = Error::last_os_error();
            return match error.raw_os_error() {
                Some(code) if code == ERROR_NOT_FOUND as i32 => Ok(None),
                _ => Err(format!("Credential Manager could not be read: {error}")),
            };
        }
        // SAFETY: CredReadW succeeded, so `found` points to a credential whose blob, unless
        // null, holds `CredentialBlobSize` bytes. They are copied before the one CredFree.
        let bytes = unsafe {
            let credential = &*found;
            let bytes = if credential.CredentialBlob.is_null() {
                Vec::new()
            } else {
                std::slice::from_raw_parts(
                    credential.CredentialBlob,
                    credential.CredentialBlobSize as usize,
                )
                .to_vec()
            };
            CredFree(found.cast_const().cast());
            bytes
        };
        Ok(Some(bytes))
    }

    /// Writes the credential, creating it the first time. Fails, writing nothing, when the
    /// bytes are more than Credential Manager keeps.
    pub fn write(target: &str, bytes: &[u8]) -> Result<(), String> {
        let size = u32::try_from(bytes.len())
            .ok()
            .filter(|size| *size <= CRED_MAX_CREDENTIAL_BLOB_SIZE)
            .ok_or_else(|| {
                format!(
                    "the licence record is {} bytes, more than the {CRED_MAX_CREDENTIAL_BLOB_SIZE} \
                     Credential Manager keeps",
                    bytes.len()
                )
            })?;
        let mut name = wide(target);
        let credential = CREDENTIALW {
            Type: CRED_TYPE_GENERIC,
            TargetName: name.as_mut_ptr(),
            CredentialBlobSize: size,
            CredentialBlob: bytes.as_ptr().cast_mut(),
            Persist: CRED_PERSIST_LOCAL_MACHINE,
            ..CREDENTIALW::default()
        };
        // SAFETY: `credential` names `name`, UTF-16 ending with a zero, and `size` bytes of
        // `bytes`, both alive past the call; CredWriteW only reads them and keeps a copy.
        if unsafe { CredWriteW(&raw const credential, 0) } == 0 {
            let error = Error::last_os_error();
            return Err(format!("Credential Manager could not be written: {error}"));
        }
        Ok(())
    }

    #[cfg(test)]
    mod tests {
        use windows_sys::Win32::Security::Credentials::CredDeleteW;

        use super::*;

        /// A target name no other test or run uses.
        fn throwaway(test: &str) -> String {
            format!(
                "com.lecternstudy.lectern.tests/{test}/{}",
                std::process::id()
            )
        }

        /// Deletes the credential, if it exists.
        fn delete(target: &str) {
            let name = wide(target);
            // SAFETY: `name` is UTF-16 ending with a zero and lives past the call.
            unsafe { CredDeleteW(name.as_ptr(), CRED_TYPE_GENERIC, 0) };
        }

        #[test]
        fn a_credential_is_written_read_back_and_missing_before() {
            let target = throwaway("written");
            delete(&target);
            assert_eq!(read(&target), Ok(None));
            write(&target, b"{\"freeUsed\":2}").unwrap();
            assert_eq!(read(&target), Ok(Some(b"{\"freeUsed\":2}".to_vec())));
            write(&target, b"{\"freeUsed\":3}").unwrap();
            assert_eq!(read(&target), Ok(Some(b"{\"freeUsed\":3}".to_vec())));
            delete(&target);
        }

        #[test]
        fn a_record_too_big_for_credential_manager_is_refused_and_nothing_written() {
            let target = throwaway("too-big");
            delete(&target);
            let too_big = vec![b'x'; CRED_MAX_CREDENTIAL_BLOB_SIZE as usize + 1];
            assert!(write(&target, &too_big).unwrap_err().contains("2561 bytes"));
            assert_eq!(read(&target), Ok(None));
        }

        #[test]
        fn a_record_in_the_settings_file_is_moved_once_and_removed_from_it() {
            let app = crate::settings::tests::app();
            let handle = app.handle();
            let target = throwaway("moved");
            delete(&target);
            assert_eq!(
                crate::licence::vault::read_moving_settings(handle, &target),
                Ok(None)
            );
            crate::settings::save_licence_record(handle, "{\"freeUsed\":2}").unwrap();
            let moved = crate::licence::vault::read_moving_settings(handle, &target);
            assert_eq!(moved, Ok(Some(b"{\"freeUsed\":2}".to_vec())));
            assert_eq!(read(&target), Ok(Some(b"{\"freeUsed\":2}".to_vec())));
            assert_eq!(crate::settings::licence_record(handle), None);
            crate::settings::save_licence_record(handle, "{\"freeUsed\":0}").unwrap();
            let kept = crate::licence::vault::read_moving_settings(handle, &target);
            assert_eq!(
                kept,
                Ok(Some(b"{\"freeUsed\":2}".to_vec())),
                "the credential wins"
            );
            delete(&target);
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
        assert_eq!(read(handle).unwrap().free_used, free_lectures());
        change(handle, Some).unwrap();
        let mended = backend::read(handle).unwrap().unwrap();
        let mended: Record = serde_json::from_slice(&mended).unwrap();
        assert_eq!(mended.free_used, free_lectures(), "written back whole");
    }

    #[test]
    fn a_record_from_before_keys_were_compared_keeps_its_count_and_time() {
        let app = crate::settings::tests::app();
        backend::write(app.handle(), br#"{"freeUsed":2,"latestSeen":5}"#).unwrap();
        let kept = read(app.handle()).unwrap();
        assert_eq!(
            (
                kept.free_used,
                kept.latest_seen,
                kept.newest,
                kept.machine_id,
                kept.activated
            ),
            (2, 5, None, None, None)
        );
    }

    #[test]
    fn the_machine_id_is_a_random_uuid_made_once_and_kept_with_the_rest() {
        let app = crate::settings::tests::app();
        let handle = app.handle();
        write(
            handle,
            &Record {
                free_used: 2,
                ..Record::default()
            },
        )
        .unwrap();
        let id = machine_id(handle).unwrap();
        assert_eq!(machine_id(handle).unwrap(), id, "kept");
        assert_eq!(read(handle).unwrap().free_used, 2);
        let shape = |c: char| c == '-' || c.is_ascii_digit() || ('a'..='f').contains(&c);
        assert!(id.chars().all(shape), "{id}");
        let groups: Vec<usize> = id.split('-').map(str::len).collect();
        assert_eq!(groups, [8, 4, 4, 4, 12]);
        assert_eq!(&id[14..15], "4", "version 4");
        assert!("89ab".contains(&id[19..20]), "the variant");
        assert_ne!(random_machine_id().unwrap(), random_machine_id().unwrap());
    }

    #[test]
    fn a_machine_id_cannot_be_made_while_the_keychain_cannot_be_read() {
        let app = crate::settings::tests::app();
        refuse_reads(true);
        let made = machine_id(app.handle());
        refuse_reads(false);
        assert!(made.is_err());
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
