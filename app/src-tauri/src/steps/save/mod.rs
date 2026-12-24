//! The save step: writes the transcript as `.txt` (with timestamps), `.srt`, `.vtt` and
//! `.json` into the output folder, and moves the recording there if the user keeps it. The
//! text formats are in `formats`, the file names in `naming`, the `.json` in `stored`; only
//! this module and `stored` touch the disk.

mod formats;
mod naming;
mod reading;
mod stored;

use std::fs::File;
use std::path::{Path, PathBuf};

use crate::shared::is_export_format;
use crate::steps::audio::Silence;
use crate::steps::transcribe::Segment;
use crate::system::new_file;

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

    /// The folder they are in.
    pub fn folder(&self) -> &Path {
        self.json.parent().unwrap_or(Path::new(""))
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

/// Checks that [`write`] can write in `out_dir`, before a job that takes hours. A folder made for
/// the check is removed again: while the user's folder is gone, an empty one in its place would
/// look as if every transcript were lost.
pub fn check_folder(out_dir: &Path) -> std::io::Result<()> {
    let made = !out_dir.exists();
    std::fs::create_dir_all(out_dir)?;
    let tried = new_file::try_in(out_dir);
    if made {
        // Only an empty folder goes; one that stays does no harm.
        drop(std::fs::remove_dir(out_dir));
    }
    tried
}

/// Writes the four files into `out_dir` (created if needed), the `.json` with `about`. Each
/// is a new file: a name already taken, by a link too, is an error, never written through.
/// If one cannot be written, the ones this call already wrote are removed, so a transcript
/// is saved whole or not at all; the file that could not be written, and any other, is left.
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
            new_file::write(&files.txt, to_txt(segments, silences))
        }),
        (&files.srt, &|| {
            new_file::write(&files.srt, to_srt(segments))
        }),
        (&files.vtt, &|| {
            new_file::write(&files.vtt, to_vtt(segments))
        }),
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
/// when something in `dir` has that name.
pub fn export_name(source: &Path, dir: &Path) -> String {
    let stem = source.file_stem().unwrap_or_default().to_string_lossy();
    let extension = source.extension().unwrap_or_default().to_string_lossy();
    let named = |stem: &str| format!("{stem}.{extension}");
    named(&naming::free_stem(&stem, |s| {
        new_file::is_taken(&dir.join(named(s)))
    }))
}

/// Copies the transcript file `source` to `target` (see [`new_file::replace`]): choosing the
/// transcript itself leaves it as it was instead of emptying it.
pub fn export(source: &Path, target: &Path) -> std::io::Result<()> {
    new_file::replace(target, |mut fresh| {
        std::io::copy(&mut File::open(source)?, &mut fresh).map(drop)
    })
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
/// next to the transcript. Never replaces anything there, a link too: a taken name is an
/// error. Across disks, or where a file cannot have two names, it is copied. The original is
/// then removed if it can be; if not, it is only reported, as the recording is kept and the
/// work folder is emptied anyway.
pub fn keep_media(media: &Path, out_dir: &Path, stem: &str) -> std::io::Result<PathBuf> {
    keep_media_with(media, out_dir, stem, |from, to| {
        std::fs::hard_link(from, to)
    })
}

/// [`keep_media`], giving the recording its second name with `link`; tests pass one that
/// fails, as across disks.
fn keep_media_with(
    media: &Path,
    out_dir: &Path,
    stem: &str,
    link: impl FnOnce(&Path, &Path) -> std::io::Result<()>,
) -> std::io::Result<PathBuf> {
    let kept = out_dir.join(kept_name(media, stem));
    if new_file::is_taken(&kept) {
        return Err(std::io::Error::new(
            std::io::ErrorKind::AlreadyExists,
            format!("{} already exists", kept.display()),
        ));
    }
    // A second name, unlike a rename, fails if something took `kept` since the check.
    if link(media, &kept).is_err() {
        new_file::copy(media, &kept)?;
    }
    if let Err(e) = std::fs::remove_file(media) {
        eprintln!("the downloaded recording is kept but could not be removed: {e}");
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
    fn checking_a_folder_leaves_nothing_there_and_refuses_one_that_cannot_be_written_in() {
        let dir = TempFolder::new("save-check");
        let gone = dir.join("gone");
        check_folder(&gone).unwrap();
        assert!(!gone.exists(), "a folder made for the check is removed");
        std::fs::create_dir(&gone).unwrap();
        check_folder(&gone).unwrap();
        assert!(gone.is_dir(), "the user's own empty folder stays");
        assert_eq!(std::fs::read_dir(&gone).unwrap().count(), 0);
        let refused = crate::testing::Refused::new(&gone);
        let error = check_folder(&gone).unwrap_err();
        assert_eq!(error.kind(), std::io::ErrorKind::PermissionDenied);
        drop(refused);
        let file = dir.join("a file");
        std::fs::write(&file, "not a folder").unwrap();
        assert!(check_folder(&file).is_err());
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

    /// A file name's stem this long, with `.txt`, is just under the 255 bytes a name may have.
    const LONG_STEM_BYTES: usize = 246;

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

    #[test]
    fn a_failed_write_removes_only_the_files_it_wrote() {
        let dir = TempFolder::new("save-partial-own");
        let files = SavedFiles::at(&dir, "s");
        std::fs::write(&files.vtt, "the user's").unwrap();
        std::fs::write(&files.json, "the user's too").unwrap();
        let err = write(&dir, "s", &about_of(1, "Hi"), &[], &[]).unwrap_err();
        assert_eq!(err.kind(), std::io::ErrorKind::AlreadyExists);
        assert!(!files.txt.exists() && !files.srt.exists());
        assert_eq!(std::fs::read_to_string(&files.vtt).unwrap(), "the user's");
        assert_eq!(
            std::fs::read_to_string(&files.json).unwrap(),
            "the user's too"
        );
    }

    #[test]
    fn a_file_that_cannot_be_written_is_never_removed() {
        let dir = TempFolder::new("save-partial-first");
        let files = SavedFiles::at(&dir, "s");
        std::fs::write(&files.txt, "the user's").unwrap();
        let err = write(&dir, "s", &about_of(1, "Hi"), &[], &[]).unwrap_err();
        assert_eq!(err.kind(), std::io::ErrorKind::AlreadyExists);
        assert_eq!(std::fs::read_to_string(&files.txt).unwrap(), "the user's");
        assert!(!files.srt.exists() && !files.vtt.exists() && !files.json.exists());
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
        assert_eq!(
            std::fs::read_dir(&*dir).unwrap().count(),
            2,
            "no new file left"
        );
    }

    /// A link planted at `at`, to `victim` in a folder of its own that is not there yet.
    #[cfg(unix)]
    fn plant_link(at: &Path, victim: &Path) {
        std::os::unix::fs::symlink(victim, at).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_dangling_link_takes_its_name_and_is_never_written_through() {
        let dir = TempFolder::new("save-link");
        let outside = TempFolder::new("save-link-outside");
        let victim = outside.join("victim");
        plant_link(&dir.join("2026-10-14 Macro.srt"), &victim);
        assert_eq!(
            file_stem(&dir, "2026-10-14", "Macro", None),
            "2026-10-14 Macro (2)"
        );
        let source = dir.join("2026-10-14 Macro.srt");
        assert_eq!(export_name(&source, &dir), "2026-10-14 Macro (2).srt");
        let err = write(&dir, "2026-10-14 Macro", &about_of(1, "Macro"), &[], &[]).unwrap_err();
        assert_eq!(err.kind(), std::io::ErrorKind::AlreadyExists);
        let files = SavedFiles::at(&dir, "2026-10-14 Macro");
        assert!(
            !files.txt.exists(),
            "the file written before the link is removed"
        );
        assert!(files.srt.is_symlink(), "the planted link is left alone");
        assert!(
            std::fs::symlink_metadata(&victim).is_err(),
            "nothing made through the link"
        );
        plant_link(&dir.join("s.mp4"), &victim);
        let media = dir.join("media.mp4");
        std::fs::write(&media, b"video").unwrap();
        let err = keep_media(&media, &dir, "s").unwrap_err();
        assert_eq!(err.kind(), std::io::ErrorKind::AlreadyExists);
        assert!(std::fs::symlink_metadata(&victim).is_err());
        assert_eq!(
            std::fs::read(&media).unwrap(),
            b"video",
            "the recording stays"
        );
    }

    #[test]
    fn exporting_to_a_name_near_the_length_limit_works() {
        let dir = TempFolder::new("export-long");
        let source = dir.join("s.txt");
        std::fs::write(&source, "the transcript").unwrap();
        let target = dir.join(format!("{}.txt", "a".repeat(LONG_STEM_BYTES)));
        export(&source, &target).unwrap();
        assert_eq!(std::fs::read_to_string(&target).unwrap(), "the transcript");
        assert_eq!(
            std::fs::read_dir(&*dir).unwrap().count(),
            2,
            "no new file left"
        );
    }

    #[test]
    fn a_recording_that_cannot_get_a_second_name_is_copied() {
        let dir = TempFolder::new("keep-copy");
        let media = dir.join("media.mp4");
        std::fs::write(&media, b"video").unwrap();
        let no_link = |_: &Path, _: &Path| Err(std::io::ErrorKind::CrossesDevices.into());
        let kept = keep_media_with(&media, &dir, "s", no_link).unwrap();
        assert_eq!(std::fs::read(&kept).unwrap(), b"video");
        assert!(!media.exists());
    }

    #[cfg(unix)]
    #[test]
    fn a_kept_recording_is_kept_even_if_the_original_cannot_be_removed() {
        use std::os::unix::fs::PermissionsExt;
        let [work, out] = [TempFolder::new("keep-work"), TempFolder::new("keep-out")];
        let media = work.join("media.mp4");
        std::fs::write(&media, b"video").unwrap();
        std::fs::set_permissions(&*work, std::fs::Permissions::from_mode(0o500)).unwrap();
        let kept = keep_media(&media, &out, "s");
        std::fs::set_permissions(&*work, std::fs::Permissions::from_mode(0o700)).unwrap();
        assert_eq!(std::fs::read(kept.unwrap()).unwrap(), b"video");
    }

    #[cfg(unix)]
    #[test]
    fn exporting_never_writes_through_a_planted_new_file() {
        let dir = TempFolder::new("export-link");
        let outside = TempFolder::new("export-link-outside");
        let victim = outside.join("victim");
        std::fs::write(&victim, "keep me").unwrap();
        let source = dir.join("s.txt");
        std::fs::write(&source, "the transcript").unwrap();
        let target = dir.join("export.txt");
        plant_link(&dir.join("export.txt.new"), &victim);
        export(&source, &target).unwrap();
        assert_eq!(std::fs::read_to_string(&target).unwrap(), "the transcript");
        assert_eq!(std::fs::read_to_string(&victim).unwrap(), "keep me");
        assert!(
            dir.join("export.txt.new").is_symlink(),
            "the planted link is left alone"
        );
    }
}
