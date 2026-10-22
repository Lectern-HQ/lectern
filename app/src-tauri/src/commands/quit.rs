//! Quitting while work runs.

use tauri::ipc::Channel;
use tauri::{AppHandle, Runtime, State};

use crate::quit::QuitWatch;

/// Sends `on_request` a message each time the user wants to quit while work runs, so the
/// window can ask first. The window calls it once, at start.
#[tauri::command]
pub fn watch_quit(watch: State<'_, QuitWatch>, on_request: Channel<()>) {
    watch.watch(on_request);
}

/// Quits the app; the quit stops the running work and removes its files.
#[tauri::command]
pub fn quit_app<R: Runtime>(app: AppHandle<R>) {
    app.exit(0);
}
