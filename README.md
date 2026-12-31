# Rebusache

Romanian newspaper-style crossword puzzles (*cuvinte încrucișate*) published as a weekend series. Each weekend has three puzzles that unlock one per day at **02:00 local time**: **Easy on Friday**, **Normal on Saturday**, and **Hard on Sunday**.

Instead of running a daily cron workflow, puzzles are pre-generated in large batches locally (grids via the Rust `xwords` solver + Romanian clues via any OpenAI-compatible LLM API), stored in an obfuscated format inside `web/public/puzzles/`, and published to GitHub Pages via a standard GitHub Actions workflow.

## Project Structure

- `xwords/` — Fast Rust crossword grid generator (`5×5` Easy, `8×8` Medium, `11×11` Hard) with Romanian DEX wordlists.
- `scripts/build-wordlist.mjs` — Builds the frequency-ranked Romanian wordlist (`xwords/words/ro_freq.txt` + `ro_freq.bincode`) by combining `ro_dex_080.txt` with `rspeer/wordfreq` and `hermitdave/FrequencyWords`.
- `scripts/generate-puzzles.mjs` — Local zero-dependency Node.js pipeline that generates frequency-ranked grids, gates/grounds Romanian definitions via `dexonline.ro`, fills clues via an OpenAI-compatible LLM API, and writes obfuscated puzzle files + manifest.
- `scripts/dexonline.mjs` — Standalone CLI & library for fetching, ranking, classifying, and caching Romanian definitions from `dexonline.ro`.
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

By default, the pipeline targets **local LM Studio** (`http://localhost:1234/v1`) with model `muse-glimmer-1.5-30b-mlx` and sequential generation (no `.env` or API key needed).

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

Generate weekend puzzles according to the schedule: **Friday `easy`**, **Saturday `medium`**, **Sunday `hard`**. Each puzzle is stored under its release date and hidden by the web app until 02:00 local time on that day.

```bash
# Fill missing weekend puzzles, then scan 90 calendar days after the latest existing date
node scripts/generate-puzzles.mjs --continue --days 90

# Or scan an explicit calendar range (only Fri/Sat/Sun slots are generated)
node scripts/generate-puzzles.mjs --start 2027-01-01 --days 365

# Preview the plan without calling the LLM or writing files
node scripts/generate-puzzles.mjs --continue --days 30 --dry-run
```

**Resumable by default:**
- Existing scheduled `(date, difficulty)` puzzles are automatically skipped.
- `--continue` backfills any missing scheduled puzzle on existing dates and then scans new days after the latest scheduled date.
- `index.json` is saved atomically after every completed puzzle, so pressing `Ctrl+C` or hitting an API rate limit never loses progress — re-run `--continue` to resume.
- Pass `--force` to regenerate already-existing puzzles.
- `--difficulties` can restrict generation to a subset (e.g. `--difficulties easy` only generates Friday puzzles).

### Useful Pipeline Commands & Options

```bash
# Check date range, total puzzles, and scheduled future days
node scripts/generate-puzzles.mjs --stats

# Decode and inspect a specific release date's puzzle locally (to review clues/grids)
node scripts/generate-puzzles.mjs --inspect 2026-12-25
node scripts/generate-puzzles.mjs --inspect 2026-12-25 --difficulties easy

# Rebuild the frequency-ranked Romanian wordlist (ro_freq.txt + ro_freq.bincode)
node scripts/build-wordlist.mjs

# Override wordlist or scoring thresholds (defaults to ro_freq: min-score 60/40/40, word-bias 2.0/1.5/1.0, best-of 12/4/2)
node scripts/generate-puzzles.mjs --continue --days 30 --words-hard ro_dex_060
node scripts/generate-puzzles.mjs --continue --days 30 --min-score 65 --word-bias 4.0 --best-of 16

# Test the pipeline end-to-end without calling the LLM (writes placeholder clues)
node scripts/generate-puzzles.mjs --start 2027-01-01 --days 2 --skip-llm

# Re-encode any legacy plaintext puzzle files into the obfuscated format
node scripts/generate-puzzles.mjs --migrate

# Full CLI help
node scripts/generate-puzzles.mjs --help
```

### Word Variety & Clue Deduplication

Generation runs sequentially and loads the answers and clues of all existing puzzles (excluding the puzzles being regenerated) before starting:

- **Recency-weighted word scores** — recently used answers are downgraded in a temporary copy of the scored wordlist. The multiplier follows a one-year cooldown (`--recency-days`, default `365`; `0` disables): never-used words keep their base score, a word used six months ago is multiplied by `0.75`, and a word used today by `0.5` (`--recency-min-multiplier`). Base-score qualification (`min-score`) filters the wordlist first; demoted effective scores may then fall below that cutoff so recent words remain soft-eligible while being strongly deprioritized.
- **Hard short-window exclusion** — answers used within the last 21 days are removed from the temporary wordlist (`--hard-exclude-days`, default `21`; `0` disables). If no grid can be filled (or passes the DEX gate), the generator automatically retries with a halved window and then with exclusion disabled, so short-word constraints cannot block generation.
- **Best-of overlap penalty** — `xwords` receives the recent words and their recency weights through `--avoid-words` and subtracts `--overlap-penalty` (default `25`) multiplied by the summed weights from each candidate grid's composite score, so `--best-of` prefers grids with fresher answers.
- **Clue similarity repair** — every candidate clue is compared with clues from other puzzles and earlier clues in the same puzzle. Exact duplicates, high token Jaccard/containment, or long verbatim runs are rejected and only those slots are regenerated in the next repair round.

### Grounding Clues with `dexonline.ro`

By default, the pipeline uses the frequency-ranked `ro_freq` wordlist (`min-score` 60/40/40, `word-bias` 2.0/1.5/1.0, `best-of` 12/4/2 across `easy`/`medium`/`hard`) and looks up Romanian dictionary definitions via `dexonline.ro` (`https://dexonline.ro/definitie/<word>/json`). Before calling the LLM, `classifyDexEntry` gates each candidate grid against tier limits for `invalid`, `obscure` (archaic/regional/rare/prefix), `sensitive` (explicit anatomical/sexual/excretory terms plus DEX `(Trv.)`/`(Vulgar)` entries; 0 on easy/medium, at most 1 on hard), `colloquial`, and `specialist` words — rejecting any grid outside the gate and retrying fresh seeds (up to 12/8/16 attempts); a puzzle fails instead of writing a flagged grid when no attempt passes. Grid answers must match the exact DEX headword spelling, including diacritics (a diacritic-folded match such as `CARA` vs `CĂRA` is rejected), and stale cached entries that no longer classify as usable are refreshed. Clue candidates are also rejected for dictionary markup/labels, truncation ellipses, long parenthetical qualifiers, excessive length (>12 words), or verbatim copying from the DEX excerpt, and regenerated in repair rounds. Lookups are throttled politely (`--dex-delay-ms 200`) and cached locally in `.cache/dexonline.json` (gitignored) so each unique word is only fetched once across large batches.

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
3. **Client-side release gating**: `web/public/puzzles/index.json` is bundled at build time through a Vite virtual module so the landing page renders immediately without a loading state. At runtime, `web/src/lib/api.ts` filters the decoded manifest to release dates whose local **02:00** unlock moment has passed and blocks direct URL navigation to locked puzzles until their release day arrives. The landing page always shows all three difficulty cards with an availability snippet (Friday Easy, Saturday Medium, Sunday Hard). Before Friday, it keeps showing the previous weekend's puzzles until all available ones are completed; once completed, it switches to the upcoming weekend. The history calendar is organized around Friday–Sunday weekend cycles. The "Vezi ediția anterioară" link opens the history calendar on the previous edition's month with that week selected.
   - During local development (`pnpm dev`), you can append `?preview=1` to preview scheduled future puzzles, `?reveal=1` (or `?reveal`) to display each answer word after its clue, and `?date=YYYY-MM-DD` to simulate local noon on that ISO date (release gates, active weekend cycle, and archive reflect how the app looks on that day). All dev query parameters are automatically stripped out in production builds.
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

## SEO & Metadata

The production domain is **https://rebusache.ro/**.

- `web/index.html` — canonical URL, robots/theme-color tags, Open Graph/Twitter cards, web manifest link, and JSON-LD (`WebSite` + `WebApplication`).
- `web/src/lib/seo.ts` — per-route document title and description updates for the landing, puzzle, and history views.
- `web/public/robots.txt`, `web/public/sitemap.xml`, `web/public/site.webmanifest` — crawler, sitemap, and install metadata.
- `web/public/og-image.jpg` — 1200×630 social preview image.
- `web/public/CNAME` — GitHub Pages custom domain (`rebusache.ro`).

---

## Publishing via Cloudflare Workers (Wrangler)

`web/wrangler.jsonc` deploys the Vite build output (`web/dist`) as a static-assets Worker with SPA fallback.

```bash
cd web
pnpm install
pnpm exec wrangler login   # first time only
pnpm deploy                # build + deploy to <name>.<subdomain>.workers.dev
```

For automatic deploys from GitHub in the Cloudflare dashboard, connect the repo and set:

- **Root directory**: `/web`
- **Build command**: None (Wrangler's `build.command` in `web/wrangler.jsonc` runs `pnpm build` during deploy)
- **Deploy command**: `npx wrangler deploy`

`web/pnpm-workspace.yaml` includes `packages: ['.']` so Cloudflare's pnpm 9 build environment can install the project.

If you use a custom obfuscation key (`PUZZLE_OBF_KEY`), set `VITE_PUZZLE_KEY` in `web/.env.local` (or the shell environment) before `pnpm deploy`. To bind the custom domain `rebusache.ro`, uncomment the `routes` entry in `web/wrangler.jsonc` once the domain's zone is active in your Cloudflare account.

---

## Publishing via GitHub Actions

`.github/workflows/deploy.yml` builds `web/` and deploys `web/dist` to GitHub Pages automatically on every push to `main` (and via manual **Run workflow** dispatch).

To enable it in your GitHub repository:
1. Go to **Settings → Pages**.
2. Under **Build and deployment → Source**, choose **GitHub Actions**.
3. Push your generated puzzles in `web/public/puzzles/` to `main`.
