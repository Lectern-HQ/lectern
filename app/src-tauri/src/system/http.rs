//! Downloading over HTTPS on a thread of its own, so the caller can stop waiting the
//! moment the user presses Cancel, even while a read is blocked on a slow network.
//!
//! Only HTTPS is allowed (`Client::secure`); the certificates are checked against the
//! roots built into the app. Error words never contain a link: the site may redirect to a
//! signed address, and signed addresses are never shown or logged.

use std::io::Read;
use std::sync::mpsc::{Receiver, SyncSender, sync_channel};
use std::time::Duration;

/// Longest wait for the connection, including the TLS handshake.
const CONNECT_TIMEOUT: Duration = Duration::from_secs(30);
/// Longest wait for the reply's headers once the request is sent.
const REPLY_TIMEOUT: Duration = Duration::from_secs(60);
/// Upper bound for a whole download, so a connection that hangs forever cannot keep its
/// thread alive forever. A download stopped by it resumes on the next try.
const WHOLE_DOWNLOAD_LIMIT: Duration = Duration::from_secs(6 * 60 * 60);
/// Redirects followed at most (the model host sends one, to its file store).
const MAX_REDIRECTS: u32 = 5;
/// Bytes read at a time.
const CHUNK: usize = 256 * 1024;
/// Chunks waiting for the caller at most, so a slow disk slows the download instead of
/// filling memory.
const QUEUE: usize = 8;

/// Makes requests with the app's settings.
pub struct Client(ureq::Agent);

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
        let config = ureq::Agent::config_builder()
            .https_only(https_only)
            .http_status_as_error(false)
            .max_redirects(MAX_REDIRECTS)
            .timeout_connect(Some(CONNECT_TIMEOUT))
            .timeout_recv_response(Some(REPLY_TIMEOUT))
            .timeout_global(Some(WHOLE_DOWNLOAD_LIMIT))
            // The crate's name, from Cargo.toml, so the name is not written here again.
            .user_agent(env!("CARGO_PKG_NAME"))
            .build();
        Self(ureq::Agent::new_with_config(config))
    }

    /// Starts downloading `url` from byte `from` (0 for the whole file) on its own thread.
    /// The reply arrives on the returned receiver: `Head` first, then `Data` until `End`,
    /// or `Failed` at any point. Dropping the receiver stops the thread after its current
    /// read.
    pub fn get_from(&self, url: &str, from: u64) -> Receiver<Message> {
        let (sender, receiver) = sync_channel(QUEUE);
        let mut request = self.0.get(url);
        if from > 0 {
            request = request.header("Range", format!("bytes={from}-"));
        }
        std::thread::spawn(move || match request.call() {
            Ok(reply) => stream(reply, &sender),
            Err(e) => drop(sender.send(Message::Failed(describe(&e)))),
        });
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

/// Sends the reply's head, then its body in chunks, until the body ends or the caller
/// stops listening.
fn stream(reply: ureq::http::Response<ureq::Body>, sender: &SyncSender<Message>) {
    let header = |name: &str| {
        reply
            .headers()
            .get(name)
            .and_then(|v| v.to_str().ok())
            .map(str::to_owned)
    };
    let head = Head {
        status: reply.status().as_u16(),
        content_range: header("content-range"),
        content_length: header("content-length").and_then(|v| v.parse().ok()),
    };
    if sender.send(Message::Head(head)).is_err() {
        return;
    }
    let mut body = reply.into_body().into_reader();
    loop {
        let mut chunk = vec![0; CHUNK];
        let message = match body.read(&mut chunk) {
            Ok(0) => Message::End,
            Ok(n) => {
                chunk.truncate(n);
                Message::Data(chunk)
            }
            Err(e) => Message::Failed(describe_io(&e)),
        };
        let last = !matches!(message, Message::Data(_));
        if sender.send(message).is_err() || last {
            return;
        }
    }
}

/// A request error in words for the user, without the link it was for.
fn describe(error: &ureq::Error) -> String {
    match error {
        ureq::Error::Io(e) => describe_io(e),
        ureq::Error::Timeout(_) => "the connection timed out".into(),
        ureq::Error::HostNotFound => "the server could not be found".into(),
        ureq::Error::RequireHttpsOnly(_) => "the server offered an insecure link".into(),
        ureq::Error::TooManyRedirects | ureq::Error::RedirectFailed => {
            "the server sent the download elsewhere too many times".into()
        }
        ureq::Error::Tls(_) | ureq::Error::Rustls(_) => {
            "the server's identity could not be checked".into()
        }
        _ => "the connection failed".into(),
    }
}

/// A network read error in words for the user. `io::Error`'s own words for a network
/// failure never contain a link.
fn describe_io(error: &std::io::Error) -> String {
    format!("the connection failed: {error}")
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

    #[test]
    fn request_errors_are_described_without_links() {
        assert_eq!(
            describe(&ureq::Error::HostNotFound),
            "the server could not be found"
        );
        assert_eq!(
            describe(&ureq::Error::TooManyRedirects),
            "the server sent the download elsewhere too many times"
        );
        assert_eq!(
            describe(&ureq::Error::Timeout(ureq::Timeout::Connect)),
            "the connection timed out"
        );
        assert_eq!(
            describe(&ureq::Error::BadUri("https://x/?sig=1".into())),
            "the connection failed"
        );
    }
}
