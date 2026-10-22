//! The command line tools the app runs: yt-dlp, ffmpeg and whisper.cpp.
//!
//! Only the Rust side starts them; the window can never run a program itself
//! (docs/decisions/0002-tools-run-from-rust.md). In a release build a tool is taken only
//! from next to the app's own program, where the bundle puts it, never from `PATH`, so a
//! program with the same name placed elsewhere on the computer is never picked up.

use std::path::{Path, PathBuf};

/// A command line tool bundled with the app, known by its program's name. Adding a tool is
/// one more constant here; nothing else lists the tools.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Tool {
    /// The program's file name without the platform's suffix, for example `ffmpeg`.
    program: &'static str,
}

impl Tool {
    /// yt-dlp, the downloader.
    pub const YT_DLP: Tool = Tool { program: "yt-dlp" };
    /// ffmpeg, for audio.
    pub const FFMPEG: Tool = Tool { program: "ffmpeg" };
    /// whisper.cpp's `whisper-cli`, for transcription.
    pub const WHISPER: Tool = Tool {
        program: "whisper-cli",
    };

    /// The program's file name, with `.exe` on Windows.
    pub fn file_name(self) -> String {
        format!("{}{}", self.program, std::env::consts::EXE_SUFFIX)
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
            super::folder_list(&self.searched)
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
    let path = path_var.map(std::env::split_paths).into_iter().flatten();
    super::search_folders(app_dir.to_owned(), path)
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

    /// The release build bundles the tools listed in app/sidecars/tools.json; the app
    /// looks for the `Tool` constants. Both must name the same programs.
    #[test]
    fn the_bundled_tools_are_the_ones_the_app_runs() {
        let pins: serde_json::Value =
            serde_json::from_str(include_str!("../../../sidecars/tools.json")).unwrap();
        let mut bundled: Vec<&str> = pins["tools"]
            .as_array()
            .unwrap()
            .iter()
            .map(|t| t["program"].as_str().unwrap())
            .collect();
        bundled.sort_unstable();
        let mut used = [Tool::YT_DLP, Tool::FFMPEG, Tool::WHISPER].map(|t| t.program);
        used.sort_unstable();
        assert_eq!(bundled, used);
    }
    use super::*;
    use crate::testing::TempFolder;
    use std::fs;

    /// A scratch folder holding an empty file named like `tool`'s program.
    fn folder_with(name: &str, tool: Tool) -> TempFolder {
        let folder = TempFolder::new(&format!("tools-{name}"));
        fs::write(folder.join(tool.file_name()), "").unwrap();
        folder
    }

    #[test]
    fn a_file_name_is_the_program_with_the_platforms_suffix() {
        let suffix = std::env::consts::EXE_SUFFIX;
        assert_eq!(Tool::YT_DLP.file_name(), format!("yt-dlp{suffix}"));
        assert_eq!(Tool::FFMPEG.file_name(), format!("ffmpeg{suffix}"));
        assert_eq!(Tool::WHISPER.file_name(), format!("whisper-cli{suffix}"));
    }

    #[test]
    fn the_first_folder_with_the_tool_wins() {
        let app = folder_with("app", Tool::FFMPEG);
        let other = folder_with("other", Tool::FFMPEG);
        let found = locate_in(Tool::FFMPEG, &[app.to_path_buf(), other.to_path_buf()]).unwrap();
        assert_eq!(found, app.join(Tool::FFMPEG.file_name()));
    }

    #[test]
    fn a_missing_tool_names_every_folder_searched() {
        let empty = TempFolder::new("tools-empty");
        let err = locate_in(Tool::WHISPER, &[empty.to_path_buf()]).unwrap_err();
        assert_eq!(err.searched, vec![empty.to_path_buf()]);
        assert!(err.to_string().contains("whisper-cli"));
        assert!(err.to_string().contains(&empty.display().to_string()));
    }

    #[test]
    fn a_folder_with_the_tools_name_is_not_a_tool() {
        let app = TempFolder::new("tools-dir");
        fs::create_dir(app.join(Tool::YT_DLP.file_name())).unwrap();
        assert!(locate_in(Tool::YT_DLP, &[app.to_path_buf()]).is_err());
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
        if let Err(err) = locate(Tool::WHISPER) {
            assert!(!err.searched.is_empty());
        }
    }
}
