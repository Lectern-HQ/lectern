//! File names for a transcript: `<date> <lecture title>`, safe on macOS and Windows, never
//! the name of a transcript that already exists.

use std::path::Path;

use super::SavedFiles;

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

/// Days since 1970-01-01 as `YYYY-MM-DD` (proleptic Gregorian calendar, UTC).
pub fn date_from_days(days: i64) -> String {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!("{year:04}-{month:02}-{day:02}")
}

/// `<date> <title>`, with ` (2)`, ` (3)`... added if a transcript with that name exists.
pub fn file_stem(out_dir: &Path, date: &str, title: &str) -> String {
    let base = format!("{date} {}", safe_name(title));
    let taken = |stem: &str| {
        SavedFiles::at(out_dir, stem)
            .all()
            .iter()
            .any(|p| p.exists())
    };
    if !taken(&base) {
        return base;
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

    #[test]
    fn days_become_dates() {
        assert_eq!(date_from_days(0), "1970-01-01");
        assert_eq!(date_from_days(20_740), "2026-10-14");
        assert_eq!(date_from_days(11_016), "2000-02-29");
        assert_eq!(date_from_days(-1), "1969-12-31");
    }
}
