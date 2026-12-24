//! What the steps need from the computer: running a tool with Cancel and only the allowed
//! settings, finding the bundled tools and the speech models, downloading the models on
//! first run, the private work folder (with keeping the computer awake while a job runs),
//! creating files that never write through a link, and on macOS, checking an app's code
//! signature.

pub mod built_in;
pub mod cores;
pub mod disk;
pub mod fetch;
pub mod hashed;
pub mod http;
pub mod install;
pub mod models;
pub mod new_file;
pub mod no_follow;
pub mod own_dir;
pub mod priority;
pub mod process;
pub mod sha256;
#[cfg(target_os = "macos")]
pub mod signature;
pub mod time_left;
pub mod tool_env;
pub mod tool_output;
pub mod tools;
pub mod work;
pub mod work_lock;

use std::path::PathBuf;

/// Where to look for something the app ships or downloads: its own folder `own` first, then,
/// in development builds only, the `dev` folders. A release build never looks elsewhere, so
/// a file with the same name placed somewhere else on the computer is never picked up.
pub fn search_folders(own: PathBuf, dev: impl IntoIterator<Item = PathBuf>) -> Vec<PathBuf> {
    let mut folders = vec![own];
    if cfg!(debug_assertions) {
        folders.extend(dev);
    }
    folders
}

/// `folders` as one line for a message, for example `/a, /b`.
pub fn folder_list(folders: &[PathBuf]) -> String {
    folders
        .iter()
        .map(|p| p.display().to_string())
        .collect::<Vec<_>>()
        .join(", ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn development_folders_count_only_in_development_builds() {
        let folders = search_folders("/own".into(), ["/dev".into()]);
        assert_eq!(folders[0], PathBuf::from("/own"));
        assert_eq!(folders.len(), if cfg!(debug_assertions) { 2 } else { 1 });
    }

    #[test]
    fn folders_are_listed_with_commas() {
        assert_eq!(folder_list(&["/a".into(), "/b".into()]), "/a, /b");
        assert_eq!(folder_list(&[]), "");
    }
}
