/*!
A data structure that provides efficient lookup of partially filled words,
with runtime wordlist resolution and Romanian diacritics support.
*/

use rustc_hash::FxHashMap;
use serde::{Deserialize, Serialize};
use std::fs::File;
use std::io::ErrorKind::{InvalidInput, NotFound};
use std::io::{BufRead, BufReader, BufWriter, Error, Read, Write};
use std::path::{Path, PathBuf};
use std::fmt;

pub const DEFAULT_WORD_SCORE: u16 = 50;
pub const MAX_WORD_SCORE: u16 = 100;
const BINCODE_V2_MAGIC: &[u8; 4] = b"XWT2";

#[derive(Deserialize)]
struct LegacyTrieNode {
    contents: Option<char>,
    children: FxHashMap<char, LegacyTrieNode>,
    is_terminal: bool,
}

#[derive(Deserialize)]
struct LegacyTrie {
    root: LegacyTrieNode,
}

impl LegacyTrieNode {
    fn into_scored(self) -> TrieNode {
        TrieNode {
            contents: self.contents,
            children: self
                .children
                .into_iter()
                .map(|(k, v)| (k, v.into_scored()))
                .collect(),
            score: if self.is_terminal {
                DEFAULT_WORD_SCORE
            } else {
                0
            },
        }
    }
}

#[derive(Clone, Serialize, Deserialize)]
pub struct TrieNode {
    contents: Option<char>,
    children: FxHashMap<char, TrieNode>,
    score: u16,
}

impl TrieNode {
    fn insert_with_score(&mut self, word: &str, score: u16) {
        let clamped = score.clamp(1, MAX_WORD_SCORE);
        let mut node = self;
        for ch in word.chars() {
            node = node.children.entry(ch).or_insert_with(|| TrieNode {
                contents: Some(ch),
                children: FxHashMap::default(),
                score: 0,
            });
        }
        node.score = node.score.max(clamped);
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

        if self.score > 0 {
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

    fn words_scored(
        &self,
        pattern: &[char],
        partial: &mut String,
        result: &mut Vec<(String, u16)>,
    ) {
        if let Some(ch) = self.contents {
            partial.push(ch);
        }

        if let Some((&first, rest)) = pattern.split_first() {
            if first == ' ' {
                for child in self.children.values() {
                    child.words_scored(rest, partial, result);
                }
            } else if let Some(child) = self.children.get(&first) {
                child.words_scored(rest, partial, result);
            }
        } else if self.score > 0 {
            result.push((partial.clone(), self.score));
        }

        if self.contents.is_some() {
            partial.pop();
        }
    }

    pub fn is_viable(&self, pattern: &[char]) -> bool {
        match pattern.split_first() {
            None => self.score > 0,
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
        let self_count = usize::from(self.score > 0);
        self_count + self.children.values().map(TrieNode::count_words).sum::<usize>()
    }

    fn collect_words_scored(&self, partial: &mut String, out: &mut Vec<(String, u16)>) {
        if let Some(ch) = self.contents {
            partial.push(ch);
        }
        if self.score > 0 {
            out.push((partial.clone(), self.score));
        }
        for child in self.children.values() {
            child.collect_words_scored(partial, out);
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
    pub has_scores: bool,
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
                let mut file = File::open(path).map_err(|e| {
                    Error::new(e.kind(), format!("Could not open file {:?}: {}", path, e))
                })?;
                let mut buf = Vec::new();
                file.read_to_end(&mut buf)?;

                let trie: Trie = if buf.starts_with(BINCODE_V2_MAGIC) {
                    bincode::deserialize(&buf[BINCODE_V2_MAGIC.len()..])
                        .map_err(|e| Error::new(InvalidInput, e.to_string()))?
                } else {
                    let legacy: LegacyTrie = bincode::deserialize(&buf)
                        .map_err(|e| Error::new(InvalidInput, e.to_string()))?;
                    Trie {
                        root: legacy.root.into_scored(),
                        has_scores: false,
                    }
                };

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
                let (entries, has_scores) = Trie::load_words_from_text(&file, fold_diacritics);
                if has_scores {
                    Ok(Trie::build_scored(entries))
                } else {
                    Ok(Trie::build(entries.into_iter().map(|(w, _)| w)))
                }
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

    /// Returns a new Trie with all words normalized and folded to ASCII A-Z,
    /// preserving the highest score on diacritic-folded collisions.
    pub fn folded_ascii(&self) -> Trie {
        let mut all_words = Vec::new();
        let mut partial = String::with_capacity(16);
        self.root.collect_words_scored(&mut partial, &mut all_words);
        let folded: Vec<(String, u16)> = all_words
            .into_iter()
            .filter_map(|(w, score)| normalize_word(&w, true).map(|norm| (norm, score)))
            .collect();
        let mut trie = Trie::build_scored(folded);
        trie.has_scores = self.has_scores;
        trie
    }

    /// Returns a new Trie keeping only words with `score >= min_score`.
    pub fn filter_min_score(&self, min_score: u16) -> Trie {
        let mut all_words = Vec::new();
        let mut partial = String::with_capacity(16);
        self.root.collect_words_scored(&mut partial, &mut all_words);
        let filtered = all_words
            .into_iter()
            .filter(|&(_, score)| score >= min_score);
        let mut trie = Trie::build_scored(filtered);
        trie.has_scores = self.has_scores;
        trie
    }

    pub fn has_scores(&self) -> bool {
        self.has_scores
    }

    pub fn word_score(&self, word: &str) -> Option<u16> {
        let mut node = &self.root;
        for ch in word.chars() {
            node = node.children.get(&ch)?;
        }
        if node.score > 0 {
            Some(node.score)
        } else {
            None
        }
    }

    pub fn build<I, S>(words: I) -> Trie
    where
        I: IntoIterator<Item = S>,
        S: AsRef<str>,
    {
        let mut root = TrieNode {
            contents: None,
            children: FxHashMap::default(),
            score: 0,
        };

        for word in words {
            root.insert_with_score(word.as_ref(), DEFAULT_WORD_SCORE);
        }

        Trie {
            root,
            has_scores: false,
        }
    }

    pub fn build_scored<I, S>(words: I) -> Trie
    where
        I: IntoIterator<Item = (S, u16)>,
        S: AsRef<str>,
    {
        let mut root = TrieNode {
            contents: None,
            children: FxHashMap::default(),
            score: 0,
        };

        for (word, score) in words {
            root.insert_with_score(word.as_ref(), score);
        }

        Trie {
            root,
            has_scores: true,
        }
    }

    /// Compiles a `.txt` or `.json` wordlist into a v2 `.bincode` trie file.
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
        let mut writer = BufWriter::new(out_file);
        writer.write_all(BINCODE_V2_MAGIC)?;
        bincode::serialize_into(&mut writer, &trie)
            .map_err(|e| Error::new(InvalidInput, e.to_string()))?;
        writer.flush()?;

        Ok(out_path)
    }

    pub fn word_count(&self) -> usize {
        self.root.count_words()
    }

    pub fn words_scored(&self, pattern: &[char]) -> Vec<(String, u16)> {
        let mut result = Vec::with_capacity(8);
        let mut partial = String::with_capacity(pattern.len());
        self.root.words_scored(pattern, &mut partial, &mut result);
        result
    }

    pub fn words(&self, pattern: &[char]) -> Vec<String> {
        self.words_scored(pattern)
            .into_iter()
            .map(|(w, _)| w)
            .collect()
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

    fn load_words_from_text(file: &File, fold_diacritics: bool) -> (Vec<(String, u16)>, bool) {
        let mut has_scores = false;
        let entries = BufReader::new(file)
            .lines()
            .map_while(Result::ok)
            .filter_map(|line| {
                let trimmed = line.trim();
                if trimmed.is_empty() || trimmed.starts_with('#') {
                    return None;
                }

                let (raw_word, explicit_score) = if let Some((left, right)) = trimmed.split_once('\t') {
                    let score_str = right.trim();
                    if !score_str.is_empty() && score_str.bytes().all(|b| b.is_ascii_digit()) {
                        match score_str.parse::<u16>() {
                            Ok(val) if (1..=1000).contains(&val) => {
                                (left.trim(), Some(val.clamp(1, MAX_WORD_SCORE)))
                            }
                            _ => (trimmed, None),
                        }
                    } else {
                        (trimmed, None)
                    }
                } else {
                    let mut parts = trimmed.split_ascii_whitespace();
                    let first = parts.next();
                    let second = parts.next();
                    let third = parts.next();
                    if let (Some(w), Some(s), None) = (first, second, third) {
                        if s.bytes().all(|b| b.is_ascii_digit()) {
                            match s.parse::<u16>() {
                                Ok(val) if (1..=1000).contains(&val) => {
                                    (w, Some(val.clamp(1, MAX_WORD_SCORE)))
                                }
                                _ => (trimmed, None),
                            }
                        } else {
                            (trimmed, None)
                        }
                    } else {
                        (trimmed, None)
                    }
                };

                let norm = normalize_word(raw_word, fold_diacritics)?;
                if let Some(score) = explicit_score {
                    has_scores = true;
                    Some((norm, score))
                } else {
                    Some((norm, DEFAULT_WORD_SCORE))
                }
            })
            .collect();

        (entries, has_scores)
    }
}

#[cfg(test)]
mod tests {
    use super::{normalize_word, Trie, DEFAULT_WORD_SCORE};
    use std::collections::HashSet;
    use std::io::Write;
    use std::path::PathBuf;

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
    fn scored_text_parsing_filter_and_folding() {
        let tmp_path: PathBuf = std::env::temp_dir().join(format!(
            "xwords_scored_test_{}.txt",
            std::process::id()
        ));
        {
            let mut f = std::fs::File::create(&tmp_path).unwrap();
            writeln!(f, "# comment line").unwrap();
            writeln!(f, "soare\t95").unwrap();
            writeln!(f, "soare\t30").unwrap();
            writeln!(f, "casă 82").unwrap();
            writeln!(f, "casa\t40").unwrap();
            writeln!(f, "rarit").unwrap();
            writeln!(f, "ciort\t10").unwrap();
            writeln!(f, "verbi gratia").unwrap();
            writeln!(f, "mare\t150").unwrap();
        }

        let trie = Trie::load_from_file(&tmp_path, false).unwrap();
        let _ = std::fs::remove_file(&tmp_path);

        assert!(trie.has_scores());
        assert_eq!(trie.word_score("SOARE"), Some(95));
        assert_eq!(trie.word_score("CASĂ"), Some(82));
        assert_eq!(trie.word_score("CASA"), Some(40));
        assert_eq!(trie.word_score("RARIT"), Some(DEFAULT_WORD_SCORE));
        assert_eq!(trie.word_score("CIORT"), Some(10));
        assert_eq!(trie.word_score("MARE"), Some(100));
        assert_eq!(trie.word_score("VERBI GRATIA"), None);

        let filtered = trie.filter_min_score(60);
        assert!(filtered.has_scores());
        assert_eq!(filtered.word_score("SOARE"), Some(95));
        assert_eq!(filtered.word_score("CASĂ"), Some(82));
        assert_eq!(filtered.word_score("CASA"), None);
        assert_eq!(filtered.word_score("CIORT"), None);

        let folded = trie.folded_ascii();
        assert!(folded.has_scores());
        assert_eq!(folded.word_score("CASA"), Some(82));
    }

    #[test]
    fn v2_bincode_roundtrip_preserves_scores() {
        let base = std::env::temp_dir().join(format!("xwords_v2_rt_{}", std::process::id()));
        let txt_path = base.with_extension("txt");
        {
            let mut f = std::fs::File::create(&txt_path).unwrap();
            writeln!(f, "carte\t92").unwrap();
            writeln!(f, "masa\t80").unwrap();
            writeln!(f, "zamb\t15").unwrap();
        }

        let bin_path = Trie::build_bincode(&txt_path, None, false).unwrap();
        let loaded = Trie::load_from_file(&bin_path, false).unwrap();

        let _ = std::fs::remove_file(&txt_path);
        let _ = std::fs::remove_file(&bin_path);

        assert!(loaded.has_scores());
        assert_eq!(loaded.word_score("CARTE"), Some(92));
        assert_eq!(loaded.word_score("MASA"), Some(80));
        assert_eq!(loaded.word_score("ZAMB"), Some(15));
    }

    #[test]
    fn load_ro_dex_080_works() {
        let trie = Trie::load_with_options("ro_dex_080", None, true).expect("load ro_dex_080");
        assert!(trie.word_count() > 35_000);
        assert!(!trie.has_scores());
        assert_eq!(trie.word_score("CARTE"), Some(DEFAULT_WORD_SCORE));
    }
}
