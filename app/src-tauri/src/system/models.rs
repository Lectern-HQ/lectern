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

/// The first folder in `folders` that holds both models.
pub fn locate_in(folders: &[PathBuf]) -> Result<Models, String> {
    folders
        .iter()
        .find(|dir| dir.join(SPEECH_MODEL).is_file() && dir.join(VOICE_DETECTION_MODEL).is_file())
        .map(|dir| Models {
            speech: dir.join(SPEECH_MODEL),
            voice_detection: dir.join(VOICE_DETECTION_MODEL),
        })
        .ok_or_else(|| {
            format!(
                "the speech model is not installed yet; looked in {}",
                folders
                    .iter()
                    .map(|f| f.display().to_string())
                    .collect::<Vec<_>>()
                    .join(", ")
            )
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

    fn folder(name: &str, files: &[&str]) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("lectern-models-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        for file in files {
            std::fs::write(dir.join(file), "").unwrap();
        }
        dir
    }

    #[test]
    fn the_first_folder_with_both_models_is_used() {
        let half = folder("half", &[SPEECH_MODEL]);
        let full = folder("full", &[SPEECH_MODEL, VOICE_DETECTION_MODEL]);
        let models = locate_in(&[half.clone(), full.clone()]).unwrap();
        assert_eq!(models.speech, full.join(SPEECH_MODEL));
        assert_eq!(models.voice_detection, full.join(VOICE_DETECTION_MODEL));
        for dir in [half, full] {
            std::fs::remove_dir_all(dir).unwrap();
        }
    }

    #[test]
    fn missing_models_say_where_they_were_looked_for() {
        let empty = folder("empty", &[]);
        let err = locate_in(std::slice::from_ref(&empty)).err().unwrap();
        assert!(err.starts_with("the speech model is not installed yet"));
        assert!(err.contains(&empty.display().to_string()));
        std::fs::remove_dir_all(empty).unwrap();
    }

    #[test]
    fn the_development_folder_counts_only_in_development_builds() {
        let folders = search_folders(Path::new("/data"), Some(PathBuf::from("/dev/models")));
        assert_eq!(folders[0], PathBuf::from("/data/models"));
        assert_eq!(folders.len(), if cfg!(debug_assertions) { 2 } else { 1 });
        assert_eq!(search_folders(Path::new("/data"), None).len(), 1);
    }
}
