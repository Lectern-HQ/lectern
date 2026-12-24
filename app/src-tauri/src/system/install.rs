//! Installing the speech models on first run: check the free space, download each missing
//! model into a `.part` file (`system::fetch`), and move it into place only once its size
//! and SHA-256 are right. Stopping halfway keeps what was downloaded; the next install
//! continues from there.

use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::system::fetch::{self, Expected, FetchError};
use crate::system::hashed;
use crate::system::http::Client;
use crate::system::models::Model;
use crate::system::own_dir::{Kind, OwnDir};
use crate::system::process::Cancel;
use crate::system::time_left::TimeLeft;

/// Space kept free on top of a download or a WAV, so the disk is never filled to the last
/// byte.
pub(crate) const SPACE_MARGIN: u64 = 256 * MEGABYTE;
/// Bytes in a megabyte, as the messages and the window count them.
pub(crate) const MEGABYTE: u64 = 1_000_000;
/// Progress is sent each time this share of the download is done (here 0.1%), so a
/// 1.6 GB download sends about a thousand updates, not one per chunk.
const STEPS: u64 = 1000;
/// The end of an unfinished download's file name.
const PART_SUFFIX: &str = ".part";

/// Whether the models are installed, for the first run screen.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    /// Whether every model is in place.
    pub installed: bool,
    /// Bytes still to download (an earlier, interrupted download counts as done).
    pub download_bytes: u64,
    /// Bytes an interrupted download left, which the next one goes on from.
    pub part_bytes: u64,
    /// Bytes of all the models, installed or not, for Settings.
    pub total_bytes: u64,
    /// Free space on the disk that holds the models, if the system says.
    pub free_bytes: Option<u64>,
}

/// How far the install is, sent to the window.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    /// Bytes of the missing models present so far.
    pub done: u64,
    /// Bytes of the missing models in all.
    pub total: u64,
    /// About how many minutes the download has left, once it can tell.
    pub minutes_left: Option<u32>,
}

/// Why the models could not be installed.
#[derive(Debug)]
pub enum InstallError {
    /// The disk does not have room for the download.
    NotEnoughSpace {
        /// Bytes needed, with a margin.
        needed: u64,
        /// Bytes free.
        free: u64,
    },
    /// A model could not be downloaded.
    Fetch(FetchError),
    /// The models folder could not be prepared or the model moved into it.
    Folder(std::io::Error),
}

impl std::fmt::Display for InstallError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            InstallError::NotEnoughSpace { needed, free } => write!(
                f,
                "the model needs {} MB of free space and the disk has {} MB",
                needed / MEGABYTE,
                free / MEGABYTE
            ),
            InstallError::Fetch(e) => write!(f, "{e}"),
            InstallError::Folder(e) => write!(f, "the models folder could not be written: {e}"),
        }
    }
}

impl std::error::Error for InstallError {}

impl From<std::io::Error> for InstallError {
    fn from(error: std::io::Error) -> Self {
        InstallError::Folder(error)
    }
}

/// Whether `models` are installed in one of `folders`, and if not, how much is left to
/// download into the first one (the app's own) and how much space its disk has. Reads no
/// model: a model of the right size counts until [`verify`] or a job finds its SHA-256
/// wrong (`Model::may_be_in`), so the window's first screen does not wait for 1.6 GB to
/// be hashed.
pub fn status(folders: &[PathBuf], models: &[Model]) -> Result<Status, InstallError> {
    let (dir, missing) = to_download(folders, models, Model::may_be_in)?;
    let part_bytes = missing.iter().map(|m| part_bytes(dir, m)).sum();
    Ok(Status {
        installed: missing.is_empty(),
        download_bytes: left_to_download(dir, &missing),
        part_bytes,
        total_bytes: models.iter().map(|m| m.bytes).sum(),
        free_bytes: free_space(dir),
    })
}

/// Downloads the models of `models` that none of `folders` has complete, into the first
/// folder. `on_progress` receives the progress over all of them.
pub fn install(
    client: &Client,
    folders: &[PathBuf],
    models: &[Model],
    cancel: &Cancel,
    on_progress: &mut dyn FnMut(Progress),
) -> Result<(), InstallError> {
    // The folder is tidied first, so what is missing is decided in the folder kept.
    let home = folders.first().ok_or_else(no_models_folder)?;
    remove_unknown_files(home, models)?;
    // A real folder of the user's own, never a link put in its place.
    crate::system::work::create_private_dir(home)?;
    let (dir, missing) = to_download(folders, models, Model::is_in)?;
    if missing.is_empty() {
        return Ok(());
    }
    let left = left_to_download(dir, &missing);
    if let Some(free) = free_space(dir) {
        check_space(left, free)?;
    }
    let mut reporter = Reporter::new(missing.iter().map(|m| m.bytes).sum(), on_progress);
    let mut before = 0;
    for model in missing {
        let part = part_path(dir, model);
        let expected = Expected {
            url: &model.url,
            bytes: model.bytes,
            sha256: &model.sha256,
        };
        // The install runs on the job's worker thread; the download itself is async.
        let checked = tauri::async_runtime::block_on(fetch::fetch(
            client,
            expected,
            &part,
            cancel,
            &mut |have| reporter.report(before + have),
        ))
        .map_err(InstallError::Fetch)?;
        let installed = dir.join(&model.file);
        std::fs::rename(&part, &installed)?;
        hashed::remember_checked(&installed, &checked, &model.sha256);
        before += model.bytes;
    }
    reporter.report(before);
    Ok(())
}

/// Checks the SHA-256 of the models [`status`] counted, in the folders it looks in and in
/// the same order as a job (`models::locate_in`), so a job that starts later finds them
/// checked, and a model found wrong shows as missing the next time the window asks. Run in
/// the background once the window has its answer.
pub fn verify(folders: &[PathBuf], models: &[Model]) {
    let _first_complete = folders
        .iter()
        .find(|dir| models.iter().all(|m| m.is_in(dir)));
}

/// Where models are downloaded (the first of `folders`, the app's own), and which of
/// `models` to download there: none when one of `folders` already has them all, as
/// `is_in` tells.
fn to_download<'a, 'm>(
    folders: &'a [PathBuf],
    models: &'m [Model],
    is_in: impl Fn(&Model, &Path) -> bool,
) -> Result<(&'a Path, Vec<&'m Model>), InstallError> {
    let home = folders.first().ok_or_else(no_models_folder)?;
    let complete = |dir: &PathBuf| models.iter().all(|m| is_in(m, dir));
    let missing = if folders.iter().any(complete) {
        Vec::new()
    } else {
        models.iter().filter(|m| !is_in(m, home)).collect()
    };
    Ok((home, missing))
}

/// The error for a list of folders without the app's own.
fn no_models_folder() -> InstallError {
    InstallError::Folder(std::io::Error::other("the app has no models folder"))
}

/// Bytes still to download for `missing`, counting what their `.part` files hold.
fn left_to_download(dir: &Path, missing: &[&Model]) -> u64 {
    missing.iter().map(|m| m.bytes - part_bytes(dir, m)).sum()
}

/// Bytes of `model` its `.part` file holds; none when it is longer than the model, as the next
/// download then starts over (`fetch::fetch`).
fn part_bytes(dir: &Path, model: &Model) -> u64 {
    std::fs::metadata(part_path(dir, model))
        .map(|meta| meta.len())
        .ok()
        .filter(|have| *have <= model.bytes)
        .unwrap_or(0)
}

/// Refuses to start when `left` bytes (plus the margin) do not fit in `free`.
fn check_space(left: u64, free: u64) -> Result<(), InstallError> {
    let needed = left + SPACE_MARGIN;
    if free < needed {
        return Err(InstallError::NotEnoughSpace { needed, free });
    }
    Ok(())
}

/// Free space on the disk that holds `dir` (or its nearest existing parent).
pub(crate) fn free_space(dir: &Path) -> Option<u64> {
    dir.ancestors()
        .find(|d| d.exists())
        .and_then(|d| fs4::available_space(d).ok())
}

/// The unfinished download of `model`. The name holds the start of its SHA-256, so a
/// download of an older version is never continued with bytes of a newer one.
fn part_path(dir: &Path, model: &Model) -> PathBuf {
    dir.join(format!(
        "{}.{}{PART_SUFFIX}",
        model.file,
        &model.sha256[..12]
    ))
}

/// Deletes the files in the app's models folder that belong to no model of `models`:
/// models replaced in a newer version of the app, and their unfinished downloads, so they
/// do not keep taking space. The folder is the app's own; nothing else is kept there. It is
/// opened through `own_dir`, so nothing outside it is deleted: a link in its place is
/// replaced by a new private folder, and another account's folder is refused.
fn remove_unknown_files(dir: &Path, models: &[Model]) -> std::io::Result<()> {
    let Some(folder) = OwnDir::open(dir)? else {
        return Ok(());
    };
    let keep: Vec<PathBuf> = models
        .iter()
        .flat_map(|m| [dir.join(&m.file), part_path(dir, m)])
        .collect();
    for (name, kind) in folder.entries()? {
        if kind == Kind::File && !keep.contains(&dir.join(&name)) {
            folder.remove(&name, kind)?;
        }
    }
    Ok(())
}

/// Sends a download's progress only when it moved by at least one step, and always at the
/// end. The one way a download (the models, an update) reports to the window.
pub struct Reporter<F: FnMut(Progress)> {
    /// Bytes in all.
    total: u64,
    /// The last step sent, if any.
    last: Option<u64>,
    /// The bytes present at the first report: an earlier download's, which took no time now.
    first: Option<u64>,
    /// Where this download was at its first report, for the time left.
    clock: TimeLeft,
    /// Where progress goes.
    send: F,
}

impl<F: FnMut(Progress)> Reporter<F> {
    /// A reporter for a download of `total` bytes.
    pub fn new(total: u64, send: F) -> Self {
        Self {
            total,
            last: None,
            first: None,
            clock: TimeLeft::default(),
            send,
        }
    }

    /// Reports `done` bytes, if that is a new step.
    pub fn report(&mut self, done: u64) {
        let step = done * STEPS / self.total.max(1);
        if self.last != Some(step) {
            self.last = Some(step);
            let first = *self.first.get_or_insert(done);
            let share = share_since(first, done, self.total);
            (self.send)(Progress {
                done,
                total: self.total,
                minutes_left: self.clock.minutes_at(share),
            });
        }
    }
}

/// The share of what was left at the start (`first` of `total` bytes) that is done now.
fn share_since(first: u64, done: u64, total: u64) -> f64 {
    let left = total.saturating_sub(first);
    if left == 0 {
        return 1.0;
    }
    done.saturating_sub(first) as f64 / left as f64
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::system::models::{Role, fakes};
    use crate::testing::TempFolder;
    use crate::testing::server::{Behaviour, Server};

    /// A model of `body` served by `server`, named `file`.
    fn model_on(server: &Server, file: &str, body: &[u8]) -> Model {
        fakes::model(Role::Speech, file, &server.url(), body)
    }

    /// Installs `models` into `dir`; returns the result and every progress sent.
    fn run(dir: &Path, models: &[Model]) -> (Result<(), InstallError>, Vec<Progress>) {
        let mut sent = Vec::new();
        let result = install(
            &Client::plain(),
            &[dir.to_path_buf()],
            models,
            &Cancel::default(),
            &mut |p| sent.push(p),
        );
        (result, sent)
    }

    #[test]
    fn missing_models_are_downloaded_and_moved_into_place() {
        let (small, large) = (vec![1; 1000], vec![2; 300_000]);
        let (a, b) = (
            Server::serving(small.clone()),
            Server::serving(large.clone()),
        );
        let models = [model_on(&a, "a.bin", &small), model_on(&b, "b.bin", &large)];
        let dir = TempFolder::new("install-both");
        let folder = dir.join("models");

        let before = status(std::slice::from_ref(&folder), &models).unwrap();
        assert!(!before.installed);
        assert_eq!(before.download_bytes, 301_000);
        assert!(before.free_bytes.is_some());

        let (result, sent) = run(&folder, &models);
        result.unwrap();
        assert_eq!(std::fs::read(folder.join("b.bin")).unwrap(), large);
        assert!(models.iter().all(|m| m.is_in(&folder)));
        assert_eq!(
            std::fs::read_dir(&folder).unwrap().count(),
            2,
            "no .part left"
        );
        let last = sent.last().unwrap();
        assert_eq!((last.done, last.total), (301_000, 301_000));
        assert!(sent.len() <= STEPS as usize + 1);
        assert!(sent.windows(2).all(|w| w[0].done < w[1].done));

        let after = status(std::slice::from_ref(&folder), &models).unwrap();
        assert!(after.installed);
        assert_eq!(after.download_bytes, 0);
        assert_eq!((before.total_bytes, after.total_bytes), (301_000, 301_000));
    }

    #[cfg(unix)]
    #[test]
    fn the_models_folder_is_made_private() {
        use std::os::unix::fs::PermissionsExt;
        let dir = TempFolder::new("install-folder");
        let folder = dir.join("models");
        run(&folder, &[]).0.unwrap();
        let mode = std::fs::symlink_metadata(&folder)
            .unwrap()
            .permissions()
            .mode();
        assert_eq!(mode & 0o777, 0o700);
    }

    #[test]
    fn installed_models_are_not_downloaded_again() {
        let server = Server::new(Vec::new(), Behaviour::Status(500));
        let model = model_on(&server, "a.bin", &[7; 10]);
        let dir = TempFolder::new("install-present");
        fakes::place(&dir, &model, &[7; 10]);
        let (result, sent) = run(&dir, std::slice::from_ref(&model));
        result.unwrap();
        assert!(server.ranges().is_empty());
        assert!(sent.is_empty());
    }

    #[test]
    fn a_model_of_the_right_size_but_another_hash_is_downloaded_again() {
        let body = vec![7; 10];
        let server = Server::serving(body.clone());
        let model = model_on(&server, "a.bin", &body);
        let dir = TempFolder::new("install-other-hash");
        fakes::place(&dir, &model, &[8; 10]);
        run(&dir, std::slice::from_ref(&model)).0.unwrap();
        assert_eq!(server.ranges().len(), 1, "downloaded");
        assert_eq!(std::fs::read(dir.join("a.bin")).unwrap(), body);
    }

    #[test]
    fn the_status_counts_a_model_of_the_right_size_without_reading_it() {
        let model = fakes::model(Role::Speech, "a.bin", "", &[7; 10]);
        let dir = TempFolder::new("status-unread");
        fakes::place(&dir, &model, &[8; 10]);
        let folders = [dir.to_path_buf()];
        assert!(
            status(&folders, std::slice::from_ref(&model))
                .unwrap()
                .installed
        );
        assert!(!model.is_in(&dir), "the full check still reads it");
    }

    #[test]
    fn a_model_the_check_found_wrong_shows_as_missing() {
        let model = fakes::model(Role::Speech, "a.bin", "", &[7; 10]);
        let dir = TempFolder::new("status-after-check");
        fakes::place(&dir, &model, &[8; 10]);
        let folders = [dir.to_path_buf()];
        verify(&folders, std::slice::from_ref(&model));
        let after = status(&folders, std::slice::from_ref(&model)).unwrap();
        assert!(!after.installed);
        assert_eq!(after.download_bytes, 10);
    }

    #[test]
    fn the_check_leaves_right_models_installed() {
        let model = fakes::model(Role::Speech, "a.bin", "", &[7; 10]);
        let dir = TempFolder::new("status-checked-right");
        fakes::place(&dir, &model, &[7; 10]);
        let folders = [dir.to_path_buf()];
        verify(&folders, std::slice::from_ref(&model));
        assert!(
            status(&folders, std::slice::from_ref(&model))
                .unwrap()
                .installed
        );
    }

    #[test]
    fn models_in_a_later_folder_count_as_installed() {
        let server = Server::new(Vec::new(), Behaviour::Status(500));
        let model = model_on(&server, "a.bin", &[7; 10]);
        let (home, other) = (
            TempFolder::new("install-home"),
            TempFolder::new("install-dev"),
        );
        fakes::place(&other, &model, &[7; 10]);
        let folders = [home.to_path_buf(), other.to_path_buf()];
        assert!(
            status(&folders, std::slice::from_ref(&model))
                .unwrap()
                .installed
        );
        install(
            &Client::plain(),
            &folders,
            std::slice::from_ref(&model),
            &Cancel::default(),
            &mut |_| {},
        )
        .unwrap();
        assert!(server.ranges().is_empty());
        assert!(!model.is_in(&home));
    }

    #[test]
    fn an_interrupted_install_continues_from_its_part_file() {
        let body = vec![3; 50_000];
        let server = Server::serving(body.clone());
        let model = model_on(&server, "a.bin", &body);
        let dir = TempFolder::new("install-resume");
        std::fs::write(part_path(&dir, &model), &body[..20_000]).unwrap();
        let before = status(&[dir.to_path_buf()], std::slice::from_ref(&model)).unwrap();
        assert_eq!((before.part_bytes, before.download_bytes), (20_000, 30_000));
        run(&dir, std::slice::from_ref(&model)).0.unwrap();
        assert_eq!(server.ranges(), [Some("bytes=20000-".into())]);
    }

    #[test]
    fn only_an_interrupted_download_counts_as_begun() {
        let models = [
            fakes::model(Role::VoiceDetection, "small.bin", "", &[1; 10]),
            fakes::model(Role::Speech, "large.bin", "", &[2; 100]),
        ];
        let dir = TempFolder::new("status-begun");
        let begun = || {
            let status = status(&[dir.to_path_buf()], &models).unwrap();
            (status.part_bytes, status.download_bytes)
        };
        assert_eq!(begun(), (0, 110));
        fakes::place(&dir, &models[0], &[1; 10]);
        assert_eq!(begun(), (0, 100), "the other model's file is no download");
        std::fs::write(part_path(&dir, &models[1]), [2; 40]).unwrap();
        assert_eq!(begun(), (40, 60));
        std::fs::write(part_path(&dir, &models[1]), [2; 101]).unwrap();
        assert_eq!(begun(), (0, 100), "too long, so it starts over");
    }

    #[test]
    fn replaced_models_and_their_parts_are_deleted() {
        let body = vec![4; 100];
        let server = Server::serving(body.clone());
        let model = model_on(&server, "a.bin", &body);
        let dir = TempFolder::new("install-old-files");
        std::fs::write(dir.join("a.bin.0123456789ab.part"), "old").unwrap();
        std::fs::write(dir.join("old-model.bin"), "old").unwrap();
        std::fs::create_dir(dir.join("sub")).unwrap();
        run(&dir, std::slice::from_ref(&model)).0.unwrap();
        let left: Vec<String> = std::fs::read_dir(&*dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        assert_eq!(left.len(), 2, "{left:?}");
        assert!(model.is_in(&dir) && dir.join("sub").is_dir());
    }

    #[cfg(unix)]
    #[test]
    fn a_linked_models_folder_is_replaced_and_its_target_left_untouched() {
        let body = vec![4; 100];
        let server = Server::serving(body.clone());
        let model = model_on(&server, "a.bin", &body);
        let dir = TempFolder::new("install-linked");
        std::fs::create_dir(dir.join("target")).unwrap();
        std::fs::write(dir.join("target/old-model.bin"), "kept").unwrap();
        let folder = dir.join("models");
        std::os::unix::fs::symlink(dir.join("target"), &folder).unwrap();
        run(&folder, std::slice::from_ref(&model)).0.unwrap();
        assert!(dir.join("target/old-model.bin").is_file());
        assert!(!dir.join("target/a.bin").exists());
        assert!(std::fs::symlink_metadata(&folder).unwrap().is_dir());
        assert!(model.is_in(&folder));
    }

    #[cfg(unix)]
    #[test]
    fn every_model_is_in_place_after_a_linked_folder_that_held_some_is_replaced() {
        let (small, large) = (vec![1; 10], vec![2; 20]);
        let (a, b) = (
            Server::serving(small.clone()),
            Server::serving(large.clone()),
        );
        let models = [model_on(&a, "a.bin", &small), model_on(&b, "b.bin", &large)];
        let dir = TempFolder::new("install-linked-half");
        std::fs::create_dir(dir.join("target")).unwrap();
        std::fs::write(dir.join("target/a.bin"), &small).unwrap();
        let folder = dir.join("models");
        std::os::unix::fs::symlink(dir.join("target"), &folder).unwrap();
        run(&folder, &models).0.unwrap();
        assert!(models.iter().all(|m| m.is_in(&folder)));
        assert_eq!(std::fs::read(dir.join("target/a.bin")).unwrap(), small);
    }

    #[test]
    fn a_failed_download_keeps_the_model_out_of_place() {
        let body = vec![5; 100];
        let server = Server::serving(vec![6; 100]);
        let model = model_on(&server, "a.bin", &body);
        let dir = TempFolder::new("install-corrupt");
        let (result, _) = run(&dir, std::slice::from_ref(&model));
        assert!(matches!(
            result,
            Err(InstallError::Fetch(FetchError::Corrupt))
        ));
        assert!(!model.is_in(&dir));
    }

    #[test]
    fn the_space_check_keeps_a_margin() {
        assert!(check_space(100, 100 + SPACE_MARGIN).is_ok());
        let error = check_space(2_000_000_000, 1_000_000_000).unwrap_err();
        assert!(matches!(
            error,
            InstallError::NotEnoughSpace {
                free: 1_000_000_000,
                ..
            }
        ));
        assert_eq!(
            error.to_string(),
            "the model needs 2256 MB of free space and the disk has 1000 MB"
        );
    }

    #[test]
    fn a_folder_that_cannot_be_made_is_reported() {
        let dir = TempFolder::new("install-blocked");
        std::fs::write(dir.join("file"), "x").unwrap();
        let model = Model {
            role: Role::Speech,
            file: "a.bin".into(),
            url: "http://127.0.0.1:1/a.bin".into(),
            bytes: 1,
            sha256: "00".into(),
        };
        let (result, _) = run(
            &dir.join("file").join("models"),
            std::slice::from_ref(&model),
        );
        let error = result.unwrap_err();
        assert!(matches!(error, InstallError::Folder(_)));
        assert!(
            error
                .to_string()
                .starts_with("the models folder could not be written")
        );
    }

    #[test]
    fn without_a_models_folder_nothing_is_touched() {
        let error = status(&[], &[]).unwrap_err();
        assert_eq!(
            error.to_string(),
            "the models folder could not be written: the app has no models folder"
        );
        let installed = install(&Client::plain(), &[], &[], &Cancel::default(), &mut |_| {});
        assert!(matches!(installed, Err(InstallError::Folder(_))));
    }

    #[test]
    fn progress_says_the_minutes_left_once_it_can_tell() {
        let mut sent = Vec::new();
        let mut reporter = Reporter::new(10, |p: Progress| sent.push(p));
        reporter.report(4);
        assert_eq!(
            serde_json::to_value(sent[0]).unwrap(),
            serde_json::json!({"done": 4, "total": 10, "minutesLeft": null})
        );
    }

    #[test]
    fn the_time_left_counts_only_what_this_download_fetched() {
        assert_eq!(share_since(400, 700, 1_000), 0.5);
        assert_eq!(share_since(0, 250, 1_000), 0.25);
        assert_eq!(share_since(1_000, 1_000, 1_000), 1.0);
    }

    #[test]
    fn progress_is_sent_once_per_step() {
        let mut sent = Vec::new();
        let mut send = |p: Progress| sent.push(p.done);
        let mut reporter = Reporter::new(10_000, &mut send);
        for done in [0, 5, 9, 10, 15, 20, 10_000] {
            reporter.report(done);
        }
        assert_eq!(sent, [0, 10, 20, 10_000]);
    }
}
