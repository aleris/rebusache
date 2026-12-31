# xwords (Rebusache Grid Generator)

Fast Rust crossword grid generator tailored for **Rebusache** (Romanian daily crosswords), optimized for unattended execution in GitHub Actions.

## Key Improvements Over Original `xwords-rs`

- **Procedural template generation**: `--generate WxH` (`-g`) creates fresh, symmetric, connected newspaper grids on the fly (no 2-letter glue, tuned for Romanian word-length distributions), with automatic template retries if a layout stalls.
- **In-place backtracking solver**: O(slots) search stack memory instead of cloning boards per candidate.
- **Full-grid word uniqueness**: Prevents duplicate words across the entire puzzle, including non-intersecting slots.
- **Random restarts & deterministic seeds**: `--attempt-time` restarts out of heavy-tailed dead ends; `--seed` guarantees cross-platform reproducible fills.
- **Collision-free, bounded caches**: Pattern-keyed caches with memory caps to avoid OOM on CI runners.
- **Runtime wordlist paths**: Resolves `--words` from `--words-dir`, `./words`, `<exe_dir>/words`, or direct file paths (no hardcoded compile-time paths).
- **Romanian diacritics folding & sanitization**: Rejects multi-word/hyphenated entries (e.g. spaces/hyphens), normalizes legacy cedillas (`Ş/Ţ` → `Ș/Ț`), and supports `--fold-diacritics` for classic ASCII Romanian *rebus* rules.
- **Structured JSON output**: `--format json` emits grid rows plus standard numbered `across` and `down` entries ready for the LLM clue pipeline and static frontend.
- **Lean CI build**: `pprof` is gated behind `--features profile` (not built by default).

## Usage

```bash
# Build release binary
cargo build --release

# Easy daily puzzle (5x5 procedural grid, high-frequency Romanian words, JSON output)
./target/release/xwords \
  --generate 5x5 \
  -w ro_freq --min-score 60 --word-bias 3.5 --best-of 12 \
  --seed 20261226 \
  -f json -l

# Medium daily puzzle (8x8 procedural grid)
./target/release/xwords \
  --generate 8x8 \
  -w ro_freq --min-score 40 --word-bias 2.5 --best-of 6 \
  --seed 20261226 \
  --attempt-time 4 --max-time 45 \
  -f json -o medium.json -l

# Hard daily puzzle (11x11 procedural grid)
./target/release/xwords \
  --generate 11x11 \
  -w ro_freq --min-score 25 --word-bias 1.5 --best-of 4 \
  --seed 20261226 \
  --attempt-time 5 --max-time 60 \
  -f json -o hard.json -l

# Inspect a procedurally generated template without filling it
./target/release/xwords --generate 8x8 --template-only --seed 42 -l

# Penalize recently used answers during --best-of selection (WORD<TAB>WEIGHT lines)
./target/release/xwords \
  --generate 8x8 -w ro_freq --min-score 40 --word-bias 1.5 --best-of 4 \
  --avoid-words recent-words.tsv --overlap-penalty 25 \
  --seed 20261226 -f json

# Or fill an explicit template file (optionally ASCII-folded with --fold-diacritics)
./target/release/xwords \
  -i grids/starlet/puzzle_day_1_a.txt \
  -w ro_dex_080 \
  --fold-diacritics \
  --seed 20261226 \
  -f json -l

# Precompile a .txt wordlist into a fast .bincode trie (optionally ASCII-folded)
./target/release/xwords --build-trie words/ro_dex_080.txt --fold-diacritics
```

## Wordlists

Located in `words/`:
- `ro_freq` — Frequency-ranked Romanian wordlist (`1..100` scores from `wordfreq` + `FrequencyWords` over `ro_dex_080`, stored in v2 `XWT2` bincode format; rebuilt via `node scripts/build-wordlist.mjs`)
- `ro_dex_080` — Most common Romanian words (unweighted; legacy bincode)
- `ro_dex_070`, `ro_dex_060`, `ro_dex_050`, `ro_dex_025` — Medium-to-challenging thresholds
- `ro_dex_000` — Full Romanian Scrabble dictionary (hardest)
