//! SHA-256, computed by `ring`, which uses the processor's SHA instructions where it has
//! them (Apple Silicon, recent Intel and AMD). Checking the 1.6 GB speech model takes
//! under a second that way, against about five with a plain software hash. `ring` is
//! already built into the app for TLS and the licence signatures, so nothing new is built.

use std::io::{self, Read};

use ring::digest::{Context, SHA256};

use super::process::Cancel;

/// Bytes read at a time by [`hash_start`].
const HASH_CHUNK: usize = 1024 * 1024;

/// A SHA-256 being computed, fed a part at a time.
#[derive(Clone)]
pub struct Sha256(Context);

impl Default for Sha256 {
    fn default() -> Self {
        Self(Context::new(&SHA256))
    }
}

impl Sha256 {
    /// A hash of nothing yet.
    pub fn new() -> Self {
        Self::default()
    }

    /// Adds `bytes` to what is hashed.
    pub fn update(&mut self, bytes: &[u8]) {
        self.0.update(bytes);
    }

    /// The hash of everything added, in lower case hex.
    pub fn hex(self) -> String {
        self.0
            .finish()
            .as_ref()
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect()
    }
}

/// Adds the first `bytes` bytes of `reader` to `hasher`, a chunk at a time, and stops at
/// once on Cancel, with `None`. Returns how many it added: fewer when `reader` ends first.
pub fn hash_start(
    reader: &mut impl Read,
    bytes: u64,
    hasher: &mut Sha256,
    cancel: &Cancel,
) -> io::Result<Option<u64>> {
    let mut left = bytes;
    let mut buffer = vec![0; HASH_CHUNK];
    while left > 0 {
        if cancel.is_cancelled() {
            return Ok(None);
        }
        let n = reader.read(&mut buffer)?;
        if n == 0 {
            break;
        }
        let n = n.min(left as usize);
        hasher.update(&buffer[..n]);
        left -= n as u64;
    }
    Ok(Some(bytes - left))
}

/// The SHA-256 of `bytes`, in lower case hex, for the tests' stand-in files.
#[cfg(test)]
pub fn hex_of(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    hasher.hex()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_hash_is_the_standard_sha256_in_lower_case_hex() {
        assert_eq!(
            hex_of(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert_eq!(
            hex_of(b""),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );
    }

    #[test]
    fn hashing_in_parts_gives_the_hash_of_the_whole() {
        let mut hasher = Sha256::new();
        hasher.update(b"a");
        hasher.update(b"bc");
        assert_eq!(hasher.hex(), hex_of(b"abc"));
    }
}
