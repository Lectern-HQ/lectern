//! What Lectern remembers between runs, in a file in the app's data folder. Only the Rust
//! side reads and writes it: the window asks through commands. The file is read each time and
//! replaced whole at each change, so a save that fails, or a crash, leaves it as it was.

use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

use lectern_cookie_reader::Browser;
#[cfg(not(test))]
use tauri::Manager;
use tauri::{AppHandle, Runtime};

use crate::in_app_login;
use crate::shared::is_offered_language;
use crate::system::{new_file, own_dir};

/// The settings file, in the app's data folder.
#[cfg(not(test))]
const FILE: &str = "settings.json";
/// The key of whether the user went past the welcome, saved when the speech model's first
/// download starts.
const WELCOMED: &str = "welcomed";
/// The key of the browser the user chose, saved as its catalog id.
const BROWSER: &str = "browser";
/// The key of whether Lectern reads the chosen browser's login instead of the one made inside
/// it. Nothing is saved until the user decides, which no version before this setting did: that
/// is how someone who comes from one is known ([`browser_notice_due`]).
const BROWSER_LOGIN: &str = "browserLogin";
/// The key of the browser whose Keychain key was last read, saved as its catalog id.
const BROWSER_KEY_READ: &str = "browserKeyRead";
/// The key of the transcript language selected when the app opens, saved as its code.
const LANGUAGE: &str = "language";
/// The key of whether the downloaded recording is kept next to the transcript.
const KEEP_MEDIA: &str = "keepMedia";
/// The key of the last lecture site, saved as its host name only, never the link.
const LAST_SITE: &str = "lastSite";
/// The key of the folder the user chose for transcripts, saved as its full path.
const OUTPUT: &str = "outputFolder";
/// The key of the folders Lectern saved transcripts in, as full paths, for History.
const HISTORY_FOLDERS: &str = "historyFolders";
/// The key of the licence key the user activated, as text; checked again each time it is read.
const LICENCE_KEY: &str = "licenceKey";
/// The key of the licence's record (free lectures used, latest time seen), as JSON text, on
/// systems where it is not kept in a store of their own (`licence/vault.rs`), and where an
/// earlier version of Lectern for Windows kept it.
#[cfg(any(test, not(target_os = "macos")))]
const LICENCE_RECORD: &str = "licenceRecord";
/// The start of the file's name written and removed to check that Lectern can write in a
/// chosen folder; the rest of the name is random (see [`new_file::unguessable`]).
const WRITE_CHECK: &str = ".lectern-write-check";
/// Why a folder of another account is refused as the output folder.
const ANOTHER_ACCOUNTS: &str =
    "this folder belongs to another account on this computer: choose a folder of your own";
/// Why a folder every account may write in is refused as the output folder.
#[cfg(unix)]
const SHARED: &str =
    "every account on this computer can change this folder: choose a folder of your own";
/// The mode bit that lets every account write in a folder.
#[cfg(unix)]
const EVERYONE_WRITES: u32 = 0o002;

/// Held while the settings file is read or changed, so no change is lost to another one made in
/// the meantime.
static IN_USE: Mutex<()> = Mutex::new(());

/// The settings as the file holds them, each under its key.
type Saved = serde_json::Map<String, serde_json::Value>;

/// At start: removes the new settings files that saves an earlier run never finished left
/// beside the settings file, as each can hold the licence key. If one cannot be removed, the
/// app still opens: the reason is printed, never what the file holds.
pub fn clean_up_at_start<R: Runtime>(app: &AppHandle<R>) {
    // Held, so a save of this run is never taken for a leftover.
    let _held = IN_USE.lock().unwrap_or_else(PoisonError::into_inner);
    let removed = file(app).and_then(|file| {
        file.parent()
            .map_or(Ok(()), new_file::remove_leftovers)
            .map_err(|e| e.to_string())
    });
    if let Err(reason) = removed {
        eprintln!("An unfinished save of the settings could not be removed: {reason}");
    }
}

/// Whether Lectern was used before, so the welcome does not show again. Earlier versions did not
/// save [`WELCOMED`], but each saved the browser chosen on its first run, and a job its site.
pub fn was_welcomed<R: Runtime>(app: &AppHandle<R>) -> bool {
    [WELCOMED, BROWSER, LAST_SITE]
        .iter()
        .any(|key| get(app, key).is_some())
}

/// Remembers that the user went past the welcome.
pub fn remember_welcomed<R: Runtime>(app: &AppHandle<R>) -> Result<(), String> {
    save(app, WELCOMED, true)
}

/// The browser the user chose, if any and if this version still knows it.
fn chosen_browser<R: Runtime>(app: &AppHandle<R>) -> Option<Browser> {
    Browser::by_id(text(app, BROWSER)?.as_str())
}

/// Saves `id` as the browser the user chose. A first choice made in this version is no earlier
/// version's, so it never brings the notice about logging in ([`browser_notice_due`]).
pub fn choose_browser<R: Runtime>(app: &AppHandle<R>, id: &str) -> Result<Browser, String> {
    let browser = Browser::by_id(id).ok_or_else(|| format!("unknown browser: {id}"))?;
    let first = get(app, BROWSER).is_none() && browser_login(app).is_none();
    change(app, |saved| {
        saved.insert(BROWSER.into(), browser.id().into());
        if first {
            saved.insert(BROWSER_LOGIN.into(), false.into());
        }
    })?;
    Ok(browser)
}

/// What the user decided about reading a browser's login; none before they did.
fn browser_login<R: Runtime>(app: &AppHandle<R>) -> Option<bool> {
    get(app, BROWSER_LOGIN)?.as_bool()
}

/// Whether the user has Lectern read a browser's login; off unless they turned it on.
pub fn use_browser<R: Runtime>(app: &AppHandle<R>) -> bool {
    browser_login(app).unwrap_or(false)
}

/// Saves whether Lectern reads a browser's login. Also the answer to the notice about it,
/// which is then never due again.
pub fn choose_use_browser<R: Runtime>(app: &AppHandle<R>, on: bool) -> Result<(), String> {
    save(app, BROWSER_LOGIN, on)
}

/// The browser whose login Lectern may read: the chosen one, while the setting is on and
/// this system lets Lectern read it. The one gate to every browser: without a browser from
/// here, the link check and the job look only at the login made inside Lectern.
pub fn browser_to_read<R: Runtime>(app: &AppHandle<R>) -> Option<Browser> {
    chosen_browser(app).filter(|b| use_browser(app) && !in_app_login::replaces(*b))
}

/// Whether to tell the user, once, that Lectern no longer reads their browser: an earlier
/// version saved a browser it read, and they have not decided about it since. Never on a new
/// install, nor for a browser no version read (Chromium on Windows).
pub fn browser_notice_due<R: Runtime>(app: &AppHandle<R>) -> bool {
    let read_before = chosen_browser(app).is_some_and(|b| !in_app_login::replaces(b));
    read_before && browser_login(app).is_none()
}

/// Whether macOS has let Lectern read the Keychain key of `browser` the last time it asked.
pub fn key_was_read<R: Runtime>(app: &AppHandle<R>, browser: Browser) -> bool {
    text(app, BROWSER_KEY_READ).as_deref() == Some(browser.id())
}

/// Remembers that the key of `browser` was read, or with none that the user refused it.
pub fn remember_key_read<R: Runtime>(
    app: &AppHandle<R>,
    browser: Option<Browser>,
) -> Result<(), String> {
    match browser {
        Some(browser) => save(app, BROWSER_KEY_READ, browser.id()),
        None => change(app, |saved| {
            saved.remove(BROWSER_KEY_READ);
        }),
    }
}

/// The transcript language the user chose as the default, if any and if this version
/// still offers it.
pub fn default_language<R: Runtime>(app: &AppHandle<R>) -> Option<String> {
    text(app, LANGUAGE).filter(|c| is_offered_language(c))
}

/// Saves `code` as the default transcript language, if the app offers it.
pub fn choose_language<R: Runtime>(app: &AppHandle<R>, code: &str) -> Result<(), String> {
    if !is_offered_language(code) {
        return Err(format!("unknown language: {code}"));
    }
    save(app, LANGUAGE, code)
}

/// Whether the user keeps the downloaded recordings; off unless they turned it on.
pub fn keep_media<R: Runtime>(app: &AppHandle<R>) -> bool {
    get(app, KEEP_MEDIA)
        .and_then(|v| v.as_bool())
        .unwrap_or(false)
}

/// Saves whether the user keeps the downloaded recordings.
pub fn choose_keep_media<R: Runtime>(app: &AppHandle<R>, keep: bool) -> Result<(), String> {
    save(app, KEEP_MEDIA, keep)
}

/// The host name of the last lecture site Lectern downloaded from, if any.
pub fn last_site<R: Runtime>(app: &AppHandle<R>) -> Option<String> {
    text(app, LAST_SITE)
}

/// Remembers the site of `link`, by its host name only, so Settings can show which browsers
/// have a login for it. A link without a usable host is not remembered.
pub fn remember_site<R: Runtime>(app: &AppHandle<R>, link: &str) -> Result<(), String> {
    let host = lectern_cookie_reader::host_of_link(link).map_err(|e| e.to_string())?;
    save(app, LAST_SITE, host)
}

/// The folder the user chose for transcripts, if any and if it still exists (a removed
/// disk or a deleted folder counts as no choice).
pub fn output_folder<R: Runtime>(app: &AppHandle<R>) -> Option<PathBuf> {
    let folder = PathBuf::from(text(app, OUTPUT)?);
    (folder.is_absolute() && folder.is_dir()).then_some(folder)
}

/// Saves `folder` as where transcripts go, if Lectern can write there.
pub fn choose_output_folder<R: Runtime>(app: &AppHandle<R>, folder: &Path) -> Result<(), String> {
    check_writable(folder)?;
    save(app, OUTPUT, path_text(folder)?)
}

/// Every folder Lectern saved transcripts in, oldest first, for History to read. Only the
/// paths are kept, nothing about the transcripts; a folder that is gone stays listed, so its
/// transcripts come back when the disk does.
pub fn history_folders<R: Runtime>(app: &AppHandle<R>) -> Vec<PathBuf> {
    let saved = get(app, HISTORY_FOLDERS);
    let listed = saved.as_ref().and_then(|v| v.as_array());
    listed
        .into_iter()
        .flatten()
        .filter_map(|v| v.as_str())
        .map(PathBuf::from)
        .filter(|folder| folder.is_absolute())
        .collect()
}

/// Adds `folder` to [`history_folders`] if it is not there yet.
pub fn remember_history_folder<R: Runtime>(
    app: &AppHandle<R>,
    folder: &Path,
) -> Result<(), String> {
    let known = history_folders(app);
    if known.iter().any(|f| f == folder) {
        return Ok(());
    }
    let all = known
        .iter()
        .map(PathBuf::as_path)
        .chain(std::iter::once(folder))
        .map(path_text)
        .collect::<Result<Vec<&str>, String>>()?;
    save(app, HISTORY_FOLDERS, all)
}

/// The licence key the user activated, if any, as saved: not checked here.
pub fn licence_key<R: Runtime>(app: &AppHandle<R>) -> Option<String> {
    text(app, LICENCE_KEY)
}

/// Saves `key` as the activated licence key. The caller has checked it.
pub fn save_licence_key<R: Runtime>(app: &AppHandle<R>, key: &str) -> Result<(), String> {
    save(app, LICENCE_KEY, key)
}

/// Removes the activated licence key.
pub fn forget_licence_key<R: Runtime>(app: &AppHandle<R>) -> Result<(), String> {
    change(app, |saved| {
        saved.remove(LICENCE_KEY);
    })
}

/// The licence's record as saved, if any: not read here.
#[cfg(any(test, not(target_os = "macos")))]
pub fn licence_record<R: Runtime>(app: &AppHandle<R>) -> Option<String> {
    text(app, LICENCE_RECORD)
}

/// Saves `record` as the licence's record.
#[cfg(any(test, not(any(target_os = "macos", windows))))]
pub fn save_licence_record<R: Runtime>(app: &AppHandle<R>, record: &str) -> Result<(), String> {
    save(app, LICENCE_RECORD, record)
}

/// Removes the licence's record, once it is kept in Credential Manager on Windows.
#[cfg(any(test, windows))]
pub fn forget_licence_record<R: Runtime>(app: &AppHandle<R>) -> Result<(), String> {
    change(app, |saved| {
        saved.remove(LICENCE_RECORD);
    })
}

/// `folder` as the settings file keeps it: its full path as text. A relative path, or one
/// that is not valid text, cannot be saved.
fn path_text(folder: &Path) -> Result<&str, String> {
    folder
        .to_str()
        .filter(|_| folder.is_absolute())
        .ok_or_else(|| "the folder's name cannot be saved".to_owned())
}

/// Whether `folder` is an existing folder Lectern can write in: creates a new, empty file
/// there under a random name, never through a link (see [`new_file::create`]), and removes it.
fn check_writable(folder: &Path) -> Result<(), String> {
    if !folder.is_absolute() || !folder.is_dir() {
        return Err("the folder does not exist".into());
    }
    check_not_shared(folder)?;
    let probe = folder.join(format!("{WRITE_CHECK}-{}", new_file::unguessable()));
    new_file::write(&probe, b"")
        .and_then(|()| std::fs::remove_file(&probe))
        .map_err(|e| format!("cannot write in this folder: {e}"))
}

/// Refuses `folder` when another account could plant links in it: it is another account's,
/// or every account may write in it. Other systems check only the owner (Windows comes
/// with #21).
fn check_not_shared(folder: &Path) -> Result<(), String> {
    let meta = std::fs::metadata(folder).map_err(|e| format!("cannot read this folder: {e}"))?;
    if !own_dir::is_own_real_dir(&meta, own_dir::current_user()) {
        return Err(ANOTHER_ACCOUNTS.into());
    }
    #[cfg(unix)]
    if std::os::unix::fs::PermissionsExt::mode(&meta.permissions()) & EVERYONE_WRITES != 0 {
        return Err(SHARED.into());
    }
    Ok(())
}

/// The settings file. In tests, each test's app has a file of its own in the temporary
/// folder, so tests running side by side never see each other's settings.
#[cfg_attr(
    test,
    expect(clippy::unnecessary_wraps, reason = "only the real folder can fail")
)]
fn file<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    #[cfg(test)]
    let file = tests::file_of(app);
    #[cfg(not(test))]
    let file = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("the settings could not be opened: {e}"))?
        .join(FILE);
    Ok(file)
}

/// The settings in `file`: none before the first save, nor in a damaged file, which the next
/// save replaces. A file that is there but cannot be opened is an error, so no change is ever
/// saved over settings that were not read.
fn read(file: &Path) -> Result<Saved, String> {
    match std::fs::read(file) {
        Ok(bytes) => Ok(serde_json::from_slice(&bytes).unwrap_or_default()),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(Saved::new()),
        Err(e) => Err(format!("the settings could not be opened: {e}")),
    }
}

/// Puts `settings` in place of those in `file`, which stays as it was if anything fails.
fn write(file: &Path, settings: &Saved) -> std::io::Result<()> {
    if let Some(folder) = file.parent() {
        std::fs::create_dir_all(folder)?;
    }
    let bytes = serde_json::to_vec_pretty(settings)?;
    new_file::replace(file, |mut fresh| {
        #[cfg(test)]
        tests::fail_halfway(&mut fresh)?;
        fresh.write_all(&bytes)?;
        // On the disk before it takes the old file's place, even if the power fails.
        fresh.sync_all()
    })
}

/// The value saved under `key`, if any: the one way a setting is read.
fn get<R: Runtime>(app: &AppHandle<R>, key: &str) -> Option<serde_json::Value> {
    let _held = IN_USE.lock().unwrap_or_else(PoisonError::into_inner);
    read(&file(app).ok()?).ok()?.remove(key)
}

/// The text saved under `key`, if any and if it is text.
fn text<R: Runtime>(app: &AppHandle<R>, key: &str) -> Option<String> {
    get(app, key)?.as_str().map(str::to_owned)
}

/// Writes `value` under `key` and saves the file.
fn save<R: Runtime>(
    app: &AppHandle<R>,
    key: &str,
    value: impl Into<serde_json::Value>,
) -> Result<(), String> {
    change(app, |saved| {
        saved.insert(key.to_owned(), value.into());
    })
}

/// Changes the settings with `edit` and saves the file: the one way settings are changed.
/// When the file cannot be saved, nothing has changed.
fn change<R: Runtime>(app: &AppHandle<R>, edit: impl FnOnce(&mut Saved)) -> Result<(), String> {
    let _held = IN_USE.lock().unwrap_or_else(PoisonError::into_inner);
    let file = file(app)?;
    let mut settings = read(&file)?;
    edit(&mut settings);
    write(&file, &settings).map_err(|e| format!("the settings could not be saved: {e}"))
}

#[cfg(test)]
pub mod tests {
    use super::*;

    /// The settings file of a test's app, also read by the threads it starts.
    struct OwnFile(PathBuf);

    /// The settings file of `app`; this test thread's own if [`app`] did not make it.
    pub fn file_of<R: Runtime>(app: &AppHandle<R>) -> PathBuf {
        use tauri::Manager;
        let own = app.try_state::<OwnFile>();
        own.map_or_else(own_file, |own| own.0.clone())
    }

    /// This test thread's settings file, emptied by [`app`].
    pub fn own_file() -> PathBuf {
        let thread = format!("{:?}", std::thread::current().id());
        let name: String = thread.chars().filter(char::is_ascii_digit).collect();
        std::env::temp_dir().join(format!("lectern-test-settings-{name}.json"))
    }

    /// An app starting with no settings. Its own identifier keeps any other file it writes away
    /// from the real app's folder.
    pub fn app() -> tauri::App<tauri::test::MockRuntime> {
        let _ = std::fs::remove_file(own_file());
        let mut context = tauri::test::mock_context(tauri::test::noop_assets());
        context.config_mut().identifier = "com.lecternstudy.lectern.tests".into();
        let builder = tauri::test::mock_builder().manage(OwnFile(own_file()));
        builder.build(context).unwrap()
    }

    thread_local! {
        /// Whether this test thread's saves fail partway, as on a full disk.
        static SAVES_FAIL: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
    }

    /// While this test thread's saves fail, writes a part of a settings file into `fresh`, then
    /// fails.
    pub fn fail_halfway(fresh: &mut std::fs::File) -> std::io::Result<()> {
        if !SAVES_FAIL.get() {
            return Ok(());
        }
        fresh.write_all(b"{ \"lang")?;
        Err(std::io::Error::other("the disk is full"))
    }

    /// Runs `run` while the settings cannot be saved.
    pub fn while_saves_fail<T>(run: impl FnOnce() -> T) -> T {
        SAVES_FAIL.set(true);
        let result = run();
        SAVES_FAIL.set(false);
        result
    }

    #[test]
    fn a_change_that_cannot_be_saved_leaves_every_setting_as_it_was() {
        let app = app();
        let handle = app.handle();
        choose_language(handle, "fr").unwrap();
        save_licence_key(handle, "a.b").unwrap();
        let (replaced, added, removed) = while_saves_fail(|| {
            (
                choose_language(handle, "en"),
                choose_browser(handle, "firefox"),
                forget_licence_key(handle),
            )
        });
        for failed in [replaced, added.map(drop), removed] {
            let reason = failed.unwrap_err();
            assert!(reason.starts_with("the settings could not be saved: "));
        }
        assert_eq!(default_language(handle).as_deref(), Some("fr"));
        assert_eq!(get(handle, BROWSER), None);
        assert_eq!(get(handle, BROWSER_LOGIN), None);
        assert_eq!(licence_key(handle).as_deref(), Some("a.b"));
    }

    #[test]
    fn a_damaged_file_starts_empty_and_one_that_cannot_be_opened_is_never_replaced() {
        let app = updated(serde_json::json!("not settings"));
        let handle = app.handle();
        assert_eq!(default_language(handle), None);
        choose_language(handle, "fr").unwrap();
        assert_eq!(default_language(handle).as_deref(), Some("fr"));
        // A folder in the file's place cannot be read as a file.
        std::fs::remove_file(own_file()).unwrap();
        std::fs::create_dir(own_file()).unwrap();
        let refused = choose_language(handle, "en");
        std::fs::remove_dir(own_file()).unwrap();
        let reason = refused.unwrap_err();
        assert!(reason.starts_with("the settings could not be opened: "));
    }

    #[test]
    fn a_save_puts_a_new_file_in_place_and_never_writes_into_the_old_one() {
        let app = app();
        let handle = app.handle();
        choose_language(handle, "fr").unwrap();
        // A second name for the old file, which keeps what is in it once it is replaced.
        let old = own_file().with_extension("old");
        let _ = std::fs::remove_file(&old);
        std::fs::hard_link(own_file(), &old).unwrap();
        choose_language(handle, "en").unwrap();
        let kept = std::fs::read_to_string(&old).unwrap();
        std::fs::remove_file(&old).unwrap();
        assert!(kept.contains("fr"), "{kept}");
        assert_eq!(default_language(handle).as_deref(), Some("en"));
    }

    #[test]
    fn the_chosen_browser_is_remembered_by_its_id() {
        let app = app();
        let handle = app.handle();
        assert_eq!(choose_browser(handle, "dia").unwrap().id(), "dia");
        assert_eq!(chosen_browser(handle).unwrap().id(), "dia");
        assert_eq!(
            choose_browser(handle, "netscape").unwrap_err(),
            "unknown browser: netscape"
        );
        assert_eq!(chosen_browser(handle).unwrap().id(), "dia");
    }

    /// The app opened on the settings file `saved`, as an earlier version wrote it.
    fn updated(saved: serde_json::Value) -> tauri::App<tauri::test::MockRuntime> {
        let app = app();
        std::fs::write(own_file(), saved.to_string()).unwrap();
        app
    }

    /// The settings each earlier version wrote, with `browser` chosen on its first run.
    fn earlier_versions(browser: &str) -> [serde_json::Value; 3] {
        let folder = "/Users/sam/Documents/Lectern Transcripts";
        [
            serde_json::json!({"browser": browser}),
            serde_json::json!({"browser": browser, "language": "fr", "keepMedia": true,
                "deleteDroppedCookies": false, "lastSite": "mediaserver.unige.ch",
                "historyFolders": [folder]}),
            serde_json::json!({"browser": browser, "lastSite": "mediaserver.unige.ch",
                "historyFolders": [folder], "outputFolder": folder, "licenceKey": "a.b"}),
        ]
    }

    #[test]
    fn someone_who_chose_a_browser_in_an_earlier_version_is_told_until_they_answer() {
        for saved in earlier_versions("firefox") {
            for keep in [false, true] {
                let app = updated(saved.clone());
                let handle = app.handle();
                assert!(browser_notice_due(handle), "{saved}");
                assert_eq!(browser_to_read(handle), None, "off until they answer");
                choose_use_browser(handle, keep).unwrap();
                assert!(!browser_notice_due(handle));
                let kept = browser_to_read(handle).map(|b| b.id());
                assert_eq!(kept, keep.then_some("firefox"));
                choose_use_browser(handle, !keep).unwrap();
                assert!(!browser_notice_due(handle), "never due again");
            }
        }
    }

    #[test]
    fn the_welcome_shows_only_to_someone_new() {
        let app = app();
        assert!(!was_welcomed(app.handle()));
        choose_language(app.handle(), "fr").unwrap();
        assert!(!was_welcomed(app.handle()), "a language is no first run");
        remember_welcomed(app.handle()).unwrap();
        assert!(was_welcomed(app.handle()));
        assert!(!browser_notice_due(app.handle()));
    }

    #[test]
    fn someone_from_an_earlier_version_is_not_welcomed_again_and_still_gets_the_notice() {
        // The first of them is also someone who quit before the old first run's download.
        for saved in earlier_versions("firefox") {
            let app = updated(saved.clone());
            assert!(was_welcomed(app.handle()), "{saved}");
            assert!(browser_notice_due(app.handle()), "{saved}");
            remember_welcomed(app.handle()).unwrap();
            assert!(browser_notice_due(app.handle()), "not an answer: {saved}");
        }
        for saved in [
            serde_json::json!({"browser": "netscape"}),
            serde_json::json!({"lastSite": "mediaserver.unige.ch"}),
        ] {
            assert!(was_welcomed(updated(saved).handle()));
        }
    }

    #[test]
    fn a_chromium_browser_is_told_about_only_where_it_was_read() {
        let [saved, ..] = earlier_versions("chrome");
        let app = updated(saved);
        assert_eq!(browser_notice_due(app.handle()), !cfg!(windows));
        choose_use_browser(app.handle(), true).unwrap();
        assert_eq!(browser_to_read(app.handle()).is_some(), !cfg!(windows));
    }

    #[test]
    fn a_new_install_never_gets_the_notice() {
        let app = app();
        let handle = app.handle();
        assert!(!browser_notice_due(handle));
        choose_browser(handle, "firefox").unwrap();
        assert!(!browser_notice_due(handle));
        choose_browser(handle, "safari").unwrap();
        assert!(!browser_notice_due(handle));
        assert!(!use_browser(handle));
    }

    #[test]
    fn no_browser_or_one_this_version_does_not_know_brings_no_notice() {
        for saved in [
            serde_json::json!({"language": "fr", "lastSite": "mediaserver.unige.ch"}),
            serde_json::json!({"browser": "netscape"}),
        ] {
            assert!(!browser_notice_due(updated(saved).handle()));
        }
    }

    #[test]
    fn changing_the_browser_does_not_answer_the_notice() {
        let [saved, ..] = earlier_versions("firefox");
        let app = updated(saved);
        choose_browser(app.handle(), "safari").unwrap();
        assert!(browser_notice_due(app.handle()));
    }

    #[test]
    fn no_browser_is_read_unless_the_setting_is_on() {
        let app = app();
        let handle = app.handle();
        choose_browser(handle, "firefox").unwrap();
        assert_eq!(browser_to_read(handle), None);
        save(handle, BROWSER_LOGIN, "yes").unwrap();
        assert_eq!(browser_to_read(handle), None, "a damaged setting is off");
        choose_use_browser(handle, true).unwrap();
        assert_eq!(browser_to_read(handle), Browser::by_id("firefox"));
        choose_use_browser(handle, false).unwrap();
        assert_eq!(browser_to_read(handle), None);
        assert_eq!(chosen_browser(handle), Browser::by_id("firefox"), "kept");
    }

    #[test]
    fn the_browser_whose_key_was_read_is_remembered_until_it_is_refused() {
        let app = app();
        let handle = app.handle();
        let dia = Browser::by_id("dia").unwrap();
        assert!(!key_was_read(handle, dia));
        remember_key_read(handle, Some(dia)).unwrap();
        assert!(key_was_read(handle, dia));
        assert!(!key_was_read(handle, Browser::by_id("arc").unwrap()));
        remember_key_read(handle, None).unwrap();
        assert!(!key_was_read(handle, dia));
    }

    #[test]
    fn the_default_language_is_saved_only_if_offered() {
        let app = app();
        let handle = app.handle();
        choose_language(handle, "fr").unwrap();
        assert_eq!(default_language(handle).as_deref(), Some("fr"));
        assert_eq!(
            choose_language(handle, "xx").unwrap_err(),
            "unknown language: xx"
        );
        assert_eq!(default_language(handle).as_deref(), Some("fr"));
    }

    #[test]
    fn a_language_this_version_does_not_offer_counts_as_no_choice() {
        let app = app();
        let handle = app.handle();
        save(handle, LANGUAGE, "xx").unwrap();
        assert_eq!(default_language(handle), None);
        save(handle, LANGUAGE, 3).unwrap();
        assert_eq!(default_language(handle), None);
    }

    #[test]
    fn an_output_folder_is_saved_only_if_lectern_can_write_there() {
        let app = app();
        let handle = app.handle();
        let folder = crate::testing::TempFolder::new("settings-output");
        choose_output_folder(handle, &folder).unwrap();
        assert_eq!(output_folder(handle).as_deref(), Some(&*folder));
        assert_eq!(
            std::fs::read_dir(&*folder).unwrap().count(),
            0,
            "the check leaves nothing behind"
        );
        assert_eq!(
            choose_output_folder(handle, &folder.join("missing")).unwrap_err(),
            "the folder does not exist"
        );
        assert!(choose_output_folder(handle, Path::new("relative")).is_err());
        assert_eq!(output_folder(handle).as_deref(), Some(&*folder));
    }

    #[cfg(unix)]
    #[test]
    fn a_folder_lectern_cannot_write_in_is_refused() {
        use std::os::unix::fs::PermissionsExt;
        let app = app();
        let folder = crate::testing::TempFolder::new("settings-readonly");
        std::fs::set_permissions(&*folder, std::fs::Permissions::from_mode(0o500)).unwrap();
        let err = choose_output_folder(app.handle(), &folder).unwrap_err();
        std::fs::set_permissions(&*folder, std::fs::Permissions::from_mode(0o700)).unwrap();
        assert!(err.starts_with("cannot write in this folder"), "{err}");
    }

    #[cfg(unix)]
    #[test]
    fn a_folder_every_account_can_write_in_is_refused() {
        use std::os::unix::fs::PermissionsExt;
        let app = app();
        let folder = crate::testing::TempFolder::new("settings-shared");
        std::fs::set_permissions(&*folder, std::fs::Permissions::from_mode(0o777)).unwrap();
        assert_eq!(
            choose_output_folder(app.handle(), &folder).unwrap_err(),
            SHARED
        );
        assert_eq!(output_folder(app.handle()), None, "nothing saved");
    }

    #[cfg(unix)]
    #[test]
    fn a_folder_of_another_account_is_refused() {
        let app = app();
        // The root folder is the system's own; a test run as that account has nothing to check.
        if own_dir::current_user() != 0 {
            assert_eq!(
                choose_output_folder(app.handle(), Path::new("/")).unwrap_err(),
                ANOTHER_ACCOUNTS
            );
        }
    }

    #[cfg(unix)]
    #[test]
    fn the_write_check_never_writes_through_a_planted_link() {
        let app = app();
        let folder = crate::testing::TempFolder::new("settings-link");
        let outside = crate::testing::TempFolder::new("settings-link-outside");
        let victim = outside.join("victim");
        std::os::unix::fs::symlink(&victim, folder.join(WRITE_CHECK)).unwrap();
        choose_output_folder(app.handle(), &folder).unwrap();
        assert!(
            std::fs::symlink_metadata(&victim).is_err(),
            "nothing made through the link"
        );
        assert_eq!(
            std::fs::read_dir(&*folder).unwrap().count(),
            1,
            "only the link is left"
        );
    }

    #[test]
    fn a_saved_folder_that_is_gone_counts_as_no_choice() {
        let app = app();
        let handle = app.handle();
        save(handle, OUTPUT, "/no/such/folder/for/lectern").unwrap();
        assert_eq!(output_folder(handle), None);
        save(handle, OUTPUT, 5).unwrap();
        assert_eq!(output_folder(handle), None);
    }

    #[test]
    fn each_folder_transcripts_were_saved_in_is_remembered_once_in_order() {
        let app = app();
        let handle = app.handle();
        // Absolute on every system: `/one` has no drive on Windows.
        let one = std::env::temp_dir().join("one");
        let gone = std::env::temp_dir().join("two").join("gone");
        assert!(history_folders(handle).is_empty());
        remember_history_folder(handle, &one).unwrap();
        remember_history_folder(handle, &gone).unwrap();
        remember_history_folder(handle, &one).unwrap();
        assert_eq!(history_folders(handle), [one.clone(), gone]);
        assert!(remember_history_folder(handle, Path::new("relative")).is_err());
        let listed = serde_json::json!([one.to_str().unwrap(), 4, "relative"]);
        save(handle, HISTORY_FOLDERS, listed).unwrap();
        assert_eq!(history_folders(handle), [one]);
        save(handle, HISTORY_FOLDERS, "not a list").unwrap();
        assert!(history_folders(handle).is_empty());
    }

    #[test]
    fn recordings_are_not_kept_unless_the_user_says_so() {
        let app = app();
        let handle = app.handle();
        assert!(!keep_media(handle));
        choose_keep_media(handle, true).unwrap();
        assert!(keep_media(handle));
        save(handle, KEEP_MEDIA, "yes").unwrap();
        assert!(!keep_media(handle));
    }

    #[test]
    fn only_the_last_sites_host_is_remembered() {
        let app = app();
        let handle = app.handle();
        assert_eq!(last_site(handle), None);
        remember_site(handle, "https://mediaserver.unige.ch/play/311754?token=x").unwrap();
        assert_eq!(last_site(handle).as_deref(), Some("mediaserver.unige.ch"));
        assert!(remember_site(handle, "ftp://x").is_err());
        assert_eq!(last_site(handle).as_deref(), Some("mediaserver.unige.ch"));
    }

    #[test]
    fn the_licence_key_is_saved_and_removed() {
        let app = app();
        let handle = app.handle();
        assert_eq!(licence_key(handle), None);
        save_licence_key(handle, "a.b").unwrap();
        assert_eq!(licence_key(handle).as_deref(), Some("a.b"));
        forget_licence_key(handle).unwrap();
        assert_eq!(licence_key(handle), None);
    }

    #[test]
    fn the_licence_record_is_saved_as_text() {
        let app = app();
        let handle = app.handle();
        assert_eq!(licence_record(handle), None);
        save_licence_record(handle, "{\"freeUsed\":2}").unwrap();
        assert_eq!(licence_record(handle).as_deref(), Some("{\"freeUsed\":2}"));
        forget_licence_record(handle).unwrap();
        assert_eq!(licence_record(handle), None);
    }

    #[test]
    fn an_id_this_version_does_not_know_counts_as_no_choice() {
        let app = app();
        let handle = app.handle();
        save(handle, BROWSER, "netscape").unwrap();
        assert_eq!(chosen_browser(handle), None);
        save(handle, BROWSER, 7).unwrap();
        assert_eq!(chosen_browser(handle), None);
    }
}
