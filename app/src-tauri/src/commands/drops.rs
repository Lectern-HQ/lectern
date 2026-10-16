//! Files dropped on the window: the drop events and the dropped cookies.txt.

use std::path::Path;

use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, Runtime, State};

use super::in_background;
use crate::drops::{DropEvent, Drops};
use crate::places;
use crate::settings;
use crate::steps::cookies_txt;

/// Starts sending drop events (files dragged onto the window) to `on_drop`. The window
/// calls it once, at start.
#[tauri::command]
pub fn watch_drops(drops: State<'_, Drops>, on_drop: Channel<DropEvent>) {
    drops.watch(on_drop);
}

/// The dropped `cookies.txt` for `link`: its name, the site and how many cookies it has
/// for it, or nothing when no file was dropped. Keeps no cookie.
#[tauri::command]
pub async fn dropped_cookies<R: Runtime>(
    app: AppHandle<R>,
    link: String,
) -> Result<Option<DroppedCookies>, String> {
    let Some(file) = app.state::<Drops>().file() else {
        return Ok(None);
    };
    let counted = in_background(move || {
        cookies_txt::count_for(&file, &link).map(|(host, count)| DroppedCookies {
            file_name: places::file_name(&file),
            host,
            count,
        })
    })
    .await?;
    counted.map(Some).map_err(|e| e.to_string())
}

/// What [`dropped_cookies`] sends.
#[derive(Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DroppedCookies {
    /// The file's name.
    file_name: String,
    /// The lecture's site.
    host: String,
    /// How many of its cookies are for that site.
    count: usize,
}

/// Stops using the dropped `cookies.txt`; the file is left alone.
#[tauri::command]
pub fn forget_dropped(drops: State<'_, Drops>) {
    drops.forget();
}

/// After a successful job with a dropped `cookies.txt`: deletes the file for good if the
/// user said so, and stops using it. A file that cannot be deleted stays in use, so the
/// window still shows it.
pub(super) fn delete_dropped_if_asked<R: Runtime>(app: &AppHandle<R>, file: &Path) {
    if settings::delete_dropped(app) == Some(true) && std::fs::remove_file(file).is_ok() {
        app.state::<Drops>().forget();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri::Manager;

    #[test]
    fn a_dropped_file_is_counted_for_the_link_and_forgotten_on_request() {
        let app = crate::settings::tests::app();
        app.manage(Drops::default());
        let handle = app.handle().clone();
        let count = |link: &str| {
            tauri::async_runtime::block_on(dropped_cookies(handle.clone(), link.into()))
        };
        assert_eq!(count("https://a.ch/1"), Ok(None));
        let dir = crate::testing::TempFolder::new("commands-dropped");
        let path = dir.join("cookies.txt");
        std::fs::write(&path, "a.ch\tFALSE\t/\tTRUE\t0\tn\tv\n").unwrap();
        app.state::<Drops>()
            .on_drag_drop(&tauri::DragDropEvent::Drop {
                paths: vec![path.clone()],
                position: tauri::PhysicalPosition::new(0.0, 0.0),
            });
        let found = count("https://a.ch/1").unwrap().unwrap();
        assert_eq!(
            serde_json::to_value(found).unwrap(),
            serde_json::json!({"fileName": "cookies.txt", "host": "a.ch", "count": 1})
        );
        assert!(count("ftp://x").is_err());
        delete_dropped_if_asked(&handle, &path);
        assert!(path.exists(), "not deleted before the user said so");
        super::super::settings::choose_delete_dropped(handle.clone(), true).unwrap();
        delete_dropped_if_asked(&handle, &path);
        assert!(!path.exists());
        assert_eq!(app.state::<Drops>().file(), None);
        forget_dropped(app.state::<Drops>());
    }
}
