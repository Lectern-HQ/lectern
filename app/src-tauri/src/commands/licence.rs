//! The licence on the Settings screen's Licence tab, the Plans screen and the main screen.
//! Each change returns the licence as it now stands.

use chrono::{DateTime, Utc};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, Runtime, State};

use crate::licence::activation::{self, SERVICE};
use crate::licence::macs::{self, MacsView};
use crate::licence::renewal::{RENEW_URL, Renewals};
use crate::licence::{self, LicenceView};
use crate::shared;
use crate::system::http::Client;

/// The licence as it stands: free lectures left, the saved key's plan and any notice.
/// Asks nothing online.
#[tauri::command]
pub async fn licence_status<R: Runtime>(app: AppHandle<R>) -> Result<LicenceView, String> {
    current(&app).await
}

/// Checks `key` on this computer, activates it on this Mac with the licence service (sending
/// only its licence id and this Mac's machine id) and saves it, then returns the licence as it
/// now stands. Refuses a key that does not check out or that the service did not activate,
/// with the words to show.
#[tauri::command]
pub async fn activate_licence<R: Runtime>(
    app: AppHandle<R>,
    key: String,
) -> Result<LicenceView, String> {
    activation::activate(&app, &Client::secure(), SERVICE, &key).await?;
    current(&app).await
}

/// Removes the saved key and frees this Mac with the licence service if it can be reached,
/// then returns the licence as it now stands.
#[tauri::command]
pub async fn remove_licence<R: Runtime>(app: AppHandle<R>) -> Result<LicenceView, String> {
    activation::remove(&app, &Client::secure(), SERVICE).await?;
    current(&app).await
}

/// The Macs the saved key is active on, newest first, with this Mac marked and the frees
/// left this year. Sends the saved key itself, which proves the purchase, to the licence
/// service. Refuses with the words to show when there is no key or no answer.
#[tauri::command]
pub async fn licence_macs<R: Runtime>(app: AppHandle<R>) -> Result<MacsView, String> {
    let holder = super::off_main(&app, macs::holder).await??;
    macs::list(&Client::secure(), SERVICE, &holder).await
}

/// Frees the Mac `machine_id`, another one the saved key is active on, with the licence
/// service, then returns the Macs as they now stand. Refuses this Mac, which removing the
/// key frees, and says why when the service did not free it.
#[tauri::command]
pub async fn free_mac<R: Runtime>(
    app: AppHandle<R>,
    machine_id: String,
) -> Result<MacsView, String> {
    let holder = super::off_main(&app, macs::holder).await??;
    macs::free(&Client::secure(), SERVICE, &holder, &machine_id).await
}

/// The licence as it now stands, read off the window's thread.
async fn current<R: Runtime>(app: &AppHandle<R>) -> Result<LicenceView, String> {
    off_main(app, |app, renewals| {
        status(app, renewals, licence::now(app))
    })
    .await
}

/// Activates the saved key on this Mac once a run if this Mac has no record of it
/// (`activation::at_start`), renews a Monthly or Yearly key if it is due, sending only its
/// licence id, then returns the licence as it now stands. Asks nothing online when no renewal is due; tells
/// `on_asking` first when it does, so the window says it is renewing only then. The time
/// is read once, for the renewal and the licence returned.
#[tauri::command]
pub async fn renew_licence<R: Runtime>(
    app: AppHandle<R>,
    renewals: State<'_, Renewals>,
    on_asking: Channel<()>,
) -> Result<LicenceView, String> {
    let (now, asks) = off_main(&app, |app, renewals| {
        let now = licence::now(app);
        (now, licence::will_renew(app, renewals, now))
    })
    .await?;
    if asks {
        // Only the window's words depend on it; a closed window misses nothing.
        drop(on_asking.send(()));
    }
    let client = Client::secure();
    activation::at_start(&app, &renewals, &client, SERVICE).await;
    licence::renew(&app, &renewals, &client, RENEW_URL, now).await?;
    off_main(&app, move |app, renewals| status(app, renewals, now)).await
}

/// The licence as it stands at `now`, with what `renewals` heard.
fn status<R: Runtime>(app: &AppHandle<R>, renewals: &Renewals, now: DateTime<Utc>) -> LicenceView {
    licence::view(app, renewals, now)
}

/// Runs `work` with the app and its renewals on a thread of its own, not the window's: a
/// read of the Keychain waits there while the user answers its question.
async fn off_main<R: Runtime, T: Send + 'static>(
    app: &AppHandle<R>,
    work: impl FnOnce(&AppHandle<R>, &Renewals) -> T + Send + 'static,
) -> Result<T, String> {
    super::off_main(app, move |app| work(app, &app.state::<Renewals>())).await
}

/// Opens `page` in the user's browser: a plan's payment page by its id, or `manage` for the
/// page where a plan is managed or cancelled. The window names the page, never a link.
#[tauri::command]
pub fn open_plan_page(page: String) -> Result<(), String> {
    let link = shared::plan_page(&page).ok_or_else(|| format!("unknown page: {page}"))?;
    tauri_plugin_opener::open_url(link, None::<&str>)
        .map_err(|e| format!("the browser could not be opened: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    use std::sync::atomic::{AtomicBool, Ordering};
    use tauri::async_runtime::block_on;

    #[test]
    fn the_licence_commands_return_the_licence_as_it_now_stands() {
        let app = crate::settings::tests::app();
        app.manage(Renewals::default());
        let handle = app.handle().clone();
        let state = || app.state::<Renewals>();
        let plan = |view: LicenceView| serde_json::to_value(view).unwrap()["plan"]["plan"].clone();
        assert_eq!(
            plan(block_on(licence_status(handle.clone())).unwrap()),
            serde_json::Value::Null
        );
        let refused = block_on(activate_licence(handle.clone(), "not a key".into()));
        assert!(refused.unwrap_err().starts_with("This key is not valid."));
        // Activating online is tested in `licence::activation`; here the key is saved directly.
        let key = crate::licence::key::tests::FROM_SERVICE_LIFETIME;
        crate::licence::save_key(&handle, key).unwrap();
        // As if activated at start already in this run, so renewing asks nothing online.
        state().record_activation("cs_live_a1TestLifetime", activation::Activation::Active);
        assert_eq!(
            plan(block_on(licence_status(handle.clone())).unwrap()),
            "lifetime"
        );
        let asked = Arc::new(AtomicBool::new(false));
        let told = Arc::clone(&asked);
        let on_asking = Channel::new(move |_| {
            told.store(true, Ordering::SeqCst);
            Ok(())
        });
        let renewed = block_on(renew_licence(handle.clone(), state(), on_asking));
        assert_eq!(
            plan(renewed.unwrap()),
            "lifetime",
            "a lifetime key asks nothing online"
        );
        assert!(!asked.load(Ordering::SeqCst), "nor says it is renewing");
        // With no machine id on this Mac yet, removing asks nothing online.
        assert_eq!(
            plan(block_on(remove_licence(handle)).unwrap()),
            serde_json::Value::Null
        );
    }

    #[test]
    fn the_macs_commands_refuse_without_a_key_asking_nothing_online() {
        let app = crate::settings::tests::app();
        let handle = app.handle().clone();
        let said = block_on(licence_macs(handle.clone())).unwrap_err();
        assert_eq!(said, "No key is saved on this Mac.");
        assert_eq!(block_on(free_mac(handle, "m".into())).unwrap_err(), said);
    }

    #[test]
    fn only_known_pages_can_be_opened() {
        assert_eq!(
            open_plan_page("https://example.com".into()),
            Err("unknown page: https://example.com".into())
        );
    }
}
