//! Downloading one large file into a `.part` file that survives an interruption: the next
//! try asks only for the missing bytes. The file counts as downloaded only when it has
//! exactly the expected size and SHA-256; a file that does not match is deleted, so the
//! next try starts clean.

use std::fs::{File, OpenOptions};
use std::future::Future;
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::Path;
use std::time::Duration;

use crate::system::http::{Client, Head};
use crate::system::process::Cancel;
use crate::system::sha256::Sha256;
/// A download that sends nothing for this long has stalled. In tests on Windows, longer:
/// it takes about two seconds there to report a refused connection.
const IDLE_LIMIT: Duration = if cfg!(all(test, windows)) {
    Duration::from_secs(5)
} else if cfg!(test) {
    Duration::from_secs(1)
} else {
    Duration::from_secs(60)
};
/// Bytes read at a time when hashing what an earlier try already downloaded.
const HASH_CHUNK: usize = 1024 * 1024;

/// The file to download and what it must be.
#[derive(Debug, Clone, Copy)]
pub struct Expected<'a> {
    /// Where to download it from.
    pub url: &'a str,
    /// Its exact size in bytes.
    pub bytes: u64,
    /// Its SHA-256, in lower case hex.
    pub sha256: &'a str,
}

/// Why a download did not end with the expected file.
#[derive(Debug)]
pub enum FetchError {
    /// The user pressed Cancel. What was downloaded is kept for the next try.
    Cancelled,
    /// Nothing arrived for a while.
    Stalled,
    /// The connection failed; why, in words without any link.
    Network(String),
    /// The server answered with an error status.
    Status(u16),
    /// The server sent a different part or size than the one asked for.
    UnexpectedReply,
    /// The file is not the expected one (size or SHA-256); it was deleted.
    Corrupt,
    /// The `.part` file could not be read or written.
    File(std::io::Error),
}

impl std::fmt::Display for FetchError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            FetchError::Cancelled => write!(f, "the download was cancelled"),
            FetchError::Stalled => write!(f, "the download stopped receiving data"),
            FetchError::Network(why) => write!(f, "{why}"),
            FetchError::Status(code) => write!(f, "the server answered with error {code}"),
            FetchError::UnexpectedReply => write!(f, "the server sent an unexpected reply"),
            FetchError::Corrupt => write!(f, "the downloaded file was damaged"),
            FetchError::File(e) => write!(f, "the file could not be written: {e}"),
        }
    }
}

impl std::error::Error for FetchError {}

impl From<std::io::Error> for FetchError {
    fn from(error: std::io::Error) -> Self {
        FetchError::File(error)
    }
}

/// Downloads `expected` into `part`, continuing after the bytes already there, and checks
/// it. `on_progress` receives the bytes present after each chunk. On success `part` holds
/// exactly the expected file, and its metadata at the check is returned.
pub async fn fetch(
    client: &Client,
    expected: Expected<'_>,
    part: &Path,
    cancel: &Cancel,
    on_progress: &mut dyn FnMut(u64),
) -> Result<std::fs::Metadata, FetchError> {
    let file = open_part(part)?;
    let mut have = file.metadata()?.len();
    if have > expected.bytes {
        file.set_len(0)?;
        have = 0;
    }
    let mut download = Download {
        file,
        hasher: Sha256::new(),
        have,
        expected,
    };
    download.hash_what_is_there(cancel)?;
    if download.have < expected.bytes {
        download.receive(client, cancel, on_progress).await?;
    }
    download.finish(part)
}

/// Opens `part` for reading and writing, creating it if it is missing. Never through a
/// link, and only a regular file: a pipe or anything else in its place is refused.
fn open_part(part: &Path) -> std::io::Result<File> {
    let mut options = OpenOptions::new();
    options.read(true).write(true).create(true).truncate(false);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        let flags = rustix::fs::OFlags::NOFOLLOW | rustix::fs::OFlags::NONBLOCK;
        options.custom_flags(flags.bits().cast_signed());
    }
    let file = options.open(part)?;
    if !file.metadata()?.is_file() {
        return Err(std::io::Error::other("it is not a regular file"));
    }
    Ok(file)
}

/// A download in progress: the `.part` file and the hash of what it holds so far.
struct Download<'a> {
    /// The `.part` file, positioned at its end.
    file: File,
    /// The SHA-256 of the bytes in `file`.
    hasher: Sha256,
    /// The bytes in `file`.
    have: u64,
    /// The file being downloaded.
    expected: Expected<'a>,
}

impl Download<'_> {
    /// Hashes the bytes an earlier try left in the file, so the check at the end covers
    /// the whole file without reading it twice.
    fn hash_what_is_there(&mut self, cancel: &Cancel) -> Result<(), FetchError> {
        self.file.seek(SeekFrom::Start(0))?;
        hash_start(&mut self.file, self.have, &mut self.hasher, cancel)?;
        self.file.seek(SeekFrom::Start(self.have))?;
        Ok(())
    }

    /// Asks the server for the missing bytes and appends them, until the reply ends. Stops
    /// at once on Cancel, and when nothing arrives for [`IDLE_LIMIT`].
    async fn receive(
        &mut self,
        client: &Client,
        cancel: &Cancel,
        on_progress: &mut dyn FnMut(u64),
    ) -> Result<(), FetchError> {
        let asked = client.get_from(self.expected.url, self.have);
        let mut reply = cancel
            .or(idle_limited(asked))
            .await
            .ok_or(FetchError::Cancelled)??;
        if start_of(&reply.head(), self.have, self.expected.bytes)? == 0 && self.have > 0 {
            self.start_over()?;
        }
        while let Some(bytes) = cancel
            .or(idle_limited(reply.next()))
            .await
            .ok_or(FetchError::Cancelled)??
        {
            self.append(&bytes)?;
            on_progress(self.have);
        }
        Ok(())
    }

    /// Empties the file: the server sent the whole file instead of the missing part.
    fn start_over(&mut self) -> Result<(), FetchError> {
        self.file.set_len(0)?;
        self.file.seek(SeekFrom::Start(0))?;
        self.hasher = Sha256::new();
        self.have = 0;
        Ok(())
    }

    /// Appends `bytes`, refusing more than the expected size.
    fn append(&mut self, bytes: &[u8]) -> Result<(), FetchError> {
        if self.have + bytes.len() as u64 > self.expected.bytes {
            return Err(FetchError::UnexpectedReply);
        }
        self.file.write_all(bytes)?;
        self.hasher.update(bytes);
        self.have += bytes.len() as u64;
        Ok(())
    }

    /// Checks size and SHA-256 and makes sure the file is on disk, then returns its
    /// metadata; deletes a file that does not match.
    fn finish(self, part: &Path) -> Result<std::fs::Metadata, FetchError> {
        let hash = self.hasher.hex();
        if self.have != self.expected.bytes || hash != self.expected.sha256 {
            drop(self.file);
            std::fs::remove_file(part)?;
            return Err(FetchError::Corrupt);
        }
        self.file.sync_all()?;
        Ok(self.file.metadata()?)
    }
}

/// Adds the first `bytes` bytes of `reader` to `hasher`, a chunk at a time, and stops at
/// once on Cancel. Returns how many it added: fewer when `reader` ends first.
pub fn hash_start(
    reader: &mut impl Read,
    bytes: u64,
    hasher: &mut Sha256,
    cancel: &Cancel,
) -> Result<u64, FetchError> {
    let mut left = bytes;
    let mut buffer = vec![0; HASH_CHUNK];
    while left > 0 {
        if cancel.is_cancelled() {
            return Err(FetchError::Cancelled);
        }
        let n = reader.read(&mut buffer)?;
        if n == 0 {
            break;
        }
        let n = n.min(left as usize);
        hasher.update(&buffer[..n]);
        left -= n as u64;
    }
    Ok(bytes - left)
}

/// The byte the server's reply starts at, given that `have` bytes were asked to be
/// skipped of a file of `total` bytes. A 206 must continue exactly at `have`; a 200 sends
/// the whole file, from byte 0.
fn start_of(head: &Head, have: u64, total: u64) -> Result<u64, FetchError> {
    match head.status {
        206 if head.content_range.as_deref() == Some(&content_range(have, total)) => Ok(have),
        200 if head.content_length.is_none_or(|n| n == total) => Ok(0),
        200 | 206 => Err(FetchError::UnexpectedReply),
        code => Err(FetchError::Status(code)),
    }
}

/// The result of `step`, a network wait, or `Stalled` when it takes [`IDLE_LIMIT`].
async fn idle_limited<T>(step: impl Future<Output = Result<T, String>>) -> Result<T, FetchError> {
    match tokio::time::timeout(IDLE_LIMIT, step).await {
        Ok(result) => result.map_err(FetchError::Network),
        Err(_) => Err(FetchError::Stalled),
    }
}

/// The `Content-Range` a server sends for the bytes from `from` to the end of a file of
/// `total` bytes.
fn content_range(from: u64, total: u64) -> String {
    format!("bytes {from}-{}/{total}", total - 1)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::TempFolder;
    use crate::testing::server::{Behaviour, Server};
    use std::time::Instant;
    use tauri::async_runtime::block_on;

    /// The test file: 3 chunks of the download thread and a bit, so it arrives in parts.
    fn content() -> Vec<u8> {
        (0..800_000u32).map(|i| (i % 251) as u8).collect()
    }

    /// The SHA-256 of `bytes` in lower case hex.
    fn sha256(bytes: &[u8]) -> String {
        crate::system::sha256::hex_of(bytes)
    }

    /// Downloads `body` from `server` into `part`; returns the result and each progress.
    fn run(
        server: &Server,
        body: &[u8],
        part: &Path,
        cancel: &Cancel,
    ) -> (Result<std::fs::Metadata, FetchError>, Vec<u64>) {
        let hash = sha256(body);
        let url = server.url();
        let expected = Expected {
            url: &url,
            bytes: body.len() as u64,
            sha256: &hash,
        };
        let mut progress = Vec::new();
        let result = block_on(fetch(&Client::plain(), expected, part, cancel, &mut |n| {
            progress.push(n)
        }));
        (result, progress)
    }

    #[cfg(unix)]
    #[test]
    fn a_link_in_the_parts_place_is_never_written_through() {
        let body = content();
        let server = Server::serving(body.clone());
        let dir = TempFolder::new("fetch-link");
        let target = dir.join("target");
        std::fs::write(&target, "keep me").unwrap();
        let part = dir.join("model.part");
        std::os::unix::fs::symlink(&target, &part).unwrap();
        let (result, _) = run(&server, &body, &part, &Cancel::default());
        assert!(result.is_err());
        assert_eq!(std::fs::read(&target).unwrap(), b"keep me");
    }

    #[test]
    fn a_folder_in_the_parts_place_is_refused() {
        let body = content();
        let server = Server::serving(body.clone());
        let dir = TempFolder::new("fetch-folder");
        let part = dir.join("model.part");
        std::fs::create_dir(&part).unwrap();
        let (result, _) = run(&server, &body, &part, &Cancel::default());
        assert!(result.is_err());
    }

    #[test]
    fn a_whole_download_is_checked_and_kept() {
        let body = content();
        let server = Server::serving(body.clone());
        let dir = TempFolder::new("fetch-whole");
        let part = dir.join("model.part");
        let (result, progress) = run(&server, &body, &part, &Cancel::default());
        result.unwrap();
        assert_eq!(std::fs::read(&part).unwrap(), body);
        assert_eq!(progress.last(), Some(&(body.len() as u64)));
        assert!(progress.windows(2).all(|w| w[0] < w[1]));
        assert_eq!(server.ranges(), [None]);
    }

    #[test]
    fn an_interrupted_download_continues_where_it_stopped() {
        let body = content();
        let server = Server::serving(body.clone());
        let dir = TempFolder::new("fetch-resume");
        let part = dir.join("model.part");
        std::fs::write(&part, &body[..300_000]).unwrap();
        let (result, progress) = run(&server, &body, &part, &Cancel::default());
        result.unwrap();
        assert_eq!(std::fs::read(&part).unwrap(), body);
        assert!(progress[0] > 300_000);
        assert_eq!(server.ranges(), [Some("bytes=300000-".into())]);
    }

    #[test]
    fn a_server_that_ignores_the_range_starts_the_file_over() {
        let body = content();
        let server = Server::new(body.clone(), Behaviour::IgnoreRange);
        let dir = TempFolder::new("fetch-ignore-range");
        let part = dir.join("model.part");
        std::fs::write(&part, &body[..300_000]).unwrap();
        let (result, _) = run(&server, &body, &part, &Cancel::default());
        result.unwrap();
        assert_eq!(std::fs::read(&part).unwrap(), body);
    }

    #[test]
    fn a_reply_for_the_wrong_part_is_refused() {
        let body = content();
        let server = Server::new(body.clone(), Behaviour::WrongRange);
        let dir = TempFolder::new("fetch-wrong-range");
        let part = dir.join("model.part");
        std::fs::write(&part, &body[..10]).unwrap();
        let (result, _) = run(&server, &body, &part, &Cancel::default());
        assert!(matches!(result, Err(FetchError::UnexpectedReply)));
    }

    #[test]
    fn a_file_already_complete_is_only_checked() {
        let body = content();
        let server = Server::new(Vec::new(), Behaviour::Status(500));
        let dir = TempFolder::new("fetch-complete");
        let part = dir.join("model.part");
        std::fs::write(&part, &body).unwrap();
        let (result, _) = run(&server, &body, &part, &Cancel::default());
        result.unwrap();
        assert!(server.ranges().is_empty(), "no request was made");
    }

    #[test]
    fn a_damaged_file_is_deleted_so_the_next_try_starts_clean() {
        let body = content();
        let mut damaged = body.clone();
        damaged[5] ^= 1;
        let server = Server::serving(damaged);
        let dir = TempFolder::new("fetch-damaged");
        let part = dir.join("model.part");
        let (result, _) = run(&server, &body, &part, &Cancel::default());
        assert!(matches!(result, Err(FetchError::Corrupt)));
        assert!(!part.exists());
    }

    #[test]
    fn a_left_over_longer_than_the_file_is_discarded() {
        let body = content();
        let server = Server::serving(body.clone());
        let dir = TempFolder::new("fetch-too-long");
        let part = dir.join("model.part");
        std::fs::write(&part, vec![0; body.len() + 1]).unwrap();
        let (result, _) = run(&server, &body, &part, &Cancel::default());
        result.unwrap();
        assert_eq!(server.ranges(), [None]);
    }

    #[test]
    fn more_bytes_than_expected_are_refused() {
        let body = content();
        let server = Server::serving([body.clone(), vec![1]].concat());
        let dir = TempFolder::new("fetch-oversize");
        let part = dir.join("model.part");
        let (result, _) = run(&server, &body, &part, &Cancel::default());
        assert!(matches!(result, Err(FetchError::UnexpectedReply)));
    }

    #[test]
    fn an_error_status_is_reported() {
        let body = content();
        let server = Server::new(Vec::new(), Behaviour::Status(404));
        let dir = TempFolder::new("fetch-status");
        let (result, _) = run(&server, &body, &dir.join("p"), &Cancel::default());
        let error = result.unwrap_err();
        assert!(matches!(error, FetchError::Status(404)));
        assert_eq!(error.to_string(), "the server answered with error 404");
    }

    #[test]
    fn a_stalled_download_stops_and_keeps_what_arrived() {
        let body = content();
        let server = Server::new(body.clone(), Behaviour::StallAfter(1000));
        let dir = TempFolder::new("fetch-stall");
        let part = dir.join("model.part");
        let (result, _) = run(&server, &body, &part, &Cancel::default());
        assert!(matches!(result, Err(FetchError::Stalled)));
        assert_eq!(std::fs::metadata(&part).unwrap().len(), 1000);
    }

    #[test]
    fn cancel_stops_a_stalled_download_at_once() {
        let body = content();
        let server = Server::new(body.clone(), Behaviour::StallAfter(10));
        let dir = TempFolder::new("fetch-cancel");
        let cancel = Cancel::default();
        let stopper = cancel.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(200));
            stopper.cancel();
        });
        let started = Instant::now();
        let (result, _) = run(&server, &body, &dir.join("p"), &cancel);
        assert!(matches!(result, Err(FetchError::Cancelled)));
        // The server holds the read for 30 s; returning well before shows Cancel did not
        // wait for it.
        assert!(started.elapsed() < Duration::from_secs(10));
    }

    #[test]
    fn cancel_before_the_start_downloads_nothing() {
        let body = content();
        let server = Server::serving(body.clone());
        let dir = TempFolder::new("fetch-cancel-first");
        let part = dir.join("p");
        std::fs::write(&part, &body[..10]).unwrap();
        let cancel = Cancel::default();
        cancel.cancel();
        let (result, _) = run(&server, &body, &part, &cancel);
        assert!(matches!(result, Err(FetchError::Cancelled)));
        assert!(server.ranges().is_empty());
    }

    #[test]
    fn a_failed_connection_is_reported_in_words() {
        let body = content();
        let dir = TempFolder::new("fetch-closed");
        let url = Server::closed_url();
        let hash = sha256(&body);
        let expected = Expected {
            url: &url,
            bytes: body.len() as u64,
            sha256: &hash,
        };
        let result = block_on(fetch(
            &Client::plain(),
            expected,
            &dir.join("p"),
            &Cancel::default(),
            &mut |_| {},
        ));
        let error = result.unwrap_err();
        assert!(matches!(error, FetchError::Network(_)));
        assert!(error.to_string().starts_with("the connection failed"));
    }

    #[test]
    fn the_reply_must_continue_at_the_byte_asked_for() {
        let head = |status, range: Option<&str>, length| Head {
            status,
            content_range: range.map(str::to_owned),
            content_length: length,
        };
        assert_eq!(
            start_of(&head(206, Some("bytes 5-9/10"), Some(5)), 5, 10).unwrap(),
            5
        );
        assert!(start_of(&head(206, Some("bytes 5-9/11"), None), 5, 10).is_err());
        assert!(start_of(&head(206, None, None), 5, 10).is_err());
        assert_eq!(start_of(&head(200, None, Some(10)), 5, 10).unwrap(), 0);
        assert_eq!(start_of(&head(200, None, None), 5, 10).unwrap(), 0);
        assert!(start_of(&head(200, None, Some(9)), 0, 10).is_err());
        assert!(matches!(
            start_of(&head(416, None, None), 5, 10),
            Err(FetchError::Status(416))
        ));
    }

    #[test]
    fn errors_are_described_in_words() {
        let words: Vec<String> = [
            FetchError::Cancelled,
            FetchError::Stalled,
            FetchError::Network("the connection closed".into()),
            FetchError::UnexpectedReply,
            FetchError::Corrupt,
            FetchError::File(std::io::Error::other("x")),
        ]
        .iter()
        .map(ToString::to_string)
        .collect();
        assert_eq!(
            words,
            [
                "the download was cancelled",
                "the download stopped receiving data",
                "the connection closed",
                "the server sent an unexpected reply",
                "the downloaded file was damaged",
                "the file could not be written: x"
            ]
        );
    }

    /// Run with `cargo test -- --ignored`: downloads the small voice detection model from
    /// its real host over HTTPS, then again from the middle, which checks that the host's
    /// redirect keeps the `Range` and that the pinned checksum is right.
    #[test]
    #[ignore = "uses the network"]
    fn the_real_host_resumes_through_its_redirect() {
        use crate::system::models::{Role, catalog};
        let model = catalog()
            .iter()
            .find(|m| m.role == Role::VoiceDetection)
            .unwrap();
        let expected = Expected {
            url: &model.url,
            bytes: model.bytes,
            sha256: &model.sha256,
        };
        let dir = TempFolder::new("fetch-real");
        let part = dir.join("p");
        let cancel = Cancel::default();
        block_on(fetch(
            &Client::secure(),
            expected,
            &part,
            &cancel,
            &mut |_| {},
        ))
        .unwrap();
        std::fs::File::options()
            .write(true)
            .open(&part)
            .unwrap()
            .set_len(300_000)
            .unwrap();
        let mut first = None;
        block_on(fetch(
            &Client::secure(),
            expected,
            &part,
            &cancel,
            &mut |n| {
                first.get_or_insert(n);
            },
        ))
        .unwrap();
        assert!(first.unwrap() > 300_000, "continued, did not start over");
        assert_eq!(std::fs::metadata(&part).unwrap().len(), model.bytes);
    }
}
