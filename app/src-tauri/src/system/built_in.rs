//! Lists built into the app as JSON (the models, the shared lists in `app/shared`): parsed
//! once, the first time they are used. The one place this is done.

use serde::de::DeserializeOwned;

/// Parses `json`, the file `name` built into the app. A file that does not parse is a
/// mistake in the app itself, caught by its tests, so it stops the app with the file's
/// name.
pub fn parse<T: DeserializeOwned>(json: &str, name: &str) -> T {
    serde_json::from_str(json).unwrap_or_else(|e| panic!("{name} is not valid: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_valid_file_is_parsed() {
        let list: Vec<u8> = parse("[1, 2]", "list.json");
        assert_eq!(list, [1, 2]);
    }

    #[test]
    #[should_panic(expected = "list.json is not valid")]
    fn an_invalid_file_names_itself() {
        let _: Vec<u8> = parse("[1,", "list.json");
    }
}
