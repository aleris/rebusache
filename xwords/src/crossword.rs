/*!
Core types to represent a crossword puzzle and compute standard clue numbering.
*/

use crate::parse::{parse_word_boundaries, WordBoundary};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::{fmt, fs, hash::Hash};
use std::path::Path;

/// The underlying representation of a crossword puzzle.
///
/// Uses Across Puzzle V2 conventions for input/output:
/// `.` or `:` represents a black square, and `X` represents an unfilled letter
/// (stored internally as `' '`).
#[derive(PartialEq, Eq, Debug, Hash, Clone)]
pub struct Crossword {
    pub(crate) contents: Vec<char>,
    pub(crate) width: usize,
    pub(crate) height: usize,
}

/// A numbered word entry in a crossword grid (standard top-to-bottom, left-to-right numbering).
#[derive(Debug, PartialEq, Eq, Clone, Serialize, Deserialize)]
pub struct NumberedWord {
    pub number: usize,
    pub row: usize,
    pub col: usize,
    pub length: usize,
    pub answer: String,
}

impl Crossword {
    /// Parses a crossword from a file.
    pub fn parse_from_file<P>(file_path: P) -> Result<Crossword, String>
    where
        P: AsRef<Path>,
    {
        let name = file_path.as_ref().display().to_string();
        let contents = fs::read_to_string(file_path)
            .map_err(|e| format!("Could not read file {}: {}", name, e))?;
        Crossword::parse(contents)
    }

    /// Parses a crossword from a string.
    pub fn parse(contents: String) -> Result<Crossword, String> {
        let grid: Vec<Vec<char>> = contents
            .lines()
            .map(str::trim)
            .filter(|line| !line.is_empty())
            .map(|line| line.chars().collect())
            .collect();

        let height = grid.len();
        if height == 0 {
            return Err("Empty grid".to_string());
        }
        let width = grid[0].len();
        if width == 0 {
            return Err("Empty row in grid".to_string());
        }

        if grid.iter().any(|row| row.len() != width) {
            return Err("Inconsistent row lengths".to_string());
        }

        let flat: Vec<char> = grid
            .into_iter()
            .flatten()
            .map(|c| if c == 'X' { ' ' } else { c })
            .collect();

        Ok(Crossword {
            contents: flat,
            width,
            height,
        })
    }

    pub fn width(&self) -> usize {
        self.width
    }

    pub fn height(&self) -> usize {
        self.height
    }

    /// Returns the grid rows as strings (with `' '` mapped back to `'X'`).
    pub fn rows(&self) -> Vec<String> {
        (0..self.height)
            .map(|row| {
                (0..self.width)
                    .map(|col| {
                        let ch = self.contents[row * self.width + col];
                        if ch == ' ' { 'X' } else { ch }
                    })
                    .collect()
            })
            .collect()
    }

    /// Returns all words with at least two letters in the crossword for a given direction.
    pub fn words(&self, direction: Direction) -> Vec<String> {
        let word_boundaries = parse_word_boundaries(self);
        word_boundaries
            .iter()
            .filter(|wb| wb.direction == direction)
            .map(|wb| WordIterator::new(self, wb).collect::<String>())
            .filter(|word| word.chars().count() >= 2)
            .collect()
    }

    /// Computes standard crossword clue numbers and returns `(across, down)` entries sorted by clue number.
    pub fn numbered_entries(&self) -> (Vec<NumberedWord>, Vec<NumberedWord>) {
        let boundaries = parse_word_boundaries(self);

        // Assign sequential numbers to every unique (row, col) that starts at least one word
        let mut cell_numbers: BTreeMap<(usize, usize), usize> = BTreeMap::new();
        for wb in &boundaries {
            cell_numbers.entry((wb.start_row, wb.start_col)).or_insert(0);
        }
        for (idx, num) in cell_numbers.values_mut().enumerate() {
            *num = idx + 1;
        }

        let mut across = Vec::new();
        let mut down = Vec::new();

        for wb in &boundaries {
            let number = cell_numbers[&(wb.start_row, wb.start_col)];
            let answer: String = WordIterator::new(self, wb)
                .map(|c| if c == ' ' { 'X' } else { c })
                .collect();
            let entry = NumberedWord {
                number,
                row: wb.start_row,
                col: wb.start_col,
                length: wb.length,
                answer,
            };
            match wb.direction {
                Direction::Across => across.push(entry),
                Direction::Down => down.push(entry),
            }
        }

        across.sort_by_key(|e| e.number);
        down.sort_by_key(|e| e.number);
        (across, down)
    }
}

/// An `Iterator<char>` traversing a single word slot in a `Crossword`.
#[derive(Clone, Debug)]
pub struct WordIterator<'s> {
    crossword: &'s Crossword,
    pub word_boundary: &'s WordBoundary,
    index: usize,
}

impl<'s> WordIterator<'s> {
    pub fn new(crossword: &'s Crossword, word_boundary: &'s WordBoundary) -> WordIterator<'s> {
        WordIterator {
            crossword,
            word_boundary,
            index: 0,
        }
    }
}

impl fmt::Display for WordIterator<'_> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        for c in self.clone() {
            write!(f, "{}", c)?;
        }
        Ok(())
    }
}

impl Iterator for WordIterator<'_> {
    type Item = char;

    fn next(&mut self) -> Option<Self::Item> {
        if self.index >= self.word_boundary.length {
            return None;
        }

        let char_index = match self.word_boundary.direction {
            Direction::Across => {
                self.word_boundary.start_row * self.crossword.width
                    + self.word_boundary.start_col
                    + self.index
            }
            Direction::Down => {
                (self.word_boundary.start_row + self.index) * self.crossword.width
                    + self.word_boundary.start_col
            }
        };
        self.index += 1;
        Some(self.crossword.contents[char_index])
    }
}

impl Hash for WordIterator<'_> {
    fn hash<H: std::hash::Hasher>(&self, state: &mut H) {
        for c in (*self).clone() {
            c.hash(state);
        }
    }
}

impl PartialEq for WordIterator<'_> {
    fn eq(&self, other: &Self) -> bool {
        if self.word_boundary.length != other.word_boundary.length {
            return false;
        }
        self.clone().zip(other.clone()).all(|(a, b)| a == b)
    }
}

impl Eq for WordIterator<'_> {}

impl fmt::Display for Crossword {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        for row in 0..self.height {
            for col in 0..self.width {
                let ch = self.contents[row * self.width + col];
                let ch = if ch == ' ' { 'X' } else { ch };
                write!(f, "{}", ch)?;
            }
            if row < self.height - 1 {
                writeln!(f)?;
            }
        }
        Ok(())
    }
}

/// The direction of a word in a Crossword.
#[derive(Debug, PartialEq, Eq, Clone, Copy, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Direction {
    Across,
    Down,
}

#[cfg(test)]
mod tests {
    use super::{Crossword, Direction, NumberedWord, WordIterator};
    use crate::parse::WordBoundary;
    use std::collections::HashSet;

    #[test]
    fn parse_from_string_works() {
        let c = Crossword::parse(String::from("\nabc\ndef\nghi\n")).unwrap();
        assert_eq!("abcdefghi", c.contents.iter().collect::<String>());
        assert_eq!(3, c.width);
        assert_eq!(3, c.height);
    }

    #[test]
    fn crossword_iterator_works() {
        let input = Crossword::parse(String::from("\nABC\nDEF\nGHI\n")).unwrap();
        let across_wb = WordBoundary::new(0, 0, 3, Direction::Across);
        let down_wb = WordBoundary::new(0, 0, 3, Direction::Down);

        assert_eq!("ABC", WordIterator::new(&input, &across_wb).collect::<String>());
        assert_eq!("ADG", WordIterator::new(&input, &down_wb).collect::<String>());
    }

    #[test]
    fn crossword_iterator_hash_works() {
        let input = Crossword::parse(String::from("\nABC\nBXX\nCXX\n")).unwrap();
        let a = WordBoundary::new(0, 0, 3, Direction::Across);
        let b = WordBoundary::new(0, 0, 3, Direction::Down);

        let mut set = HashSet::new();
        set.insert(WordIterator::new(&input, &a));
        assert!(set.contains(&WordIterator::new(&input, &b)));
    }

    #[test]
    fn words_and_numbering_work() {
        let input = Crossword::parse(String::from("\nSIAM\nN.EM\nRYAL\n")).unwrap();

        assert_eq!(vec!["SIAM", "EM", "RYAL"], input.words(Direction::Across));
        assert_eq!(vec!["SNR", "AEA", "MML"], input.words(Direction::Down));

        let (across, down) = input.numbered_entries();
        assert_eq!(
            across,
            vec![
                NumberedWord { number: 1, row: 0, col: 0, length: 4, answer: "SIAM".into() },
                NumberedWord { number: 4, row: 1, col: 2, length: 2, answer: "EM".into() },
                NumberedWord { number: 5, row: 2, col: 0, length: 4, answer: "RYAL".into() },
            ]
        );
        assert_eq!(
            down,
            vec![
                NumberedWord { number: 1, row: 0, col: 0, length: 3, answer: "SNR".into() },
                NumberedWord { number: 2, row: 0, col: 2, length: 3, answer: "AEA".into() },
                NumberedWord { number: 3, row: 0, col: 3, length: 3, answer: "MML".into() },
            ]
        );
    }
}
