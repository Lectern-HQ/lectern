//! Downloading over HTTPS on a thread of its own, so the caller can stop waiting the
//! moment the user presses Cancel, even while a read is blocked on a slow network.
//!
//! Only HTTPS is allowed (`Client::secure`); certificates are checked against the
//! system's trusted roots. The client is the one the updater uses (`reqwest` with
//! `rustls`), so the app holds one HTTP stack. Error words never contain a link: the site
//! may redirect to a signed address, and signed addresses are never shown or logged.

use std::sync::mpsc::{Receiver, SyncSender, sync_channel};
use std::time::Duration;

/// Longest wait for the connection, including the TLS handshake.
const CONNECT_TIMEOUT: Duration = Duration::from_secs(30);
/// Longest wait for the next bytes of the reply, its headers included.
const READ_TIMEOUT: Duration = Duration::from_secs(60);
/// Upper bound for a whole download, so a connection that hangs forever cannot keep its
/// thread alive forever. A download stopped by it resumes on the next try.
const WHOLE_DOWNLOAD_LIMIT: Duration = Duration::from_secs(6 * 60 * 60);
/// Redirects followed at most (the model host sends one, to its file store).
const MAX_REDIRECTS: usize = 5;
/// Chunks waiting for the caller at most, so a slow disk slows the download instead of
/// filling memory.
const QUEUE: usize = 8;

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
            .connect_timeout(CONNECT_TIMEOUT)
            .read_timeout(READ_TIMEOUT)
            .timeout(WHOLE_DOWNLOAD_LIMIT)
            // The crate's name, from Cargo.toml, so the name is not written here again.
            .user_agent(env!("CARGO_PKG_NAME"))
            .build()
            .expect("the HTTPS client is built from settings that are always valid");
        Self(client)
    }

    /// Starts downloading `url` from byte `from` (0 for the whole file) on its own thread.
    /// The reply arrives on the returned receiver: `Head` first, then `Data` until `End`,
    /// or `Failed` at any point. Dropping the receiver stops the thread after its current
    /// read.
    pub fn get_from(&self, url: &str, from: u64) -> Receiver<Message> {
        let (sender, receiver) = sync_channel(QUEUE);
        let mut request = self.0.get(url);
        if from > 0 {
            request = request.header(reqwest::header::RANGE, format!("bytes={from}-"));
        }
        std::thread::spawn(move || tauri::async_runtime::block_on(stream(request, &sender)));
        receiver
    }
}

/// What the download thread sends.
#[derive(Debug, PartialEq, Eq)]
pub enum Message {
    /// The reply's status and the headers that say which bytes follow.
    Head(Head),
    /// The next bytes of the body.
    Data(Vec<u8>),
    /// The body is complete.
    End,
    /// The download stopped; why, in words without any link.
    Failed(String),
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

/// Sends the request, then the reply's head, then its body in chunks, until the body ends
/// or the caller stops listening.
async fn stream(request: reqwest::RequestBuilder, sender: &SyncSender<Message>) {
    let mut reply = match request.send().await {
        Ok(reply) => reply,
        Err(e) => return drop(sender.send(Message::Failed(describe(&e)))),
    };
    let head = Head {
        status: reply.status().as_u16(),
        content_range: reply
            .headers()
            .get(reqwest::header::CONTENT_RANGE)
            .and_then(|v| v.to_str().ok())
            .map(str::to_owned),
        content_length: reply.content_length(),
    };
    if sender.send(Message::Head(head)).is_err() {
        return;
    }
    loop {
        let message = match reply.chunk().await {
            Ok(Some(bytes)) => Message::Data(bytes.to_vec()),
            Ok(None) => Message::End,
            Err(e) => Message::Failed(describe(&e)),
        };
        let last = !matches!(message, Message::Data(_));
        if sender.send(message).is_err() || last {
            return;
        }
    }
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
    use crate::testing::server::Server;

    /// Every message for a GET of `url` from byte `from`, until the thread ends.
    fn messages(client: &Client, url: &str, from: u64) -> Vec<Message> {
        client.get_from(url, from).into_iter().collect()
    }

    #[test]
    fn a_whole_file_arrives_as_head_data_and_end() {
        let server = Server::serving(b"hello world".to_vec());
        let got = messages(&Client::plain(), &server.url(), 0);
        assert_eq!(
            got[0],
            Message::Head(Head {
                status: 200,
                content_range: None,
                content_length: Some(11)
            })
        );
        let body: Vec<u8> = got
            .iter()
            .filter_map(|m| match m {
                Message::Data(d) => Some(d.clone()),
                _ => None,
            })
            .flatten()
            .collect();
        assert_eq!(body, b"hello world");
        assert_eq!(got.last(), Some(&Message::End));
    }

    #[test]
    fn a_resumed_download_asks_for_the_rest_only() {
        let server = Server::serving(b"hello world".to_vec());
        let got = messages(&Client::plain(), &server.url(), 6);
        assert_eq!(
            got[0],
            Message::Head(Head {
                status: 206,
                content_range: Some("bytes 6-10/11".into()),
                content_length: Some(5)
            })
        );
        assert_eq!(got[1], Message::Data(b"world".to_vec()));
    }

    #[test]
    fn the_app_refuses_plain_http() {
        let server = Server::serving(b"x".to_vec());
        let got = messages(&Client::secure(), &server.url(), 0);
        assert_eq!(
            got,
            [Message::Failed(
                "the server offered an insecure link".into()
            )]
        );
    }

    #[test]
    fn a_closed_port_fails_without_naming_the_link() {
        let url = Server::closed_url();
        let got = messages(&Client::plain(), &url, 0);
        let [Message::Failed(why)] = got.as_slice() else {
            panic!("{got:?}")
        };
        assert!(why.starts_with("the connection failed"), "{why}");
        assert!(!why.contains("127.0.0.1"), "{why}");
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
    fn a_cause_is_found_behind_an_error_and_a_bad_link_names_no_link() {
        assert!(caused_by::<std::fmt::Error>(&Outer(std::fmt::Error)));
        assert!(!caused_by::<rustls::Error>(&Outer(std::fmt::Error)));
        let bad_link = Client::plain()
            .get_from("https://x/?sig=1 not a link", 0)
            .recv()
            .unwrap();
        let Message::Failed(why) = bad_link else {
            panic!("{bad_link:?}")
        };
        assert!(why.starts_with("the connection failed"), "{why}");
        assert!(!why.contains("sig") && !why.contains("x/"), "{why}");
    }
}
