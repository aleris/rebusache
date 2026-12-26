/*!
A data structure that provides efficient lookup of partially filled words,
with runtime wordlist resolution and Romanian diacritics support.
*/

use rustc_hash::FxHashMap;
use serde::{Deserialize, Serialize};
use std::fs::File;
use std::io::ErrorKind::{InvalidInput, NotFound};
use std::io::{BufRead, BufReader, BufWriter, Error};
use std::path::{Path, PathBuf};
use std::fmt;

#[derive(Clone, Serialize, Deserialize)]
pub struct TrieNode {
    contents: Option<char>,
    children: FxHashMap<char, TrieNode>,
    is_terminal: bool,
}

impl TrieNode {
    fn insert(&mut self, word: &str) {
        let mut node = self;
        for ch in word.chars() {
            node = node.children.entry(ch).or_insert_with(|| TrieNode {
                contents: Some(ch),
                children: FxHashMap::default(),
                is_terminal: false,
            });
        }
        node.is_terminal = true;
    }

    fn display_helper(
        &self,
        f: &mut fmt::Formatter<'_>,
        depth: usize,
        first_child: bool,
    ) -> Result<(), fmt::Error> {
        if !first_child {
            for _ in 0..depth {
                write!(f, "\t")?;
            }
        } else {
            write!(f, "\t")?;
        }
        write!(f, "{}", self.contents.unwrap_or('*'))?;

        if self.is_terminal {
            write!(f, "'")?;
        }

        if self.children.is_empty() {
            return writeln!(f);
        }

        for (index, child) in self.children.values().enumerate() {
            child.display_helper(f, depth + 1, index == 0)?;
        }

        Ok(())
    }

    fn words(&self, pattern: &[char], partial: &mut String, result: &mut Vec<String>) {
        if let Some(ch) = self.contents {
            partial.push(ch);
        }

        if let Some((&first, rest)) = pattern.split_first() {
            if first == ' ' {
                for child in self.children.values() {
                    child.words(rest, partial, result);
                }
            } else if let Some(child) = self.children.get(&first) {
                child.words(rest, partial, result);
            }
        } else if self.is_terminal {
            result.push(partial.clone());
        }

        if self.contents.is_some() {
            partial.pop();
        }
    }

    pub fn is_viable(&self, pattern: &[char]) -> bool {
        match pattern.split_first() {
            None => self.is_terminal,
            Some((&c, rest)) => {
                if c == ' ' {
                    self.children.values().any(|child| child.is_viable(rest))
                } else {
                    self.children
                        .get(&c)
                        .is_some_and(|child| child.is_viable(rest))
                }
            }
        }
    }

    fn count_words(&self) -> usize {
        let self_count = usize::from(self.is_terminal);
        self_count + self.children.values().map(TrieNode::count_words).sum::<usize>()
    }

    fn collect_words(&self, partial: &mut String, out: &mut Vec<String>) {
        if let Some(ch) = self.contents {
            partial.push(ch);
        }
        if self.is_terminal {
            out.push(partial.clone());
        }
        for child in self.children.values() {
            child.collect_words(partial, out);
        }
        if self.contents.is_some() {
            partial.pop();
        }
    }
}

impl fmt::Display for TrieNode {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> Result<(), fmt::Error> {
        self.display_helper(f, 1, true)
    }
}

/// Normalizes a candidate word for crossword play.
///
/// - Converts to uppercase.
/// - Normalizes legacy Romanian cedilla forms (`Ş` -> `Ș`, `Ţ` -> `Ț`).
/// - When `fold_diacritics` is true, folds Romanian and common European diacritics to ASCII `A-Z`.
/// - Rejects words shorter than 2 characters or containing non-crossword characters
///   (such as spaces, hyphens, digits, or punctuation).
pub fn normalize_word(raw: &str, fold_diacritics: bool) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }

    let mut out = String::with_capacity(trimmed.len());
    for ch in trimmed.chars().flat_map(char::to_uppercase) {
        let mapped = if fold_diacritics {
            match ch {
                'A'..='Z' => ch,
                'Ă' | 'Â' | 'Ä' | 'Å' | 'Á' | 'À' => 'A',
                'Î' | 'Í' | 'Ì' | 'Ï' => 'I',
                'Ș' | 'Ş' => 'S',
                'Ț' | 'Ţ' => 'T',
                'É' | 'È' | 'Ê' | 'Ë' => 'E',
                'Ö' | 'Ó' | 'Ò' | 'Ô' => 'O',
                'Ü' | 'Ú' | 'Ù' | 'Û' => 'U',
                'Ç' => 'C',
                _ => return None,
            }
        } else {
            match ch {
                'A'..='Z' | 'Ă' | 'Â' | 'Î' | 'Ș' | 'Ț' => ch,
                // Normalize legacy cedilla characters to standard Romanian comma-below
                'Ş' => 'Ș',
                'Ţ' => 'Ț',
                // Fold rare foreign loanword accents to base ASCII letters so grids remain playable
                'Ä' | 'Å' | 'Á' | 'À' => 'A',
                'É' | 'È' | 'Ê' | 'Ë' => 'E',
                'Í' | 'Ì' | 'Ï' => 'I',
                'Ö' | 'Ó' | 'Ò' | 'Ô' => 'O',
                'Ü' | 'Ú' | 'Ù' | 'Û' => 'U',
                'Ç' => 'C',
                _ => return None,
            }
        };
        out.push(mapped);
    }

    if out.chars().count() < 2 {
        None
    } else {
        Some(out)
    }
}

#[derive(Serialize, Deserialize, Clone)]
pub struct Trie {
    pub root: TrieNode,
}

impl fmt::Display for Trie {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> Result<(), fmt::Error> {
        self.root.fmt(f)
    }
}

impl Trie {
    /// Loads a wordlist by name (e.g. `"ro_dex_080"`) or direct file path.
    ///
    /// Search order when `name_or_path` is not an existing file path:
    /// 1. `words_dir` (if provided)
    /// 2. `./words` (relative to current working directory)
    /// 3. `<exe_dir>/words` and `<exe_dir>/../words`
    /// 4. `<CARGO_MANIFEST_DIR>/words` (development fallback)
    pub fn load_with_options(
        name_or_path: &str,
        words_dir: Option<&Path>,
        fold_diacritics: bool,
    ) -> Result<Trie, Error> {
        let direct = Path::new(name_or_path);
        if direct.is_file() {
            return Trie::load_from_file(direct, fold_diacritics);
        }

        let mut search_dirs: Vec<PathBuf> = Vec::new();
        if let Some(dir) = words_dir {
            search_dirs.push(dir.to_path_buf());
        }
        search_dirs.push(PathBuf::from("words"));
        if let Ok(exe_path) = std::env::current_exe() {
            if let Some(exe_dir) = exe_path.parent() {
                search_dirs.push(exe_dir.join("words"));
                if let Some(parent) = exe_dir.parent() {
                    search_dirs.push(parent.join("words"));
                }
            }
        }
        if let Some(manifest_dir) = option_env!("CARGO_MANIFEST_DIR") {
            search_dirs.push(PathBuf::from(manifest_dir).join("words"));
        }

        let candidates: Vec<String> = if fold_diacritics {
            vec![
                format!("{}_ascii.bincode", name_or_path),
                format!("{}.txt", name_or_path),
                format!("{}.json", name_or_path),
                format!("{}.bincode", name_or_path),
            ]
        } else {
            vec![
                format!("{}.bincode", name_or_path),
                format!("{}.txt", name_or_path),
                format!("{}.json", name_or_path),
            ]
        };

        for dir in &search_dirs {
            for candidate in &candidates {
                let path = dir.join(candidate);
                if path.is_file() {
                    return Trie::load_from_file(&path, fold_diacritics);
                }
            }
        }

        Err(Error::new(
            NotFound,
            format!(
                "Could not find wordlist '{}' in any of: {:?}",
                name_or_path, search_dirs
            ),
        ))
    }

    /// Convenience loader using default search directories and preserving Romanian diacritics.
    pub fn load(name: &str) -> Result<Trie, Error> {
        Trie::load_with_options(name, None, false)
    }

    /// Loads a trie from a `.bincode`, `.txt`, or `.json` file.
    pub fn load_from_file(path: &Path, fold_diacritics: bool) -> Result<Trie, Error> {
        let extension = path
            .extension()
            .and_then(|e| e.to_str())
            .ok_or_else(|| Error::new(InvalidInput, format!("File {:?} has no extension", path)))?;

        match extension {
            "bincode" => {
                let file = File::open(path).map_err(|e| {
                    Error::new(e.kind(), format!("Could not open file {:?}: {}", path, e))
                })?;
                let reader = BufReader::new(file);
                let trie: Trie = bincode::deserialize_from(reader)
                    .map_err(|e| Error::new(InvalidInput, e.to_string()))?;

                let already_ascii = path
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .is_some_and(|s| s.ends_with("_ascii"));

                if fold_diacritics && !already_ascii {
                    Ok(trie.folded_ascii())
                } else {
                    Ok(trie)
                }
            }
            "txt" => {
                let file = File::open(path).map_err(|e| {
                    Error::new(e.kind(), format!("Could not open file {:?}: {}", path, e))
                })?;
                let words = Trie::load_words_from_text(&file, fold_diacritics);
                Ok(Trie::build(words))
            }
            "json" => {
                let file = File::open(path).map_err(|e| {
                    Error::new(e.kind(), format!("Could not open file {:?}: {}", path, e))
                })?;
                let words = Trie::load_words_from_json(&file, fold_diacritics)?;
                Ok(Trie::build(words))
            }
            ext => Err(Error::new(
                InvalidInput,
                format!("Unsupported wordlist format: {}", ext),
            )),
        }
    }

    /// Returns a new Trie with all words normalized and folded to ASCII A-Z.
    pub fn folded_ascii(&self) -> Trie {
        let mut all_words = Vec::new();
        let mut partial = String::with_capacity(16);
        self.root.collect_words(&mut partial, &mut all_words);
        let folded: Vec<String> = all_words
            .into_iter()
            .filter_map(|w| normalize_word(&w, true))
            .collect();
        Trie::build(folded)
    }

    pub fn build<I, S>(words: I) -> Trie
    where
        I: IntoIterator<Item = S>,
        S: AsRef<str>,
    {
        let mut root = TrieNode {
            contents: None,
            children: FxHashMap::default(),
            is_terminal: false,
        };

        for word in words {
            root.insert(word.as_ref());
        }

        Trie { root }
    }

    /// Compiles a `.txt` or `.json` wordlist into a `.bincode` trie file.
    pub fn build_bincode(
        input_path: &Path,
        out_dir: Option<&Path>,
        fold_diacritics: bool,
    ) -> Result<PathBuf, Error> {
        let file_stem = input_path
            .file_stem()
            .and_then(|s| s.to_str())
            .ok_or_else(|| Error::new(InvalidInput, "Input file has no valid stem"))?;

        let out_name = if fold_diacritics {
            format!("{}_ascii.bincode", file_stem)
        } else {
            format!("{}.bincode", file_stem)
        };

        let out_path = match out_dir {
            Some(dir) => dir.join(out_name),
            None => input_path
                .parent()
                .map_or_else(|| PathBuf::from(&out_name), |p| p.join(&out_name)),
        };

        let trie = Trie::load_from_file(input_path, fold_diacritics)?;
        let out_file = File::create(&out_path)?;
        let writer = BufWriter::new(out_file);
        bincode::serialize_into(writer, &trie)
            .map_err(|e| Error::new(InvalidInput, e.to_string()))?;

        Ok(out_path)
    }

    pub fn word_count(&self) -> usize {
        self.root.count_words()
    }

    pub fn words(&self, pattern: &[char]) -> Vec<String> {
        let mut result = Vec::with_capacity(8);
        let mut partial = String::with_capacity(pattern.len());
        self.root.words(pattern, &mut partial, &mut result);
        result
    }

    pub fn is_viable(&self, pattern: &[char]) -> bool {
        self.root.is_viable(pattern)
    }

    fn load_words_from_json(file: &File, fold_diacritics: bool) -> Result<Vec<String>, Error> {
        let reader = BufReader::new(file);
        let raw_words: Vec<String> = serde_json::from_reader(reader)
            .map_err(|e| Error::new(InvalidInput, format!("Invalid JSON wordlist: {}", e)))?;
        Ok(raw_words
            .into_iter()
            .filter_map(|w| normalize_word(&w, fold_diacritics))
            .collect())
    }

    fn load_words_from_text(file: &File, fold_diacritics: bool) -> Vec<String> {
        BufReader::new(file)
            .lines()
            .map_while(Result::ok)
            .filter(|s| !s.is_empty() && !s.starts_with('#'))
            .filter_map(|w| normalize_word(&w, fold_diacritics))
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::{normalize_word, Trie};
    use std::collections::HashSet;

    #[test]
    fn normalize_word_handles_diacritics_and_invalid_chars() {
        assert_eq!(normalize_word("pătat", false), Some("PĂTAT".to_string()));
        assert_eq!(normalize_word("pătat", true), Some("PATAT".to_string()));
        assert_eq!(normalize_word("şcoală", false), Some("ȘCOALĂ".to_string()));
        assert_eq!(normalize_word("şcoală", true), Some("SCOALA".to_string()));
        assert_eq!(normalize_word("ţară", false), Some("ȚARĂ".to_string()));
        assert_eq!(normalize_word("ţară", true), Some("TARA".to_string()));
        assert_eq!(normalize_word("verbi gratia", false), None);
        assert_eq!(normalize_word("bingo-keno", false), None);
        assert_eq!(normalize_word("a", false), None);
    }

    #[test]
    fn words_and_viability_work() {
        let trie = Trie::build(["BASS", "BATS", "BESS", "BE"]);
        let pattern: Vec<char> = "B SS".chars().collect();
        let actual: HashSet<String> = trie.words(&pattern).into_iter().collect();
        let expected: HashSet<String> = ["BASS", "BESS"].into_iter().map(String::from).collect();
        assert_eq!(actual, expected);
        assert!(trie.is_viable(&pattern));

        let invalid: Vec<char> = "Z   ".chars().collect();
        assert!(!trie.is_viable(&invalid));
    }

    #[test]
    fn load_ro_dex_080_works() {
        let trie = Trie::load_with_options("ro_dex_080", None, true).expect("load ro_dex_080");
        assert!(trie.word_count() > 35_000);
    }
}
