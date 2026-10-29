//! The code signature of an app on disk, checked with the Security framework as
//! `codesign --verify --deep --strict -R=<requirement>` does: the app, every program nested in
//! it and its resources must be intact and signed as the requirement says (#212).

use std::path::Path;

use core_foundation::url::CFURL;
use security_framework::os::macos::code_signing::{Flags, SecRequirement, SecStaticCode};

/// A team id is ten capital letters and digits, for example `ABCDE12345`.
const TEAM_ID_LENGTH: usize = 10;

/// The Developer ID team of the identity this build was signed with (`LECTERN_SIGN_IDENTITY`
/// when it was built, as `scripts/release-macos.sh` sets it), if it was signed with one.
pub fn own_team() -> Option<&'static str> {
    option_env!("LECTERN_SIGN_IDENTITY").and_then(team_of)
}

/// The team id at the end of a signing identity such as
/// `Developer ID Application: <Name> (ABCDE12345)`; `None` for an ad hoc identity (`-`).
pub fn team_of(identity: &str) -> Option<&str> {
    let (_, team) = identity.strip_suffix(')')?.rsplit_once('(')?;
    let well_formed = team.len() == TEAM_ID_LENGTH
        && team
            .bytes()
            .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit());
    well_formed.then_some(team)
}

/// The code requirement met only by the app `identifier` signed with a Developer ID
/// Application certificate of `team`, the one Apple issues for apps shipped outside the App
/// Store. `team` must come from [`team_of`], so it holds no quote.
pub fn developer_id(identifier: &str, team: &str) -> String {
    format!(
        "identifier \"{identifier}\" and anchor apple generic \
         and certificate 1[field.1.2.840.113635.100.6.2.6] exists \
         and certificate leaf[field.1.2.840.113635.100.6.1.13] exists \
         and certificate leaf[subject.OU] = \"{team}\""
    )
}

/// Checks that the app at `bundle`, every program nested in it and its resources are intact
/// and signed as `requirement` says.
pub fn check(bundle: &Path, requirement: &str) -> Result<(), String> {
    let refused = |e: security_framework::base::Error| format!("{}: {e}", bundle.display());
    let url = CFURL::from_path(bundle, true)
        .ok_or_else(|| format!("{}: not a path the system can read", bundle.display()))?;
    let code = SecStaticCode::from_path(&url, Flags::NONE).map_err(refused)?;
    let requirement: SecRequirement = requirement.parse().map_err(refused)?;
    let strict = Flags::CHECK_ALL_ARCHITECTURES | Flags::CHECK_NESTED_CODE | Flags::STRICT_VALIDATE;
    code.check_validity(strict, &requirement).map_err(refused)
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::testing::TempFolder;
    use std::path::PathBuf;
    use std::process::Command;

    /// The bundle id of the test apps.
    pub(crate) const TEST_ID: &str = "com.lecternstudy.signature-test";

    /// A tiny app in `folder`, signed ad hoc as [`TEST_ID`]: a copy of `/usr/bin/true` with
    /// one resource file.
    pub(crate) fn signed_app(folder: &Path) -> PathBuf {
        let app = folder.join("Test.app");
        let contents = app.join("Contents");
        std::fs::create_dir_all(contents.join("MacOS")).unwrap();
        std::fs::create_dir_all(contents.join("Resources")).unwrap();
        std::fs::copy("/usr/bin/true", contents.join("MacOS/test")).unwrap();
        std::fs::write(contents.join("Resources/notes.txt"), "notes").unwrap();
        let plist = format!(
            "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<plist version=\"1.0\"><dict>\
             <key>CFBundleIdentifier</key><string>{TEST_ID}</string>\
             <key>CFBundleExecutable</key><string>test</string></dict></plist>\n"
        );
        std::fs::write(contents.join("Info.plist"), plist).unwrap();
        let signed = Command::new("/usr/bin/codesign")
            .args(["--force", "--sign", "-"])
            .arg(&app)
            .output()
            .unwrap();
        assert!(signed.status.success(), "{signed:?}");
        app
    }

    #[test]
    fn the_team_is_read_from_a_developer_id_identity() {
        let identity = "Developer ID Application: A Developer (ABCDE12345)";
        assert_eq!(team_of(identity), Some("ABCDE12345"));
        assert_eq!(team_of("-"), None);
        assert_eq!(team_of("Developer ID Application: A (abcde12345)"), None);
        assert_eq!(team_of("Developer ID Application: A (ABC\" or 1)"), None);
        assert_eq!(team_of("Developer ID Application: A (ABCDE123456)"), None);
    }

    #[test]
    fn the_requirement_names_the_app_the_team_and_a_developer_id() {
        let requirement = developer_id("com.lecternstudy.lectern", "ABCDE12345");
        assert!(requirement.starts_with("identifier \"com.lecternstudy.lectern\" and anchor"));
        assert!(requirement.ends_with("certificate leaf[subject.OU] = \"ABCDE12345\""));
        assert!(
            requirement.parse::<SecRequirement>().is_ok(),
            "{requirement}"
        );
    }

    #[test]
    fn an_intact_app_passes_and_a_changed_or_differently_signed_one_does_not() {
        let folder = TempFolder::new("signature");
        let app = signed_app(&folder);
        let own = format!("identifier \"{TEST_ID}\"");
        assert_eq!(check(&app, &own), Ok(()));
        assert!(check(&app, &developer_id(TEST_ID, "ABCDE12345")).is_err());
        assert!(check(&app, "identifier \"com.other.app\"").is_err());
        std::fs::write(app.join("Contents/Resources/notes.txt"), "changed").unwrap();
        let changed = check(&app, &own).unwrap_err();
        assert!(changed.starts_with(&app.display().to_string()), "{changed}");
    }
}
