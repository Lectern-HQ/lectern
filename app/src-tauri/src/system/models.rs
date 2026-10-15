//! The speech models: which files, where they are downloaded from, and where the app
//! finds them. The list is `app/src-tauri/models.json`, built into the app: changing a
//! model, or adding one, is a change to that file only (a new role also needs a field in
//! `Models`). The models live in the app's local data folder (`models/`), where the first
//! run downloads them (`system::install`). Development builds also look in the folder
//! named by `LECTERN_MODELS_DIR`.

use std::path::{Path, PathBuf};
use std::sync::LazyLock;

use serde::Deserialize;

/// What a model is used for; each role has exactly one model in the list.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Role {
    /// Turns speech into text.
    Speech,
    /// Finds where someone speaks, so silence is skipped.
    VoiceDetection,
}

/// One model file whisper.cpp needs, as listed in `models.json`.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct Model {
    /// What it is used for.
    pub role: Role,
    /// The file's name in the models folder.
    pub file: String,
    /// Where it is downloaded from: HTTPS, pinned to one revision so the file never changes.
    pub url: String,
    /// Its exact size in bytes.
    pub bytes: u64,
    /// Its SHA-256, in lower case hex.
    pub sha256: String,
}

impl Model {
    /// Whether `dir` holds this model, complete. The size is checked, not the SHA-256: the
    /// hash was checked when the file was downloaded, and reading 1.6 GB at every job
    /// would be slow. A size check still catches a cut file or one from an older list.
    pub fn is_in(&self, dir: &Path) -> bool {
        std::fs::metadata(dir.join(&self.file)).is_ok_and(|m| m.is_file() && m.len() == self.bytes)
    }
}

/// `models.json`.
#[derive(Deserialize)]
struct Catalog {
    /// Every model, in download order (smallest first, so a short download ends first).
    models: Vec<Model>,
}

/// The models, parsed once from the file built into the app.
static CATALOG: LazyLock<Catalog> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../models.json"))
        .unwrap_or_else(|e| panic!("app/src-tauri/models.json is not valid: {e}"))
});

/// Every model the app needs, in download order.
pub fn catalog() -> &'static [Model] {
    &CATALOG.models
}

/// The model for `role` in `models`.
fn for_role(models: &[Model], role: Role) -> Option<&Model> {
    models.iter().find(|m| m.role == role)
}

/// The model files whisper.cpp needs.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Models {
    /// The speech model (large-v3-turbo).
    pub speech: PathBuf,
    /// The voice detection model (Silero), used to skip silence.
    pub voice_detection: PathBuf,
}

/// The models are not in any of the folders searched (the first run downloads them).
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

/// The first folder in `folders` that holds every model of the catalog, complete.
pub fn locate_in(folders: &[PathBuf]) -> Result<Models, ModelsMissing> {
    locate(folders, catalog())
}

/// The first folder in `folders` that holds every model of `models`, complete.
fn locate(folders: &[PathBuf], models: &[Model]) -> Result<Models, ModelsMissing> {
    let missing = || ModelsMissing {
        searched: folders.to_vec(),
    };
    let dir = folders
        .iter()
        .find(|dir| models.iter().all(|m| m.is_in(dir)))
        .ok_or_else(missing)?;
    let path = |role| {
        for_role(models, role)
            .map(|m| dir.join(&m.file))
            .ok_or_else(missing)
    };
    Ok(Models {
        speech: path(Role::Speech)?,
        voice_detection: path(Role::VoiceDetection)?,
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

/// Test helpers: model files of the right size, without their real content.
#[cfg(test)]
pub(crate) mod fakes {
    use super::Model;
    use std::path::Path;

    /// Writes `model` into `dir` as a sparse file of its real size (no disk space used).
    pub(crate) fn place(dir: &Path, model: &Model) {
        std::fs::File::create(dir.join(&model.file))
            .unwrap()
            .set_len(model.bytes)
            .unwrap();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::TempFolder;

    /// The catalog's model for `role`.
    fn model(role: Role) -> &'static Model {
        for_role(catalog(), role).unwrap()
    }

    /// A scratch folder holding these models, at their real size.
    fn folder(name: &str, models: &[&Model]) -> TempFolder {
        let dir = TempFolder::new(&format!("models-{name}"));
        for model in models {
            fakes::place(&dir, model);
        }
        dir
    }

    #[test]
    fn the_first_folder_with_every_model_is_used() {
        let (speech, vad) = (model(Role::Speech), model(Role::VoiceDetection));
        let half = folder("half", &[speech]);
        let full = folder("full", &[speech, vad]);
        let models = locate_in(&[half.to_path_buf(), full.to_path_buf()]).unwrap();
        assert_eq!(models.speech, full.join(&speech.file));
        assert_eq!(models.voice_detection, full.join(&vad.file));
    }

    #[test]
    fn a_model_of_the_wrong_size_does_not_count() {
        let (speech, vad) = (model(Role::Speech), model(Role::VoiceDetection));
        let dir = folder("cut", &[speech, vad]);
        std::fs::File::options()
            .write(true)
            .open(dir.join(&speech.file))
            .unwrap()
            .set_len(10)
            .unwrap();
        assert!(!speech.is_in(&dir));
        assert!(vad.is_in(&dir));
        assert!(locate_in(&[dir.to_path_buf()]).is_err());
    }

    #[test]
    fn a_list_without_a_role_finds_nothing() {
        let vad = model(Role::VoiceDetection);
        let dir = folder("no-speech", &[vad]);
        assert!(locate(&[dir.to_path_buf()], std::slice::from_ref(vad)).is_err());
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

    #[test]
    fn the_list_has_one_model_per_role_smallest_first() {
        for role in [Role::Speech, Role::VoiceDetection] {
            assert_eq!(catalog().iter().filter(|m| m.role == role).count(), 1);
        }
        assert!(catalog().windows(2).all(|w| w[0].bytes <= w[1].bytes));
    }

    #[test]
    fn every_model_comes_over_https_from_a_pinned_revision() {
        for model in catalog() {
            let rest = model.url.strip_prefix("https://huggingface.co/").unwrap();
            let parts: Vec<&str> = rest.split('/').collect();
            assert_eq!(parts[2], "resolve", "{}", model.url);
            assert_eq!(parts[3].len(), 40, "a full commit hash: {}", model.url);
            assert!(parts[3].chars().all(|c| c.is_ascii_hexdigit()));
            assert_eq!(parts[4], model.file);
            assert_eq!(model.sha256.len(), 64);
            assert!(
                model
                    .sha256
                    .chars()
                    .all(|c| matches!(c, '0'..='9' | 'a'..='f'))
            );
            assert!(!model.file.contains(['/', '\\']) && !model.file.starts_with('.'));
        }
    }
}
