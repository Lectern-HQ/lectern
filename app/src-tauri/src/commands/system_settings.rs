//! System Settings, opened on the pane the window tells the user to turn on, so they do
//! not have to find it. The window names the pane by command; it never passes a link.

/// System Settings on Privacy & Security, Full Disk Access.
#[cfg(any(test, target_os = "macos"))]
const FULL_DISK_ACCESS_URL: &str =
    "x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles";

/// Opens System Settings on Privacy & Security, Full Disk Access.
#[tauri::command]
pub fn open_full_disk_access_settings() -> Result<(), String> {
    open_full_disk_access()
}

/// Asks macOS to open the Full Disk Access pane.
#[cfg(target_os = "macos")]
fn open_full_disk_access() -> Result<(), String> {
    tauri_plugin_opener::open_url(FULL_DISK_ACCESS_URL, None::<&str>)
        .map_err(|e| format!("System Settings could not be opened: {e}"))
}

/// Full Disk Access is a macOS setting: elsewhere there is nothing to open.
#[cfg(not(target_os = "macos"))]
fn open_full_disk_access() -> Result<(), String> {
    Err("System Settings can be opened only on macOS".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_link_opens_privacy_and_security_on_full_disk_access() {
        assert_eq!(
            FULL_DISK_ACCESS_URL,
            "x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles"
        );
    }

    #[cfg(not(target_os = "macos"))]
    #[test]
    fn elsewhere_than_macos_it_says_there_is_nothing_to_open() {
        assert_eq!(
            open_full_disk_access_settings(),
            Err("System Settings can be opened only on macOS".into())
        );
    }
}
