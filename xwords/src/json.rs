/*!
Structured JSON output format for downstream clue generation and static web UIs.
*/

use crate::crossword::{Crossword, NumberedWord};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct JsonPuzzle {
    pub title: String,
    pub author: String,
    pub copyright: String,
    pub width: usize,
    pub height: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub seed: Option<u64>,
    pub words_source: String,
    pub fold_diacritics: bool,
    pub grid: Vec<String>,
    pub across: Vec<NumberedWord>,
    pub down: Vec<NumberedWord>,
}

impl JsonPuzzle {
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        crossword: &Crossword,
        title: String,
        author: String,
        copyright: String,
        seed: Option<u64>,
        words_source: String,
        fold_diacritics: bool,
    ) -> Self {
        let (across, down) = crossword.numbered_entries();
        JsonPuzzle {
            title,
            author,
            copyright,
            width: crossword.width(),
            height: crossword.height(),
            seed,
            words_source,
            fold_diacritics,
            grid: crossword.rows(),
            across,
            down,
        }
    }

    pub fn to_pretty_json(&self) -> Result<String, String> {
        serde_json::to_string_pretty(self)
            .map_err(|e| format!("Failed to serialize JSON puzzle: {}", e))
    }
}

#[cfg(test)]
mod tests {
    use super::JsonPuzzle;
    use crate::crossword::Crossword;

    #[test]
    fn json_serialization_works() {
        let c = Crossword::parse(String::from("\nSIAM\nN.EM\nRYAL\n")).unwrap();
        let puzzle = JsonPuzzle::new(
            &c,
            "Test".into(),
            "Rebusache".into(),
            "2026 Rebusache".into(),
            Some(123),
            "ro_dex_080".into(),
            true,
        );
        let serialized = puzzle.to_pretty_json().unwrap();
        let roundtrip: JsonPuzzle = serde_json::from_str(&serialized).unwrap();
        assert_eq!(puzzle, roundtrip);
        assert_eq!(roundtrip.across.len(), 3);
        assert_eq!(roundtrip.down.len(), 3);
    }
}
