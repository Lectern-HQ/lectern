//! A tiny HTTP server on 127.0.0.1 for the download and licence tests. It serves one file,
//! honours `Range: bytes=N-` like a real file host, can misbehave in the ways a download
//! must survive, and keeps the body of each request.

use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::Arc;

use parking_lot::Mutex;
use std::time::Duration;

/// How the server answers.
#[derive(Clone, Copy, Debug)]
pub(crate) enum Behaviour {
    /// Like a real file host: the whole file, or the rest of it for a `Range`.
    Normal,
    /// Always the whole file with 200, even when a `Range` was asked for.
    IgnoreRange,
    /// A 206 whose `Content-Range` starts at the wrong byte.
    WrongRange,
    /// Sends this many bytes of the body, then nothing more for a long time.
    StallAfter(usize),
    /// Only this status, with no body.
    Status(u16),
    /// This status, with the whole file as its body.
    Answer(u16),
}

/// The server; it runs until the test process ends.
pub(crate) struct Server {
    /// The port it listens on.
    port: u16,
    /// What each request asked, in order.
    requests: Arc<Mutex<Vec<Asked>>>,
}

/// What one request asked.
#[derive(Clone, Debug)]
struct Asked {
    /// Its `Range` header, if any.
    range: Option<String>,
    /// Its body, as text.
    body: String,
}

impl Server {
    /// A well-behaved server for `body`.
    pub(crate) fn serving(body: Vec<u8>) -> Self {
        Self::new(body, Behaviour::Normal)
    }

    /// A server for `body` that answers as `behaviour` says.
    pub(crate) fn new(body: Vec<u8>, behaviour: Behaviour) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let requests = Arc::new(Mutex::new(Vec::new()));
        let seen = requests.clone();
        let body = Arc::new(body);
        std::thread::spawn(move || {
            for stream in listener.incoming().map_while(Result::ok) {
                let (body, seen) = (body.clone(), seen.clone());
                std::thread::spawn(move || answer(stream, &body, behaviour, &seen));
            }
        });
        Self { port, requests }
    }

    /// The file's link.
    pub(crate) fn url(&self) -> String {
        format!("http://127.0.0.1:{}/model.bin", self.port)
    }

    /// The `Range` header of each request so far.
    pub(crate) fn ranges(&self) -> Vec<Option<String>> {
        self.requests
            .lock()
            .iter()
            .map(|r| r.range.clone())
            .collect()
    }

    /// The body of each request so far.
    pub(crate) fn bodies(&self) -> Vec<String> {
        self.requests
            .lock()
            .iter()
            .map(|r| r.body.clone())
            .collect()
    }

    /// A link to a port nothing listens on.
    pub(crate) fn closed_url() -> String {
        let port = TcpListener::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap()
            .port();
        format!("http://127.0.0.1:{port}/model.bin")
    }
}

/// Reads one request from `stream` and answers it.
fn answer(mut stream: TcpStream, body: &[u8], behaviour: Behaviour, seen: &Mutex<Vec<Asked>>) {
    let asked = read_request(&mut stream);
    let range = asked.range.clone();
    seen.lock().push(asked);
    let from = range
        .as_deref()
        .and_then(|r| r.strip_prefix("bytes="))
        .and_then(|r| r.strip_suffix('-'))
        .and_then(|n| n.parse::<usize>().ok());
    let total = body.len();
    let (status, extra, part) = match (behaviour, from) {
        (Behaviour::Status(code), _) => (code, String::new(), &body[..0]),
        (Behaviour::Answer(code), _) => (code, String::new(), body),
        (Behaviour::WrongRange, Some(_)) => (
            206,
            format!("Content-Range: bytes 0-{}/{total}\r\n", total - 1),
            body,
        ),
        (Behaviour::Normal | Behaviour::StallAfter(_), Some(n)) => (
            206,
            format!("Content-Range: bytes {n}-{}/{total}\r\n", total - 1),
            &body[n..],
        ),
        _ => (200, String::new(), body),
    };
    let head = format!(
        "HTTP/1.1 {status} X\r\nContent-Length: {}\r\n{extra}Connection: close\r\n\r\n",
        part.len()
    );
    let _ = stream.write_all(head.as_bytes());
    if let Behaviour::StallAfter(n) = behaviour {
        let _ = stream.write_all(&part[..n.min(part.len())]);
        let _ = stream.flush();
        std::thread::sleep(Duration::from_secs(30));
        return;
    }
    let _ = stream.write_all(part);
}

/// The request's `Range` header and body, after reading the whole request.
fn read_request(stream: &mut TcpStream) -> Asked {
    let mut head = Vec::new();
    let mut byte = [0; 1];
    while !head.ends_with(b"\r\n\r\n") && matches!(stream.read(&mut byte), Ok(1)) {
        head.push(byte[0]);
    }
    let head = String::from_utf8_lossy(&head).into_owned();
    let length = header(&head, "content-length").and_then(|n| n.parse().ok());
    let mut body = vec![0; length.unwrap_or(0)];
    let _ = stream.read_exact(&mut body);
    Asked {
        range: header(&head, "range"),
        body: String::from_utf8_lossy(&body).into_owned(),
    }
}

/// The header `name` in a request's `head`, if it is there.
fn header(head: &str, name: &str) -> Option<String> {
    head.lines().find_map(|line| {
        let (key, value) = line.split_once(':')?;
        key.eq_ignore_ascii_case(name)
            .then(|| value.trim().to_owned())
    })
}
