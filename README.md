# Rebusache

Daily Romanian newspaper-style crossword puzzles (*cuvinte încrucișate*) served as a static web app.

Instead of running a daily cron workflow, puzzles are pre-generated in large batches locally (grids via the Rust `xwords` solver + Romanian clues via any OpenAI-compatible LLM API), stored in an obfuscated format inside `web/public/puzzles/`, and published to GitHub Pages via a standard GitHub Actions workflow.

## Project Structure

- `xwords/` — Fast Rust crossword grid generator (`5×5` Easy, `8×8` Normal, `11×11` Hard) with Romanian DEX wordlists.
- `scripts/generate-puzzles.mjs` — Local zero-dependency Node.js pipeline that generates grids, grounds Romanian definitions via `dexonline.ro`, fills clues via an OpenAI-compatible LLM API, and writes obfuscated puzzle files + manifest.
- `scripts/dexonline.mjs` — Standalone CLI & library for fetching, ranking, and caching Romanian definitions from `dexonline.ro`.
- `web/` — Static Vite + React + TypeScript frontend (`web/public/puzzles/` holds the generated obfuscated puzzles).
- `.github/workflows/deploy.yml` — GitHub Actions workflow that builds `web/` and deploys to GitHub Pages on push to `main`.

---

## Generating Puzzles Locally

### 1. Prerequisites

- **Rust & Cargo** (to build `xwords` once — the pipeline will auto-build it if missing)
- **Node.js 18+** (zero `npm install` needed at the repo root)
- An **OpenAI-compatible Chat Completions API** endpoint (OpenAI, OpenRouter, Gemini, DeepSeek, Groq, or a local server like Ollama / LM Studio)

Build the Rust generator once (optional — the script also runs this automatically if the binary is missing):

```bash
cd xwords && cargo build --release && cd ..
```

### 2. Configure the LLM API

By default, the pipeline targets **local LM Studio** (`http://localhost:1234/v1`) with model `muse-glimmer-1.5-30b-mlx` and `--concurrency 1` (no `.env` or API key needed).

To use another model or a remote OpenAI-compatible provider, copy `.env.example` to `.env` (`.env` is gitignored) and override the values:

```bash
cp .env.example .env
```

Example `.env` (default local LM Studio):

```env
LLM_BASE_URL=http://localhost:1234/v1
LLM_MODEL=muse-glimmer-1.5-30b-mlx
LLM_API_KEY=
```

Any OpenAI-compatible `/chat/completions` provider works by changing `LLM_BASE_URL`, `LLM_MODEL`, and `LLM_API_KEY`:

| Provider | `LLM_BASE_URL` | Example `LLM_MODEL` |
| --- | --- | --- |
| LM Studio (local, default) | `http://localhost:1234/v1` | `muse-glimmer-1.5-30b-mlx` (`LLM_API_KEY` not required) |
| Ollama (local) | `http://localhost:11434/v1` | `qwen2.5:14b` (`LLM_API_KEY` not required) |
| OpenAI | `https://api.openai.com/v1` | `gpt-4o-mini` / `gpt-4.1-mini` |
| OpenRouter | `https://openrouter.ai/api/v1` | `openai/gpt-4o-mini` / `google/gemini-2.5-flash` |
| Google Gemini | `https://generativelanguage.googleapis.com/v1beta/openai` | `gemini-2.5-flash` |
| DeepSeek | `https://api.deepseek.com/v1` | `deepseek-chat` |
| Groq | `https://api.groq.com/openai/v1` | `llama-3.3-70b-versatile` |

### 3. Run the Batch Pipeline

Generate a batch of puzzles (all three difficulties per day: `easy`, `normal`, `hard`):

```bash
# Fill missing puzzles, then generate 90 new days after the latest existing date
node scripts/generate-puzzles.mjs --continue --days 90

# Or generate an explicit date range (raise --concurrency for cloud APIs)
node scripts/generate-puzzles.mjs --start 2026-12-27 --days 365 --concurrency 4

# Preview the plan without calling the LLM or writing files
node scripts/generate-puzzles.mjs --continue --days 30 --dry-run
```

**Resumable by default:**
- Existing `(date, difficulty)` puzzles are automatically skipped.
- `--continue` backfills any missing puzzles (failed or interrupted days) and then appends new days after the latest scheduled date.
- `index.json` is saved atomically after every completed puzzle, so pressing `Ctrl+C` or hitting an API rate limit never loses progress — re-run `--continue` to resume.
- Pass `--force` to regenerate already-existing puzzles.

### Useful Pipeline Commands & Options

```bash
# Check date range, total puzzles, and scheduled future days
node scripts/generate-puzzles.mjs --stats

# Decode and inspect a specific date's puzzles locally (to review clues/grids)
node scripts/generate-puzzles.mjs --inspect 2026-12-26
node scripts/generate-puzzles.mjs --inspect 2026-12-26 --difficulties easy

# Override wordlist (defaults to ro_dex_080 for all tiers; see xwords/words/)
node scripts/generate-puzzles.mjs --continue --days 30 --words-hard ro_dex_060

# Test the pipeline end-to-end without calling the LLM (writes placeholder clues)
node scripts/generate-puzzles.mjs --start 2027-01-01 --days 2 --skip-llm

# Re-encode any legacy plaintext puzzle files into the obfuscated format
node scripts/generate-puzzles.mjs --migrate

# Full CLI help
node scripts/generate-puzzles.mjs --help
```

### Grounding Clues with `dexonline.ro`

By default, the pipeline looks up Romanian dictionary definitions via `dexonline.ro` (`https://dexonline.ro/definitie/<word>/json`) so the LLM never hallucinates rare, regional, or short Romanian words. Lookups are throttled politely (`--dex-delay-ms 200`) and cached locally in `.cache/dexonline.json` (gitignored) so each unique word is only fetched once across large batches.

Two grounding modes are supported:
- `--dex-mode prefetch` *(default)* — Fetches and caches DEX definitions for every word in the puzzle up front and injects clean, deduplicated excerpts (prioritizing `DEX '16`, `DEX '09`, `NODEX`, `DEXI`, `MDN '00`) directly into the prompt. Works with 100% of OpenAI-compatible endpoints in a single LLM request per puzzle.
- `--dex-mode tool` — Exposes `get_dex_definitions` as an OpenAI function-calling tool (`tools`) so the model queries `dexonline.ro` on demand via `tool_calls` before producing the final JSON (automatically falls back to `prefetch` if a provider doesn't support `tools`).
- `--no-dex` (or `--dex-mode off`) — Disables `dexonline.ro` lookups completely.

You can also run the lookup tool standalone from the command line:

```bash
node scripts/dexonline.mjs agud băuni aspri
node scripts/dexonline.mjs --json urzi cian
```

After generating puzzles, commit `web/public/puzzles/` and push to `main` to publish them.

---

## Obfuscation & Future Puzzle Hiding

Because future puzzles are committed into `web/public/puzzles/` ahead of time, Rebusache uses a lightweight shared obfuscation layer (`web/src/lib/puzzleCodec.js`) so future puzzles and answers are not casually readable in the repository or browser network tab:

1. **Opaque filenames**: Each puzzle is saved at `web/public/puzzles/data/<16-hex-slug>.json` derived from `(key, date, difficulty)` rather than exposing dates or difficulties in filenames.
2. **Obfuscated payloads & manifest**: Both `web/public/puzzles/index.json` and every puzzle file are stored as `{ "v": 1, "d": "<base64>" }` using a keyed stream cipher with a per-file random IV and integrity checksum. No plaintext grids, answers, clues, or future dates appear in static files.
3. **Client-side release gating**: `web/src/lib/api.ts` filters the decoded manifest to dates `<= local today` and blocks direct URL navigation to future dates until their release day arrives.
   - During local development (`pnpm dev`), you can append `?preview=1` to the URL to preview scheduled future puzzles. This preview mode is automatically stripped out in production builds.
4. **Optional custom key**: By default a shared built-in key is used so local generation and deployment work out of the box. If you want to customize it, set `PUZZLE_OBF_KEY` in `.env` when generating and set a GitHub repository variable `PUZZLE_OBF_KEY` (passed as `VITE_PUZZLE_KEY` in `.github/workflows/deploy.yml`).

---

## Local Web Development

```bash
cd web
pnpm install
pnpm dev
```

Build the production bundle:

```bash
cd web
pnpm build
pnpm preview
```

---

## Publishing via GitHub Actions

`.github/workflows/deploy.yml` builds `web/` and deploys `web/dist` to GitHub Pages automatically on every push to `main` (and via manual **Run workflow** dispatch).

To enable it in your GitHub repository:
1. Go to **Settings → Pages**.
2. Under **Build and deployment → Source**, choose **GitHub Actions**.
3. Push your generated puzzles in `web/public/puzzles/` to `main`.
