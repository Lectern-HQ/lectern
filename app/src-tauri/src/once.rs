//! Keeping each item of a list once, in the order first seen: the one way Lectern drops
//! repeats (browser ids, History's folders, a transcript found in two folders).

/// `items` with each one kept once, where it first appears.
pub fn each_once<T: PartialEq + Clone>(items: impl IntoIterator<Item = T>) -> Vec<T> {
    each_once_by(items, T::clone)
}

/// `items` with each one whose `key` was not seen before, where it first appears.
pub fn each_once_by<T, K: PartialEq>(
    items: impl IntoIterator<Item = T>,
    key: impl Fn(&T) -> K,
) -> Vec<T> {
    let mut seen: Vec<K> = Vec::new();
    items
        .into_iter()
        .filter(|item| {
            let k = key(item);
            let new = !seen.contains(&k);
            if new {
                seen.push(k);
            }
            new
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_item_with_a_new_key_is_kept_where_it_first_appears() {
        let kept = each_once_by([(1, "a"), (2, "b"), (1, "c")], |(key, _)| *key);
        assert_eq!(kept, [(1, "a"), (2, "b")]);
    }

    #[test]
    fn each_item_is_kept_once_where_it_first_appears() {
        assert_eq!(each_once(["b", "a", "b", "c", "a"]), ["b", "a", "c"]);
        assert!(each_once(Vec::<u8>::new()).is_empty());
    }
}
