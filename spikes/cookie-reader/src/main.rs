//! Spike: read the cookies of one site from a Chromium browser on macOS,
//! then check that they log in to the site.
//!
//! Never prints cookie values. Prints names, lengths and check results only.
//!
//! Usage:
//!   cookie-reader <https url> <work dir>          read, decrypt, check login, empty work dir
//!   cookie-reader export <https url> <work dir>   read, decrypt, write <work dir>/cookies.txt (0600) only

use std::fs;
use std::io::Write;
use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
use std::path::{Path, PathBuf};
use std::process::Command;

use aes::cipher::{block_padding::Pkcs7, BlockModeDecrypt, KeyIvInit};
use sha2::{Digest, Sha256};

/// One Chromium browser on macOS: where its profile lives and its Keychain item.
struct Browser {
    name: &'static str,
    user_data_dir: &'static str,
    keychain_service: &'static str,
    keychain_account: &'static str,
}

const DIA: Browser = Browser {
    name: "Dia",
    user_data_dir: "Library/Application Support/Dia/User Data",
    keychain_service: "Dia Safe Storage",
    keychain_account: "Dia",
};

struct Cookie {
    host_key: String,
    name: String,
    path: String,
    secure: bool,
    expires_unix: i64,
    value: String,
}

fn main() {
    let mut args: Vec<String> = std::env::args().collect();
    let export = args.get(1).map(|a| a == "export").unwrap_or(false);
    if export {
        args.remove(1);
    }
    if args.len() != 3 {
        eprintln!("usage: cookie-reader [export] <https url> <work dir>");
        std::process::exit(2);
    }
    let url = &args[1];
    let work_dir = PathBuf::from(&args[2]);
    let host = host_of(url).expect("url must start with https:// and have a host");

    fs::create_dir_all(&work_dir).unwrap();
    fs::set_permissions(&work_dir, fs::Permissions::from_mode(0o700)).unwrap();

    let home = PathBuf::from(std::env::var("HOME").unwrap());
    let profile = home.join(DIA.user_data_dir).join("Default");
    let db_copy = copy_cookie_db(&profile, &work_dir);

    let db_version = cookie_db_version(&db_copy);
    println!("browser: {}  cookie database version: {}", DIA.name, db_version);

    let rows = matching_rows(&db_copy, &host);
    println!("cookies matching {}: {}", host, rows.len());

    println!("asking macOS Keychain for \"{}\" (a dialog may appear)", DIA.keychain_service);
    let password = match security_framework::passwords::get_generic_password(
        DIA.keychain_service,
        DIA.keychain_account,
    ) {
        Ok(p) => p,
        Err(e) => {
            println!("keychain: DENIED or failed ({})", e.code());
            cleanup(&work_dir);
            std::process::exit(1);
        }
    };
    let key = derive_key(&password);

    let mut cookies = Vec::new();
    for row in rows {
        match decrypt_value(&row.encrypted, &key, &row.host_key, db_version) {
            Ok((value, hash_ok)) => {
                println!(
                    "  ok   {:<22} {:<40} len={:<4} host hash {}",
                    row.host_key,
                    row.name,
                    value.len(),
                    match hash_ok {
                        Some(true) => "matches",
                        Some(false) => "DOES NOT MATCH",
                        None => "not used",
                    }
                );
                cookies.push(Cookie {
                    host_key: row.host_key,
                    name: row.name,
                    path: row.path,
                    secure: row.secure,
                    expires_unix: row.expires_unix,
                    value,
                });
            }
            Err(e) => println!("  FAIL {:<22} {:<40} {}", row.host_key, row.name, e),
        }
    }

    let jar = work_dir.join("cookies.txt");
    if export {
        // Keep only the cookie file; remove the database copies.
        cleanup(&work_dir);
        write_netscape(&jar, &cookies.iter().collect::<Vec<_>>());
        println!("wrote {} cookies to {}", cookies.len(), jar.display());
        return;
    }

    // Login check: compare the page with no cookies, all cookies, and each cookie alone.
    println!("\nlogin check on {}", url);
    report("no cookies", &probe(url, None));
    write_netscape(&jar, &cookies.iter().collect::<Vec<_>>());
    report("all matching cookies", &probe(url, Some(&jar)));
    for c in &cookies {
        write_netscape(&jar, &[c]);
        report(&format!("only {}", c.name), &probe(url, Some(&jar)));
    }

    // Optional: show where a word appears in the logged-in page (query strings redacted).
    if let Ok(word) = std::env::var("COOKIE_SPIKE_GREP") {
        write_netscape(&jar, &cookies.iter().collect::<Vec<_>>());
        let out = Command::new("/usr/bin/curl")
            .args(["-s", "-b", jar.to_str().unwrap(), url])
            .output()
            .unwrap();
        let page = String::from_utf8_lossy(&out.stdout);
        let lower = page.to_ascii_lowercase();
        println!("\nplaces where \"{word}\" appears in the logged-in page:");
        let mut start = 0;
        while let Some(i) = lower[start..].find(&word.to_ascii_lowercase()) {
            let at = start + i;
            let from = page.floor_char_boundary(at.saturating_sub(120));
            let to = page.ceil_char_boundary((at + 120).min(page.len()));
            println!("  ...{}...", redact_queries(&page[from..to].replace('\n', " ")));
            start = at + word.len();
        }
    }

    // Optional: real download with yt-dlp, using the cookies through a 0600 file.
    if std::env::var("COOKIE_SPIKE_DOWNLOAD").is_ok() {
        write_netscape(&jar, &cookies.iter().collect::<Vec<_>>());
        println!("\nyt-dlp formats:");
        run_yt_dlp(&["--cookies", jar.to_str().unwrap(), "-F", url]);
        let out_template = work_dir.join("lecture.%(ext)s");
        println!("\nyt-dlp download (bestaudio, else best):");
        let started = std::time::Instant::now();
        run_yt_dlp(&[
            "--cookies",
            jar.to_str().unwrap(),
            "-f",
            "bestaudio/best",
            "--no-progress",
            "-o",
            out_template.to_str().unwrap(),
            url,
        ]);
        println!("took {:.1} s", started.elapsed().as_secs_f64());
        for e in fs::read_dir(&work_dir).unwrap().flatten() {
            let name = e.file_name().to_string_lossy().to_string();
            if name.starts_with("lecture.") {
                let size = e.metadata().map(|m| m.len()).unwrap_or(0);
                println!("downloaded {} ({:.1} MB)", name, size as f64 / 1e6);
            }
        }
    }

    cleanup(&work_dir);
    println!("\nwork dir emptied");
}

/// Replace everything after "?" in URL-like text, up to the next quote or space.
fn redact_queries(text: &str) -> String {
    let mut out = String::new();
    let mut in_query = false;
    for ch in text.chars() {
        if in_query {
            if ch == '"' || ch == '\'' || ch == ' ' || ch == '<' {
                in_query = false;
                out.push_str("?[redacted]");
                out.push(ch);
            }
        } else if ch == '?' {
            in_query = true;
        } else {
            out.push(ch);
        }
    }
    if in_query {
        out.push_str("?[redacted]");
    }
    out
}

fn run_yt_dlp(args: &[&str]) {
    let status = Command::new("yt-dlp").args(args).status().unwrap();
    println!("yt-dlp exit: {}", status);
}

fn host_of(url: &str) -> Option<String> {
    let rest = url.strip_prefix("https://")?;
    let host = rest.split(['/', '?', '#']).next()?.split(':').next()?;
    if host.is_empty() { None } else { Some(host.to_ascii_lowercase()) }
}

/// Copy the database (and its WAL and journal files) so the browser's open file is never touched.
fn copy_cookie_db(profile: &Path, work_dir: &Path) -> PathBuf {
    for suffix in ["", "-wal", "-journal"] {
        let src = profile.join(format!("Cookies{suffix}"));
        if src.exists() {
            fs::copy(&src, work_dir.join(format!("Cookies{suffix}"))).unwrap();
        }
    }
    work_dir.join("Cookies")
}

fn cookie_db_version(db: &Path) -> i64 {
    let conn = rusqlite::Connection::open(db).unwrap();
    conn.query_row("SELECT value FROM meta WHERE key = 'version'", [], |r| {
        r.get::<_, String>(0)
    })
    .map(|v| v.parse().unwrap_or(0))
    .unwrap_or(0)
}

struct Row {
    host_key: String,
    name: String,
    path: String,
    secure: bool,
    expires_unix: i64,
    encrypted: Vec<u8>,
}

/// Standard cookie domain matching: exact host, or a ".domain" the host ends with.
fn domain_matches(host_key: &str, host: &str) -> bool {
    match host_key.strip_prefix('.') {
        Some(domain) => host == domain || host.ends_with(&format!(".{domain}")),
        None => host == host_key,
    }
}

fn matching_rows(db: &Path, host: &str) -> Vec<Row> {
    let conn = rusqlite::Connection::open(db).unwrap();
    let now_chromium = (std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs() as i64
        + 11_644_473_600)
        * 1_000_000;
    let mut stmt = conn
        .prepare(
            "SELECT host_key, name, path, is_secure, expires_utc, has_expires, encrypted_value
             FROM cookies",
        )
        .unwrap();
    stmt.query_map([], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, String>(2)?,
            r.get::<_, bool>(3)?,
            r.get::<_, i64>(4)?,
            r.get::<_, bool>(5)?,
            r.get::<_, Vec<u8>>(6)?,
        ))
    })
    .unwrap()
    .filter_map(Result::ok)
    .filter(|(host_key, ..)| domain_matches(host_key, host))
    .filter(|(_, _, _, _, expires, has_expires, _)| !*has_expires || *expires > now_chromium)
    .map(|(host_key, name, path, secure, expires, has_expires, encrypted)| Row {
        host_key,
        name,
        path,
        secure,
        expires_unix: if has_expires { expires / 1_000_000 - 11_644_473_600 } else { 0 },
        encrypted,
    })
    .collect()
}

/// Chromium on macOS: PBKDF2-HMAC-SHA1, salt "saltysalt", 1003 rounds, 16-byte key.
fn derive_key(password: &[u8]) -> [u8; 16] {
    let mut key = [0u8; 16];
    pbkdf2::pbkdf2_hmac::<sha1::Sha1>(password, b"saltysalt", 1003, &mut key);
    key
}

/// Returns the value, and whether the 32-byte host hash matched (None before version 24).
fn decrypt_value(
    encrypted: &[u8],
    key: &[u8; 16],
    host_key: &str,
    db_version: i64,
) -> Result<(String, Option<bool>), String> {
    let body = encrypted.strip_prefix(b"v10").ok_or("not a v10 value")?;
    let iv = [b' '; 16];
    let mut buf = body.to_vec();
    let plain = cbc::Decryptor::<aes::Aes128>::new(key.into(), &iv.into())
        .decrypt_padded::<Pkcs7>(&mut buf)
        .map_err(|_| "decryption failed (wrong key?)")?;
    let (value, hash_ok) = if db_version >= 24 {
        if plain.len() < 32 {
            return Err("too short for host hash".into());
        }
        let expected = Sha256::digest(host_key.as_bytes());
        (&plain[32..], Some(plain[..32] == expected[..]))
    } else {
        (plain, None)
    };
    let value = String::from_utf8(value.to_vec()).map_err(|_| "value is not UTF-8")?;
    Ok((value, hash_ok))
}

/// Netscape cookie file for curl or yt-dlp, created with mode 0600.
fn write_netscape(path: &Path, cookies: &[&Cookie]) {
    let mut f = fs::OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .mode(0o600)
        .open(path)
        .unwrap();
    writeln!(f, "# Netscape HTTP Cookie File").unwrap();
    for c in cookies {
        let include_sub = if c.host_key.starts_with('.') { "TRUE" } else { "FALSE" };
        let secure = if c.secure { "TRUE" } else { "FALSE" };
        writeln!(
            f,
            "{}\t{}\t{}\t{}\t{}\t{}\t{}",
            c.host_key, include_sub, c.path, secure, c.expires_unix, c.name, c.value
        )
        .unwrap();
    }
}

struct Probe {
    status: String,
    redirect: String,
    bytes: String,
    looks_logged_in: bool,
}

/// Fetch the page with curl (no redirects followed) and summarise it without printing it.
fn probe(url: &str, jar: Option<&Path>) -> Probe {
    let mut cmd = Command::new("/usr/bin/curl");
    cmd.args(["-s", "-o", "-", "-w", "\n%{http_code}\t%{redirect_url}\t%{size_download}"]);
    if let Some(j) = jar {
        cmd.arg("-b").arg(j);
    }
    cmd.arg(url);
    let out = cmd.output().unwrap();
    let text = String::from_utf8_lossy(&out.stdout);
    let (body, meta) = text.rsplit_once('\n').unwrap_or(("", ""));
    let mut parts = meta.split('\t');
    let status = parts.next().unwrap_or("").to_string();
    let redirect = parts.next().unwrap_or("").to_string();
    let bytes = parts.next().unwrap_or("").to_string();
    // A guess only: the page is served directly and offers a way to log out.
    let looks_logged_in = status == "200" && body.to_ascii_lowercase().contains("logout");
    Probe { status, redirect: host_of(&redirect).unwrap_or_default(), bytes, looks_logged_in }
}

fn report(label: &str, p: &Probe) {
    println!(
        "  {:<34} HTTP {}  redirect host: {:<24} bytes: {:<8} {}",
        label,
        p.status,
        if p.redirect.is_empty() { "-" } else { &p.redirect },
        p.bytes,
        if p.looks_logged_in { "looks logged in" } else { "" }
    );
}

fn cleanup(work_dir: &Path) {
    if let Ok(entries) = fs::read_dir(work_dir) {
        for e in entries.flatten() {
            let _ = fs::remove_file(e.path());
        }
    }
}
