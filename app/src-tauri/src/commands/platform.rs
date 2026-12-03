//! The system the app runs on, so the window words its steps as that system does (Show in
//! Finder or in folder, the Keychain or nothing to allow).

/// The system's name as Rust has it: `macos` or `windows`.
#[tauri::command]
pub fn platform() -> &'static str {
    std::env::consts::OS
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_system_is_named_as_the_window_expects() {
        let expected = if cfg!(windows) { "windows" } else { "macos" };
        assert_eq!(super::platform(), expected);
    }
}
