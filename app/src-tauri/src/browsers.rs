//! The browsers the user can choose on the first run: those installed, what reading each
//! one's login needs, and the best guess to show already selected. Nothing is decrypted
//! and no permission dialog appears.

use lectern_cookie_reader::{Browser, Engine, Error, Profile, default_browser};
use serde::Serialize;

/// What reading a browser's login needs from the user.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Needs {
    /// Nothing: the login can be read without asking.
    Nothing,
    /// macOS asks once for the browser's key in the Keychain.
    Keychain,
    /// macOS protects the browser's data: Lectern needs Full Disk Access.
    FullDiskAccess,
}

/// One browser the user can choose.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserOption {
    /// The stable id the choice is saved under, for example `dia`.
    pub id: String,
    /// The name shown, for example `Google Chrome`.
    pub name: String,
    /// What reading its login needs.
    pub needs: Needs,
}

/// The installed browsers, in the catalog's order, and the best guess among them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserList {
    /// The installed browsers.
    pub browsers: Vec<BrowserOption>,
    /// The id to show selected: the system's default browser if it is installed, else the
    /// first one.
    pub guess: Option<String>,
}

/// The installed browsers and the best guess.
pub fn installed() -> BrowserList {
    let browsers: Vec<BrowserOption> = Browser::all()
        .filter_map(|b| option(b, &b.profiles()))
        .collect();
    let default = default_browser().and_then(|d| d.browser);
    BrowserList {
        guess: guess(&browsers, default),
        browsers,
    }
}

/// The browser as a choice, if listing its profiles shows it is installed: it has a
/// profile, or the system refuses to show its folder (which then exists).
fn option(
    browser: Browser,
    profiles: &lectern_cookie_reader::Result<Vec<Profile>>,
) -> Option<BrowserOption> {
    let needs = match profiles {
        Ok(found) if found.is_empty() => return None,
        Ok(_) => needs(browser.engine()),
        Err(Error::PermissionNeeded(_)) => Needs::FullDiskAccess,
        Err(_) => return None,
    };
    Some(BrowserOption {
        id: browser.id().to_owned(),
        name: browser.name().to_owned(),
        needs,
    })
}

/// What reading a login of this engine needs when its folder can be listed. A Chromium key
/// needs the Keychain on macOS only; on Windows it is unprotected for the user without a
/// dialog.
fn needs(engine: Engine) -> Needs {
    match engine {
        Engine::Safari => Needs::FullDiskAccess,
        Engine::Chromium if cfg!(target_os = "macos") => Needs::Keychain,
        _ => Needs::Nothing,
    }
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

    #[test]
    fn a_browser_is_listed_when_it_has_a_profile_or_its_folder_is_protected() {
        let dia = option(browser("dia"), &Ok(vec![profile("dia")])).unwrap();
        assert_eq!((dia.id.as_str(), dia.name.as_str()), ("dia", "Dia"));
        let chrome = option(
            browser("chrome"),
            &Err(Error::PermissionNeeded("/x".into())),
        );
        assert_eq!(chrome.unwrap().needs, Needs::FullDiskAccess);
        assert_eq!(option(browser("brave"), &Ok(Vec::new())), None);
        assert_eq!(option(browser("brave"), &Err(Error::InvalidKey)), None);
    }

    #[test]
    fn each_engine_says_what_reading_it_needs() {
        assert_eq!(needs(Engine::Safari), Needs::FullDiskAccess);
        assert_eq!(needs(Engine::Firefox), Needs::Nothing);
        let chromium = if cfg!(target_os = "macos") {
            Needs::Keychain
        } else {
            Needs::Nothing
        };
        assert_eq!(needs(Engine::Chromium), chromium);
    }

    #[test]
    fn the_guess_is_the_default_browser_if_installed_else_the_first() {
        let list: Vec<BrowserOption> = ["arc", "dia"]
            .into_iter()
            .filter_map(|id| option(browser(id), &Ok(vec![profile(id)])))
            .collect();
        assert_eq!(guess(&list, Some(browser("dia"))), Some("dia".into()));
        assert_eq!(guess(&list, Some(browser("brave"))), Some("arc".into()));
        assert_eq!(guess(&list, None), Some("arc".into()));
        assert_eq!(guess(&[], None), None);
    }

    #[test]
    fn the_list_is_sent_with_camel_case_names() {
        let list = BrowserList {
            browsers: vec![BrowserOption {
                id: "safari".into(),
                name: "Safari".into(),
                needs: Needs::FullDiskAccess,
            }],
            guess: Some("safari".into()),
        };
        assert_eq!(
            serde_json::to_value(list).unwrap(),
            serde_json::json!({
                "browsers": [{"id": "safari", "name": "Safari", "needs": "fullDiskAccess"}],
                "guess": "safari"
            })
        );
        let listed = installed();
        assert_eq!(listed.guess.is_some(), !listed.browsers.is_empty());
    }
}
