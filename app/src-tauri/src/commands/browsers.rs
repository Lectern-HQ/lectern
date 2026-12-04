//! Links and browser logins: whether a link can be used, the browsers to choose from, and which have a login for the last site.

use tauri::{AppHandle, Runtime};

use super::in_background;
use crate::browsers::{self, BrowserList};
use crate::in_app_login;
use crate::settings;
use crate::steps::session;

/// Whether `link` can be used and which browser's login the job would use, or, where it
/// replaces the browser's, how the login made inside Lectern stands. Reads no browser's
/// cookie values and shows no permission dialog, so the window can call it while the user
/// types.
#[tauri::command]
pub async fn check_link<R: Runtime>(
    app: AppHandle<R>,
    link: String,
) -> Result<session::LinkCheck, String> {
    let chosen = settings::chosen_browser(&app);
    let store = super::in_app_login::store(&app);
    in_background(move || {
        let check = session::check_link(&link, chosen)?;
        Ok(in_app_login::with_inside(check, &link, store.as_deref()))
    })
    .await?
    .map_err(|e: session::SessionError| e.to_string())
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
    /// The id of the browser the user chose, or none on the first run.
    chosen: Option<String>,
    /// The installed browsers and the best guess.
    #[serde(flatten)]
    list: BrowserList,
}

/// The last lecture site and the ids of the browsers with a login for it, for Settings.
/// Decrypts nothing and shows no permission dialog.
#[tauri::command]
pub async fn site_logins<R: Runtime>(app: AppHandle<R>) -> Result<SiteLogins, String> {
    let Some(site) = settings::last_site(&app) else {
        return Ok(SiteLogins::default());
    };
    let host = site.clone();
    let logged_in = in_background(move || session::browsers_logged_in(&host))
        .await?
        .map_err(|e| e.to_string())?;
    Ok(SiteLogins {
        site: Some(site),
        logged_in,
    })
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
    fn before_the_first_job_there_is_no_site_to_check() {
        let app = crate::settings::tests::app();
        let logins = tauri::async_runtime::block_on(site_logins(app.handle().clone())).unwrap();
        assert_eq!(logins, SiteLogins::default());
        let sent = serde_json::to_value(logins).unwrap();
        assert_eq!(sent, serde_json::json!({"site": null, "loggedIn": []}));
    }
}
