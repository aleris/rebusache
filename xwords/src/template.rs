/*!
Procedural crossword grid template generator.

Generates symmetric, connected, newspaper-style crossword templates for any
requested `WxH` dimensions, tuned so Romanian wordlists fill cleanly without
2-letter glue or oversized open rectangles.
*/

use rand::rngs::StdRng;
use rand::{Rng, SeedableRng};
use std::collections::VecDeque;

use crate::crossword::Crossword;
use crate::parse::parse_word_boundaries;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Symmetry {
    /// Classic 180-degree rotational symmetry (`(r, c) <-> (H-1-r, W-1-c)`).
    Rotational,
    /// Left-right mirror symmetry (`(r, c) <-> (r, W-1-c)`).
    Mirror,
    /// No symmetry constraint.
    None,
}

#[derive(Debug, Clone)]
pub struct TemplateConfig {
    pub width: usize,
    pub height: usize,
    pub min_word_len: usize,
    pub max_word_len: Option<usize>,
    pub target_block_ratio: f64,
    pub symmetry: Symmetry,
    pub avoid_2x2_blocks: bool,
    pub max_consecutive_blocks: usize,
}

#[derive(Debug, Clone)]
pub struct TemplateStats {
    pub width: usize,
    pub height: usize,
    pub black_cells: usize,
    pub white_cells: usize,
    pub word_count: usize,
    pub min_word_len: usize,
    pub max_word_len: usize,
    pub three_letter_words: usize,
    pub max_open_square: usize,
}

impl TemplateConfig {
    /// Builds a balanced default configuration tailored to the requested dimensions.
    pub fn for_size(width: usize, height: usize) -> Result<Self, String> {
        if width < 3 || height < 3 {
            return Err(format!(
                "Grid dimensions {}x{} are too small (minimum is 3x3)",
                width, height
            ));
        }
        if width > 25 || height > 25 {
            return Err(format!(
                "Grid dimensions {}x{} are too large (maximum is 25x25)",
                width, height
            ));
        }

        let area = width * height;
        let max_dim = width.max(height);

        let target_block_ratio = if area <= 25 {
            0.16
        } else if area <= 64 {
            0.20
        } else if area <= 144 {
            0.20
        } else {
            0.18
        };

        let max_word_len = if max_dim <= 6 {
            None
        } else if max_dim <= 9 {
            Some(max_dim)
        } else if max_dim <= 12 {
            Some(10)
        } else {
            Some(11)
        };

        let max_consecutive_blocks = if max_dim <= 6 { 2 } else { 3 };

        Ok(Self {
            width,
            height,
            min_word_len: 3,
            max_word_len,
            target_block_ratio,
            symmetry: Symmetry::Rotational,
            avoid_2x2_blocks: true,
            max_consecutive_blocks,
        })
    }
}

/// Parses a `WxH` dimension string (accepts `x`, `X`, or `×`).
pub fn parse_dimensions(raw: &str) -> Result<(usize, usize), String> {
    let trimmed = raw.trim();
    let normalized = trimmed.replace(['X', '×'], "x");
    let parts: Vec<&str> = normalized.split('x').collect();
    if parts.len() != 2 {
        return Err(format!(
            "Invalid grid dimensions '{}': expected WxH (e.g. 5x5, 8x8, 11x11)",
            raw
        ));
    }
    let width: usize = parts[0]
        .trim()
        .parse()
        .map_err(|_| format!("Invalid width '{}' in '{}'", parts[0], raw))?;
    let height: usize = parts[1]
        .trim()
        .parse()
        .map_err(|_| format!("Invalid height '{}' in '{}'", parts[1], raw))?;
    if width < 3 || height < 3 || width > 25 || height > 25 {
        return Err(format!(
            "Grid dimensions {}x{} out of supported range (3x3 to 25x25)",
            width, height
        ));
    }
    Ok((width, height))
}

/// Generates a procedural crossword template deterministically from `seed`.
pub fn generate_template(config: &TemplateConfig, seed: u64) -> Result<Crossword, String> {
    validate_config(config)?;

    const NUM_CANDIDATES: u64 = 24;
    let mut candidates: Vec<(Vec<bool>, f64)> = Vec::with_capacity(NUM_CANDIDATES as usize);
    let mut best_score = f64::NEG_INFINITY;

    for i in 0..NUM_CANDIDATES {
        let candidate_seed = mix_seed(seed, i.wrapping_add(1));
        let mut rng = StdRng::seed_from_u64(candidate_seed);
        if let Some(grid) = generate_single_candidate(config, &mut rng) {
            let score = score_template(config, &grid);
            if score > best_score {
                best_score = score;
            }
            candidates.push((grid, score));
        }
    }

    if candidates.is_empty() {
        return Err(format!(
            "Could not generate a valid {}x{} template with the requested constraints",
            config.width, config.height
        ));
    }

    // Deduplicate elite candidates within a tight score band so small grids
    // (like 5x5) cycle across all valid high-quality shapes rather than collapsing
    // onto a single argmax layout.
    let band = if config.width * config.height <= 36 {
        7.0
    } else {
        3.5
    };
    let mut elite: Vec<Vec<bool>> = Vec::new();
    for (grid, score) in candidates {
        if score >= best_score - band && !elite.contains(&grid) {
            elite.push(grid);
        }
    }

    let mut pick_rng = StdRng::seed_from_u64(mix_seed(seed, 0xDEAD_BEEF));
    let chosen_idx = pick_rng.random_range(0..elite.len());
    let chosen = &elite[chosen_idx];

    Ok(blocks_to_crossword(config.width, config.height, chosen))
}

/// Computes structural statistics for any crossword template or filled puzzle.
pub fn analyze_template(crossword: &Crossword) -> TemplateStats {
    let w = crossword.width;
    let h = crossword.height;
    let blocks: Vec<bool> = crossword
        .contents
        .iter()
        .map(|&c| c == '.' || c == ':')
        .collect();
    let black_cells = blocks.iter().filter(|&&b| b).count();
    let white_cells = blocks.len() - black_cells;

    let boundaries = parse_word_boundaries(crossword);
    let word_count = boundaries.len();
    let min_word_len = boundaries.iter().map(|b| b.length).min().unwrap_or(0);
    let max_word_len = boundaries.iter().map(|b| b.length).max().unwrap_or(0);
    let three_letter_words = boundaries.iter().filter(|b| b.length == 3).count();
    let max_open_square = largest_open_square(w, h, &blocks);

    TemplateStats {
        width: w,
        height: h,
        black_cells,
        white_cells,
        word_count,
        min_word_len,
        max_word_len,
        three_letter_words,
        max_open_square,
    }
}

fn validate_config(config: &TemplateConfig) -> Result<(), String> {
    if config.width < 3 || config.height < 3 || config.width > 25 || config.height > 25 {
        return Err(format!(
            "Grid dimensions {}x{} out of supported range (3x3 to 25x25)",
            config.width, config.height
        ));
    }
    if config.min_word_len < 2 {
        return Err("min_word_len must be at least 2".to_string());
    }
    if config.min_word_len > config.width || config.min_word_len > config.height {
        return Err(format!(
            "min_word_len ({}) cannot exceed grid dimensions {}x{}",
            config.min_word_len, config.width, config.height
        ));
    }
    if !(0.0..=0.5).contains(&config.target_block_ratio) {
        return Err(format!(
            "target_block_ratio ({}) must be between 0.0 and 0.5",
            config.target_block_ratio
        ));
    }
    if let Some(max_len) = config.max_word_len {
        if max_len < config.min_word_len {
            return Err(format!(
                "max_word_len ({}) cannot be smaller than min_word_len ({})",
                max_len, config.min_word_len
            ));
        }
    }
    Ok(())
}

fn mix_seed(base: u64, salt: u64) -> u64 {
    let mut z = base
        .wrapping_add(salt.wrapping_mul(0x9E37_79B9_7F4A_7C15))
        .wrapping_add(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    z ^ (z >> 31)
}

fn symmetry_group(
    r: usize,
    c: usize,
    w: usize,
    h: usize,
    symmetry: Symmetry,
) -> Vec<(usize, usize)> {
    match symmetry {
        Symmetry::Rotational => {
            let sr = h - 1 - r;
            let sc = w - 1 - c;
            if sr == r && sc == c {
                vec![(r, c)]
            } else {
                vec![(r, c), (sr, sc)]
            }
        }
        Symmetry::Mirror => {
            let sc = w - 1 - c;
            if sc == c {
                vec![(r, c)]
            } else {
                vec![(r, c), (r, sc)]
            }
        }
        Symmetry::None => vec![(r, c)],
    }
}

fn canonical_groups(w: usize, h: usize, symmetry: Symmetry) -> Vec<Vec<(usize, usize)>> {
    let mut seen = vec![false; w * h];
    let mut groups = Vec::new();
    for r in 0..h {
        for c in 0..w {
            if seen[r * w + c] {
                continue;
            }
            let group = symmetry_group(r, c, w, h, symmetry);
            for &(gr, gc) in &group {
                seen[gr * w + gc] = true;
            }
            groups.push(group);
        }
    }
    groups
}

fn generate_single_candidate(config: &TemplateConfig, rng: &mut StdRng) -> Option<Vec<bool>> {
    let w = config.width;
    let h = config.height;
    let area = w * h;
    let mut blocks = vec![false; area];

    let base_target = (area as f64 * config.target_block_ratio).round() as usize;
    let jitter: i32 = if area <= 25 {
        // On 5x5 with rotational symmetry and min_len=3, valid counts are 2, 4, or 6.
        match rng.random_range(0..4) {
            0 => -2,
            1 | 2 => 0,
            _ => 2,
        }
    } else if area <= 64 {
        rng.random_range(-2..=2)
    } else {
        rng.random_range(-3..=3)
    };
    let target_blocks = (base_target as i32 + jitter).clamp(0, (area / 3) as i32) as usize;
    let max_blocks = (target_blocks + 4).min((area * 38) / 100);

    let groups = canonical_groups(w, h, config.symmetry);
    let mut current_blocks = 0usize;

    let max_word_cap = config.max_word_len.unwrap_or(w.max(h));

    loop {
        let longest_run = max_white_run(w, h, &blocks);
        let open_sq = largest_open_square(w, h, &blocks);
        let need_break_long = longest_run > max_word_cap;
        let need_break_open = w >= 8 && h >= 8 && open_sq >= 5;

        if current_blocks >= target_blocks && !need_break_long && !need_break_open {
            break;
        }
        if current_blocks >= max_blocks {
            break;
        }

        let mut scored_moves: Vec<(usize, f64)> = Vec::new();

        for (idx, group) in groups.iter().enumerate() {
            if group.iter().any(|&(r, c)| blocks[r * w + c]) {
                continue;
            }
            if current_blocks + group.len() > max_blocks {
                continue;
            }

            // Compute pre-placement run lengths & open-square coverage for weighting
            let (r0, c0) = group[0];
            let across_len = white_run_len_row(w, &blocks, r0, c0);
            let down_len = white_run_len_col(w, h, &blocks, r0, c0);
            let is_border = r0 == 0 || r0 + 1 == h || c0 == 0 || c0 + 1 == w;

            // Tentatively place group
            for &(r, c) in group {
                blocks[r * w + c] = true;
            }

            let valid = is_valid_after_placement(config, &blocks, group);

            if valid {
                let mut weight = 1.0_f64;

                // Strongly prefer breaking up runs that exceed max_word_cap
                if across_len > max_word_cap {
                    weight += 14.0 * (across_len - max_word_cap) as f64;
                }
                if down_len > max_word_cap {
                    weight += 14.0 * (down_len - max_word_cap) as f64;
                }

                // Prefer breaking up longer runs in general on medium/large grids
                if w >= 7 || h >= 7 {
                    if across_len >= 7 {
                        weight += (across_len - 5) as f64 * 1.8;
                    }
                    if down_len >= 7 {
                        weight += (down_len - 5) as f64 * 1.8;
                    }
                }

                // Prefer interior blocks over piling everything onto borders (for grids >= 7x7)
                if w >= 7 && h >= 7 {
                    if is_border {
                        weight *= 0.42;
                    } else {
                        weight *= 1.45;
                    }
                }

                // Mildly prefer moves that shrink large open white squares
                if need_break_open {
                    let new_open_sq = largest_open_square(w, h, &blocks);
                    if new_open_sq < open_sq {
                        weight += 18.0;
                    }
                }

                // Slight penalty for creating 3-letter runs on larger grids so Romanian words stay rich
                if w >= 8 && h >= 8 {
                    let created_short = count_short_runs_near(w, h, &blocks, group, 3);
                    if created_short > 0 {
                        weight *= 0.72_f64.powi(created_short as i32);
                    }
                }

                // Small random jitter so multiple high-value moves compete organically
                weight *= rng.random_range(0.75..=1.25);

                scored_moves.push((idx, weight.max(0.05)));
            }

            // Undo tentative placement
            for &(r, c) in group {
                blocks[r * w + c] = false;
            }
        }

        if scored_moves.is_empty() {
            break;
        }

        let chosen_idx = weighted_pick(&scored_moves, rng);
        for &(r, c) in &groups[chosen_idx] {
            blocks[r * w + c] = true;
            current_blocks += 1;
        }
    }

    if is_grid_fully_valid(config, &blocks) {
        Some(blocks)
    } else {
        None
    }
}

fn weighted_pick(scored: &[(usize, f64)], rng: &mut StdRng) -> usize {
    let total: f64 = scored.iter().map(|&(_, w)| w).sum();
    let mut draw = rng.random_range(0.0..total);
    for &(idx, w) in scored {
        draw -= w;
        if draw <= 0.0 {
            return idx;
        }
    }
    scored.last().map(|&(idx, _)| idx).unwrap_or(0)
}

fn is_valid_after_placement(
    config: &TemplateConfig,
    blocks: &[bool],
    placed: &[(usize, usize)],
) -> bool {
    let w = config.width;
    let h = config.height;

    // 1. Check no 2x2 black blocks near placed cells
    if config.avoid_2x2_blocks {
        for &(r, c) in placed {
            let r_start = r.saturating_sub(1);
            let r_end = (r + 1).min(h - 1);
            let c_start = c.saturating_sub(1);
            let c_end = (c + 1).min(w - 1);
            for rr in r_start..r_end {
                for cc in c_start..c_end {
                    if blocks[rr * w + cc]
                        && blocks[rr * w + cc + 1]
                        && blocks[(rr + 1) * w + cc]
                        && blocks[(rr + 1) * w + cc + 1]
                    {
                        return false;
                    }
                }
            }
        }
    }

    // 2. Validate affected rows and columns:
    //    - every white run has length >= min_word_len
    //    - every row/col still has at least one white cell (preserves exact WxH footprint)
    //    - no black run exceeds max_consecutive_blocks
    for &(r, c) in placed {
        if !line_valid_row(w, blocks, r, config.min_word_len, config.max_consecutive_blocks) {
            return false;
        }
        if !line_valid_col(
            w,
            h,
            blocks,
            c,
            config.min_word_len,
            config.max_consecutive_blocks,
        ) {
            return false;
        }
    }

    // 3. All white cells must remain a single orthogonally connected component
    is_white_connected(w, h, blocks)
}

fn is_grid_fully_valid(config: &TemplateConfig, blocks: &[bool]) -> bool {
    let w = config.width;
    let h = config.height;

    for r in 0..h {
        if !line_valid_row(w, blocks, r, config.min_word_len, config.max_consecutive_blocks) {
            return false;
        }
    }
    for c in 0..w {
        if !line_valid_col(
            w,
            h,
            blocks,
            c,
            config.min_word_len,
            config.max_consecutive_blocks,
        ) {
            return false;
        }
    }

    if config.avoid_2x2_blocks {
        for r in 0..h.saturating_sub(1) {
            for c in 0..w.saturating_sub(1) {
                if blocks[r * w + c]
                    && blocks[r * w + c + 1]
                    && blocks[(r + 1) * w + c]
                    && blocks[(r + 1) * w + c + 1]
                {
                    return false;
                }
            }
        }
    }

    is_white_connected(w, h, blocks)
}

fn line_valid_row(
    w: usize,
    blocks: &[bool],
    row: usize,
    min_word_len: usize,
    max_black_run: usize,
) -> bool {
    let mut white_run = 0usize;
    let mut black_run = 0usize;
    let mut has_white = false;

    for c in 0..w {
        if blocks[row * w + c] {
            if white_run > 0 && white_run < min_word_len {
                return false;
            }
            white_run = 0;
            black_run += 1;
            if black_run > max_black_run {
                return false;
            }
        } else {
            has_white = true;
            black_run = 0;
            white_run += 1;
        }
    }

    if white_run > 0 && white_run < min_word_len {
        return false;
    }
    has_white
}

fn line_valid_col(
    w: usize,
    h: usize,
    blocks: &[bool],
    col: usize,
    min_word_len: usize,
    max_black_run: usize,
) -> bool {
    let mut white_run = 0usize;
    let mut black_run = 0usize;
    let mut has_white = false;

    for r in 0..h {
        if blocks[r * w + col] {
            if white_run > 0 && white_run < min_word_len {
                return false;
            }
            white_run = 0;
            black_run += 1;
            if black_run > max_black_run {
                return false;
            }
        } else {
            has_white = true;
            black_run = 0;
            white_run += 1;
        }
    }

    if white_run > 0 && white_run < min_word_len {
        return false;
    }
    has_white
}

fn white_run_len_row(w: usize, blocks: &[bool], row: usize, col: usize) -> usize {
    if blocks[row * w + col] {
        return 0;
    }
    let mut len = 1;
    let mut c = col;
    while c > 0 && !blocks[row * w + (c - 1)] {
        len += 1;
        c -= 1;
    }
    let mut c = col + 1;
    while c < w && !blocks[row * w + c] {
        len += 1;
        c += 1;
    }
    len
}

fn white_run_len_col(w: usize, h: usize, blocks: &[bool], row: usize, col: usize) -> usize {
    if blocks[row * w + col] {
        return 0;
    }
    let mut len = 1;
    let mut r = row;
    while r > 0 && !blocks[(r - 1) * w + col] {
        len += 1;
        r -= 1;
    }
    let mut r = row + 1;
    while r < h && !blocks[r * w + col] {
        len += 1;
        r += 1;
    }
    len
}

fn count_short_runs_near(
    w: usize,
    h: usize,
    blocks: &[bool],
    placed: &[(usize, usize)],
    short_len: usize,
) -> usize {
    let mut count = 0;
    for &(r, c) in placed {
        if c > 0 && white_run_len_row(w, blocks, r, c - 1) == short_len {
            count += 1;
        }
        if c + 1 < w && white_run_len_row(w, blocks, r, c + 1) == short_len {
            count += 1;
        }
        if r > 0 && white_run_len_col(w, h, blocks, r - 1, c) == short_len {
            count += 1;
        }
        if r + 1 < h && white_run_len_col(w, h, blocks, r + 1, c) == short_len {
            count += 1;
        }
    }
    count
}

fn is_white_connected(w: usize, h: usize, blocks: &[bool]) -> bool {
    let total_white = blocks.iter().filter(|&&b| !b).count();
    if total_white == 0 {
        return false;
    }
    let start = match blocks.iter().position(|&b| !b) {
        Some(idx) => idx,
        None => return false,
    };

    let mut visited = vec![false; w * h];
    let mut queue = VecDeque::with_capacity(total_white);
    visited[start] = true;
    queue.push_back(start);
    let mut seen = 1usize;

    while let Some(idx) = queue.pop_front() {
        let r = idx / w;
        let c = idx % w;

        let neighbors = [
            (r > 0).then(|| (r - 1) * w + c),
            (r + 1 < h).then(|| (r + 1) * w + c),
            (c > 0).then(|| r * w + (c - 1)),
            (c + 1 < w).then(|| r * w + (c + 1)),
        ];

        for n in neighbors.into_iter().flatten() {
            if !blocks[n] && !visited[n] {
                visited[n] = true;
                seen += 1;
                queue.push_back(n);
            }
        }
    }

    seen == total_white
}

fn max_white_run(w: usize, h: usize, blocks: &[bool]) -> usize {
    let mut max_len = 0usize;
    for r in 0..h {
        let mut run = 0usize;
        for c in 0..w {
            if blocks[r * w + c] {
                run = 0;
            } else {
                run += 1;
                if run > max_len {
                    max_len = run;
                }
            }
        }
    }
    for c in 0..w {
        let mut run = 0usize;
        for r in 0..h {
            if blocks[r * w + c] {
                run = 0;
            } else {
                run += 1;
                if run > max_len {
                    max_len = run;
                }
            }
        }
    }
    max_len
}

fn largest_open_square(w: usize, h: usize, blocks: &[bool]) -> usize {
    let mut dp = vec![0usize; w * h];
    let mut best = 0usize;
    for r in 0..h {
        for c in 0..w {
            if blocks[r * w + c] {
                continue;
            }
            let val = if r == 0 || c == 0 {
                1
            } else {
                1 + dp[(r - 1) * w + c]
                    .min(dp[r * w + (c - 1)])
                    .min(dp[(r - 1) * w + (c - 1)])
            };
            dp[r * w + c] = val;
            if val > best {
                best = val;
            }
        }
    }
    best
}

fn score_template(config: &TemplateConfig, blocks: &[bool]) -> f64 {
    let w = config.width;
    let h = config.height;
    let area = (w * h) as f64;
    let black_count = blocks.iter().filter(|&&b| b).count();
    let ratio = black_count as f64 / area;

    let mut score = 0.0;

    // 1. Proximity to target block ratio
    score -= (ratio - config.target_block_ratio).abs() * 80.0;

    // 2. Respect max_word_len cap
    let longest = max_white_run(w, h, blocks);
    if let Some(cap) = config.max_word_len {
        if longest > cap {
            score -= (longest - cap) as f64 * 45.0;
        }
    }

    // 3. Penalize large open white squares on medium/large grids (major fillability factor)
    let open_sq = largest_open_square(w, h, blocks);
    if w >= 8 && h >= 8 {
        if open_sq >= 5 {
            score -= (open_sq - 4) as f64 * 40.0;
        } else if open_sq == 4 {
            score -= 6.0;
        }
    } else if w >= 6 && h >= 6 && open_sq >= 5 {
        score -= 20.0;
    }

    // 4. Word-length profile tuned for Romanian wordlists
    let cw = blocks_to_crossword(w, h, blocks);
    let boundaries = parse_word_boundaries(&cw);
    if !boundaries.is_empty() {
        let total = boundaries.len() as f64;
        let three_count = boundaries.iter().filter(|b| b.length == 3).count() as f64;
        let three_ratio = three_count / total;
        if w >= 8 && h >= 8 && three_ratio > 0.35 {
            score -= (three_ratio - 0.35) * 60.0;
        }

        // Reward healthy average word length (Romanian peaks around 5-8 letters)
        let avg_len = boundaries.iter().map(|b| b.length).sum::<usize>() as f64 / total;
        let ideal_avg = if w <= 5 && h <= 5 {
            4.2
        } else if w <= 8 && h <= 8 {
            5.0
        } else {
            5.6
        };
        score -= (avg_len - ideal_avg).abs() * 8.0;
    }

    // 5. Reward interior black squares on medium/large grids so blocks aren't all glued to borders
    if w >= 8 && h >= 8 && black_count > 0 {
        let mut interior_blocks = 0usize;
        for r in 1..h - 1 {
            for c in 1..w - 1 {
                if blocks[r * w + c] {
                    interior_blocks += 1;
                }
            }
        }
        let interior_ratio = interior_blocks as f64 / black_count as f64;
        if interior_ratio < 0.45 {
            score -= (0.45 - interior_ratio) * 35.0;
        }
    }

    score
}

fn blocks_to_crossword(width: usize, height: usize, blocks: &[bool]) -> Crossword {
    let contents = blocks
        .iter()
        .map(|&is_black| if is_black { '.' } else { ' ' })
        .collect();
    Crossword {
        contents,
        width,
        height,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn parses_dimensions_variants() {
        assert_eq!(parse_dimensions("5x5"), Ok((5, 5)));
        assert_eq!(parse_dimensions("8X8"), Ok((8, 8)));
        assert_eq!(parse_dimensions("11×11"), Ok((11, 11)));
        assert_eq!(parse_dimensions(" 7 x 9 "), Ok((7, 9)));
        assert!(parse_dimensions("2x2").is_err());
        assert!(parse_dimensions("30x30").is_err());
        assert!(parse_dimensions("abc").is_err());
    }

    fn assert_invariants(config: &TemplateConfig, cw: &Crossword) {
        assert_eq!(cw.width(), config.width);
        assert_eq!(cw.height(), config.height);

        let blocks: Vec<bool> = cw.contents.iter().map(|&c| c == '.').collect();
        assert!(is_grid_fully_valid(config, &blocks));

        // Check symmetry
        for r in 0..config.height {
            for c in 0..config.width {
                let v = blocks[r * config.width + c];
                match config.symmetry {
                    Symmetry::Rotational => {
                        let sym = blocks[(config.height - 1 - r) * config.width + (config.width - 1 - c)];
                        assert_eq!(v, sym, "Rotational symmetry broken at ({}, {})", r, c);
                    }
                    Symmetry::Mirror => {
                        let sym = blocks[r * config.width + (config.width - 1 - c)];
                        assert_eq!(v, sym, "Mirror symmetry broken at ({}, {})", r, c);
                    }
                    Symmetry::None => {}
                }
            }
        }

        // Check every word slot has length >= min_word_len
        let boundaries = parse_word_boundaries(cw);
        assert!(!boundaries.is_empty());
        for b in &boundaries {
            assert!(
                b.length >= config.min_word_len,
                "Word at ({},{}) has length {} < {}",
                b.start_row,
                b.start_col,
                b.length,
                config.min_word_len
            );
        }
    }

    #[test]
    fn generates_valid_diverse_templates_for_5x5_8x8_11x11() {
        for &(w, h) in &[(5, 5), (8, 8), (11, 11), (7, 9)] {
            let cfg = TemplateConfig::for_size(w, h).unwrap();
            let mut unique_layouts = HashSet::new();
            for seed in 1..=30u64 {
                let cw = generate_template(&cfg, seed).unwrap();
                assert_invariants(&cfg, &cw);
                unique_layouts.insert(cw.rows().join("/"));
            }
            // Verify determinism
            let a = generate_template(&cfg, 42).unwrap();
            let b = generate_template(&cfg, 42).unwrap();
            assert_eq!(a, b);
            // Verify meaningful variety across seeds
            assert!(
                unique_layouts.len() >= 4,
                "Expected variety for {}x{}, got only {} distinct layouts",
                w,
                h,
                unique_layouts.len()
            );
        }
    }
}
