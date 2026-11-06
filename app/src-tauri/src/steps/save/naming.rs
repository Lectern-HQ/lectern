//! File names for a transcript: `<date> <lecture title>`, safe on macOS and Windows, never
//! the name of a transcript that already exists.

use std::path::Path;

use super::{SavedFiles, kept_name};
use crate::system::new_file;

/// The title used when the site gives none, or none of it is safe in a file name.
pub const FALLBACK_TITLE: &str = "lecture";

/// File names are cut at this many characters.
const NAME_MAX_CHARS: usize = 120;

/// A title that is safe as a file name on macOS and Windows: letters, digits, spaces and
/// `( ) , -`; dots are left out so nothing looks like an extension.
pub fn safe_name(title: &str) -> String {
    let kept: String = title
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || " (),-".contains(c) {
                c
            } else {
                ' '
            }
        })
        .collect();
    let name = kept.split_whitespace().collect::<Vec<_>>().join(" ");
    let name: String = name.chars().take(NAME_MAX_CHARS).collect();
    let name = name.trim().to_owned();
    if name.is_empty() {
        FALLBACK_TITLE.into()
    } else {
        name
    }
}

/// `<date> <title>`, with ` (2)`, ` (3)`... added if one of that name's files is taken (see
/// [`new_file::is_taken`]), or the name `recording` would be kept under is (`recording` is
/// the one the user keeps, if any), so keeping it never fails once the transcript is saved.
pub fn file_stem(out_dir: &Path, date: &str, title: &str, recording: Option<&Path>) -> String {
    let base = format!("{date} {}", safe_name(title));
    free_stem(&base, |stem| {
        let kept = recording.map(|media| out_dir.join(kept_name(media, stem)));
        SavedFiles::at(out_dir, stem)
            .all()
            .into_iter()
            .chain(kept.as_deref())
            .any(new_file::is_taken)
    })
}

/// `base`, or `base (2)`, `base (3)`... : the first that `taken` says is free.
pub fn free_stem(base: &str, taken: impl Fn(&str) -> bool) -> String {
    if !taken(base) {
        return base.to_owned();
    }
    (2..)
        .map(|n| format!("{base} ({n})"))
        .find(|stem| !taken(stem))
        .expect("some number is free")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn titles_become_safe_file_names() {
        assert_eq!(
            safe_name("Mediaserver - Politics of International Economic Relations (1) [311754-1]"),
            "Mediaserver - Politics of International Economic Relations (1) 311754-1"
        );
        assert_eq!(
            safe_name("Macro 2.1: Keynes / IS-LM"),
            "Macro 2 1 Keynes IS-LM"
        );
        assert_eq!(safe_name("../.."), "lecture");
        assert_eq!(safe_name(&"a".repeat(300)).chars().count(), 120);
        assert_eq!(safe_name("Économie à l'UNIGE"), "Économie à l UNIGE");
    }
}
