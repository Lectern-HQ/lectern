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
    /// Whether `dir` holds this model, complete: its size and its SHA-256 are right. The
    /// file is read once; later checks only compare what identifies that version of the
    /// file (`system::hashed`), so a job does not read 1.6 GB each time it starts.
    pub fn is_in(&self, dir: &Path) -> bool {
        super::hashed::matches(&dir.join(&self.file), self.bytes, &self.sha256)
    }

    /// Whether `dir` may hold this model, as far as is known without reading it: a file of
    /// the right size, not already found to have another SHA-256 (`system::hashed`). Quick
    /// enough for the window's first screen; a job still checks with [`Model::is_in`].
    pub fn may_be_in(&self, dir: &Path) -> bool {
        super::hashed::may_match(&dir.join(&self.file), self.bytes, &self.sha256)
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
    super::built_in::parse(
        include_str!("../../models.json"),
        "app/src-tauri/models.json",
    )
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
            super::folder_list(&self.searched)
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
    let dir = first_complete(folders, models, Model::is_in).ok_or_else(missing)?;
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

/// The first folder in `folders` that holds every model of `models`, as `is_in` tells.
pub fn first_complete<'a>(
    folders: &'a [PathBuf],
    models: &[Model],
    is_in: impl Fn(&Model, &Path) -> bool,
) -> Option<&'a PathBuf> {
    folders
        .iter()
        .find(|dir| models.iter().all(|m| is_in(m, dir)))
}

/// The folders to look in: the app's own, then, in development builds only, the one named
/// by `dev_dir` (from `LECTERN_MODELS_DIR`).
pub fn search_folders(app_data_dir: &Path, dev_dir: Option<PathBuf>) -> Vec<PathBuf> {
    super::search_folders(app_data_dir.join("models"), dev_dir)
}

/// Test helpers: small model files with a real SHA-256, standing in for the catalog's.
#[cfg(test)]
pub(crate) mod fakes {
    use super::{Model, Role};
    use crate::system::sha256::hex_of;
    use std::path::Path;

    /// A model for `role` named `file` whose content is `body`, downloaded from `url`.
    pub(crate) fn model(role: Role, file: &str, url: &str, body: &[u8]) -> Model {
        Model {
            role,
            file: file.into(),
            url: url.into(),
            bytes: body.len() as u64,
            sha256: hex_of(body),
        }
    }

    /// Writes `body` into `dir` as the file of `model`.
    pub(crate) fn place(dir: &Path, model: &Model, body: &[u8]) {
        std::fs::write(dir.join(&model.file), body).unwrap();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::TempFolder;

    /// The content of the stand-in speech model.
    const SPEECH: &[u8] = b"speech model";
    /// The content of the stand-in voice detection model.
    const VAD: &[u8] = b"vad";

    /// Small stand-ins for the two models: speech, then voice detection.
    fn stand_ins() -> [Model; 2] {
        [
            fakes::model(Role::Speech, "speech.bin", "", SPEECH),
            fakes::model(Role::VoiceDetection, "vad.bin", "", VAD),
        ]
    }

    /// A scratch folder holding the first `count` stand-ins, with their right content.
    fn folder(name: &str, count: usize) -> TempFolder {
        let dir = TempFolder::new(&format!("models-{name}"));
        for (model, body) in stand_ins().iter().zip([SPEECH, VAD]).take(count) {
            fakes::place(&dir, model, body);
        }
        dir
    }

    #[test]
    fn the_first_folder_with_every_model_is_used() {
        let [speech, vad] = stand_ins();
        let half = folder("half", 1);
        let full = folder("full", 2);
        let models = locate(&[half.to_path_buf(), full.to_path_buf()], &stand_ins()).unwrap();
        assert_eq!(models.speech, full.join(&speech.file));
        assert_eq!(models.voice_detection, full.join(&vad.file));
    }

    #[test]
    fn a_model_of_the_wrong_size_does_not_count() {
        let [speech, vad] = stand_ins();
        let dir = folder("cut", 2);
        fakes::place(&dir, &speech, &SPEECH[..3]);
        assert!(!speech.is_in(&dir));
        assert!(vad.is_in(&dir));
        assert!(locate(&[dir.to_path_buf()], &stand_ins()).is_err());
    }

    #[test]
    fn a_model_of_the_right_size_but_another_sha256_does_not_count() {
        let [speech, _] = stand_ins();
        let dir = folder("other-hash", 0);
        let other = vec![b'x'; SPEECH.len()];
        fakes::place(&dir, &speech, &other);
        assert!(!speech.is_in(&dir));
    }

    #[test]
    fn a_model_changed_after_its_check_is_checked_again() {
        let [speech, _] = stand_ins();
        let dir = folder("changed", 1);
        assert!(speech.is_in(&dir), "checked and remembered");
        let path = dir.join(&speech.file);
        let modified = std::fs::metadata(&path).unwrap().modified().unwrap();
        std::fs::write(&path, vec![b'x'; SPEECH.len()]).unwrap();
        // Same size and modified time as the checked file: only its change time differs.
        let file = std::fs::File::options().write(true).open(&path).unwrap();
        file.set_modified(modified).unwrap();
        assert!(!speech.is_in(&dir));
    }

    #[test]
    fn a_model_replaced_after_its_check_is_checked_again() {
        let [speech, _] = stand_ins();
        let dir = folder("replaced", 1);
        assert!(speech.is_in(&dir));
        let other = dir.join("other.bin");
        std::fs::write(&other, vec![b'x'; SPEECH.len()]).unwrap();
        std::fs::rename(&other, dir.join(&speech.file)).unwrap();
        assert!(!speech.is_in(&dir));
    }

    #[cfg(unix)]
    #[test]
    fn a_pipe_in_a_models_place_is_refused_without_waiting() {
        let [speech, _] = stand_ins();
        let dir = folder("pipe", 0);
        let made = std::process::Command::new("/usr/bin/mkfifo")
            .arg(dir.join(&speech.file))
            .status()
            .unwrap();
        assert!(made.success());
        let (sent, answer) = std::sync::mpsc::channel();
        let path = dir.to_path_buf();
        std::thread::spawn(move || sent.send(speech.is_in(&path)));
        let found = answer.recv_timeout(std::time::Duration::from_secs(5));
        assert_eq!(
            found,
            Ok(false),
            "answered at once, without opening the pipe"
        );
    }

    #[cfg(unix)]
    #[test]
    fn a_link_in_a_models_place_is_refused() {
        let [speech, _] = stand_ins();
        let dir = folder("link", 0);
        let elsewhere = TempFolder::new("models-link-target");
        fakes::place(&elsewhere, &speech, SPEECH);
        std::os::unix::fs::symlink(elsewhere.join(&speech.file), dir.join(&speech.file)).unwrap();
        assert!(!speech.is_in(&dir));
    }

    #[test]
    fn a_folder_is_not_a_model() {
        let [speech, _] = stand_ins();
        let dir = folder("folder", 0);
        std::fs::create_dir(dir.join(&speech.file)).unwrap();
        assert!(!speech.is_in(&dir));
    }

    #[test]
    fn a_list_without_a_role_finds_nothing() {
        let [_, vad] = stand_ins();
        let dir = folder("no-speech", 2);
        assert!(locate(&[dir.to_path_buf()], std::slice::from_ref(&vad)).is_err());
    }

    #[test]
    fn missing_models_say_where_they_were_looked_for() {
        let empty = folder("empty", 0);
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
