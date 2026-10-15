//! Where the speech models are: the app's data folder (`models/`). The first run downloads
//! them there with a checked SHA-256 (#11). Development builds also look in the folder
//! named by `LECTERN_MODELS_DIR`.

use std::path::{Path, PathBuf};

/// The model files whisper.cpp needs.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Models {
    /// The speech model (large-v3-turbo).
    pub speech: PathBuf,
    /// The voice detection model (Silero), used to skip silence.
    pub voice_detection: PathBuf,
}

/// File name of the speech model.
pub const SPEECH_MODEL: &str = "ggml-large-v3-turbo.bin";
/// File name of the voice detection model.
pub const VOICE_DETECTION_MODEL: &str = "ggml-silero-v5.1.2.bin";

/// The models are not in any of the folders searched (the first run downloads them, #11).
#[derive(Debug, PartialEq, Eq)]
pub struct ModelsMissing {
    /// Every folder that was checked, in order.
    pub searched: Vec<PathBuf>,
}

impl std::fmt::Display for ModelsMissing {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            f,
            "the speech model is not installed yet; looked in {}",
            self.searched
                .iter()
                .map(|p| p.display().to_string())
                .collect::<Vec<_>>()
                .join(", ")
        )
    }
}

impl std::error::Error for ModelsMissing {}

/// The first folder in `folders` that holds both models.
pub fn locate_in(folders: &[PathBuf]) -> Result<Models, ModelsMissing> {
    folders
        .iter()
        .find(|dir| dir.join(SPEECH_MODEL).is_file() && dir.join(VOICE_DETECTION_MODEL).is_file())
        .map(|dir| Models {
            speech: dir.join(SPEECH_MODEL),
            voice_detection: dir.join(VOICE_DETECTION_MODEL),
        })
        .ok_or_else(|| ModelsMissing {
            searched: folders.to_vec(),
        })
}

/// The folders to look in: the app's own, then, in development builds only, the one named
/// by `dev_dir` (from `LECTERN_MODELS_DIR`).
pub fn search_folders(app_data_dir: &Path, dev_dir: Option<PathBuf>) -> Vec<PathBuf> {
    let mut folders = vec![app_data_dir.join("models")];
    if cfg!(debug_assertions) {
        folders.extend(dev_dir);
    }
    folders
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::TempFolder;

    /// A scratch folder holding empty files with these names.
    fn folder(name: &str, files: &[&str]) -> TempFolder {
        let dir = TempFolder::new(&format!("models-{name}"));
        for file in files {
            std::fs::write(dir.join(file), "").unwrap();
        }
        dir
    }

    #[test]
    fn the_first_folder_with_both_models_is_used() {
        let half = folder("half", &[SPEECH_MODEL]);
        let full = folder("full", &[SPEECH_MODEL, VOICE_DETECTION_MODEL]);
        let models = locate_in(&[half.to_path_buf(), full.to_path_buf()]).unwrap();
        assert_eq!(models.speech, full.join(SPEECH_MODEL));
        assert_eq!(models.voice_detection, full.join(VOICE_DETECTION_MODEL));
    }

    #[test]
    fn missing_models_say_where_they_were_looked_for() {
        let empty = folder("empty", &[]);
        let err = locate_in(&[empty.to_path_buf()]).err().unwrap().to_string();
        assert!(err.starts_with("the speech model is not installed yet"));
        assert!(err.contains(&empty.display().to_string()));
    }

    #[test]
    fn the_development_folder_counts_only_in_development_builds() {
        let folders = search_folders(Path::new("/data"), Some(PathBuf::from("/dev/models")));
        assert_eq!(folders[0], PathBuf::from("/data/models"));
        assert_eq!(folders.len(), if cfg!(debug_assertions) { 2 } else { 1 });
        assert_eq!(search_folders(Path::new("/data"), None).len(), 1);
    }
}
