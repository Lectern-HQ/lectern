//! The browsers the user can choose to have Lectern read instead of logging in inside it:
//! those installed, what reading each one's login needs, and the best guess to show already
//! selected. Nothing is decrypted
//! and no permission dialog appears.

use lectern_cookie_reader::{Browser, Engine, Error, Profile, default_browser};
use serde::Serialize;

use crate::in_app_login;

/// One browser the user can choose.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserOption {
    /// The stable id the choice is saved under, for example `dia`.
    pub id: String,
    /// The name shown, for example `Google Chrome`.
    pub name: String,
    /// Whether macOS protects the browser's data, so Lectern needs Full Disk Access.
    pub full_disk_access: bool,
}

/// The installed browsers Lectern can read, in the catalog's order, and the best guess among them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserList {
    /// The browsers.
    pub browsers: Vec<BrowserOption>,
    /// The id to choose while none is: the system's default browser if it is in the list, else
    /// the first one. The window is not sent it.
    #[serde(skip)]
    pub guess: Option<String>,
}

/// The installed browsers Lectern can read, and the best guess among them. The one place
/// Lectern looks for the browsers on this computer.
pub fn readable() -> BrowserList {
    #[cfg(test)]
    crate::testing::browser_touched();
    let browsers: Vec<BrowserOption> = Browser::all()
        .filter(|b| !in_app_login::replaces(*b))
        .filter_map(|b| option(b, &b.profiles()))
        .collect();
    let default = default_browser().and_then(|d| d.browser);
    BrowserList {
        guess: guess(&browsers, default),
        browsers,
    }
}

/// The browser as a choice, if listing its profiles shows it is installed: it has a
/// profile, or the system refuses to show its folder (which then exists, and needs Full
/// Disk Access, as Google Chrome's does on macOS 27).
fn option(
    browser: Browser,
    profiles: &lectern_cookie_reader::Result<Vec<Profile>>,
) -> Option<BrowserOption> {
    let protected = match profiles {
        Ok(found) if found.is_empty() => return None,
        Ok(_) => false,
        Err(Error::PermissionNeeded(_)) => true,
        Err(_) => return None,
    };
    let engine = browser.engine();
    Some(BrowserOption {
        id: browser.id().to_owned(),
        name: browser.name().to_owned(),
        full_disk_access: protected || matches!(engine, Engine::Safari),
    })
}

/// Whether reading a login of this engine asks for a key in the Keychain: Chromium on
/// macOS only. On Windows the key is unprotected for the user without a dialog.
pub fn asks_for_key(engine: Engine) -> bool {
    matches!(engine, Engine::Chromium) && cfg!(target_os = "macos")
}

/// The default browser's id if it is in the list, else the first browser's.
fn guess(browsers: &[BrowserOption], default: Option<Browser>) -> Option<String> {
    let default = default.map(|b| b.id());
    browsers
        .iter()
        .find(|b| Some(b.id.as_str()) == default)
        .or(browsers.first())
        .map(|b| b.id.clone())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn browser(id: &str) -> Browser {
        Browser::by_id(id).unwrap()
    }

    fn profile(id: &str) -> Profile {
        Profile {
            browser: browser(id),
            name: "Default".into(),
            path: "/x".into(),
        }
    }

    /// The choice for `id` when it has one profile.
    fn found(id: &str) -> BrowserOption {
        option(browser(id), &Ok(vec![profile(id)])).unwrap()
    }

    #[test]
    fn a_browser_is_listed_when_it_has_a_profile_or_its_folder_is_protected() {
        let dia = found("dia");
        assert_eq!((dia.id.as_str(), dia.name.as_str()), ("dia", "Dia"));
        assert!(!dia.full_disk_access);
        assert_eq!(option(browser("brave"), &Ok(Vec::new())), None);
        assert_eq!(option(browser("brave"), &Err(Error::InvalidKey)), None);
    }

    #[test]
    fn a_protected_chrome_needs_full_disk_access() {
        let chrome = option(
            browser("chrome"),
            &Err(Error::PermissionNeeded("/x".into())),
        )
        .unwrap();
        assert!(chrome.full_disk_access);
    }

    #[test]
    fn safari_needs_full_disk_access_and_only_chromium_asks_for_a_key() {
        let safari = found("safari");
        assert!(safari.full_disk_access);
        let firefox = found("firefox");
        assert!(!firefox.full_disk_access);
        assert_eq!(asks_for_key(Engine::Chromium), cfg!(target_os = "macos"));
    }

    #[test]
    fn the_guess_is_the_default_browser_if_installed_else_the_first() {
        let list = vec![found("arc"), found("dia")];
        assert_eq!(guess(&list, Some(browser("dia"))), Some("dia".into()));
        assert_eq!(guess(&list, Some(browser("brave"))), Some("arc".into()));
        assert_eq!(guess(&list, None), Some("arc".into()));
        assert_eq!(guess(&[], None), None);
    }

    #[test]
    fn the_list_is_sent_with_camel_case_names() {
        let list = BrowserList {
            browsers: vec![found("safari")],
            guess: Some("safari".into()),
        };
        assert_eq!(
            serde_json::to_value(list).unwrap(),
            serde_json::json!({
                "browsers": [{"id": "safari", "name": "Safari", "fullDiskAccess": true}]
            })
        );
        let listed = readable();
        assert_eq!(listed.guess.is_some(), !listed.browsers.is_empty());
    }
}
