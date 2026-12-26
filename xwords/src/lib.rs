//! `xwords` is a fast crossword grid generator tailored for Rebusache.
//!
//! It provides trie-backed Romanian wordlist loading (with optional diacritics folding),
//! an in-place backtracking MRV solver with random restarts and full-grid word uniqueness,
//! and output formatters for plain grids, Across Puzzle V2, and structured JSON.

pub mod across;
pub mod crossword;
pub mod fill;
pub mod json;
pub mod parse;
pub mod template;
pub mod trie;

pub use crate::crossword::{Crossword, Direction, NumberedWord};
pub use crate::fill::filler::{FillOutcome, FillStats, Filler, FillerConfig};
pub use crate::fill::Fill;
pub use crate::template::{
    analyze_template, generate_template, parse_dimensions, Symmetry, TemplateConfig, TemplateStats,
};
pub use crate::trie::Trie;

pub fn fill_crossword(
    crossword: &Crossword,
    words: &str,
    fold_diacritics: bool,
    config: FillerConfig,
) -> Result<FillOutcome, String> {
    let trie = Trie::load_with_options(words, None, fold_diacritics)
        .map_err(|e| format!("Failed to load wordlist '{}': {}", words, e))?;
    Filler::new(&trie, config).fill_with_stats(crossword)
}
