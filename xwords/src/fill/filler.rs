/*!
In-place backtracking crossword filler with MRV heuristic, full-grid word
uniqueness, collision-free bounded caches, deterministic seeding, and random
restarts to avoid heavy-tailed dead ends.
*/

use rand::rngs::StdRng;
use rand::seq::SliceRandom;
use rand::{Rng, SeedableRng};
use rustc_hash::{FxHashMap, FxHashSet};
use std::time::{Duration, Instant};

use crate::{
    crossword::{Crossword, Direction},
    parse::parse_word_boundaries,
    trie::{Trie, DEFAULT_WORD_SCORE},
};

use super::{
    build_slots,
    cache::{CachedIsViable, CachedWords},
    Fill, Slot,
};

#[derive(Debug, Clone)]
pub struct FillerConfig {
    /// Randomize word selection order.
    pub random: bool,
    /// Optional deterministic seed (implies `random = true` when set via CLI).
    pub seed: Option<u64>,
    /// Frequency bias exponent for weighted candidate shuffling (0.0 = uniform).
    pub word_bias: f64,
    /// Total wall-clock budget in seconds across all attempts.
    pub max_time_seconds: u64,
    /// Per-attempt time budget in seconds before restarting with a new seed
    /// (only applies when `random` is true and value > 0).
    pub attempt_time_seconds: u64,
    /// Print progress information to stderr.
    pub log: bool,
}

impl Default for FillerConfig {
    fn default() -> Self {
        FillerConfig {
            random: false,
            seed: None,
            word_bias: 0.0,
            max_time_seconds: 60,
            attempt_time_seconds: 5,
            log: false,
        }
    }
}

#[derive(Debug, Clone, Copy)]
pub struct GridQuality {
    pub min_score: u16,
    pub p20_score: u16,
    pub avg_score: f64,
    pub composite: f64,
}

pub fn score_crossword(crossword: &Crossword, trie: &Trie) -> GridQuality {
    score_crossword_with_avoid(crossword, trie, None, 0.0)
}

/// Scores a completed grid, optionally subtracting an overlap penalty for
/// recently used words (weights are summed over matching answers).
pub fn score_crossword_with_avoid(
    crossword: &Crossword,
    trie: &Trie,
    avoid_words: Option<&FxHashMap<String, f64>>,
    overlap_penalty: f64,
) -> GridQuality {
    let mut words = crossword.words(Direction::Across);
    words.extend(crossword.words(Direction::Down));

    if words.is_empty() {
        return GridQuality {
            min_score: 0,
            p20_score: 0,
            avg_score: 0.0,
            composite: 0.0,
        };
    }

    let mut scores: Vec<u16> = words
        .iter()
        .map(|w| trie.word_score(w).unwrap_or(DEFAULT_WORD_SCORE))
        .collect();
    scores.sort_unstable();

    let min_score = scores[0];
    let p20_score = scores[scores.len() / 5];
    let sum: u64 = scores.iter().map(|&s| u64::from(s)).sum();
    let avg_score = sum as f64 / scores.len() as f64;

    let overlap = match avoid_words {
        Some(map) if overlap_penalty > 0.0 => words
            .iter()
            .filter_map(|w| map.get(w).copied())
            .sum::<f64>(),
        _ => 0.0,
    };
    let composite =
        f64::from(min_score) * 2.0 + avg_score + f64::from(p20_score) * 0.5 - overlap_penalty * overlap;

    GridQuality {
        min_score,
        p20_score,
        avg_score,
        composite,
    }
}

fn order_candidates(
    scored: &[(String, u16)],
    word_bias: f64,
    rng: Option<&mut StdRng>,
) -> Vec<String> {
    let Some(r) = rng else {
        return scored.iter().map(|(w, _)| w.clone()).collect();
    };

    if word_bias <= 0.0 {
        let mut words: Vec<String> = scored.iter().map(|(w, _)| w.clone()).collect();
        words.shuffle(r);
        return words;
    }

    // Efraimidis-Spirakis weighted random permutation without replacement
    let mut keyed: Vec<(f64, &str)> = scored
        .iter()
        .map(|(w, score)| {
            let weight = (f64::from(*score) / 100.0).clamp(0.01, 1.0).powf(word_bias);
            let u: f64 = r.random_range(1e-12_f64..1.0_f64);
            let key = u.ln() / weight;
            (key, w.as_str())
        })
        .collect();
    keyed.sort_unstable_by(|a, b| b.0.total_cmp(&a.0));
    keyed.into_iter().map(|(_, w)| w.to_owned()).collect()
}

#[derive(Debug, Clone)]
pub struct FillStats {
    pub seed_used: Option<u64>,
    pub attempts: usize,
    pub candidates_evaluated: u64,
    pub elapsed_ms: u128,
}

#[derive(Debug, Clone)]
pub struct FillOutcome {
    pub crossword: Crossword,
    pub stats: FillStats,
}

enum AttemptResult {
    Solved(Crossword),
    Unsatisfiable,
    AttemptTimeout,
    TotalTimeout,
}

struct SearchFrame {
    candidates: Vec<String>,
    next_idx: usize,
    slot_idx: usize,
    placed_cells: Vec<usize>,
    added_words: Vec<String>,
}

pub struct Filler<'s> {
    word_cache: CachedWords,
    is_viable_cache: CachedIsViable,
    trie: &'s Trie,
    config: FillerConfig,
}

impl<'s> Filler<'s> {
    pub fn new(trie: &'s Trie, config: FillerConfig) -> Filler<'s> {
        Filler {
            word_cache: CachedWords::default(),
            is_viable_cache: CachedIsViable::default(),
            trie,
            config,
        }
    }

    pub fn fill_with_stats(&mut self, initial_crossword: &Crossword) -> Result<FillOutcome, String> {
        let total_start = Instant::now();
        let total_deadline = total_start + Duration::from_secs(self.config.max_time_seconds);

        let boundaries = parse_word_boundaries(initial_crossword);
        if boundaries.is_empty() {
            return Err("No fillable word slots found in grid".to_string());
        }
        let slots = build_slots(initial_crossword, &boundaries);

        // Collect any already-complete words present in the initial grid template
        let mut initial_used = FxHashSet::default();
        let mut pattern_buf = Vec::with_capacity(32);
        for slot in &slots {
            read_slot_pattern(&initial_crossword.contents, slot, &mut pattern_buf);
            if !pattern_buf.contains(&' ') {
                let word: String = pattern_buf.iter().collect();
                if !self.trie.is_viable(&pattern_buf) {
                    return Err(format!(
                        "Pre-filled word '{}' is not in the loaded wordlist",
                        word
                    ));
                }
                if !initial_used.insert(word.clone()) {
                    return Err(format!(
                        "Pre-filled grid contains duplicate word '{}'",
                        word
                    ));
                }
            }
        }

        let root_seed = if self.config.random || self.config.seed.is_some() {
            Some(self.config.seed.unwrap_or_else(rand::random))
        } else {
            None
        };

        if self.config.log {
            if let Some(s) = root_seed {
                eprintln!("[INFO] Starting fill with seed={}", s);
            }
        }

        let mut total_candidates: u64 = 0;
        let mut attempts: usize = 0;

        loop {
            attempts += 1;
            self.word_cache.clear();
            self.is_viable_cache.clear();

            let attempt_deadline = if root_seed.is_some() && self.config.attempt_time_seconds > 0 {
                let candidate_deadline =
                    Instant::now() + Duration::from_secs(self.config.attempt_time_seconds);
                candidate_deadline.min(total_deadline)
            } else {
                total_deadline
            };

            let mut rng = root_seed.map(|base| {
                // SplitMix-style mixing so each restart gets an independent stream
                let mixed = base
                    .wrapping_add((attempts as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15));
                StdRng::seed_from_u64(mixed)
            });

            let mut attempt_candidates: u64 = 0;
            let outcome = self.run_attempt(
                initial_crossword,
                &slots,
                &initial_used,
                rng.as_mut(),
                attempt_deadline,
                total_deadline,
                total_start,
                &mut attempt_candidates,
            );
            total_candidates += attempt_candidates;

            match outcome {
                AttemptResult::Solved(crossword) => {
                    let elapsed_ms = total_start.elapsed().as_millis();
                    if self.config.log {
                        eprintln!(
                            "[INFO] Solved in {} ms (attempts: {}, candidates: {}, seed: {:?})",
                            elapsed_ms, attempts, total_candidates, root_seed
                        );
                    }
                    return Ok(FillOutcome {
                        crossword,
                        stats: FillStats {
                            seed_used: root_seed,
                            attempts,
                            candidates_evaluated: total_candidates,
                            elapsed_ms,
                        },
                    });
                }
                AttemptResult::Unsatisfiable => {
                    return Err("No valid solution exists for this grid and wordlist".to_string());
                }
                AttemptResult::AttemptTimeout => {
                    if Instant::now() >= total_deadline {
                        return Err(format!(
                            "Time limit of {}s reached after {} attempts ({} candidates)",
                            self.config.max_time_seconds, attempts, total_candidates
                        ));
                    }
                    if self.config.log {
                        eprintln!(
                            "[INFO] Attempt {} hit {}s budget ({} candidates), restarting...",
                            attempts, self.config.attempt_time_seconds, attempt_candidates
                        );
                    }
                }
                AttemptResult::TotalTimeout => {
                    return Err(format!(
                        "Time limit of {}s reached after {} attempts ({} candidates)",
                        self.config.max_time_seconds, attempts, total_candidates
                    ));
                }
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn run_attempt(
        &mut self,
        initial_crossword: &Crossword,
        slots: &[Slot],
        initial_used: &FxHashSet<String>,
        mut rng: Option<&mut StdRng>,
        attempt_deadline: Instant,
        total_deadline: Instant,
        total_start: Instant,
        candidate_count: &mut u64,
    ) -> AttemptResult {
        let mut board = initial_crossword.contents.clone();
        let mut used_words = initial_used.clone();
        let mut pattern_buf = Vec::with_capacity(32);

        // Select initial MRV slot
        let Some((first_slot, first_scored)) =
            self.select_next_slot(&board, slots, &mut pattern_buf)
        else {
            if !board.contains(&' ') {
                return AttemptResult::Solved(Crossword {
                    contents: board,
                    width: initial_crossword.width,
                    height: initial_crossword.height,
                });
            }
            return AttemptResult::Unsatisfiable;
        };

        if first_scored.is_empty() {
            return AttemptResult::Unsatisfiable;
        }
        let first_candidates =
            order_candidates(&first_scored, self.config.word_bias, rng.as_deref_mut());

        let mut stack: Vec<SearchFrame> = Vec::with_capacity(slots.len());
        stack.push(SearchFrame {
            candidates: first_candidates,
            next_idx: 0,
            slot_idx: first_slot,
            placed_cells: Vec::new(),
            added_words: Vec::new(),
        });

        while !stack.is_empty() {
            let depth = stack.len();
            let frame = stack.last_mut().expect("stack is non-empty");
            // Undo any previous candidate placed by this frame before trying the next one
            if !frame.placed_cells.is_empty() {
                for &cell_idx in &frame.placed_cells {
                    board[cell_idx] = ' ';
                }
                frame.placed_cells.clear();
            }
            if !frame.added_words.is_empty() {
                for w in frame.added_words.drain(..) {
                    used_words.remove(&w);
                }
            }

            if frame.next_idx >= frame.candidates.len() {
                stack.pop();
                continue;
            }

            *candidate_count += 1;
            if (*candidate_count & 1023) == 0 {
                let now = Instant::now();
                if now >= total_deadline {
                    return AttemptResult::TotalTimeout;
                }
                if now >= attempt_deadline {
                    return AttemptResult::AttemptTimeout;
                }
                if self.config.log && (*candidate_count).is_multiple_of(50_000) {
                    let elapsed_ms = total_start.elapsed().as_millis().max(1);
                    eprintln!(
                        "[INFO] Depth {}/{}, {} candidates ({:.1} cand/ms, {}s elapsed)",
                        depth,
                        slots.len(),
                        candidate_count,
                        *candidate_count as f64 / elapsed_ms as f64,
                        total_start.elapsed().as_secs()
                    );
                }
            }

            let word = frame.candidates[frame.next_idx].clone();
            frame.next_idx += 1;

            if used_words.contains(&word) {
                continue;
            }

            let slot = &slots[frame.slot_idx];
            // Place characters into blank cells of this slot
            for (pos, ch) in word.chars().enumerate() {
                let cell_idx = slot.cells[pos];
                if board[cell_idx] == ' ' {
                    board[cell_idx] = ch;
                    frame.placed_cells.push(cell_idx);
                }
            }

            // Validate every orthogonal slot touched by newly filled cells
            let mut newly_completed: Vec<String> = Vec::with_capacity(4);
            newly_completed.push(word);
            let mut viable = true;

            for (pos, &cell_idx) in slot.cells.iter().enumerate() {
                if !frame.placed_cells.contains(&cell_idx) {
                    continue;
                }
                let Some(orth_idx) = slot.orthogonal_at[pos] else {
                    continue;
                };
                read_slot_pattern(&board, &slots[orth_idx], &mut pattern_buf);
                let is_complete = !pattern_buf.contains(&' ');
                if !self.is_viable_cache.is_viable(&pattern_buf, self.trie) {
                    viable = false;
                    break;
                }
                if is_complete {
                    let orth_word: String = pattern_buf.iter().collect();
                    if used_words.contains(&orth_word) || newly_completed.contains(&orth_word) {
                        viable = false;
                        break;
                    }
                    newly_completed.push(orth_word);
                }
            }

            if !viable {
                // Undo immediately and try next candidate in this frame
                for &cell_idx in &frame.placed_cells {
                    board[cell_idx] = ' ';
                }
                frame.placed_cells.clear();
                continue;
            }

            for w in &newly_completed {
                used_words.insert(w.clone());
            }
            frame.added_words = newly_completed;

            // Choose next unfilled slot via MRV
            match self.select_next_slot(&board, slots, &mut pattern_buf) {
                None => {
                    return AttemptResult::Solved(Crossword {
                        contents: board,
                        width: initial_crossword.width,
                        height: initial_crossword.height,
                    });
                }
                Some((next_slot, next_scored)) => {
                    if next_scored.is_empty() {
                        // Dead end: loop will undo this frame's placement on next iteration
                        continue;
                    }
                    let next_candidates =
                        order_candidates(&next_scored, self.config.word_bias, rng.as_deref_mut());
                    stack.push(SearchFrame {
                        candidates: next_candidates,
                        next_idx: 0,
                        slot_idx: next_slot,
                        placed_cells: Vec::new(),
                        added_words: Vec::new(),
                    });
                }
            }
        }

        AttemptResult::Unsatisfiable
    }

    /// Selects the unfilled slot with the fewest valid matching words (MRV heuristic).
    /// Returns `None` if all slots are completely filled.
    /// Short-circuits immediately if any unfilled slot has 0 or 1 matching words.
    fn select_next_slot(
        &mut self,
        board: &[char],
        slots: &[Slot],
        pattern_buf: &mut Vec<char>,
    ) -> Option<(usize, Vec<(String, u16)>)> {
        let mut best_idx: Option<usize> = None;
        let mut best_len: usize = usize::MAX;
        let mut best_pattern: Vec<char> = Vec::new();

        for (idx, slot) in slots.iter().enumerate() {
            read_slot_pattern(board, slot, pattern_buf);
            if !pattern_buf.contains(&' ') {
                continue;
            }
            let count = self.word_cache.words_scored(pattern_buf, self.trie).len();
            if count == 0 {
                return Some((idx, Vec::new()));
            }
            if count < best_len {
                best_len = count;
                best_idx = Some(idx);
                best_pattern.clear();
                best_pattern.extend_from_slice(pattern_buf);
                if count == 1 {
                    break;
                }
            }
        }

        best_idx.map(|idx| {
            let candidates = self
                .word_cache
                .words_scored(&best_pattern, self.trie)
                .to_vec();
            (idx, candidates)
        })
    }
}

fn read_slot_pattern(board: &[char], slot: &Slot, buf: &mut Vec<char>) {
    buf.clear();
    for &cell_idx in &slot.cells {
        buf.push(board[cell_idx]);
    }
}

impl<'s> Fill for Filler<'s> {
    fn fill(&mut self, initial_crossword: &Crossword) -> Result<Crossword, String> {
        self.fill_with_stats(initial_crossword)
            .map(|outcome| outcome.crossword)
    }
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;

    use rustc_hash::FxHashMap;

    use crate::{
        crossword::{Crossword, Direction},
        fill::{
            filler::{score_crossword, score_crossword_with_avoid, Filler, FillerConfig},
            Fill,
        },
        trie::Trie,
    };

    #[test]
    fn prevents_non_intersecting_duplicate_words() {
        // Two disconnected 3x3 blocks cannot reuse the same words
        let grid = Crossword::parse(String::from(
            "
XXX.XXX
.......
XXX.XXX
",
        ))
        .unwrap();

        // Only 3 words available for 4 slots -> must be unsatisfiable!
        let trie = Trie::build(["CAT", "DOG", "PIG"]);
        let mut filler = Filler::new(&trie, FillerConfig::default());
        assert!(filler.fill(&grid).is_err());

        // With 4 words available -> succeeds with all 4 distinct
        let trie = Trie::build(["CAT", "DOG", "PIG", "COW"]);
        let mut filler = Filler::new(&trie, FillerConfig::default());
        let solved = filler.fill(&grid).unwrap();
        let words = solved.words(Direction::Across);
        let unique: HashSet<_> = words.iter().collect();
        assert_eq!(words.len(), 4);
        assert_eq!(unique.len(), 4);
    }

    #[test]
    fn deterministic_seed_reproduces_identical_grid() {
        let grid = Crossword::parse(String::from(
            "
XXXXX
X.X.X
XXXXX
X.X.X
XXXXX
",
        ))
        .unwrap();
        let trie = Trie::load_with_options("ro_dex_080", None, true).expect("load ro_dex_080");
        let cfg = FillerConfig {
            random: true,
            seed: Some(20261226),
            word_bias: 0.0,
            max_time_seconds: 15,
            attempt_time_seconds: 5,
            log: false,
        };

        let first = Filler::new(&trie, cfg.clone()).fill(&grid).unwrap();
        let second = Filler::new(&trie, cfg).fill(&grid).unwrap();
        assert_eq!(first, second);
    }

    #[test]
    fn medium_grid_ro_ascii_has_no_duplicates() {
        let grid = Crossword::parse(String::from(
            "
XXXX...
XXXX...
XXXX...
XXXXXXX
...XXXX
...XXXX
...XXXX
",
        ))
        .unwrap();

        let trie = Trie::load_with_options("ro_dex_080", None, true).expect("load ro_dex_080");
        let mut filler = Filler::new(
            &trie,
            FillerConfig {
                random: true,
                seed: Some(42),
                word_bias: 0.0,
                max_time_seconds: 15,
                attempt_time_seconds: 3,
                log: false,
            },
        );
        let solved = filler.fill(&grid).unwrap();

        let mut all_words = solved.words(Direction::Across);
        all_words.extend(solved.words(Direction::Down));
        let unique: HashSet<_> = all_words.iter().collect();
        assert_eq!(all_words.len(), unique.len(), "found duplicate words in grid");
    }

    #[test]
    fn word_bias_favors_high_score_words_deterministically() {
        // Two independent 3-letter across slots via blank rows separated by blocks
        let grid = Crossword::parse(String::from(
            "
XXX
...
XXX
",
        ))
        .unwrap();

        let mut entries = Vec::new();
        for i in 0..20u8 {
            let a = (b'A' + (i / 5)) as char;
            let b = (b'B' + (i % 5)) as char;
            entries.push((format!("{a}{b}Z"), 10u16));
        }
        entries.push(("CAR".to_string(), 98));
        entries.push(("DOG".to_string(), 96));
        entries.push(("SUN".to_string(), 94));
        let trie = Trie::build_scored(entries);

        let cfg = FillerConfig {
            random: true,
            seed: Some(12345),
            word_bias: 4.0,
            max_time_seconds: 5,
            attempt_time_seconds: 5,
            log: false,
        };
        let first = Filler::new(&trie, cfg.clone()).fill(&grid).unwrap();
        let second = Filler::new(&trie, cfg).fill(&grid).unwrap();
        assert_eq!(first, second);

        let mut high_hits = 0usize;
        for seed in 1..=30u64 {
            let solved = Filler::new(
                &trie,
                FillerConfig {
                    random: true,
                    seed: Some(seed),
                    word_bias: 4.0,
                    max_time_seconds: 5,
                    attempt_time_seconds: 5,
                    log: false,
                },
            )
            .fill(&grid)
            .unwrap();
            for w in solved.words(Direction::Across) {
                if trie.word_score(&w).unwrap_or(0) >= 90 {
                    high_hits += 1;
                }
            }
        }
        // Out of 60 chosen words across 30 seeds (3 high / 23 total ≈ 13% uniform), bias=4.0 should pick almost exclusively high-score words
        assert!(
            high_hits >= 55,
            "expected strong preference for high-score words, got {high_hits}/60"
        );
    }

    #[test]
    fn overlap_penalty_reduces_composite_for_avoided_words() {
        let grid = Crossword::parse(String::from(
            "
CAT
ARE
TEN
",
        ))
        .unwrap();
        let trie = Trie::build_scored([("CAT", 90), ("ARE", 80), ("TEN", 70)]);
        let baseline = score_crossword(&grid, &trie);

        let mut avoid = FxHashMap::default();
        avoid.insert("CAT".to_string(), 1.0);
        let penalized = score_crossword_with_avoid(&grid, &trie, Some(&avoid), 25.0);

        let words = grid.words(Direction::Across).len() + grid.words(Direction::Down).len();
        let cat_occurrences = grid
            .words(Direction::Across)
            .iter()
            .chain(grid.words(Direction::Down).iter())
            .filter(|w| *w == "CAT")
            .count();
        assert!(words > 1);
        assert!(cat_occurrences >= 1);
        let expected = baseline.composite - 25.0 * cat_occurrences as f64;
        assert!((penalized.composite - expected).abs() < 1e-9);
    }

    #[test]
    fn filter_min_score_excludes_low_score_words() {
        let grid = Crossword::parse(String::from(
            "
XXX
...
XXX
",
        ))
        .unwrap();

        let trie = Trie::build_scored([
            ("CAT", 90),
            ("DOG", 85),
            ("ZAP", 20),
            ("QIX", 10),
        ])
        .filter_min_score(60);

        let solved = Filler::new(&trie, FillerConfig::default())
            .fill(&grid)
            .unwrap();
        let words = solved.words(Direction::Across);
        assert_eq!(words.len(), 2);
        for w in &words {
            assert!(trie.word_score(w).unwrap_or(0) >= 60);
        }
        assert!(!words.contains(&"ZAP".to_string()));
        assert!(!words.contains(&"QIX".to_string()));
    }
}
