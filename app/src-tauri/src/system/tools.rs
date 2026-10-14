//! The command line tools the app runs: yt-dlp, ffmpeg and whisper.cpp.
//!
//! Only the Rust side starts them; the window can never run a program itself
//! (docs/decisions/0002-tools-run-from-rust.md). In a release build a tool is taken only
//! from next to the app's own program, where the bundle puts it, never from `PATH`, so a
//! program with the same name placed elsewhere on the computer is never picked up.

use std::path::{Path, PathBuf};

/// A command line tool bundled with the app.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Tool {
    /// yt-dlp, the downloader.
    YtDlp,
    /// ffmpeg, for audio.
    Ffmpeg,
    /// whisper.cpp's `whisper-cli`, for transcription.
    Whisper,
}

impl Tool {
    #[cfg(test)]
    pub const ALL: [Tool; 3] = [Tool::YtDlp, Tool::Ffmpeg, Tool::Whisper];

    /// The program's file name, with `.exe` on Windows.
    pub fn file_name(self) -> String {
        let stem = match self {
            Tool::YtDlp => "yt-dlp",
            Tool::Ffmpeg => "ffmpeg",
            Tool::Whisper => "whisper-cli",
        };
        format!("{stem}{}", std::env::consts::EXE_SUFFIX)
    }
}

/// A tool was not found in any of the folders searched.
#[derive(Debug, PartialEq, Eq)]
pub struct ToolNotFound {
    /// The tool that was looked for.
    pub tool: Tool,
    /// Every folder that was checked, in order.
    pub searched: Vec<PathBuf>,
}

impl std::fmt::Display for ToolNotFound {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            f,
            "{} was not found; looked in {}",
            self.tool.file_name(),
            self.searched
                .iter()
                .map(|p| p.display().to_string())
                .collect::<Vec<_>>()
                .join(", ")
        )
    }
}

impl std::error::Error for ToolNotFound {}

/// Finds `tool` in the first of `folders` that has it.
pub fn locate_in(tool: Tool, folders: &[PathBuf]) -> Result<PathBuf, ToolNotFound> {
    folders
        .iter()
        .map(|folder| folder.join(tool.file_name()))
        .find(|path| path.is_file())
        .ok_or_else(|| ToolNotFound {
            tool,
            searched: folders.to_vec(),
        })
}

/// The folders searched for tools: next to the app's program, then, in development
/// builds only, the folders on `PATH`.
pub fn search_folders(app_dir: &Path, path_var: Option<&std::ffi::OsStr>) -> Vec<PathBuf> {
    let mut folders = vec![app_dir.to_owned()];
    if cfg!(debug_assertions) {
        folders.extend(path_var.map(std::env::split_paths).into_iter().flatten());
    }
    folders
}

/// Finds `tool` for this running app.
pub fn locate(tool: Tool) -> Result<PathBuf, ToolNotFound> {
    let app_dir = std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(Path::to_owned))
        .unwrap_or_default();
    let path_var = std::env::var_os("PATH");
    locate_in(tool, &search_folders(&app_dir, path_var.as_deref()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    /// A folder under the system's temporary folder, removed when dropped.
    struct TempFolder(PathBuf);

    impl TempFolder {
        fn new(name: &str) -> Self {
            let path = std::env::temp_dir()
                .join(format!("lectern-tools-test-{name}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&path);
            fs::create_dir_all(&path).unwrap();
            Self(path)
        }

        fn with_tool(self, tool: Tool) -> Self {
            fs::write(self.0.join(tool.file_name()), "").unwrap();
            self
        }
    }

    impl Drop for TempFolder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn every_tool_has_its_own_file_name() {
        let names: Vec<_> = Tool::ALL.iter().map(|t| t.file_name()).collect();
        assert_eq!(names.len(), 3);
        assert!(names[0].starts_with("yt-dlp"));
        assert!(names[1].starts_with("ffmpeg"));
        assert!(names[2].starts_with("whisper-cli"));
    }

    #[test]
    fn the_first_folder_with_the_tool_wins() {
        let app = TempFolder::new("app").with_tool(Tool::Ffmpeg);
        let other = TempFolder::new("other").with_tool(Tool::Ffmpeg);
        let found = locate_in(Tool::Ffmpeg, &[app.0.clone(), other.0.clone()]).unwrap();
        assert_eq!(found, app.0.join(Tool::Ffmpeg.file_name()));
    }

    #[test]
    fn a_missing_tool_names_every_folder_searched() {
        let empty = TempFolder::new("empty");
        let err = locate_in(Tool::Whisper, std::slice::from_ref(&empty.0)).unwrap_err();
        assert_eq!(err.searched, vec![empty.0.clone()]);
        assert!(err.to_string().contains("whisper-cli"));
        assert!(err.to_string().contains(&empty.0.display().to_string()));
    }

    #[test]
    fn a_folder_with_the_tools_name_is_not_a_tool() {
        let app = TempFolder::new("dir");
        fs::create_dir(app.0.join(Tool::YtDlp.file_name())).unwrap();
        assert!(locate_in(Tool::YtDlp, std::slice::from_ref(&app.0)).is_err());
    }

    #[test]
    fn the_app_folder_is_searched_first_and_path_only_in_development() {
        let path = std::env::join_paths(["/opt/a", "/opt/b"]).unwrap();
        let folders = search_folders(Path::new("/App"), Some(&path));
        assert_eq!(folders[0], PathBuf::from("/App"));
        if cfg!(debug_assertions) {
            assert_eq!(
                folders[1..],
                [PathBuf::from("/opt/a"), PathBuf::from("/opt/b")]
            );
        } else {
            assert_eq!(folders.len(), 1);
        }
        assert_eq!(
            search_folders(Path::new("/App"), None),
            vec![PathBuf::from("/App")]
        );
    }

    #[test]
    fn locate_reports_where_it_looked() {
        // The test runner has no bundled tools next to it; the error must say so plainly.
        if let Err(err) = locate(Tool::Whisper) {
            assert!(!err.searched.is_empty());
        }
    }
}
