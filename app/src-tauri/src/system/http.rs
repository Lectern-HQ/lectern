//! Downloading over HTTPS, asynchronously: the caller awaits the reply and each chunk of
//! its body, so it can stop waiting the moment the user presses Cancel. Also short JSON
//! requests, such as renewing a licence.
//!
//! Only HTTPS is allowed (`Client::secure`); certificates are checked against the
//! system's trusted roots. The client is the one the updater uses (`reqwest` with
//! `rustls`), so the app holds one HTTP stack. Error words never contain a link: the site
//! may redirect to a signed address, and signed addresses are never shown or logged.

use std::time::Duration;

/// Longest wait for the connection, including the TLS handshake.
pub const CONNECT_LIMIT: Duration = Duration::from_secs(30);
/// Longest wait for the next bytes of the reply, its headers included.
const READ_TIMEOUT: Duration = Duration::from_secs(60);
/// The same wait, for a caller that sets it itself. Shorter in tests; on Windows less so: it
/// takes about two seconds there to report a refused connection.
pub const IDLE_LIMIT: Duration = if cfg!(all(test, windows)) {
    Duration::from_secs(5)
} else if cfg!(test) {
    Duration::from_secs(1)
} else {
    READ_TIMEOUT
};
/// Upper bound for a whole download, so a connection that hangs forever cannot keep the
/// download waiting forever. A download stopped by it resumes on the next try.
const WHOLE_DOWNLOAD_LIMIT: Duration = Duration::from_secs(6 * 60 * 60);
/// Redirects followed at most (the model host sends one, to its file store).
const MAX_REDIRECTS: usize = 5;
/// Longest wait for a whole short request, such as renewing a licence.
const SHORT_REQUEST_LIMIT: Duration = Duration::from_secs(20);
/// The most bytes read from a short request's reply; a licence key is far smaller.
const MAX_SHORT_REPLY: usize = 16 * 1024;

/// Makes requests with the app's settings.
pub struct Client(reqwest::Client);

impl Client {
    /// The client the app uses: HTTPS only.
    pub fn secure() -> Self {
        Self::with_https_only(true)
    }

    /// A client that also allows plain HTTP, for tests against a local server.
    #[cfg(test)]
    pub fn plain() -> Self {
        Self::with_https_only(false)
    }

    /// A client with every setting above; `https_only` is false only in tests.
    fn with_https_only(https_only: bool) -> Self {
        // rustls needs its crypto provider chosen once; the updater chooses the same one.
        // Already chosen is fine.
        drop(rustls::crypto::ring::default_provider().install_default());
        let client = reqwest::Client::builder()
            .https_only(https_only)
            .redirect(reqwest::redirect::Policy::limited(MAX_REDIRECTS))
            .connect_timeout(CONNECT_LIMIT)
            .read_timeout(READ_TIMEOUT)
            .timeout(WHOLE_DOWNLOAD_LIMIT)
            // The crate's name, from Cargo.toml, so the name is not written here again.
            .user_agent(env!("CARGO_PKG_NAME"))
            .build()
            .expect("the HTTPS client is built from settings that are always valid");
        Self(client)
    }

    /// Asks for `url` from byte `from` (0 for the whole file) and waits for the reply's
    /// head; the body is read from the returned [`Reply`]. Fails with why, in words
    /// without any link.
    pub async fn get_from(&self, url: &str, from: u64) -> Result<Reply, String> {
        let mut request = self.0.get(url);
        if from > 0 {
            request = request.header(reqwest::header::RANGE, format!("bytes={from}-"));
        }
        request.send().await.map(Reply).map_err(|e| describe(&e))
    }

    /// Sends `body` as JSON to `url` and reads the whole reply, at most
    /// [`MAX_SHORT_REPLY`] bytes, within [`SHORT_REQUEST_LIMIT`]. Fails with why, in words
    /// without any link.
    pub async fn post_json(&self, url: &str, body: &serde_json::Value) -> Result<Answer, String> {
        let request = self
            .0
            .post(url)
            .timeout(SHORT_REQUEST_LIMIT)
            .header(reqwest::header::CONTENT_TYPE, "application/json")
            .body(body.to_string());
        let mut reply = request.send().await.map(Reply).map_err(|e| describe(&e))?;
        let mut bytes = Vec::new();
        while let Some(chunk) = reply.next().await? {
            bytes.extend(chunk);
            if bytes.len() > MAX_SHORT_REPLY {
                return Err("the server's reply was too long".into());
            }
        }
        Ok(Answer {
            status: reply.head().status,
            body: bytes,
        })
    }
}

/// A short request's whole reply.
#[derive(Debug, PartialEq, Eq)]
pub struct Answer {
    /// The HTTP status, for example 200.
    pub status: u16,
    /// The reply's body.
    pub body: Vec<u8>,
}

/// A reply whose head has arrived; its body is read chunk by chunk.
pub struct Reply(reqwest::Response);

impl Reply {
    /// The parts of the head a resumed download needs.
    pub fn head(&self) -> Head {
        Head {
            status: self.0.status().as_u16(),
            content_range: self.header(reqwest::header::CONTENT_RANGE),
            // The header as sent: reqwest's own length counts down as the body is read.
            content_length: self
                .header(reqwest::header::CONTENT_LENGTH)
                .and_then(|v| v.parse().ok()),
        }
    }

    /// The header `name`, if the server sent it as text.
    fn header(&self, name: reqwest::header::HeaderName) -> Option<String> {
        let value = self.0.headers().get(name)?;
        value.to_str().ok().map(str::to_owned)
    }

    /// The next bytes of the body, or `None` once it is complete. Fails with why, in words
    /// without any link.
    pub async fn next(&mut self) -> Result<Option<Vec<u8>>, String> {
        self.0
            .chunk()
            .await
            .map(|chunk| chunk.map(|bytes| bytes.to_vec()))
            .map_err(|e| describe(&e))
    }
}

/// The parts of a reply's headers a resumed download needs.
#[derive(Debug, PartialEq, Eq)]
pub struct Head {
    /// The HTTP status, for example 206 for part of a file.
    pub status: u16,
    /// `Content-Range`, for example `bytes 100-999/1000`.
    pub content_range: Option<String>,
    /// `Content-Length`: the bytes in this reply.
    pub content_length: Option<u64>,
}

/// A request error in words for the user, without the link it was for: the error's own
/// words name the link, so only its kind is used.
fn describe(error: &reqwest::Error) -> String {
    let words = if error.is_timeout() {
        "the connection timed out"
    } else if error.is_redirect() {
        "the server sent the download elsewhere too many times"
    } else if error.is_builder() && error.url().is_some_and(|u| u.scheme() == "http") {
        "the server offered an insecure link"
    } else if caused_by::<rustls::Error>(error) {
        "the server's identity could not be checked"
    } else if error.is_connect() {
        "the connection failed: the server could not be reached"
    } else {
        "the connection failed"
    };
    words.into()
}

/// Whether `error`, or an error behind it, is an `E`.
fn caused_by<E: std::error::Error + 'static>(error: &(dyn std::error::Error + 'static)) -> bool {
    let mut cause = Some(error);
    while let Some(e) = cause {
        if e.is::<E>() {
            return true;
        }
        cause = e.source();
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::server::{Behaviour, Server};

    /// The head and the whole body of a GET of `url` from byte `from`, or why it failed.
    fn get(client: &Client, url: &str, from: u64) -> Result<(Head, Vec<u8>), String> {
        tauri::async_runtime::block_on(async {
            let mut reply = client.get_from(url, from).await?;
            let mut body = Vec::new();
            while let Some(bytes) = reply.next().await? {
                body.extend(bytes);
            }
            Ok((reply.head(), body))
        })
    }

    #[test]
    fn a_whole_file_arrives_with_its_head() {
        let server = Server::serving(b"hello world".to_vec());
        let (head, body) = get(&Client::plain(), &server.url(), 0).unwrap();
        let whole = Head {
            status: 200,
            content_range: None,
            content_length: Some(11),
        };
        assert_eq!(head, whole);
        assert_eq!(body, b"hello world");
    }

    #[test]
    fn a_resumed_download_asks_for_the_rest_only() {
        let server = Server::serving(b"hello world".to_vec());
        let (head, body) = get(&Client::plain(), &server.url(), 6).unwrap();
        assert_eq!(head.status, 206);
        assert_eq!(head.content_range.as_deref(), Some("bytes 6-10/11"));
        assert_eq!(body, b"world");
    }

    #[test]
    fn the_app_refuses_plain_http() {
        let server = Server::serving(b"x".to_vec());
        let refused = get(&Client::secure(), &server.url(), 0).unwrap_err();
        assert_eq!(refused, "the server offered an insecure link");
    }

    #[test]
    fn a_closed_port_or_a_bad_link_fails_without_naming_the_link() {
        for url in [Server::closed_url(), "https://x/?sig=1 not a link".into()] {
            let why = get(&Client::plain(), &url, 0).unwrap_err();
            assert!(why.starts_with("the connection failed"), "{why}");
            assert!(!why.contains("127.0.0.1") && !why.contains("sig"), "{why}");
        }
    }

    #[test]
    fn a_short_request_sends_its_json_and_reads_the_reply() {
        let server = Server::new(b"{\"key\":\"k\"}".to_vec(), Behaviour::Answer(409));
        let sent = serde_json::json!({"licenceId": "sub_1"});
        let answer =
            tauri::async_runtime::block_on(Client::plain().post_json(&server.url(), &sent));
        let whole = Answer {
            status: 409,
            body: b"{\"key\":\"k\"}".to_vec(),
        };
        assert_eq!(answer, Ok(whole));
        assert_eq!(server.bodies(), [sent.to_string()]);
    }

    #[test]
    fn a_short_request_stops_at_a_reply_that_is_too_long() {
        let server = Server::new(vec![b'x'; MAX_SHORT_REPLY + 1], Behaviour::Answer(200));
        let sent = serde_json::json!({});
        let answer =
            tauri::async_runtime::block_on(Client::plain().post_json(&server.url(), &sent));
        assert_eq!(answer, Err("the server's reply was too long".into()));
        let refused =
            tauri::async_runtime::block_on(Client::secure().post_json(&server.url(), &sent));
        assert_eq!(refused, Err("the server offered an insecure link".into()));
    }

    /// An error with another one behind it, as a request error has its TLS error.
    #[derive(Debug)]
    struct Outer(std::fmt::Error);

    impl std::fmt::Display for Outer {
        fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            f.write_str("outer")
        }
    }

    impl std::error::Error for Outer {
        fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
            Some(&self.0)
        }
    }

    #[test]
    fn a_cause_is_found_behind_an_error() {
        assert!(caused_by::<std::fmt::Error>(&Outer(std::fmt::Error)));
        assert!(!caused_by::<rustls::Error>(&Outer(std::fmt::Error)));
    }
}
