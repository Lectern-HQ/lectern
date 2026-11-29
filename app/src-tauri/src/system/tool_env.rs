//! The settings a tool starts with. A tool gets none of the app's own: it starts with an
//! empty environment and only the short list below, in the job's private work folder.
//!
//! Many inherited settings change what a tool loads or writes (`GGML_BACKEND_PATH` and
//! `ANEFORGE_DYLIB` for whisper.cpp, the `_PYI_*` and proxy settings and `SSLKEYLOGFILE`
//! for yt-dlp, `FFREPORT` for ffmpeg, the `DYLD_*` ones for any program), and there are
//! too many to remove one by one. So nothing is passed on unless it is listed here.

#[cfg(any(unix, test))]
use std::ffi::OsString;
use std::path::Path;
use std::process::Command;

/// The folders a tool may start other programs from: the system's own, never the `PATH`
/// the app was given, so a program with the same name in another folder is never picked
/// up (yt-dlp looks there for helpers such as `rtmpdump` and `deno`).
#[cfg(any(unix, test))]
pub const TOOL_PATH: &str = "/usr/bin:/bin:/usr/sbin:/sbin";

/// An empty file no one but the system can change, as yt-dlp's OpenSSL settings file.
/// Without one, OpenSSL reads a settings file from a fixed folder outside the app, which
/// can name libraries for it to load.
#[cfg(any(unix, test))]
const EMPTY_FILE: &str = "/dev/null";

/// An empty folder no one but the system can change, as the folder yt-dlp's OpenSSL loads
/// its modules and engines from.
#[cfg(any(unix, test))]
const EMPTY_FOLDER: &str = "/var/empty";

/// The settings a tool started in `work_dir` gets, with `lang`, the app's own `LANG`, if
/// it has one. All three tools get the same list:
/// - `PATH`: [`TOOL_PATH`]. The tools are always started by their full path.
/// - `LANG`: the character set for file names and messages. No tool translates its
///   output, and the app reads numbers that do not depend on it.
/// - `HOME` and `TMPDIR`: the work folder, so any temporary file or cache a tool makes
///   goes there, and is deleted with the job's other files.
/// - `OPENSSL_CONF`, `OPENSSL_MODULES` and `OPENSSL_ENGINES`: empty, so yt-dlp's OpenSSL
///   reads nothing from outside the app. Only yt-dlp uses OpenSSL; the others ignore them.
#[cfg(any(unix, test))]
pub fn allowed(work_dir: &Path, lang: Option<OsString>) -> Vec<(&'static str, OsString)> {
    let mut settings = vec![
        ("PATH", OsString::from(TOOL_PATH)),
        ("HOME", work_dir.as_os_str().to_owned()),
        ("TMPDIR", work_dir.as_os_str().to_owned()),
        ("OPENSSL_CONF", OsString::from(EMPTY_FILE)),
        ("OPENSSL_MODULES", OsString::from(EMPTY_FOLDER)),
        ("OPENSSL_ENGINES", OsString::from(EMPTY_FOLDER)),
    ];
    if let Some(lang) = lang {
        settings.push(("LANG", lang));
    }
    settings
}

/// Makes `command` start its program in `work_dir`, with only the [`allowed`] settings.
#[cfg(unix)]
pub fn isolate<'a>(command: &'a mut Command, work_dir: &Path) -> &'a mut Command {
    command
        .env_clear()
        .envs(allowed(work_dir, std::env::var_os("LANG")))
        .current_dir(work_dir)
}

/// Windows needs a list of its own (`SystemRoot` and more); it comes with the Windows
/// build. Until then a tool only starts in the work folder.
#[cfg(not(unix))]
pub fn isolate<'a>(command: &'a mut Command, work_dir: &Path) -> &'a mut Command {
    command.current_dir(work_dir)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_listed_settings_are_passed_on() {
        let names = |lang| -> Vec<&str> {
            allowed(Path::new("/work"), lang)
                .into_iter()
                .map(|(name, _)| name)
                .collect()
        };
        let listed = [
            "PATH",
            "HOME",
            "TMPDIR",
            "OPENSSL_CONF",
            "OPENSSL_MODULES",
            "OPENSSL_ENGINES",
        ];
        assert_eq!(names(None), listed);
        assert_eq!(
            names(Some("en_US.UTF-8".into())),
            [&listed[..], &["LANG"]].concat()
        );
    }

    #[test]
    fn the_work_folder_is_home_and_the_temporary_folder() {
        let settings = allowed(Path::new("/work"), None);
        let value = |name| settings.iter().find(|(n, _)| *n == name).map(|(_, v)| v);
        assert_eq!(value("HOME"), Some(&OsString::from("/work")));
        assert_eq!(value("TMPDIR"), Some(&OsString::from("/work")));
        assert_eq!(value("PATH"), Some(&OsString::from(TOOL_PATH)));
        assert_eq!(value("LANG"), None, "no LANG when the app has none");
        let with_lang = allowed(Path::new("/work"), Some("de_CH.UTF-8".into()));
        assert!(with_lang.contains(&("LANG", "de_CH.UTF-8".into())));
    }

    #[cfg(unix)]
    #[test]
    fn the_empty_openssl_places_are_empty() {
        assert_eq!(std::fs::metadata(EMPTY_FILE).unwrap().len(), 0);
        assert_eq!(std::fs::read_dir(EMPTY_FOLDER).unwrap().count(), 0);
    }
}
