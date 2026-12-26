/*!
Utility methods and types for filling a crossword puzzle.
*/

use crate::{
    crossword::Direction,
    parse::WordBoundary,
    Crossword,
};
use rustc_hash::FxHashMap;

pub mod cache;
pub mod filler;

/// The trait implemented by crossword filling algorithms.
pub trait Fill {
    fn fill(&mut self, crossword: &Crossword) -> Result<Crossword, String>;
}

/// Precomputed geometry for a word slot on a flattened grid.
#[derive(Debug, Clone)]
pub struct Slot {
    pub boundary: WordBoundary,
    /// Flat indices into `Crossword.contents` for each letter of this slot.
    pub cells: Vec<usize>,
    /// For each position `i` in `cells`, the orthogonal slot index (if any).
    pub orthogonal_at: Vec<Option<usize>>,
}

/// Builds precomputed `Slot` metadata for all word boundaries in a grid.
pub fn build_slots(crossword: &Crossword, boundaries: &[WordBoundary]) -> Vec<Slot> {
    let mut cell_to_slot: FxHashMap<(Direction, usize), usize> = FxHashMap::default();
    let mut slots = Vec::with_capacity(boundaries.len());

    for (slot_idx, boundary) in boundaries.iter().enumerate() {
        let mut cells = Vec::with_capacity(boundary.length);
        for offset in 0..boundary.length {
            let cell_idx = match boundary.direction {
                Direction::Across => {
                    boundary.start_row * crossword.width + boundary.start_col + offset
                }
                Direction::Down => {
                    (boundary.start_row + offset) * crossword.width + boundary.start_col
                }
            };
            cells.push(cell_idx);
            cell_to_slot.insert((boundary.direction, cell_idx), slot_idx);
        }
        slots.push(Slot {
            boundary: boundary.clone(),
            cells,
            orthogonal_at: vec![None; boundary.length],
        });
    }

    for slot in &mut slots {
        let orth_dir = match slot.boundary.direction {
            Direction::Across => Direction::Down,
            Direction::Down => Direction::Across,
        };
        for (pos, &cell_idx) in slot.cells.iter().enumerate() {
            slot.orthogonal_at[pos] = cell_to_slot.get(&(orth_dir, cell_idx)).copied();
        }
    }

    slots
}
