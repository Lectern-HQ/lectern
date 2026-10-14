//! `with-cookies <lecture link> -- <command> [args...]`
//!
//! Finds the browser profile logged in to the lecture's site, reads only that site's
//! cookies, writes them to a temporary `cookies.txt` readable only by the user, runs the
//! command with `{cookies}` replaced by that file's path, and deletes the file as soon as
//! the command ends, also when it fails. Cookie values are never printed.
//!
//! Example: `with-cookies https://mediaserver.unige.ch/play/311754 -- yt-dlp --cookies {cookies} <link>`

use std::ffi::OsString;
use std::path::Path;
use std::process::{Command, ExitCode};

use lectern_cookie_reader::{
    CookieFile, Reason, Scan, default_browser, find_logins, read_cookies, suggest,
};

const PLACEHOLDER: &str = "{cookies}";

fn main() -> ExitCode {
    match run(std::env::args_os().skip(1).collect()) {
        Ok(code) => code,
        Err(message) => {
            eprintln!("with-cookies: {message}");
            ExitCode::from(2)
        }
    }
}

fn run(args: Vec<OsString>) -> Result<ExitCode, String> {
    let (link, command) = split_args(args)?;
    let host = host_of(&link)?;
    let scan = find_logins(&host).map_err(|e| e.to_string())?;
    let profile = match suggest(&scan, default_browser().as_ref()) {
        Some(s) if s.reason == Reason::LoggedIn => s.profile,
        _ => return Err(not_logged_in(&host, &scan)),
    };
    eprintln!(
        "with-cookies: using the {} login ({} profile)",
        profile.browser.name(),
        profile.name
    );
    let cookies = read_cookies(&profile, &host).map_err(|e| e.to_string())?;
    let file = CookieFile::create(&cookies).map_err(|e| e.to_string())?;
    let status = Command::new(&command[0])
        .args(fill_in(&command[1..], file.path()))
        .status()
        .map_err(|e| format!("cannot start {}: {e}", command[0].to_string_lossy()))?;
    drop(file);
    Ok(status
        .code()
        .and_then(|c| u8::try_from(c).ok())
        .map_or(ExitCode::FAILURE, ExitCode::from))
}

/// `<link> -- <command> [args...]`
fn split_args(args: Vec<OsString>) -> Result<(String, Vec<OsString>), String> {
    let usage = "usage: with-cookies <lecture link> -- <command> [args...]";
    let mut args = args.into_iter();
    let link = args.next().ok_or(usage)?.into_string().map_err(|_| usage)?;
    if args.next().as_deref() != Some("--".as_ref()) {
        return Err(usage.into());
    }
    let command: Vec<OsString> = args.collect();
    if command.is_empty() {
        return Err(usage.into());
    }
    Ok((link, command))
}

/// The host of an `https` link, for example `mediaserver.unige.ch`.
fn host_of(link: &str) -> Result<String, String> {
    let rest = link
        .strip_prefix("https://")
        .ok_or_else(|| format!("not an https link: {link:?}"))?;
    let authority = rest.split(['/', '?', '#']).next().unwrap_or_default();
    if authority.contains('@') {
        return Err("links with a user name are not accepted".into());
    }
    let host = authority.split(':').next().unwrap_or_default();
    if host.is_empty() {
        return Err(format!("no host in {link:?}"));
    }
    Ok(host.to_ascii_lowercase())
}

/// Replaces every argument that is exactly `{cookies}` with the cookie file's path.
fn fill_in(args: &[OsString], cookie_file: &Path) -> Vec<OsString> {
    args.iter()
        .map(|a| {
            if a == PLACEHOLDER {
                cookie_file.as_os_str().to_owned()
            } else {
                a.clone()
            }
        })
        .collect()
}

fn not_logged_in(host: &str, scan: &Scan) -> String {
    let mut message = format!(
        "no browser is logged in to {host}. Open the lecture in your browser (log in if asked), then try again."
    );
    for skipped in &scan.skipped {
        message.push_str(&format!(
            "\n  could not check {}: {}",
            skipped.browser.name(),
            skipped.error
        ));
    }
    message
}

#[cfg(test)]
mod tests {
    use super::*;

    fn os(args: &[&str]) -> Vec<OsString> {
        args.iter().map(OsString::from).collect()
    }

    #[test]
    fn the_host_comes_from_an_https_link() {
        assert_eq!(
            host_of("https://MediaServer.unige.ch/play/311754?x=1").unwrap(),
            "mediaserver.unige.ch"
        );
        assert_eq!(
            host_of("https://example.com:8443#top").unwrap(),
            "example.com"
        );
    }

    #[test]
    fn other_links_are_refused() {
        for bad in [
            "http://example.com/",
            "example.com",
            "https:///play",
            "https://user@example.com/",
        ] {
            assert!(host_of(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn the_placeholder_becomes_the_cookie_file() {
        let filled = fill_in(
            &os(&["--cookies", "{cookies}", "x{cookies}"]),
            Path::new("/tmp/c.txt"),
        );
        assert_eq!(filled, os(&["--cookies", "/tmp/c.txt", "x{cookies}"]));
    }

    #[test]
    fn arguments_need_a_link_a_separator_and_a_command() {
        let (link, command) = split_args(os(&["https://a.ch/1", "--", "yt-dlp", "-F"])).unwrap();
        assert_eq!(link, "https://a.ch/1");
        assert_eq!(command, os(&["yt-dlp", "-F"]));
        assert!(split_args(os(&[])).is_err());
        assert!(split_args(os(&["https://a.ch/1", "yt-dlp"])).is_err());
        assert!(split_args(os(&["https://a.ch/1", "--"])).is_err());
    }

    #[test]
    fn the_not_logged_in_message_says_what_to_do() {
        let scan = Scan {
            logins: Vec::new(),
            checked: Vec::new(),
            skipped: Vec::new(),
        };
        let message = not_logged_in("mediaserver.unige.ch", &scan);
        assert!(message.contains("no browser is logged in to mediaserver.unige.ch"));
        assert!(message.contains("Open the lecture in your browser"));
    }
}
