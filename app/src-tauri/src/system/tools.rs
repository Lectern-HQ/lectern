//! The command line tools the app runs: yt-dlp, ffmpeg and whisper.cpp.
//!
//! Only the Rust side starts them; the window can never run a program itself
//! (docs/decisions/0002-tools-run-from-rust.md). In a release build a tool is taken only
//! from where the bundle puts it (next to the app's own program, or in a folder of its own
//! in the bundle's resources), never from `PATH`, so a program with the same name placed
//! elsewhere on the computer is never picked up.

use std::path::{Path, PathBuf};

/// Where the bundle keeps a tool shipped as a folder of files, from the app's program's
/// folder: on macOS (`Contents/MacOS`) a folder named after the tool in `Contents/Resources`;
/// on Windows the installer puts it next to the program, as it does every resource.
const FOLDER_TOOLS: &str = if cfg!(windows) { "." } else { "../Resources" };

/// A command line tool bundled with the app, known by its program's name. Adding a tool is
/// one more constant here; nothing else lists the tools.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Tool {
    /// The program's file name without the platform's suffix, for example `ffmpeg`.
    program: &'static str,
    /// Whether the bundle ships it as a folder of files (the program and the libraries it
    /// loads) rather than as one file next to the app's program.
    in_own_folder: bool,
}

impl Tool {
    /// yt-dlp, the downloader: a folder build, so its Python is never unpacked at run time.
    pub const YT_DLP: Tool = Tool {
        program: "yt-dlp",
        in_own_folder: true,
    };
    /// ffmpeg, for audio.
    pub const FFMPEG: Tool = Tool {
        program: "ffmpeg",
        in_own_folder: false,
    };
    /// whisper.cpp's `whisper-cli`, for transcription.
    pub const WHISPER: Tool = Tool {
        program: "whisper-cli",
        in_own_folder: false,
    };

    /// The program's file name, with `.exe` on Windows.
    pub fn file_name(self) -> String {
        format!("{}{}", self.program, std::env::consts::EXE_SUFFIX)
    }

    /// The folder the bundle puts this tool in, given the app's program's folder.
    fn bundled_in(self, app_dir: &Path) -> PathBuf {
        if self.in_own_folder {
            app_dir.join(FOLDER_TOOLS).join(self.program)
        } else {
            app_dir.to_owned()
        }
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
        let name = self.tool.file_name();
        if self.searched.is_empty() {
            return write!(f, "{name} was not found: the app's own folder is unknown");
        }
        let folders = super::folder_list(&self.searched);
        write!(f, "{name} was not found; looked in {folders}")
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

/// The folders searched for `tool`: where the bundle puts it, from the app's program's
/// folder `app_dir`, then, in development builds only, the folders on `PATH`.
pub fn search_folders(
    tool: Tool,
    app_dir: &Path,
    path_var: Option<&std::ffi::OsStr>,
) -> Vec<PathBuf> {
    let path = path_var.map(std::env::split_paths).into_iter().flatten();
    super::search_folders(tool.bundled_in(app_dir), path)
}

/// Finds `tool` for this running app.
pub fn locate(tool: Tool) -> Result<PathBuf, ToolNotFound> {
    let path_var = std::env::var_os("PATH");
    locate_from(tool, std::env::current_exe().ok(), path_var.as_deref())
}

/// Finds `tool` for the app whose program is `exe`. Without it, nothing is searched: a
/// guessed folder, such as the current one, could hold a program planted there.
fn locate_from(
    tool: Tool,
    exe: Option<PathBuf>,
    path_var: Option<&std::ffi::OsStr>,
) -> Result<PathBuf, ToolNotFound> {
    let Some(app_dir) = exe.as_deref().and_then(Path::parent) else {
        return Err(ToolNotFound {
            tool,
            searched: Vec::new(),
        });
    };
    locate_in(tool, &search_folders(tool, app_dir, path_var))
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

    /// A tool tools.json ships as a folder (it names the program inside) is looked for in
    /// that folder; the others next to the app's program.
    #[test]
    fn a_tool_shipped_as_a_folder_is_looked_for_in_it() {
        let pins: serde_json::Value =
            serde_json::from_str(include_str!("../../../sidecars/tools.json")).unwrap();
        let app = Path::new("/Lectern.app/Contents/MacOS");
        for tool in [Tool::YT_DLP, Tool::FFMPEG, Tool::WHISPER] {
            let pin = pins["tools"]
                .as_array()
                .unwrap()
                .iter()
                .find(|t| t["program"] == tool.program)
                .unwrap();
            let expected = if pin.get("executable").is_some() {
                app.join(FOLDER_TOOLS).join(tool.program)
            } else {
                app.to_owned()
            };
            assert_eq!(search_folders(tool, app, None), vec![expected]);
        }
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
    fn without_the_apps_own_folder_nothing_is_searched() {
        let path = TempFolder::new("tools-no-exe");
        fs::write(path.join(Tool::FFMPEG.file_name()), "").unwrap();
        let err = locate_from(Tool::FFMPEG, None, Some(path.as_os_str())).unwrap_err();
        assert!(err.searched.is_empty());
        assert!(err.to_string().contains("own folder is unknown"));
        let root = locate_from(Tool::FFMPEG, Some(PathBuf::from("/")), None).unwrap_err();
        assert!(root.searched.is_empty());
    }

    #[test]
    fn the_apps_own_folder_comes_from_its_program() {
        let app = folder_with("from-exe", Tool::FFMPEG);
        let found = locate_from(Tool::FFMPEG, Some(app.join("Lectern")), None).unwrap();
        assert_eq!(found, app.join(Tool::FFMPEG.file_name()));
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
        let folders = search_folders(Tool::FFMPEG, Path::new("/App"), Some(&path));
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
            search_folders(Tool::FFMPEG, Path::new("/App"), None),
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
