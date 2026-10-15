//! The folders a job uses, and the date in the file names.

use std::path::PathBuf;

use tauri::{AppHandle, Manager, Runtime};

use crate::steps::save;
use crate::system::{models, work};

/// The folder in the user's Documents folder where transcripts are saved.
const OUTPUT_FOLDER: &str = "Lectern Transcripts";

/// Where a job works, saves, and finds the speech models.
pub struct Places {
    /// The private work folder, emptied after each job and at start.
    pub work: PathBuf,
    /// `Lectern Transcripts` in the user's Documents folder.
    pub output: PathBuf,
    /// Folders that may hold the speech models, in the order they are searched.
    pub models: Vec<PathBuf>,
}

impl Places {
    /// The folders for this app, created where needed (the work folder is made private).
    pub fn of<R: Runtime>(app: &AppHandle<R>) -> Result<Self, String> {
        // The local data folder: on Windows %LOCALAPPDATA%, which is not copied between
        // computers, as 1.6 GB of models should not be.
        let data = app
            .path()
            .app_local_data_dir()
            .map_err(|e| format!("no data folder for the app: {e}"))?;
        let dev_models = std::env::var_os("LECTERN_MODELS_DIR").map(PathBuf::from);
        Ok(Self {
            work: work_dir(app)?,
            output: output_dir(app)?,
            models: models::search_folders(&data, dev_models),
        })
    }
}

/// Empties the work folder when the app starts, in case a crash left files behind.
pub fn clean_work_dir_at_start<R: Runtime>(app: &AppHandle<R>) -> Result<(), String> {
    let dir = work_dir(app)?;
    work::empty(&dir).map_err(|e| format!("cannot empty {}: {e}", dir.display()))
}

/// Today's date (UTC) as `YYYY-MM-DD`.
pub fn today() -> String {
    let days = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_secs() / 86_400);
    save::date_from_days(days as i64)
}

/// The app's private work folder, created readable only by the user.
fn work_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("no cache folder for the app: {e}"))?
        .join("work");
    work::create_private_dir(&dir).map_err(|e| format!("cannot create {}: {e}", dir.display()))?;
    Ok(dir)
}

/// `Lectern Transcripts` in the user's Documents folder.
fn output_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    app.path()
        .document_dir()
        .map(|dir| dir.join(OUTPUT_FOLDER))
        .map_err(|e| format!("no Documents folder: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn transcripts_go_to_lectern_transcripts_in_documents() {
        let app = tauri::test::mock_app();
        let places = Places::of(app.handle()).unwrap();
        assert!(places.output.ends_with("Lectern Transcripts"));
        assert!(places.models[0].ends_with("models"));
        assert_eq!(today().len(), 10);
        assert!(today().starts_with("20"));
    }

    #[test]
    fn the_work_folder_is_in_the_apps_cache_folder() {
        let app = tauri::test::mock_app();
        let dir = work_dir(app.handle()).unwrap();
        assert!(dir.ends_with("work"));
        assert!(dir.is_dir());
    }

    #[test]
    fn the_work_folder_is_emptied_at_start() {
        let app = tauri::test::mock_app();
        let dir = work_dir(app.handle()).unwrap();
        std::fs::write(dir.join("left-over.mp4"), "x").unwrap();
        clean_work_dir_at_start(app.handle()).unwrap();
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 0);
    }
}
