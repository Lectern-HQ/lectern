//! The folders a job uses, and the date in the file names.

use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager, Runtime};

use crate::settings;
use crate::system::{models, own_dir, work, work_lock};

/// The end of the folder's name in the user's Documents folder where transcripts are
/// saved, after the app's name: `Lectern Transcripts`.
const OUTPUT_SUFFIX: &str = " Transcripts";

/// The folder in the app's data folder for a transcript its own folder did not take.
const SPARE: &str = "Transcripts";

/// Where a job works, saves, and finds the speech models.
pub struct Places {
    /// The private work folder, emptied after each job and at start.
    pub work: PathBuf,
    /// Where transcripts are saved: the folder chosen in Settings, else `Lectern
    /// Transcripts` in the user's Documents folder.
    pub output: PathBuf,
    /// `output` as the window shows it, the home folder written `~`.
    pub output_shown: String,
    /// Where a transcript is saved when `output` fails after the work is done: a folder of the
    /// app's own, which no disk or permission takes away.
    pub spare: PathBuf,
    /// `spare` as the window shows it.
    pub spare_shown: String,
    /// Folders that may hold the speech models, in the order they are searched.
    pub models: Vec<PathBuf>,
}

impl Places {
    /// The folders for this app, created where needed (the work folder is made private).
    pub fn of<R: Runtime>(app: &AppHandle<R>) -> Result<Self, String> {
        let data = data_dir(app)?;
        let dev_models = std::env::var_os("LECTERN_MODELS_DIR").map(PathBuf::from);
        let output = output_dir(app)?;
        let spare = data.join(SPARE);
        Ok(Self {
            work: work_dir(app)?,
            output_shown: output_shown(app)?,
            output,
            spare_shown: shown_path(app, &spare),
            spare,
            models: models::search_folders(&data, dev_models),
        })
    }
}

/// The app's local data folder (models, History). On Windows %LOCALAPPDATA%, which is not
/// copied between computers, as 1.6 GB of models should not be.
pub fn data_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    app.path()
        .app_local_data_dir()
        .map_err(|e| format!("no data folder for the app: {e}"))
}

/// Where transcripts are saved, as the window shows it (`~/Documents/...`). Creates nothing.
pub fn output_shown<R: Runtime>(app: &AppHandle<R>) -> Result<String, String> {
    Ok(shown_path(app, &output_dir(app)?))
}

/// The last part of `path`, for the window, which is never sent the path itself.
pub fn file_name(path: &Path) -> String {
    path.file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default()
}

/// `path` as the window shows it, the home folder written `~`.
pub fn shown_path<R: Runtime>(app: &AppHandle<R>, path: &Path) -> String {
    shown(path, app.path().home_dir().ok().as_deref())
}

/// Empties the work folder when the app starts, in case a crash left files behind. A link
/// in its place is replaced by a new private folder, never followed. If it cannot be
/// emptied (another account's folder), the app still opens: the reason is printed, and
/// each job refuses the folder with its own message.
pub fn clean_work_dir_at_start<R: Runtime>(app: &AppHandle<R>) {
    if let Err(reason) = reset_work_dir(app) {
        eprintln!("The work folder could not be emptied at start: {reason}");
    }
}

/// Makes the work folder an empty private folder (see `work::reset`).
fn reset_work_dir<R: Runtime>(app: &AppHandle<R>) -> Result<(), String> {
    reset_unless_in_use(&work_path(app)?)
}

/// Makes `dir` an empty private folder unless a job holds its lock: that job belongs to
/// another copy of the app, and its files stay until it empties the folder itself.
fn reset_unless_in_use(dir: &Path) -> Result<(), String> {
    let held =
        work_lock::try_hold(dir).map_err(|e| format!("cannot lock {}: {e}", dir.display()))?;
    if held.is_none() {
        return Ok(());
    }
    work::reset(dir).map_err(|e| format!("cannot empty {}: {e}", dir.display()))
}

/// Today's date in the user's time zone as `YYYY-MM-DD`.
pub fn today() -> String {
    chrono::Local::now().format("%Y-%m-%d").to_string()
}

/// The time now, since 1970-01-01 UTC; zero if the clock is set before that.
pub fn since_1970() -> std::time::Duration {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
}

/// The app's private work folder, created readable only by the user.
fn work_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    let dir = work_path(app)?;
    own_dir::create_private(&dir).map_err(|e| format!("cannot create {}: {e}", dir.display()))?;
    Ok(dir)
}

/// Where the app's work folder is, in its cache folder. Creates nothing.
fn work_path<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    app.path()
        .app_cache_dir()
        .map(|dir| dir.join("work"))
        .map_err(|e| format!("no cache folder for the app: {e}"))
}

/// `dir` for the window: on macOS, inside `home`, it starts with `~`, as the Finder's Go to
/// Folder accepts it; on Windows it is the whole path, as Explorer accepts it. The system
/// says where the home folder is; no pattern guesses it.
fn shown(dir: &Path, home: Option<&Path>) -> String {
    let home = home.filter(|_| !cfg!(windows));
    match home.and_then(|h| dir.strip_prefix(h).ok()) {
        Some(inside) => Path::new("~").join(inside).display().to_string(),
        None => dir.display().to_string(),
    }
}

/// Where the user's transcripts should be: the folder chosen in Settings, even if it is gone;
/// with none chosen, the default folder once a transcript was saved there.
pub fn expected_dir<R: Runtime>(app: &AppHandle<R>) -> Result<Option<PathBuf>, String> {
    let chosen = settings::chosen_folder(app);
    if chosen.is_some() {
        return Ok(chosen);
    }
    let default = default_output_dir(app)?;
    let used = settings::history_folders(app).contains(&default);
    Ok(used.then_some(default))
}

/// Where transcripts are saved: the folder chosen in Settings, else the default.
pub fn output_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    settings::output_folder(app).map_or_else(|| default_output_dir(app), Ok)
}

/// The default folder for transcripts: `Lectern Transcripts` in Documents.
fn default_output_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    let folder = format!("{}{OUTPUT_SUFFIX}", app.package_info().name);
    app.path()
        .document_dir()
        .map(|dir| dir.join(folder))
        .map_err(|e| format!("no Documents folder: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn transcripts_go_to_lectern_transcripts_in_documents() {
        let app = crate::settings::tests::app();
        let places = Places::of(app.handle()).unwrap();
        let folder = format!("{} Transcripts", app.package_info().name);
        assert!(places.output.ends_with(folder));
        assert!(places.models[0].ends_with("models"));
    }

    /// The date in a transcript's name is the user's own day, not the UTC one: just after
    /// midnight in France it is already the next day.
    #[cfg(unix)]
    #[test]
    fn today_is_the_local_day() {
        let said = std::process::Command::new("/bin/date")
            .arg("+%F")
            .output()
            .unwrap();
        assert_eq!(today(), String::from_utf8(said.stdout).unwrap().trim());
    }

    #[test]
    fn transcripts_go_to_the_folder_chosen_in_settings() {
        let app = crate::settings::tests::app();
        let folder = crate::testing::TempFolder::new("places-output");
        crate::settings::choose_output_folder(app.handle(), &folder).unwrap();
        let places = Places::of(app.handle()).unwrap();
        assert_eq!(places.output, *folder);
        assert_eq!(output_shown(app.handle()).unwrap(), places.output_shown);
    }

    #[cfg(unix)]
    #[test]
    fn a_folder_in_the_home_folder_is_shown_from_tilde() {
        let home = Path::new("/Users/someone");
        let docs = Path::new("/Users/someone/Documents/Lectern Transcripts");
        assert_eq!(shown(docs, Some(home)), "~/Documents/Lectern Transcripts");
        assert_eq!(shown(Path::new("/Volumes/x"), Some(home)), "/Volumes/x");
        assert_eq!(shown(docs, None), docs.display().to_string());
    }

    #[cfg(windows)]
    #[test]
    fn on_windows_a_folder_is_shown_whole() {
        let home = Path::new(r"C:\Users\someone");
        let docs = r"C:\Users\someone\Documents\Lectern Transcripts";
        assert_eq!(shown(Path::new(docs), Some(home)), docs);
    }

    #[test]
    fn the_work_folder_is_in_the_apps_cache_folder() {
        let app = crate::settings::tests::app();
        let dir = work_dir(app.handle()).unwrap();
        assert!(dir.ends_with("work"));
        assert!(dir.is_dir());
    }

    /// %LOCALAPPDATA% stays on this computer; the roaming folder would be copied between
    /// computers with the user's account.
    #[cfg(windows)]
    #[test]
    fn on_windows_the_work_and_models_folders_are_in_local_app_data() {
        let app = crate::settings::tests::app();
        let local = PathBuf::from(std::env::var_os("LOCALAPPDATA").unwrap());
        let work = work_path(app.handle()).unwrap();
        let data = data_dir(app.handle()).unwrap();
        assert!(
            work.starts_with(&local),
            "{} in {}",
            work.display(),
            local.display()
        );
        assert!(
            data.starts_with(&local),
            "{} in {}",
            data.display(),
            local.display()
        );
    }

    #[test]
    fn a_work_folder_a_job_holds_is_left_alone() {
        let dir = crate::testing::TempFolder::new("places-held");
        let work = dir.join("work");
        std::fs::create_dir(&work).unwrap();
        std::fs::write(work.join("media.mp4"), "x").unwrap();
        let held = crate::system::work_lock::try_hold(&work).unwrap();
        reset_unless_in_use(&work).unwrap();
        assert!(
            work.join("media.mp4").is_file(),
            "a running job keeps its files"
        );
        drop(held);
        reset_unless_in_use(&work).unwrap();
        assert_eq!(std::fs::read_dir(&work).unwrap().count(), 0);
    }

    #[test]
    fn the_work_folder_is_emptied_at_start() {
        let _alone = crate::testing::TEST_APP_WORK_FOLDER.lock();
        let app = crate::settings::tests::app();
        let dir = work_dir(app.handle()).unwrap();
        std::fs::write(dir.join("left-over.mp4"), "x").unwrap();
        clean_work_dir_at_start(app.handle());
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 0);
    }
}
