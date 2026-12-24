//! Feedback from Settings: a new email in the user's own mail app. The window asks for it by
//! command and never passes a link; nothing is sent by the app.

use tauri::{AppHandle, Runtime, Url};

use crate::shared;

/// The system the app runs on, as the email's subject names it.
const SYSTEM: &str = if cfg!(windows) { "Windows" } else { "macOS" };

/// Opens a new email to the support address in the user's mail app.
#[tauri::command]
pub fn open_feedback_email<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    let app = app.package_info();
    let link = email_link(&app.name, &app.version.to_string())?;
    tauri_plugin_opener::open_url(link, None::<&str>)
        .map_err(|e| format!("the mail app could not be opened: {e}"))
}

/// The link of an empty email to the support address, whose subject names the app, its
/// version and the system.
fn email_link(name: &str, version: &str) -> Result<String, String> {
    let to = format!("mailto:{}", shared::support_address());
    let subject = format!("{name} {version} on {SYSTEM}");
    let link = Url::parse_with_params(&to, [("subject", subject)]).map_err(|e| e.to_string())?;
    // `Url` writes a space as `+`, which mail apps show as a plus; a real plus is `%2B` by now.
    Ok(link.as_str().replace('+', "%20"))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The system as the subject names it.
    const HERE: &str = if cfg!(windows) { "Windows" } else { "macOS" };

    #[test]
    fn the_email_goes_to_support_with_only_the_version_and_the_system_in_its_subject() {
        assert_eq!(
            email_link("Lectern", "0.4.2").unwrap(),
            format!("mailto:support@lecternstudy.com?subject=Lectern%200.4.2%20on%20{HERE}")
        );
    }

    #[test]
    fn no_character_of_the_subject_can_end_it_or_add_to_the_email() {
        assert_eq!(
            email_link("A&body=é?#%", "1.0.0+2").unwrap(),
            format!(
                "mailto:support@lecternstudy.com?subject=A%26body%3D%C3%A9%3F%23%25%201.0.0%2B2%20on%20{HERE}"
            )
        );
    }
}
