//! A `cookies.txt` the user dropped on the window. It is checked when dropped and read only
//! when a job needs it, for the lecture's site only: the other sites' cookies are never
//! kept. The file's text is wiped from memory once read; the site's cookies go into the
//! job's private cookie file, like a browser's.

use std::path::Path;

use lectern_cookie_reader::{Cookie, cookies_from_netscape};
use zeroize::Zeroizing;

use super::session::{LoginSource, Reading, SessionError, SiteLogin, site_of};

/// The largest `cookies.txt` read. Exports are a few kilobytes; anything far bigger is not
/// one.
const MAX_BYTES: u64 = 2 * 1024 * 1024;
/// A host no real cookie is for, to check a whole file's format without keeping a cookie.
const NO_SITE: &str = "lectern.invalid";

/// Checks that the file at `path` is a `cookies.txt` Lectern can read, and keeps nothing.
pub fn check(path: &Path) -> Result<(), SessionError> {
    let text = read(path)?;
    cookies_from_netscape(&text, NO_SITE).map_err(|e| SessionError::CookiesFile(e.to_string()))?;
    Ok(())
}

/// How many cookies the file at `path` has for the site of `link`, and that site.
pub fn count_for(path: &Path, link: &str) -> Result<(String, usize), SessionError> {
    let (host, cookies) = cookies_for(path, link)?;
    Ok((host, cookies.len()))
}

/// The login for the site of `link` from the file at `path`, written to a private cookie
/// file. An error if the file has no cookie for that site. The file and the site are named
/// to `reading` once the site is known.
pub fn login_from(path: &Path, link: &str, reading: Reading) -> Result<SiteLogin, SessionError> {
    let (host, cookies) = cookies_for(path, link)?;
    reading(&LoginSource::CookiesFile, &host);
    if cookies.is_empty() {
        return Err(SessionError::NotInCookiesFile { host });
    }
    SiteLogin::from_cookies(&cookies, LoginSource::CookiesFile)
}

/// The site of `link` and the file's cookies for it.
fn cookies_for(path: &Path, link: &str) -> Result<(String, Vec<Cookie>), SessionError> {
    let host = site_of(link)?;
    let text = read(path)?;
    let cookies = cookies_from_netscape(&text, &host)
        .map_err(|e| SessionError::CookiesFile(e.to_string()))?;
    Ok((host, cookies))
}

/// The file's text, wiped from memory when dropped. Refuses a file over [`MAX_BYTES`] or
/// that is not text, without reading it.
fn read(path: &Path) -> Result<Zeroizing<String>, SessionError> {
    let unusable = |reason: String| SessionError::CookiesFile(reason);
    let size = std::fs::metadata(path)
        .map_err(|e| unusable(format!("it could not be read: {e}")))?
        .len();
    if size > MAX_BYTES {
        return Err(unusable("it is too big to be a cookies.txt".into()));
    }
    let bytes = Zeroizing::new(
        std::fs::read(path).map_err(|e| unusable(format!("it could not be read: {e}")))?,
    );
    let text = std::str::from_utf8(&bytes).map_err(|_| unusable("it is not a text file".into()))?;
    Ok(Zeroizing::new(text.to_owned()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::TempFolder;

    /// A `cookies.txt` with a login for `mediaserver.unige.ch` and a cookie of another site.
    const EXPORT: &str = "# Netscape HTTP Cookie File\n\
        mediaserver.unige.ch\tFALSE\t/\tTRUE\t0\tmediaserver_session\tabc\n\
        bank.example\tFALSE\t/\tTRUE\t0\tsecret\tdo-not-keep\n";
    /// A lecture link on that site.
    const LINK: &str = "https://mediaserver.unige.ch/play/1";

    /// `text` written as `name` in a fresh folder.
    fn file(name: &str, text: &[u8]) -> (TempFolder, std::path::PathBuf) {
        let dir = TempFolder::new(name);
        let path = dir.join("cookies.txt");
        std::fs::write(&path, text).unwrap();
        (dir, path)
    }

    #[test]
    fn a_login_keeps_only_the_sites_cookies() {
        let (_dir, path) = file("txt-login", EXPORT.as_bytes());
        check(&path).unwrap();
        assert_eq!(
            count_for(&path, LINK).unwrap(),
            ("mediaserver.unige.ch".into(), 1)
        );
        let mut named = Vec::new();
        let login = login_from(&path, LINK, &mut |source, host| {
            named.push((source.clone(), host.to_owned()))
        })
        .unwrap();
        assert_eq!(login.source, LoginSource::CookiesFile);
        assert_eq!(
            named,
            [(LoginSource::CookiesFile, "mediaserver.unige.ch".to_owned())],
            "the site only, never the link"
        );
        let written = std::fs::read_to_string(login.cookies.path()).unwrap();
        assert!(written.contains("mediaserver_session"));
        assert!(
            !written.contains("do-not-keep"),
            "other sites are never kept"
        );
    }

    #[test]
    fn a_dropped_cookie_without_the_secure_flag_is_written_https_only() {
        let export = "# Netscape HTTP Cookie File\n\
            mediaserver.unige.ch\tFALSE\t/\tFALSE\t0\tmediaserver_session\tabc\n";
        let (_dir, path) = file("txt-secure", export.as_bytes());
        let login = login_from(&path, LINK, &mut |_, _| {}).unwrap();
        let written = std::fs::read_to_string(login.cookies.path()).unwrap();
        let read_back = cookies_from_netscape(&written, "mediaserver.unige.ch").unwrap();
        assert_eq!(read_back.len(), 1);
        assert!(read_back[0].secure, "{written}");
    }

    #[test]
    fn a_cookies_txt_saved_on_windows_is_read() {
        let export = "\u{feff}# Netscape HTTP Cookie File\r\n\
            mediaserver.unige.ch\tFALSE\t/\tTRUE\t0\tmediaserver_session\tabc\r\n";
        let (_dir, path) = file("txt-windows", export.as_bytes());
        check(&path).unwrap();
        assert_eq!(count_for(&path, LINK).unwrap().1, 1);
    }

    #[test]
    fn a_file_without_the_site_names_the_site() {
        let (_dir, path) = file("txt-other", EXPORT.as_bytes());
        let other = "https://moodle.unige.ch/x";
        assert_eq!(count_for(&path, other).unwrap().1, 0);
        assert!(matches!(
            login_from(&path, other, &mut |_, _| {}),
            Err(SessionError::NotInCookiesFile { host }) if host == "moodle.unige.ch"
        ));
        assert!(matches!(
            login_from(&path, "ftp://x", &mut |_, _| {}),
            Err(SessionError::InvalidLink(_))
        ));
    }

    #[test]
    fn files_that_are_not_a_cookies_txt_are_refused_without_their_content() {
        let (_dir, json) = file("txt-json", b"{\"token\": \"secret-value\"}");
        let err = check(&json).unwrap_err().to_string();
        assert!(err.contains("line 1"), "{err}");
        assert!(!err.contains("secret"), "{err}");
        let (_dir2, binary) = file("txt-binary", &[0xff, 0xfe, 0x00]);
        assert!(
            check(&binary)
                .unwrap_err()
                .to_string()
                .contains("not a text file")
        );
        let (_dir3, big) = file("txt-big", &vec![b'#'; (MAX_BYTES + 1) as usize]);
        assert!(check(&big).unwrap_err().to_string().contains("too big"));
        let gone = std::path::Path::new("/no/such/cookies.txt");
        assert!(
            check(gone)
                .unwrap_err()
                .to_string()
                .contains("could not be read")
        );
    }
}
