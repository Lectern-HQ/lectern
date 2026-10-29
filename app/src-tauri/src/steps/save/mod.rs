//! The save step: writes the transcript as `.txt` (with timestamps), `.srt`, `.vtt` and
//! `.json` into the output folder, and moves the recording there if the user keeps it. The
//! text formats are in `formats`, the file names in `naming`, the `.json` in `stored`; only
//! this module and `stored` touch the disk.

mod formats;
mod naming;
mod reading;
mod stored;

use std::path::{Path, PathBuf};

use crate::shared::is_export_format;
use crate::steps::audio::Silence;
use crate::steps::transcribe::Segment;

pub use formats::to_txt;
use formats::{to_srt, to_vtt};
pub use naming::{FALLBACK_TITLE, file_stem};
pub use reading::{Passage, passages};
#[cfg(test)]
pub(crate) use stored::tests::{about_of, write_old_json};
pub use stored::{ABOUT_VERSION, About, about, add_about, read};

/// The files written for one transcript. Kept by Rust; the window gets only their names.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SavedFiles {
    /// The text with a timestamp on each line.
    pub txt: PathBuf,
    /// Subtitles in SubRip format.
    pub srt: PathBuf,
    /// Subtitles in WebVTT format.
    pub vtt: PathBuf,
    /// The segments and silences as JSON, for the transcript view and other tools, with what
    /// Lectern knows about the transcript.
    pub json: PathBuf,
}

impl SavedFiles {
    /// The four files named `stem` in `dir`. The one place that lists the formats' extensions.
    pub fn at(dir: &Path, stem: &str) -> Self {
        let path = |ext: &str| dir.join(format!("{stem}.{ext}"));
        Self {
            txt: path("txt"),
            srt: path("srt"),
            vtt: path("vtt"),
            json: path("json"),
        }
    }

    /// The four files of the transcript whose `.json` is `json`; `None` if `json` is not a
    /// transcript's `.json` by its name.
    pub fn of_json(json: &Path) -> Option<Self> {
        let stem = json.file_stem()?.to_str()?;
        let files = Self::at(json.parent()?, stem);
        (files.json == json).then_some(files)
    }

    /// Every file, for checks that apply to all of them.
    pub fn all(&self) -> [&Path; 4] {
        [&self.txt, &self.srt, &self.vtt, &self.json]
    }

    /// The file of `format`, if it is one of `app/shared/exports.json`.
    pub fn exported(&self, format: &str) -> Option<&Path> {
        if !is_export_format(format) {
            return None;
        }
        self.all()
            .into_iter()
            .find(|path| path.extension().is_some_and(|ext| ext == format))
    }
}

/// Writes the four files into `out_dir` (created if needed), the `.json` with `about`. If
/// one cannot be written, the ones this call already wrote are removed, so a transcript is
/// saved whole or not at all; the file that could not be written, and any other, is left.
pub fn write(
    out_dir: &Path,
    stem: &str,
    about: &About,
    segments: &[Segment],
    silences: &[Silence],
) -> std::io::Result<SavedFiles> {
    std::fs::create_dir_all(out_dir)?;
    let files = SavedFiles::at(out_dir, stem);
    if let Err((error, written)) = write_each(&files, about, segments, silences) {
        for path in written {
            // The write's own error is the one to report.
            drop(std::fs::remove_file(path));
        }
        return Err(error);
    }
    Ok(files)
}

/// Writes each of `files` in turn, stopping at the first that cannot be written. Then
/// returns its error with the files written before it, the only ones this call made.
fn write_each<'f>(
    files: &'f SavedFiles,
    about: &About,
    segments: &[Segment],
    silences: &[Silence],
) -> Result<(), (std::io::Error, Vec<&'f Path>)> {
    let each: [(&Path, &dyn Fn() -> std::io::Result<()>); 4] = [
        (&files.txt, &|| {
            std::fs::write(&files.txt, to_txt(segments, silences))
        }),
        (&files.srt, &|| std::fs::write(&files.srt, to_srt(segments))),
        (&files.vtt, &|| std::fs::write(&files.vtt, to_vtt(segments))),
        (&files.json, &|| {
            stored::write_json(files, about, segments, silences)
        }),
    ];
    let mut written = Vec::new();
    for (path, write) in each {
        write().map_err(|error| (error, written.clone()))?;
        written.push(path);
    }
    Ok(())
}

/// The name to suggest for exporting `source` into `dir`: its own, or with ` (2)`, ` (3)`...
/// when a file in `dir` has that name.
pub fn export_name(source: &Path, dir: &Path) -> String {
    let stem = source.file_stem().unwrap_or_default().to_string_lossy();
    let extension = source.extension().unwrap_or_default().to_string_lossy();
    let named = |stem: &str| format!("{stem}.{extension}");
    named(&naming::free_stem(&stem, |s| dir.join(named(s)).exists()))
}

/// Copies the transcript file `source` to `target` (see [`replace`]): choosing the
/// transcript itself leaves it as it was instead of emptying it.
pub fn export(source: &Path, target: &Path) -> std::io::Result<()> {
    replace(target, |fresh| std::fs::copy(source, fresh).map(|_| ()))
}

/// Puts a new `target` in place: `write` fills a new file beside it, which is then renamed
/// over `target`, so a crash or a failed write never leaves it half written. The new file is
/// removed if anything fails.
fn replace(target: &Path, write: impl FnOnce(&Path) -> std::io::Result<()>) -> std::io::Result<()> {
    let mut fresh = target.as_os_str().to_owned();
    fresh.push(".new");
    let fresh = PathBuf::from(fresh);
    let done = write(&fresh).and_then(|()| std::fs::rename(&fresh, target));
    if done.is_err() {
        let _ = std::fs::remove_file(&fresh);
    }
    done
}

/// Deletes the four files of a transcript. A file already gone is not an error; a kept
/// recording is left alone.
pub fn remove(files: &SavedFiles) -> std::io::Result<()> {
    for path in files.all() {
        match std::fs::remove_file(path) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e),
            _ => {}
        }
    }
    Ok(())
}

/// The name the recording `media` is kept under: `stem` with the recording's own extension.
pub fn kept_name(media: &Path, stem: &str) -> String {
    match media.extension() {
        Some(ext) => format!("{stem}.{}", ext.to_string_lossy()),
        None => stem.to_owned(),
    }
}

/// Moves the downloaded recording `media` into `out_dir` as `stem` with its own extension,
/// next to the transcript. Never replaces a file: an existing one is an error. Across disks,
/// it is copied, then removed.
pub fn keep_media(media: &Path, out_dir: &Path, stem: &str) -> std::io::Result<PathBuf> {
    let kept = out_dir.join(kept_name(media, stem));
    if kept.exists() {
        return Err(std::io::Error::new(
            std::io::ErrorKind::AlreadyExists,
            format!("{} already exists", kept.display()),
        ));
    }
    if std::fs::rename(media, &kept).is_err() {
        std::fs::copy(media, &kept)?;
        std::fs::remove_file(media)?;
    }
    Ok(kept)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_transcripts_files_are_found_from_its_json_only() {
        let json = Path::new("/out/2026-10-14 Macro.json");
        assert_eq!(
            SavedFiles::of_json(json),
            Some(SavedFiles::at(Path::new("/out"), "2026-10-14 Macro"))
        );
        assert_eq!(SavedFiles::of_json(Path::new("/out/notes.txt")), None);
        assert_eq!(SavedFiles::of_json(Path::new("/out/x.json.new")), None);
        assert_eq!(SavedFiles::of_json(Path::new("/")), None);
    }

    #[test]
    fn every_shared_export_format_has_its_file_and_nothing_else_is_exported() {
        let files = SavedFiles::at(Path::new("/out"), "s");
        for format in crate::shared::export_formats() {
            let path = files.exported(format).unwrap();
            assert_eq!(path, Path::new("/out").join(format!("s.{format}")));
        }
        assert_eq!(files.exported("json"), None);
        assert_eq!(files.exported("../x"), None);
    }

    #[test]
    fn the_kept_recording_takes_the_transcripts_name_and_never_replaces_a_file() {
        let dir = crate::testing::TempFolder::new("keep-media");
        let media = dir.join("media.mp4");
        std::fs::write(&media, b"video").unwrap();
        let kept = keep_media(&media, &dir, "2026-10-14 Macro").unwrap();
        assert_eq!(kept, dir.join("2026-10-14 Macro.mp4"));
        assert_eq!(std::fs::read(&kept).unwrap(), b"video");
        assert!(!media.exists());
        std::fs::write(&media, b"other").unwrap();
        let err = keep_media(&media, &dir, "2026-10-14 Macro").unwrap_err();
        assert_eq!(err.kind(), std::io::ErrorKind::AlreadyExists);
        assert_eq!(std::fs::read(&kept).unwrap(), b"video", "not replaced");
        let bare = dir.join("media");
        std::fs::write(&bare, b"x").unwrap();
        assert_eq!(keep_media(&bare, &dir, "s").unwrap(), dir.join("s"));
        assert!(keep_media(&dir.join("gone.mp4"), &dir, "t").is_err());
    }
    use crate::testing::TempFolder;
    use formats::tests::seg;

    #[test]
    fn writing_creates_four_files_and_never_overwrites() {
        let dir = TempFolder::new("save");
        let segments = [seg(1.0, 2.0, "Hello.")];
        let stem = file_stem(&dir, "2026-10-14", "Macro (1)", None);
        assert_eq!(stem, "2026-10-14 Macro (1)");
        let files = write(&dir, &stem, &about_of(1, "Macro"), &segments, &[]).unwrap();
        assert_eq!(
            std::fs::read_to_string(&files.txt).unwrap(),
            "[0:00:01] Hello.\n"
        );
        assert!(files.srt.is_file() && files.vtt.is_file());
        let json: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&files.json).unwrap()).unwrap();
        assert_eq!(json["segments"][0]["text"], "Hello.");
        assert_eq!(
            file_stem(&dir, "2026-10-14", "Macro (1)", None),
            "2026-10-14 Macro (1) (2)"
        );
    }

    #[test]
    fn a_transcript_that_cannot_be_written_whole_leaves_none_of_its_files() {
        let dir = TempFolder::new("save-partial");
        std::fs::create_dir(dir.join("s.vtt")).unwrap();
        let written = write(&dir, "s", &about_of(1, "Hi"), &[seg(1.0, 2.0, "Hi.")], &[]);
        assert!(written.is_err());
        let files = SavedFiles::at(&dir, "s");
        assert!(!files.txt.exists() && !files.srt.exists() && !files.json.exists());
        assert!(files.vtt.is_dir(), "what was there before is left");
    }

    /// Makes `path` a file with `text` that cannot be written to.
    #[cfg(unix)]
    fn read_only(path: &Path, text: &str) {
        use std::os::unix::fs::PermissionsExt;
        std::fs::write(path, text).unwrap();
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o444)).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_failed_write_removes_only_the_files_it_wrote() {
        let dir = TempFolder::new("save-partial-own");
        let files = SavedFiles::at(&dir, "s");
        std::fs::write(&files.json, "the user's").unwrap();
        read_only(&files.vtt, "the user's too");
        assert!(write(&dir, "s", &about_of(1, "Hi"), &[], &[]).is_err());
        assert!(!files.txt.exists() && !files.srt.exists());
        assert_eq!(
            std::fs::read_to_string(&files.vtt).unwrap(),
            "the user's too"
        );
        assert_eq!(std::fs::read_to_string(&files.json).unwrap(), "the user's");
    }

    #[cfg(unix)]
    #[test]
    fn a_file_that_cannot_be_written_is_never_removed() {
        let dir = TempFolder::new("save-partial-first");
        let files = SavedFiles::at(&dir, "s");
        read_only(&files.txt, "the user's");
        assert!(write(&dir, "s", &about_of(1, "Hi"), &[], &[]).is_err());
        assert_eq!(std::fs::read_to_string(&files.txt).unwrap(), "the user's");
    }

    #[test]
    fn a_name_a_kept_recording_would_take_is_not_chosen() {
        let dir = TempFolder::new("save-kept-name");
        let media = Path::new("/work/media.mp4");
        std::fs::write(dir.join("2026-10-14 Macro.mp4"), b"earlier").unwrap();
        assert_eq!(
            file_stem(&dir, "2026-10-14", "Macro", Some(media)),
            "2026-10-14 Macro (2)"
        );
        assert_eq!(
            file_stem(&dir, "2026-10-14", "Macro", None),
            "2026-10-14 Macro",
            "a recording that is not kept takes no name"
        );
    }

    #[test]
    fn a_saved_transcript_reads_back_and_is_removed_without_its_recording() {
        let dir = TempFolder::new("save-read");
        let silences = [Silence {
            start: 3.0,
            end: None,
        }];
        let files = write(
            &dir,
            "s",
            &about_of(1, "Hi"),
            &[seg(1.0, 2.0, "Hi.")],
            &silences,
        )
        .unwrap();
        let recording = dir.join("s.mp4");
        std::fs::write(&recording, b"video").unwrap();
        let (segments, read_silences) = read(&files).unwrap();
        assert_eq!(segments, [seg(1.0, 2.0, "Hi.")]);
        assert_eq!(read_silences, silences);
        std::fs::remove_file(&files.srt).unwrap();
        remove(&files).unwrap();
        assert!(files.all().iter().all(|p| !p.exists()));
        assert!(recording.exists());
        assert!(read(&files).is_err());
        std::fs::write(&files.json, "not json").unwrap();
        assert!(read(&files).is_err());
    }

    #[test]
    fn a_file_that_cannot_be_deleted_is_an_error() {
        let dir = TempFolder::new("save-remove");
        let files = SavedFiles::at(&dir, "s");
        std::fs::create_dir(&files.txt).unwrap();
        assert!(remove(&files).is_err());
    }

    #[test]
    fn the_suggested_export_name_is_free_in_that_folder() {
        let dir = TempFolder::new("export-name");
        let source = dir.join("2026-10-14 Algebra.txt");
        let elsewhere = TempFolder::new("export-name-elsewhere");
        assert_eq!(export_name(&source, &elsewhere), "2026-10-14 Algebra.txt");
        std::fs::write(&source, "x").unwrap();
        assert_eq!(export_name(&source, &dir), "2026-10-14 Algebra (2).txt");
    }

    #[test]
    fn exporting_over_the_transcript_itself_keeps_it() {
        let dir = TempFolder::new("export");
        let source = dir.join("2026-10-14 Algebra.txt");
        std::fs::write(&source, "the transcript").unwrap();
        export(&source, &source).unwrap();
        assert_eq!(std::fs::read_to_string(&source).unwrap(), "the transcript");
        let other = dir.join("old.txt");
        std::fs::write(&other, "old").unwrap();
        export(&source, &other).unwrap();
        assert_eq!(std::fs::read_to_string(&other).unwrap(), "the transcript");
        assert!(export(&dir.join("gone.txt"), &other).is_err());
        assert_eq!(std::fs::read_to_string(&other).unwrap(), "the transcript");
        assert!(!dir.join("old.txt.new").exists());
    }
}
