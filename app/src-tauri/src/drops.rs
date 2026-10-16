//! Files dropped on the window. Rust receives them from the window's own drop event, so the
//! window never handles a path. Only one `cookies.txt` is taken: Rust checks it and keeps
//! its path until a job reads it, and tells the window what happened over a channel.

use std::path::PathBuf;
use std::sync::Mutex;

use serde::Serialize;
use tauri::DragDropEvent;
use tauri::ipc::Channel;

use crate::places;
use crate::steps::cookies_txt;
use crate::system::lock::lock;

/// What the window is told about files dragged over it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum DropEvent {
    /// Files are being dragged over the window.
    Hover,
    /// They left the window without being dropped.
    Leave,
    /// A `cookies.txt` was dropped and will be used for the next job.
    Taken {
        /// Its file name, for the window to show.
        file_name: String,
    },
    /// What was dropped cannot be used.
    Refused {
        /// Why, in words, never the file's content.
        reason: String,
        /// The name of the `cookies.txt` still in use from an earlier drop, if any.
        kept: Option<String>,
    },
}

/// The dropped `cookies.txt`, if any, and the window's channel for drop events.
#[derive(Default)]
pub struct Drops {
    /// The dropped file's path.
    file: Mutex<Option<PathBuf>>,
    /// Where drop events go, once the window listens.
    watcher: Mutex<Option<Channel<DropEvent>>>,
}

impl Drops {
    /// Starts sending drop events to `channel` (the window calls this once).
    pub fn watch(&self, channel: Channel<DropEvent>) {
        *lock(&self.watcher) = Some(channel);
    }

    /// The dropped `cookies.txt`, if one is waiting to be used.
    pub fn file(&self) -> Option<PathBuf> {
        lock(&self.file).clone()
    }

    /// Stops using the dropped file; the file itself is left alone.
    pub fn forget(&self) {
        *lock(&self.file) = None;
    }

    /// Handles one drag event from the window: reports hovering, and on a drop takes one
    /// `cookies.txt` or says why not.
    pub fn on_drag_drop(&self, event: &DragDropEvent) {
        let reply = match event {
            DragDropEvent::Enter { .. } | DragDropEvent::Over { .. } => DropEvent::Hover,
            DragDropEvent::Leave => DropEvent::Leave,
            DragDropEvent::Drop { paths, .. } => self.take(paths),
            _ => return,
        };
        if let Some(channel) = lock(&self.watcher).as_ref() {
            // The window may be gone; the drop is then simply not shown.
            drop(channel.send(reply));
        }
    }

    /// Takes `paths` if they are one usable `cookies.txt`. A refused drop keeps the file
    /// taken before, and says so.
    fn take(&self, paths: &[PathBuf]) -> DropEvent {
        let refused = |reason: String| DropEvent::Refused {
            reason,
            kept: self.file().as_deref().map(places::file_name),
        };
        let [path] = paths else {
            return refused("drop one cookies.txt file at a time".into());
        };
        if let Err(e) = cookies_txt::check(path) {
            return refused(e.to_string());
        }
        *lock(&self.file) = Some(path.clone());
        DropEvent::Taken {
            file_name: places::file_name(path),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::TempFolder;
    use std::sync::Arc;
    use tauri::PhysicalPosition;
    use tauri::ipc::InvokeResponseBody;

    /// Drops whose events are recorded, as the window would receive them, in the list.
    fn watched() -> (Drops, Arc<Mutex<Vec<serde_json::Value>>>) {
        let drops = Drops::default();
        let seen = Arc::new(Mutex::new(Vec::new()));
        let sink = seen.clone();
        drops.watch(Channel::new(move |body| {
            if let InvokeResponseBody::Json(json) = body {
                sink.lock()
                    .unwrap()
                    .push(serde_json::from_str(&json).unwrap());
            }
            Ok(())
        }));
        (drops, seen)
    }

    /// Dropping `paths`.
    fn dropped(paths: Vec<PathBuf>) -> DragDropEvent {
        DragDropEvent::Drop {
            paths,
            position: PhysicalPosition::new(0.0, 0.0),
        }
    }

    #[test]
    fn hovering_and_leaving_are_reported() {
        let (drops, seen) = watched();
        drops.on_drag_drop(&DragDropEvent::Enter {
            paths: Vec::new(),
            position: PhysicalPosition::new(0.0, 0.0),
        });
        drops.on_drag_drop(&DragDropEvent::Leave);
        let kinds: Vec<_> = seen
            .lock()
            .unwrap()
            .iter()
            .map(|e| e["kind"].clone())
            .collect();
        assert_eq!(kinds, ["hover", "leave"]);
    }

    #[test]
    fn one_cookies_txt_is_taken_and_kept_until_forgotten() {
        let (drops, seen) = watched();
        let dir = TempFolder::new("drops-ok");
        let path = dir.join("cookies.txt");
        std::fs::write(
            &path,
            "# Netscape HTTP Cookie File\na.ch\tFALSE\t/\tTRUE\t0\tn\tv\n",
        )
        .unwrap();
        drops.on_drag_drop(&dropped(vec![path.clone()]));
        assert_eq!(
            seen.lock().unwrap()[0],
            serde_json::json!({"kind": "taken", "fileName": "cookies.txt"})
        );
        assert_eq!(drops.file(), Some(path.clone()));
        drops.on_drag_drop(&dropped(vec![path.clone(), path.clone()]));
        assert_eq!(
            drops.file(),
            Some(path),
            "a refused drop keeps the earlier file"
        );
        drops.forget();
        assert_eq!(drops.file(), None);
        assert_eq!(
            seen.lock().unwrap()[1],
            serde_json::json!({"kind": "refused", "reason": "drop one cookies.txt file at a time", "kept": "cookies.txt"})
        );
    }

    #[test]
    fn a_file_that_is_not_a_cookies_txt_is_refused() {
        let (drops, seen) = watched();
        let dir = TempFolder::new("drops-bad");
        let path = dir.join("lecture.mp4");
        std::fs::write(&path, [0xff, 0x00]).unwrap();
        drops.on_drag_drop(&dropped(vec![path]));
        let event = seen.lock().unwrap()[0].clone();
        assert_eq!(event["kind"], "refused");
        assert!(
            event["reason"]
                .as_str()
                .unwrap()
                .contains("not a text file")
        );
        assert_eq!(drops.file(), None);
        Drops::default().on_drag_drop(&DragDropEvent::Leave);
    }
}
