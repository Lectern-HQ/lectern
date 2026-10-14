//! The Lectern desktop app: the window and, in later steps, the commands the front end calls.

/// Starts the app and opens its window.
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("the Lectern window could not be opened");
}
