//! Links and logins: whether a link can be used and which login its job would use, and the
//! setting that has Lectern read a browser's login instead of the one made inside it.

use tauri::{AppHandle, Runtime};

use super::{in_background, off_main};
use crate::browsers::{self, BrowserList};
use crate::in_app_login;
use crate::settings;
use crate::steps::session;

/// Whether `link` can be used and which login its job would use ([`session::LoginCase`]).
/// Looks at a browser only while the user has Lectern read one; even then it reads no cookie
/// values and shows no permission dialog, so the window can call it while the user types.
#[tauri::command]
pub async fn check_link<R: Runtime>(
    app: AppHandle<R>,
    link: String,
) -> Result<session::LinkCheck, String> {
    off_main(&app, move |app| checked(app, &link))
        .await?
        .map_err(|e| e.to_string())
}

/// The check [`check_link`] sends.
fn checked<R: Runtime>(
    app: &AppHandle<R>,
    link: &str,
) -> Result<session::LinkCheck, session::SessionError> {
    let browser = settings::browser_to_read(app);
    let asks_for_key = browser
        .is_some_and(|b| browsers::asks_for_key(b.engine()) && !settings::key_was_read(app, b));
    let check = session::check_link(link, browser, asks_for_key)?;
    let store = super::in_app_login::store(app);
    Ok(in_app_login::with_inside(check, link, store.as_deref()))
}

/// Whether Lectern reads a browser's login, with the browsers to choose from while it does.
/// Looks at no browser while it does not.
#[tauri::command]
pub async fn browser_login<R: Runtime>(app: AppHandle<R>) -> Result<BrowserLogin, String> {
    off_main(&app, |app| login_setting(app)).await
}

/// Saves whether Lectern reads a browser's login, and returns the setting as it now stands.
/// Turned on without a browser chosen that can be read, the best guess is chosen, so only one
/// browser is ever read. Also answers the notice after an update: off is OK, on is Keep using
/// my browser.
#[tauri::command]
pub async fn use_browser_login<R: Runtime>(
    app: AppHandle<R>,
    on: bool,
) -> Result<BrowserLogin, String> {
    off_main(&app, move |app| {
        settings::choose_use_browser(app, on)?;
        if on
            && settings::browser_to_read(app).is_none()
            && let Some(guess) = browsers::readable().guess
        {
            settings::choose_browser(app, &guess)?;
        }
        Ok(login_setting(app))
    })
    .await?
}

/// The setting as it now stands, as [`browser_login`] sends it.
fn login_setting<R: Runtime>(app: &AppHandle<R>) -> BrowserLogin {
    let on = settings::use_browser(app);
    BrowserLogin {
        on,
        choice: on.then(|| BrowserChoice {
            chosen: settings::browser_to_read(app).map(|b| b.id().to_owned()),
            list: browsers::readable(),
        }),
        notice_due: settings::browser_notice_due(app),
    }
}

/// What [`browser_login`] sends.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserLogin {
    /// Whether Lectern reads the chosen browser's login; off unless the user turned it on.
    on: bool,
    /// The browsers Lectern can read here and the chosen one; none while the setting is off.
    choice: Option<BrowserChoice>,
    /// Whether to tell someone who comes from an earlier version, once, that Lectern no longer
    /// reads their browser.
    notice_due: bool,
}

/// The browser the user chose, if any, and the installed browsers to choose from, with the
/// best guess. Shows no permission dialog.
#[tauri::command]
pub async fn browsers<R: Runtime>(app: AppHandle<R>) -> Result<BrowserChoice, String> {
    let chosen = settings::chosen_browser(&app).map(|b| b.id().to_owned());
    let list = in_background(browsers::installed).await?;
    Ok(BrowserChoice { chosen, list })
}

/// Saves the browser the user chose, by its id from [`browsers`], and returns the choice as
/// it now stands, so the window shows what was saved.
#[tauri::command]
pub async fn choose_browser<R: Runtime>(
    app: AppHandle<R>,
    id: String,
) -> Result<BrowserChoice, String> {
    settings::choose_browser(&app, &id)?;
    browsers(app).await
}

/// What [`browsers`] sends: the saved choice and the list to choose from.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserChoice {
    /// The id of the browser the user chose, or none when none was ever chosen.
    chosen: Option<String>,
    /// The installed browsers and the best guess.
    #[serde(flatten)]
    list: BrowserList,
}

/// The last lecture site and the ids of the browsers with a login for it, for Settings. No
/// browser is looked at, and none is named, while Lectern reads none. Decrypts nothing and
/// shows no permission dialog.
#[tauri::command]
pub async fn site_logins<R: Runtime>(app: AppHandle<R>) -> Result<SiteLogins, String> {
    off_main(&app, |app| {
        let site = settings::last_site(app);
        let logged_in = match (&site, settings::browser_to_read(app)) {
            (Some(host), Some(_)) => session::browsers_logged_in(host)?,
            _ => Vec::new(),
        };
        Ok(SiteLogins { site, logged_in })
    })
    .await?
    .map_err(|e: session::SessionError| e.to_string())
}

/// What [`site_logins`] sends.
#[derive(Debug, Default, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SiteLogins {
    /// The last lecture site's host name, or none before the first job.
    site: Option<String>,
    /// The ids of the browsers with a login for it, most recently used first.
    logged_in: Vec<String>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::browsers_touched;
    use tauri::async_runtime::block_on;

    /// A usable link on a site no browser is logged in to.
    const LINK: &str = "https://no-such-site.invalid/1?token=SECRET";

    #[test]
    fn the_link_check_command_says_why_a_link_is_unusable() {
        let app = crate::settings::tests::app();
        let result =
            tauri::async_runtime::block_on(check_link(app.handle().clone(), "ftp://x".into()));
        assert_eq!(
            result.unwrap(),
            session::LinkCheck::Unusable {
                problem: session::LinkProblem::Refused {
                    reason: "only https links are accepted".into()
                }
            }
        );
    }

    #[test]
    fn the_browser_commands_list_the_browsers_and_save_the_choice() {
        let app = crate::settings::tests::app();
        let handle = app.handle().clone();
        let choice = tauri::async_runtime::block_on(browsers(handle.clone())).unwrap();
        let sent = serde_json::to_value(&choice).unwrap();
        assert!(sent["browsers"].is_array() && sent.get("guess").is_some());
        let choose =
            |id: &str| tauri::async_runtime::block_on(choose_browser(handle.clone(), id.into()));
        assert_eq!(choose("arc").unwrap().chosen.as_deref(), Some("arc"));
        let choice = tauri::async_runtime::block_on(browsers(handle.clone())).unwrap();
        assert_eq!(choice.chosen.as_deref(), Some("arc"));
        assert!(choose("netscape").is_err());
    }

    #[test]
    fn while_the_setting_is_off_nothing_looks_at_a_browser() {
        let app = crate::settings::tests::app();
        let handle = app.handle().clone();
        settings::choose_browser(&handle, "firefox").unwrap();
        settings::remember_site(&handle, LINK).unwrap();
        let before = browsers_touched();
        let check = block_on(check_link(handle.clone(), LINK.into())).unwrap();
        let session::LinkCheck::Usable(status) = check else {
            panic!("the link should be usable");
        };
        assert_eq!(status.login, session::LoginCase::WillLogIn);
        let setting = block_on(browser_login(handle.clone())).unwrap();
        assert_eq!(
            serde_json::to_value(setting).unwrap(),
            serde_json::json!({"on": false, "choice": null, "noticeDue": false})
        );
        let logins = block_on(site_logins(handle.clone())).unwrap();
        assert_eq!(logins.site.as_deref(), Some("no-such-site.invalid"));
        assert!(logins.logged_in.is_empty());
        block_on(super::super::in_app_login::login_before(handle.clone())).unwrap();
        block_on(use_browser_login(handle.clone(), false)).unwrap();
        assert_eq!(browsers_touched(), before);

        block_on(use_browser_login(handle.clone(), true)).unwrap();
        let on = browsers_touched();
        assert!(on > before, "turned on, the browsers are listed");
        let check = block_on(check_link(handle, LINK.into())).unwrap();
        let sent = serde_json::to_value(check).unwrap();
        assert_ne!(sent["login"]["kind"], "willLogIn");
        assert!(browsers_touched() > on, "and the chosen one is checked");
    }

    #[test]
    fn turning_the_setting_on_keeps_the_chosen_browser_or_chooses_the_best_guess() {
        let app = crate::settings::tests::app();
        let handle = app.handle().clone();
        let turned_on = || block_on(use_browser_login(handle.clone(), true)).unwrap();
        let first = turned_on().choice.unwrap();
        assert_eq!(first.chosen, first.list.guess);
        settings::choose_browser(&handle, "firefox").unwrap();
        block_on(use_browser_login(handle.clone(), false)).unwrap();
        let again = turned_on();
        assert!(again.on);
        assert_eq!(again.choice.unwrap().chosen.as_deref(), Some("firefox"));
    }

    #[test]
    fn the_notice_after_an_update_is_sent_until_it_is_answered() {
        for keep in [false, true] {
            let app = crate::settings::tests::app();
            let saved = r#"{"browser": "firefox", "lastSite": "a.ch"}"#;
            std::fs::write(crate::settings::tests::own_file(), saved).unwrap();
            let handle = app.handle().clone();
            assert!(block_on(browser_login(handle.clone())).unwrap().notice_due);
            let answered = block_on(use_browser_login(handle.clone(), keep)).unwrap();
            assert!(!answered.notice_due);
            assert_eq!(answered.on, keep);
            assert!(!block_on(browser_login(handle)).unwrap().notice_due);
        }
    }

    #[test]
    fn before_the_first_job_there_is_no_site_to_check() {
        let app = crate::settings::tests::app();
        let logins = tauri::async_runtime::block_on(site_logins(app.handle().clone())).unwrap();
        assert_eq!(logins, SiteLogins::default());
        let sent = serde_json::to_value(logins).unwrap();
        assert_eq!(sent, serde_json::json!({"site": null, "loggedIn": []}));
    }
}
