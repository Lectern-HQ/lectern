//! Reading what a tool or the system says: its last line, a full disk, a phrase, and
//! shortening the signed links in it. Plain text only; running the tool is `process`.

/// What the operating system says when the disk is full, in lower case: macOS and Linux,
/// then Windows.
const DISK_FULL: &[&str] = &[
    "no space left on device",
    "there is not enough space on the disk",
];

/// The last `max` bytes of `text`, cut at a character boundary.
pub fn keep_end(text: &str, max: usize) -> String {
    let start = text.len().saturating_sub(max);
    let start = (start..=text.len())
        .find(|i| text.is_char_boundary(*i))
        .unwrap_or(text.len());
    text[start..].to_owned()
}

/// Removes everything after `?` in links: signed links work like short-lived passwords
/// and must never be shown or logged.
pub fn shorten_links(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut in_query = false;
    for c in text.chars() {
        if in_query {
            if c.is_whitespace() || c == '"' || c == '\'' {
                in_query = false;
                out.push(c);
            }
        } else if c == '?' {
            in_query = true;
            out.push_str("?…");
        } else {
            out.push(c);
        }
    }
    out
}

/// The last non-empty line of a tool's error output, links shortened.
pub fn last_line(stderr: &str) -> String {
    let line = stderr
        .lines()
        .rev()
        .find(|l| !l.trim().is_empty())
        .unwrap_or("no reason given")
        .trim();
    shorten_links(line)
}

/// Whether `text` (a tool's error output or an error message) says the disk is full.
pub fn says_disk_full(text: &str) -> bool {
    mentions_any(text, DISK_FULL)
}

/// Whether `text` contains one of `phrases`, ignoring case. `phrases` are lower case. The
/// one way the app recognises what a tool or the system says.
pub fn mentions_any(text: &str, phrases: &[&str]) -> bool {
    let lower = text.to_lowercase();
    phrases.iter().any(|phrase| lower.contains(phrase))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn link_queries_are_cut_up_to_the_next_space_or_quote() {
        assert_eq!(
            shorten_links("a https://x/y?s=1 b 'https://z?k=2' c"),
            "a https://x/y?… b 'https://z?…' c"
        );
    }

    #[test]
    fn the_last_line_is_the_reason() {
        assert_eq!(
            last_line("x\nERROR: 403 https://a/b?sig=1\n\n"),
            "ERROR: 403 https://a/b?…"
        );
        assert_eq!(last_line(""), "no reason given");
    }

    #[test]
    fn only_the_end_of_long_output_is_kept() {
        assert_eq!(keep_end("abcdef", 3), "def");
        assert_eq!(keep_end("ab", 5), "ab");
        assert_eq!(keep_end("aéb", 2), "b");
    }
}
