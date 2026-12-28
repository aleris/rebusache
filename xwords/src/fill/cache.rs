/*!
Collision-free, memory-bounded caches for partial word lookups.
*/

use std::cmp::Reverse;

use rustc_hash::FxHashMap;

use crate::trie::Trie;

const DEFAULT_MAX_WORDS_CACHE_ENTRIES: usize = 100_000;
const DEFAULT_MAX_VIABLE_CACHE_ENTRIES: usize = 300_000;

#[derive(Clone)]
pub struct CachedWords {
    words_cache: FxHashMap<Vec<char>, Vec<(String, u16)>>,
    max_entries: usize,
}

impl Default for CachedWords {
    fn default() -> Self {
        Self::with_capacity(DEFAULT_MAX_WORDS_CACHE_ENTRIES)
    }
}

impl CachedWords {
    pub fn with_capacity(max_entries: usize) -> Self {
        CachedWords {
            words_cache: FxHashMap::default(),
            max_entries,
        }
    }

    pub fn clear(&mut self) {
        self.words_cache.clear();
    }

    pub fn words_scored(&mut self, pattern: &[char], trie: &Trie) -> &[(String, u16)] {
        if !self.words_cache.contains_key(pattern) {
            if self.words_cache.len() >= self.max_entries {
                self.words_cache.clear();
            }
            let mut found = trie.words_scored(pattern);
            found.sort_unstable_by(|a, b| Reverse(a.1).cmp(&Reverse(b.1)).then_with(|| a.0.cmp(&b.0)));
            self.words_cache.insert(pattern.to_vec(), found);
        }
        self.words_cache
            .get(pattern)
            .expect("entry just inserted or verified present")
    }
}

#[derive(Clone)]
pub struct CachedIsViable {
    is_viable_cache: FxHashMap<Vec<char>, bool>,
    max_entries: usize,
}

impl Default for CachedIsViable {
    fn default() -> Self {
        Self::with_capacity(DEFAULT_MAX_VIABLE_CACHE_ENTRIES)
    }
}

impl CachedIsViable {
    pub fn with_capacity(max_entries: usize) -> Self {
        CachedIsViable {
            is_viable_cache: FxHashMap::default(),
            max_entries,
        }
    }

    pub fn clear(&mut self) {
        self.is_viable_cache.clear();
    }

    pub fn is_viable(&mut self, pattern: &[char], trie: &Trie) -> bool {
        if let Some(&cached) = self.is_viable_cache.get(pattern) {
            return cached;
        }
        if self.is_viable_cache.len() >= self.max_entries {
            self.is_viable_cache.clear();
        }
        let viable = trie.is_viable(pattern);
        self.is_viable_cache.insert(pattern.to_vec(), viable);
        viable
    }
}
