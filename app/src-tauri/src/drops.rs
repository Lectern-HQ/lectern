//! Files dropped on the window. Rust receives them from the window's own drop event, so the
//! window never handles a path. Only one `cookies.txt` is taken: Rust checks it and keeps
//! its path until a job reads it, and tells the window what happened over a channel.

use parking_lot::Mutex;
use std::path::PathBuf;

use serde::Serialize;
use tauri::DragDropEvent;
use tauri::ipc::Channel;

use crate::listener::Listener;
use crate::places;
use crate::steps::cookies_txt;

/// What a refused drop asks for instead, after saying what was dropped.
const DROP_ONE: &str = "Drop a cookies.txt file.";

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
    watcher: Listener<DropEvent>,
}

impl Drops {
    /// Starts sending drop events to `channel` (the window calls this once).
    pub fn watch(&self, channel: Channel<DropEvent>) {
        self.watcher.watch(channel);
    }

    /// The dropped `cookies.txt`, if one is waiting to be used.
    pub fn file(&self) -> Option<PathBuf> {
        self.file.lock().clone()
    }

    /// Stops using the dropped file; the file itself is left alone.
    pub fn forget(&self) {
        *self.file.lock() = None;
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
        // The window may be gone; the drop is then simply not shown.
        self.watcher.send(reply);
    }

    /// Takes `paths` if they are one usable `cookies.txt`. A refused drop keeps the file
    /// taken before, and says so.
    fn take(&self, paths: &[PathBuf]) -> DropEvent {
        let refused = |reason: String| DropEvent::Refused {
            reason,
            kept: self.file().as_deref().map(places::file_name),
        };
        let [path] = paths else {
            return refused(format!(
                "Drop one file at a time. {} files were dropped.",
                paths.len()
            ));
        };
        let name = places::file_name(path);
        if path.is_dir() {
            return refused(format!("{name} is a folder. {DROP_ONE}"));
        }
        if cookies_txt::check(path).is_err() {
            return refused(format!("{name} is not a cookies.txt. {DROP_ONE}"));
        }
        *self.file.lock() = Some(path.clone());
        DropEvent::Taken { file_name: name }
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
                sink.lock().push(serde_json::from_str(&json).unwrap());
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
        let kinds: Vec<_> = seen.lock().iter().map(|e| e["kind"].clone()).collect();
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
            seen.lock()[0],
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
            seen.lock()[1],
            serde_json::json!({"kind": "refused", "reason": "Drop one file at a time. 2 files were dropped.", "kept": "cookies.txt"})
        );
    }

    #[test]
    fn a_file_that_is_not_a_cookies_txt_is_refused() {
        let (drops, seen) = watched();
        let dir = TempFolder::new("drops-bad");
        let path = dir.join("lecture.mp4");
        std::fs::write(&path, [0xff, 0x00]).unwrap();
        drops.on_drag_drop(&dropped(vec![path]));
        assert_eq!(
            seen.lock()[0],
            serde_json::json!({"kind": "refused", "reason": "lecture.mp4 is not a cookies.txt. Drop a cookies.txt file.", "kept": null})
        );
        assert_eq!(drops.file(), None);
        Drops::default().on_drag_drop(&DragDropEvent::Leave);
    }

    #[test]
    fn a_folder_is_refused_by_its_name() {
        let (drops, seen) = watched();
        let dir = TempFolder::new("drops-folder");
        let folder = dir.join("Lectures");
        std::fs::create_dir(&folder).unwrap();
        drops.on_drag_drop(&dropped(vec![folder]));
        assert_eq!(
            seen.lock()[0]["reason"],
            "Lectures is a folder. Drop a cookies.txt file."
        );
    }
}
