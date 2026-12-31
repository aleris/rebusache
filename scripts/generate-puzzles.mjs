#!/usr/bin/env node
/**
 * Rebusache Local Puzzle Generation Pipeline
 *
 * Generates batches of Romanian crossword puzzles using the Rust `xwords` solver,
 * fills Romanian clues via any OpenAI-compatible Chat Completions API, and writes
 * obfuscated puzzle payloads + manifest into `web/public/puzzles/`.
 *
 * Zero external npm dependencies (requires Node.js 18+).
 */

import { execFile, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  decodeManifest,
  decodePuzzle,
  encodeManifest,
  encodePuzzle,
  isObfuscatedEnvelope,
  puzzleFilePath,
} from '../web/src/lib/puzzleCodec.js';
import {
  classifyDexEntry,
  createDexClient,
  DEFAULT_DEX_BASE_URL,
  DEFAULT_DEX_CACHE_PATH,
  DEFAULT_DEX_DELAY_MS,
  findDictionaryArtifact,
  formatDexEntryForPrompt,
} from './dexonline.mjs';

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const REPO_ROOT = resolve(__dirname, '..');

const DIFFICULTIES = ['easy', 'medium', 'hard'];

const DIFFICULTY_PRESETS = {
  easy: {
    size: '5x5',
    label: 'Ușor',
    words: 'ro_freq',
    minScore: 60,
    wordBias: 2.0,
    bestOf: 12,
    attemptTime: 3,
    maxTime: 25,
    maxGridAttempts: 12,
    dexGate: {
      maxInvalid: 0,
      maxObscure: 0,
      maxColloquial: 0,
      maxSpecialist: 1,
      maxSensitive: 0,
    },
    clueStyle:
      'UȘOR: definiții directe, familiare, pe sensul cel mai cunoscut al cuvântului.',
  },
  medium: {
    size: '8x8',
    label: 'Echilibrat',
    words: 'ro_freq',
    minScore: 40,
    wordBias: 1.5,
    bestOf: 4,
    attemptTime: 3,
    maxTime: 30,
    maxGridAttempts: 8,
    dexGate: {
      maxInvalid: 0,
      maxObscure: 1,
      maxColloquial: 1,
      maxSpecialist: 4,
      maxSensitive: 0,
    },
    clueStyle:
      'ECHILIBRAT: definiții clasice de rebus, concise, precise și variate.',
  },
  hard: {
    size: '11x11',
    label: 'Greu',
    words: 'ro_freq',
    minScore: 40,
    wordBias: 1.0,
    bestOf: 3,
    attemptTime: 2,
    maxTime: 30,
    maxGridAttempts: 16,
    dexGate: {
      maxInvalid: 0,
      maxObscure: 2,
      maxColloquial: 6,
      maxSpecialist: 12,
      maxSensitive: 1,
    },
    clueStyle:
      'GREU: definiții rafinate, nuanțate sau culturale, dar corecte și fără ambiguitate.',
  },
};

const RO_MONTHS_SHORT_CAP = [
  'Ian',
  'Feb',
  'Mar',
  'Apr',
  'Mai',
  'Iun',
  'Iul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const FOLD_MAP = {
  Ă: 'A',
  Â: 'A',
  Î: 'I',
  Ș: 'S',
  Ş: 'S',
  Ț: 'T',
  Ţ: 'T',
};

// -------------------- .env loader --------------------

function loadDotEnv(envPath) {
  if (!existsSync(envPath)) return;
  const content = readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    if (process.env[key] !== undefined && process.env[key] !== '') continue;

    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

// -------------------- Date & text helpers --------------------

function localIsoDate(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseIsoDateStrict(iso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) {
    throw new Error(`Invalid ISO date "${iso}" (expected YYYY-MM-DD).`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    throw new Error(`Invalid calendar date "${iso}".`);
  }
  return dt;
}

function addDaysIso(iso, deltaDays) {
  const dt = parseIsoDateStrict(iso);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function enumerateDates(startIso, endIso) {
  const start = parseIsoDateStrict(startIso);
  const end = parseIsoDateStrict(endIso);
  if (end < start) {
    throw new Error(`End date (${endIso}) is before start date (${startIso}).`);
  }
  const dates = [];
  for (let cur = new Date(start); cur <= end; cur.setUTCDate(cur.getUTCDate() + 1)) {
    const y = cur.getUTCFullYear();
    const m = String(cur.getUTCMonth() + 1).padStart(2, '0');
    const d = String(cur.getUTCDate()).padStart(2, '0');
    dates.push(`${y}-${m}-${d}`);
  }
  return dates;
}

// Weekend schedule: puzzles are stored under their release date.
// Friday = easy, Saturday = medium, Sunday = hard; each unlocks at 02:00 local time.
const WEEKEND_DAY_TO_DIFFICULTY = {
  5: 'easy', // Friday
  6: 'medium', // Saturday
  0: 'hard', // Sunday
};

function getScheduledDifficulty(dateIso) {
  const dt = parseIsoDateStrict(dateIso);
  return WEEKEND_DAY_TO_DIFFICULTY[dt.getUTCDay()] ?? null;
}

function getWeekendCycleFriday(dateIso) {
  const dt = parseIsoDateStrict(dateIso);
  const day = dt.getUTCDay();
  if (day === 5) return dateIso;
  if (day === 6) return addDaysIso(dateIso, -1);
  if (day === 0) return addDaysIso(dateIso, -2);
  return dateIso;
}

function buildWeekendTasks(dates, difficulties, existingFileFor, { force = false } = {}) {
  const tasks = [];
  let skippedExisting = 0;
  let scheduledSlots = 0;

  for (const date of dates) {
    const difficulty = getScheduledDifficulty(date);
    if (!difficulty || !difficulties.includes(difficulty)) continue;
    scheduledSlots++;
    if (!force && existingFileFor(date, difficulty)) {
      skippedExisting++;
      continue;
    }
    tasks.push({ date, difficulty });
  }

  return { tasks, skippedExisting, scheduledSlots };
}

function formatTitle(dateIso, difficulty) {
  const [y, m, d] = dateIso.split('-').map(Number);
  const month = RO_MONTHS_SHORT_CAP[m - 1] ?? String(m);
  const label = DIFFICULTY_PRESETS[difficulty].label;
  return `Rebusache ${label} — ${d} ${month} ${y}`;
}

function normalizeRomanianText(text) {
  return String(text ?? '')
    .replace(/ş/g, 'ș')
    .replace(/Ş/g, 'Ș')
    .replace(/ţ/g, 'ț')
    .replace(/Ţ/g, 'Ț')
    .replace(/\s+/g, ' ')
    .trim();
}

function foldRomanian(text) {
  return Array.from(String(text).toLocaleUpperCase('ro-RO'))
    .map((ch) => FOLD_MAP[ch] ?? ch)
    .join('');
}

function countPlayableLetters(grid) {
  let count = 0;
  for (const row of grid) {
    for (const ch of Array.from(row)) {
      if (ch !== '.' && ch !== '#' && ch !== ' ') count++;
    }
  }
  return count;
}

function deriveSeed(dateIso, difficulty, salt, attempt = 0) {
  const str = `${salt}|${dateIso}|${difficulty}|${attempt}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x243f6a88;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  // Combine into a safe positive 53-bit integer for CLI `--seed`
  return (h1 & 0x001fffff) * 0x100000000 + (h2 >>> 0) || 1;
}

// -------------------- Dataset history, recency & clue similarity --------------------

const RECENCY_WORDLIST_DIR = join(REPO_ROOT, '.cache', 'recency-wordlists');

const CLUE_SIMILARITY_JACCARD = 0.65;
const CLUE_SIMILARITY_CONTAINMENT = 0.9;
const CLUE_SIMILARITY_MIN_TOKENS = 4;
const CLUE_SIMILARITY_LONGEST_RUN = 5;

const scoredWordlistCache = new Map();

function slotKey(date, difficulty) {
  return `${date}|${difficulty}`;
}

function daysBetweenIso(a, b) {
  return Math.abs(parseIsoDateStrict(a) - parseIsoDateStrict(b)) / 86_400_000;
}

function normalizeAnswerKey(answer, foldDiacritics = false) {
  const upper = normalizeRomanianText(answer).toLocaleUpperCase('ro-RO');
  return foldDiacritics ? foldRomanian(upper) : upper;
}

function makeClueRecord(answer, clueText) {
  const clue = normalizeRomanianText(clueText);
  const normalized = normalizeForCopyCheck(clue);
  const tokens = normalized.split(' ').filter(Boolean);
  return {
    answer: normalizeRomanianText(answer),
    clue,
    normalized,
    tokens,
    tokenSet: new Set(tokens),
  };
}

function puzzleHistoryRecord(puzzle, foldDiacritics = false) {
  const entries = [...puzzle.across, ...puzzle.down];
  return {
    date: puzzle.date,
    difficulty: puzzle.difficulty,
    words: new Set(entries.map((e) => normalizeAnswerKey(e.answer, foldDiacritics))),
    clues: entries.map((e) => makeClueRecord(e.answer, e.clue)),
  };
}

function loadHistoryStore(outputDir, manifest, obfKey, excludeKeys, foldDiacritics = false) {
  const store = new Map();
  for (const [date, dayEntry] of Object.entries(manifest.days)) {
    for (const diff of DIFFICULTIES) {
      const info = dayEntry?.[diff];
      if (!info) continue;
      const key = slotKey(date, diff);
      if (excludeKeys.has(key)) continue;
      const fullPath = resolvePublicFile(outputDir, info.file);
      if (!existsSync(fullPath)) continue;
      try {
        const raw = JSON.parse(readFileSync(fullPath, 'utf8'));
        const puzzle = decodePuzzle(raw, date, diff, obfKey);
        store.set(key, puzzleHistoryRecord(puzzle, foldDiacritics));
      } catch (err) {
        console.warn(
          `[warn] Could not decode ${relative(REPO_ROOT, fullPath)} for history: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }
  }
  return store;
}

function computeNearestWordUsage(historyStore, date) {
  const nearest = new Map();
  for (const slot of historyStore.values()) {
    const distance = daysBetweenIso(date, slot.date);
    for (const word of slot.words) {
      const prev = nearest.get(word);
      if (prev === undefined || distance < prev) nearest.set(word, distance);
    }
  }
  return nearest;
}

function resolveDifficultyWordParams(difficulty, opts) {
  const preset = DIFFICULTY_PRESETS[difficulty];
  const wordlist = opts.wordsByDiff[difficulty] || opts.wordsAll || preset.words;
  const isScored = wordlist === 'ro_freq' || wordlist.includes('freq');
  return {
    preset,
    wordlist,
    isScored,
    minScore: opts.minScore !== null ? opts.minScore : isScored ? preset.minScore : 0,
    wordBias: opts.wordBias !== null ? opts.wordBias : isScored ? preset.wordBias : 0,
    bestOf: opts.bestOf !== null ? opts.bestOf : isScored ? preset.bestOf : 1,
  };
}

function resolveScoredWordlistPath(wordlist, wordsDir) {
  if (existsSync(wordlist)) {
    return wordlist.endsWith('.txt') ? wordlist : null;
  }
  const txtPath = join(wordsDir, `${wordlist}.txt`);
  return existsSync(txtPath) ? txtPath : null;
}

function loadScoredWordlist(filePath) {
  if (scoredWordlistCache.has(filePath)) return scoredWordlistCache.get(filePath);
  let parsed = null;
  try {
    const lines = readFileSync(filePath, 'utf8').split(/\r?\n/);
    const entries = [];
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const [word, scoreRaw] = trimmed.split('\t');
      const score = Number(scoreRaw);
      if (!word || !Number.isFinite(score)) continue;
      entries.push({ word, score });
    }
    if (entries.length > 0) parsed = entries;
  } catch {
    parsed = null;
  }
  scoredWordlistCache.set(filePath, parsed);
  return parsed;
}

function prepareTaskGeneration({
  date,
  difficulty,
  opts,
  historyStore,
  hardExcludeDays = opts.hardExcludeDays,
}) {
  const params = resolveDifficultyWordParams(difficulty, opts);
  const cleanupFiles = [];
  let wordsArg = params.wordlist;
  let avoidFile = null;
  let xwordsMinScore = params.minScore;
  let hardExcludedCount = 0;

  const cooldownDays = opts.recencyDays;
  const nearest =
    cooldownDays > 0 || hardExcludeDays > 0
      ? computeNearestWordUsage(historyStore, date)
      : new Map();

  const recencyForWord = (wordKey) => {
    const distance = nearest.get(wordKey);
    if (cooldownDays <= 0 || distance === undefined) {
      return { freshness: 1, multiplier: 1, overlapWeight: 0 };
    }
    const freshness = Math.max(0, Math.min(1, distance / cooldownDays));
    const multiplier =
      opts.recencyMinMultiplier + (1 - opts.recencyMinMultiplier) * freshness;
    return { freshness, multiplier, overlapWeight: 1 - freshness };
  };

  if (params.isScored && (cooldownDays > 0 || hardExcludeDays > 0)) {
    const baseTxtPath = resolveScoredWordlistPath(params.wordlist, opts.wordsDir);
    const entries = baseTxtPath ? loadScoredWordlist(baseTxtPath) : null;
    if (entries) {
      const lines = [];
      let changed = false;
      for (const { word, score } of entries) {
        if (params.minScore > 0 && score < params.minScore) continue;
        const wordKey = opts.foldDiacritics
          ? foldRomanian(word)
          : normalizeAnswerKey(word);
        const distance = nearest.get(wordKey);
        if (hardExcludeDays > 0 && distance !== undefined && distance <= hardExcludeDays) {
          hardExcludedCount++;
          changed = true;
          continue;
        }
        const { multiplier } = recencyForWord(wordKey);
        const effectiveScore = Math.max(1, Math.round(score * multiplier));
        if (effectiveScore !== score) changed = true;
        lines.push(`${word}\t${effectiveScore}`);
      }
      if (changed) {
        mkdirSync(RECENCY_WORDLIST_DIR, { recursive: true });
        const filePath = join(
          RECENCY_WORDLIST_DIR,
          `${date}-${difficulty}-${process.pid}-${Math.random().toString(16).slice(2, 8)}.txt`,
        );
        writeFileSync(filePath, `${lines.join('\n')}\n`, 'utf8');
        cleanupFiles.push(filePath);
        wordsArg = filePath;
        // Base-score qualification already filtered above; let demoted
        // effective scores fall below the original min-score cutoff.
        xwordsMinScore = 0;
      }
    }
  }

  if (opts.overlapPenalty > 0 && cooldownDays > 0) {
    const lines = [];
    for (const [wordKey, distance] of nearest) {
      if (distance >= cooldownDays) continue;
      const weight = 1 - Math.max(0, distance / cooldownDays);
      if (weight <= 0) continue;
      lines.push(`${wordKey}\t${weight.toFixed(4)}`);
    }
    if (lines.length > 0) {
      mkdirSync(RECENCY_WORDLIST_DIR, { recursive: true });
      const filePath = join(
        RECENCY_WORDLIST_DIR,
        `${date}-${difficulty}-${process.pid}-${Math.random().toString(16).slice(2, 8)}.avoid.txt`,
      );
      writeFileSync(filePath, `${lines.join('\n')}\n`, 'utf8');
      cleanupFiles.push(filePath);
      avoidFile = filePath;
    }
  }

  return {
    wordsArg,
    logicalWordlist: params.wordlist,
    minScore: xwordsMinScore,
    wordBias: params.wordBias,
    bestOf: params.bestOf,
    avoidFile,
    cleanupFiles,
    hardExcludedCount,
    hardExcludeDays,
  };
}

function longestCommonTokenRun(aTokens, bTokens) {
  if (aTokens.length === 0 || bTokens.length === 0) return 0;
  let prev = new Array(bTokens.length + 1).fill(0);
  let best = 0;
  for (const wa of aTokens) {
    const cur = new Array(bTokens.length + 1).fill(0);
    for (let j = 1; j <= bTokens.length; j++) {
      if (wa === bTokens[j - 1]) {
        cur[j] = prev[j - 1] + 1;
        if (cur[j] > best) best = cur[j];
      }
    }
    prev = cur;
  }
  return best;
}

function cluesTooSimilar(a, b) {
  if (a.normalized === b.normalized) return true;
  if (Math.min(a.tokenSet.size, b.tokenSet.size) < 3) return false;
  let shared = 0;
  for (const token of a.tokenSet) {
    if (b.tokenSet.has(token)) shared++;
  }
  if (shared < 3) return false;
  const union = a.tokenSet.size + b.tokenSet.size - shared;
  const jaccard = shared / union;
  const containment = shared / Math.min(a.tokenSet.size, b.tokenSet.size);
  if (jaccard >= CLUE_SIMILARITY_JACCARD) return true;
  if (
    Math.min(a.tokenSet.size, b.tokenSet.size) >= CLUE_SIMILARITY_MIN_TOKENS &&
    containment >= CLUE_SIMILARITY_CONTAINMENT
  ) {
    return true;
  }
  if (Math.min(a.tokens.length, b.tokens.length) >= CLUE_SIMILARITY_LONGEST_RUN) {
    return longestCommonTokenRun(a.tokens, b.tokens) >= CLUE_SIMILARITY_LONGEST_RUN;
  }
  return false;
}

function findSimilarClue(candidate, others) {
  for (const other of others) {
    if (cluesTooSimilar(candidate, other)) return other;
  }
  return null;
}

// -------------------- CLI argument parsing --------------------

function printUsage() {
  console.log(`
Rebusache Local Puzzle Generation Pipeline

Usage:
  node scripts/generate-puzzles.mjs [options]

Weekend Schedule:
  Friday = easy, Saturday = medium, Sunday = hard (stored under each release date).
  The web app hides each puzzle until 02:00 local time on its release date.

Batch Generation Options:
  --start <YYYY-MM-DD>      First calendar date to scan (default: today; overrides --continue)
  --continue                Backfill missing weekend puzzles, then generate new days after the latest date in index.json
  --days <N>                Number of calendar days to scan (default: 1); only Fri/Sat/Sun produce puzzles
  --end <YYYY-MM-DD>        Inclusive end date (alternative to --days)
  --difficulties <csv>      Restrict to a subset of easy,medium,hard (default: all scheduled slots)
  --force                   Overwrite existing puzzles instead of skipping them
  --seed-salt <str>         Salt for deterministic grid seeds (default: rebusache-2026)
  --words <name>            Override xwords wordlist for all difficulties (default: ro_freq)
  --words-easy <name>       Override wordlist for easy puzzles
  --words-medium <name>     Override wordlist for medium puzzles
  --words-hard <name>       Override wordlist for hard puzzles
  --min-score <N>           Override minimum word frequency score (1..100; scored wordlists only)
  --word-bias <float>       Override frequency bias exponent for candidate shuffling (0 = uniform)
  --best-of <N>             Override xwords --best-of fill count per grid attempt
  --max-grid-attempts <N>   Override max DEX-gated grid rejection/regeneration attempts per puzzle
  --recency-days <N>        Recency cooldown in days for word score downgrades (default: 365; 0 disables)
  --recency-min-multiplier <float>
                            Minimum score multiplier for recently used words (default: 0.5)
  --hard-exclude-days <N>   Exclude words used within the last N days, with automatic relaxation if no grid fills (default: 21; 0 disables)
  --overlap-penalty <float> Composite penalty per recent-word overlap during --best-of (default: 25; 0 disables)
  --fold-diacritics         Fold Romanian diacritics to ASCII A-Z in generated grids
  --skip-llm                Use placeholder clues instead of calling the LLM (for testing)
  --dry-run                 Show what would be generated without creating files or calling LLM

LLM Options (can also be set in .env or environment variables):
  --base-url <url>          OpenAI-compatible API base URL (default: http://localhost:1234/v1)
  --api-key <key>           API key (optional for local endpoints; env: LLM_API_KEY / OPENAI_API_KEY)
  --model <name>            Model name (default: muse-glimmer-1.5-30b-mlx)
  --temperature <float>     Sampling temperature (env: LLM_TEMPERATURE, default: 0.6)
  --batch-size <N>          Max words per LLM request (env: LLM_BATCH_SIZE, default: 15)
  --max-retries <N>         Max HTTP/repair retries (env: LLM_MAX_RETRIES, default: 3)
  --timeout-ms <ms>         Per-request timeout in ms (env: LLM_TIMEOUT_MS, default: 180000)

dexonline.ro Clue Grounding:
  --dex-mode <mode>         prefetch (default), tool (OpenAI tool-calling), or off (env: DEX_MODE)
  --no-dex                  Disable dexonline.ro definition lookups (same as --dex-mode off)
  --dex-cache <path>        Local JSON cache for DEX lookups (default: .cache/dexonline.json)
  --dex-delay-ms <ms>       Min delay between live dexonline.ro requests (default: 200)
  --dex-base-url <url>      Custom dexonline base URL (default: https://dexonline.ro)

Paths & Obfuscation:
  --output-dir <path>       Puzzles output folder (default: web/public/puzzles)
  --xwords-bin <path>       Path to xwords binary (default: xwords/target/release/xwords)
  --obf-key <str>           Custom obfuscation key (env: PUZZLE_OBF_KEY)

Maintenance & Inspection Commands:
  --migrate                 Re-encode legacy plaintext puzzles in output-dir into obfuscated format
  --stats                   Show summary stats for existing puzzles in output-dir
  --inspect <YYYY-MM-DD>    Decode and print puzzles for a given date (filter with --difficulties)
  -h, --help                Show this help message
`);
}

function parseArgs(argv) {
  const opts = {
    start: null,
    end: null,
    days: null,
    continueFromLatest: false,
    difficulties: [...DIFFICULTIES],
    force: false,
    seedSalt: 'rebusache-2026',
    wordsAll: null,
    wordsByDiff: {},
    minScore: null,
    wordBias: null,
    bestOf: null,
    maxGridAttempts: null,
    recencyDays: 365,
    recencyMinMultiplier: 0.5,
    hardExcludeDays: 21,
    overlapPenalty: 25,
    foldDiacritics: false,
    skipLlm: false,
    dryRun: false,
    migrate: false,
    stats: false,
    inspectDate: null,
    outputDir: resolve(REPO_ROOT, 'web/public/puzzles'),
    xwordsBin: resolve(REPO_ROOT, 'xwords/target/release/xwords'),
    wordsDir: resolve(REPO_ROOT, 'xwords/words'),
    baseUrl: process.env.LLM_BASE_URL || process.env.OPENAI_BASE_URL || 'http://localhost:1234/v1',
    apiKey: process.env.LLM_API_KEY || process.env.OPENAI_API_KEY || '',
    model: process.env.LLM_MODEL || process.env.OPENAI_MODEL || 'muse-glimmer-1.5-30b-mlx',
    temperature: process.env.LLM_TEMPERATURE ? Number(process.env.LLM_TEMPERATURE) : 0.6,
    batchSize: process.env.LLM_BATCH_SIZE ? Math.max(1, Number(process.env.LLM_BATCH_SIZE)) : 15,
    maxRetries: process.env.LLM_MAX_RETRIES ? Number(process.env.LLM_MAX_RETRIES) : 3,
    timeoutMs: process.env.LLM_TIMEOUT_MS ? Number(process.env.LLM_TIMEOUT_MS) : 180_000,
    dexMode: (process.env.DEX_MODE || 'prefetch').toLowerCase(),
    dexCache: process.env.DEX_CACHE_FILE
      ? resolve(REPO_ROOT, process.env.DEX_CACHE_FILE)
      : DEFAULT_DEX_CACHE_PATH,
    dexDelayMs: process.env.DEX_DELAY_MS ? Number(process.env.DEX_DELAY_MS) : DEFAULT_DEX_DELAY_MS,
    dexBaseUrl: process.env.DEX_BASE_URL || DEFAULT_DEX_BASE_URL,
    obfKey: process.env.PUZZLE_OBF_KEY || undefined,
    help: false,
  };

  const nextVal = (i, flag) => {
    if (i + 1 >= argv.length) {
      throw new Error(`Missing value for ${flag}`);
    }
    return argv[i + 1];
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case '-h':
      case '--help':
        opts.help = true;
        break;
      case '--start':
        opts.start = nextVal(i, arg);
        i++;
        break;
      case '--end':
        opts.end = nextVal(i, arg);
        i++;
        break;
      case '--days':
        opts.days = Number(nextVal(i, arg));
        i++;
        break;
      case '--continue':
        opts.continueFromLatest = true;
        break;
      case '--difficulties': {
        const list = nextVal(i, arg)
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean);
        for (const d of list) {
          if (!DIFFICULTIES.includes(d)) {
            throw new Error(`Unknown difficulty "${d}". Allowed: ${DIFFICULTIES.join(', ')}`);
          }
        }
        opts.difficulties = [...new Set(list)];
        i++;
        break;
      }
      case '--force':
        opts.force = true;
        break;
      case '--seed-salt':
        opts.seedSalt = nextVal(i, arg);
        i++;
        break;
      case '--words':
        opts.wordsAll = nextVal(i, arg);
        i++;
        break;
      case '--words-easy':
        opts.wordsByDiff.easy = nextVal(i, arg);
        i++;
        break;
      case '--words-medium':
        opts.wordsByDiff.medium = nextVal(i, arg);
        i++;
        break;
      case '--words-hard':
        opts.wordsByDiff.hard = nextVal(i, arg);
        i++;
        break;
      case '--min-score':
        opts.minScore = Math.max(0, Math.min(100, Number(nextVal(i, arg)) || 0));
        i++;
        break;
      case '--word-bias':
        opts.wordBias = Math.max(0, Number(nextVal(i, arg)) || 0);
        i++;
        break;
      case '--best-of':
        opts.bestOf = Math.max(1, Math.floor(Number(nextVal(i, arg)) || 1));
        i++;
        break;
      case '--max-grid-attempts':
        opts.maxGridAttempts = Math.max(1, Math.floor(Number(nextVal(i, arg)) || 1));
        i++;
        break;
      case '--recency-days': {
        const value = Math.floor(Number(nextVal(i, arg)));
        if (!Number.isFinite(value) || value < 0) {
          throw new Error('--recency-days must be a non-negative number.');
        }
        opts.recencyDays = value;
        i++;
        break;
      }
      case '--recency-min-multiplier': {
        const value = Number(nextVal(i, arg));
        if (!Number.isFinite(value) || value < 0 || value > 1) {
          throw new Error('--recency-min-multiplier must be between 0 and 1.');
        }
        opts.recencyMinMultiplier = value;
        i++;
        break;
      }
      case '--hard-exclude-days': {
        const value = Math.floor(Number(nextVal(i, arg)));
        if (!Number.isFinite(value) || value < 0) {
          throw new Error('--hard-exclude-days must be a non-negative number.');
        }
        opts.hardExcludeDays = value;
        i++;
        break;
      }
      case '--overlap-penalty': {
        const value = Number(nextVal(i, arg));
        if (!Number.isFinite(value) || value < 0) {
          throw new Error('--overlap-penalty must be a non-negative number.');
        }
        opts.overlapPenalty = value;
        i++;
        break;
      }
      case '--fold-diacritics':
        opts.foldDiacritics = true;
        break;
      case '--skip-llm':
        opts.skipLlm = true;
        break;
      case '--dry-run':
        opts.dryRun = true;
        break;
      case '--migrate':
        opts.migrate = true;
        break;
      case '--stats':
        opts.stats = true;
        break;
      case '--inspect':
        opts.inspectDate = nextVal(i, arg);
        i++;
        break;
      case '--output-dir':
        opts.outputDir = resolve(process.cwd(), nextVal(i, arg));
        i++;
        break;
      case '--xwords-bin':
        opts.xwordsBin = resolve(process.cwd(), nextVal(i, arg));
        i++;
        break;
      case '--base-url':
        opts.baseUrl = nextVal(i, arg);
        i++;
        break;
      case '--api-key':
        opts.apiKey = nextVal(i, arg);
        i++;
        break;
      case '--model':
        opts.model = nextVal(i, arg);
        i++;
        break;
      case '--temperature':
        opts.temperature = Number(nextVal(i, arg));
        i++;
        break;
      case '--batch-size':
        opts.batchSize = Math.max(1, Number(nextVal(i, arg)) || 15);
        i++;
        break;
      case '--max-retries':
        opts.maxRetries = Math.max(1, Number(nextVal(i, arg)) || 3);
        i++;
        break;
      case '--timeout-ms':
        opts.timeoutMs = Math.max(5000, Number(nextVal(i, arg)) || 90_000);
        i++;
        break;
      case '--dex-mode': {
        const mode = nextVal(i, arg).trim().toLowerCase();
        if (!['prefetch', 'tool', 'off'].includes(mode)) {
          throw new Error(`Invalid --dex-mode "${mode}". Allowed: prefetch, tool, off`);
        }
        opts.dexMode = mode;
        i++;
        break;
      }
      case '--no-dex':
        opts.dexMode = 'off';
        break;
      case '--dex-cache':
        opts.dexCache = resolve(process.cwd(), nextVal(i, arg));
        i++;
        break;
      case '--dex-delay-ms':
        opts.dexDelayMs = Math.max(0, Number(nextVal(i, arg)) || 0);
        i++;
        break;
      case '--dex-base-url':
        opts.dexBaseUrl = nextVal(i, arg);
        i++;
        break;
      case '--obf-key':
        opts.obfKey = nextVal(i, arg);
        i++;
        break;
      default:
        throw new Error(`Unknown option: ${arg}. Run with --help for usage.`);
    }
  }

  if (!['prefetch', 'tool', 'off'].includes(opts.dexMode)) {
    throw new Error(`Invalid DEX_MODE "${opts.dexMode}". Allowed: prefetch, tool, off`);
  }

  return opts;
}

// -------------------- Manifest I/O --------------------

function resolvePublicFile(outputDir, relativeFile) {
  // Manifest stores paths relative to `web/public/`, e.g. `puzzles/data/<slug>.json`
  // or legacy `puzzles/2026-12-26/easy.json`.
  const stripped = relativeFile.replace(/^puzzles\//, '');
  return join(outputDir, stripped);
}

function loadManifest(outputDir, obfKey) {
  const indexPath = join(outputDir, 'index.json');
  if (!existsSync(indexPath)) {
    return { latestDate: '', days: {} };
  }
  const raw = JSON.parse(readFileSync(indexPath, 'utf8'));
  const decoded = decodeManifest(raw, obfKey);
  return {
    latestDate: decoded.latestDate || '',
    days: decoded.days && typeof decoded.days === 'object' ? decoded.days : {},
  };
}

function saveManifestAtomic(outputDir, manifest, obfKey) {
  const sortedDays = {};
  const dates = Object.keys(manifest.days).sort();
  for (const date of dates) {
    const dayEntry = manifest.days[date];
    const orderedDay = {};
    for (const diff of DIFFICULTIES) {
      if (dayEntry?.[diff]) {
        orderedDay[diff] = dayEntry[diff];
      }
    }
    if (Object.keys(orderedDay).length > 0) {
      sortedDays[date] = orderedDay;
    }
  }

  const finalDates = Object.keys(sortedDays);
  const normalized = {
    latestDate: finalDates[finalDates.length - 1] ?? '',
    days: sortedDays,
  };

  mkdirSync(outputDir, { recursive: true });
  const encoded = encodeManifest(normalized, obfKey);
  const indexPath = join(outputDir, 'index.json');
  const tmpPath = `${indexPath}.tmp.${process.pid}`;
  writeFileSync(tmpPath, `${JSON.stringify(encoded)}\n`, 'utf8');
  renameSync(tmpPath, indexPath);
  return normalized;
}

function isFileReferencedByManifest(manifest, relativeFile, except = null) {
  for (const [date, dayEntry] of Object.entries(manifest.days)) {
    for (const diff of DIFFICULTIES) {
      const entry = dayEntry?.[diff];
      if (!entry || entry.file !== relativeFile) continue;
      if (except && except.date === date && except.difficulty === diff) continue;
      return true;
    }
  }
  return false;
}

function pruneOrphanPuzzleFiles(outputDir, manifest) {
  const dataDir = join(outputDir, 'data');
  if (!existsSync(dataDir)) return 0;

  const referencedPaths = new Set();
  for (const dayEntry of Object.values(manifest.days)) {
    for (const diff of DIFFICULTIES) {
      const info = dayEntry?.[diff];
      if (info) referencedPaths.add(resolvePublicFile(outputDir, info.file));
    }
  }

  let removed = 0;
  for (const entry of readdirSync(dataDir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
    const fullPath = join(dataDir, entry.name);
    if (!referencedPaths.has(fullPath)) {
      rmSync(fullPath, { force: true });
      removed++;
    }
  }
  return removed;
}

function writeObfuscatedPuzzle(outputDir, puzzle, obfKey) {
  const relPath = puzzleFilePath(puzzle.date, puzzle.difficulty, obfKey);
  const fullPath = resolvePublicFile(outputDir, relPath);
  mkdirSync(dirname(fullPath), { recursive: true });

  const encoded = encodePuzzle(puzzle, obfKey);
  const tmpPath = `${fullPath}.tmp.${process.pid}.${Math.random().toString(16).slice(2, 8)}`;
  writeFileSync(tmpPath, `${JSON.stringify(encoded)}\n`, 'utf8');
  renameSync(tmpPath, fullPath);

  return {
    file: relPath,
    width: puzzle.width,
    height: puzzle.height,
    wordCount: puzzle.across.length + puzzle.down.length,
    letterCount: countPlayableLetters(puzzle.grid),
  };
}

// -------------------- xwords runner --------------------

function ensureXwordsBinary(xwordsBin) {
  if (existsSync(xwordsBin)) return;
  const xwordsDir = resolve(REPO_ROOT, 'xwords');
  console.log(`[xwords] Binary not found at ${relative(REPO_ROOT, xwordsBin)}. Building release binary...`);
  const result = spawnSync('cargo', ['build', '--release'], {
    cwd: xwordsDir,
    stdio: 'inherit',
  });
  if (result.status !== 0 || !existsSync(xwordsBin)) {
    throw new Error('Failed to build xwords binary. Run `cd xwords && cargo build --release` manually.');
  }
}

async function evaluateGridWithDex(puzzle, dexClient, gate) {
  const counts = {
    common: 0,
    specialist: 0,
    colloquial: 0,
    obscure: 0,
    sensitive: 0,
    invalid: 0,
  };
  let totalPenalty = 0;
  const flagged = [];
  const dexDefinitions = new Map();

  const exceedsGate = () =>
    Boolean(gate) &&
    (counts.invalid > gate.maxInvalid ||
      counts.obscure > gate.maxObscure ||
      counts.sensitive > gate.maxSensitive ||
      counts.colloquial > gate.maxColloquial ||
      counts.specialist > gate.maxSpecialist);

  for (const entry of [...puzzle.across, ...puzzle.down]) {
    const key = normalizeRomanianText(entry.answer).toLocaleLowerCase('ro-RO');
    const dexEntry = await dexClient.lookup(entry.answer);
    dexDefinitions.set(key, dexEntry);
    const cls = classifyDexEntry(dexEntry, entry.answer);
    counts[cls.status] = (counts[cls.status] ?? 0) + 1;
    totalPenalty += cls.penalty;
    if (cls.status !== 'common') {
      flagged.push({ word: entry.answer, status: cls.status, reason: cls.reason });
    }

    // Stop looking up words as soon as this grid can no longer satisfy the
    // gate. Failed grids are discarded, so their remaining DEX fetches are
    // pure latency (especially on a cold cache).
    if (exceedsGate()) {
      return { counts, totalPenalty, flagged, passed: false, dexDefinitions };
    }
  }

  return { counts, totalPenalty, flagged, passed: !exceedsGate(), dexDefinitions };
}

function isBetterDexSummary(candidate, best) {
  if (!best) return true;
  if (candidate.counts.invalid !== best.counts.invalid) {
    return candidate.counts.invalid < best.counts.invalid;
  }
  if (candidate.counts.sensitive !== best.counts.sensitive) {
    return candidate.counts.sensitive < best.counts.sensitive;
  }
  if (candidate.counts.obscure !== best.counts.obscure) {
    return candidate.counts.obscure < best.counts.obscure;
  }
  return candidate.totalPenalty < best.totalPenalty;
}

async function runXwordsOnce({ xwordsBin, wordsDir, date, difficulty, seed, opts, prepared }) {
  const preset = DIFFICULTY_PRESETS[difficulty];
  const { wordsArg, logicalWordlist, minScore, wordBias, bestOf, avoidFile } = prepared;
  const title = formatTitle(date, difficulty);
  const year = date.slice(0, 4);

  const args = [
    '--generate',
    preset.size,
    '-w',
    wordsArg,
    '--words-dir',
    wordsDir,
    '--seed',
    String(seed),
    '--attempt-time',
    String(preset.attemptTime),
    '--max-time',
    String(preset.maxTime),
    '-f',
    'json',
    '-t',
    title,
    '-a',
    'Rebusache',
    '-c',
    `${year} Rebusache`,
  ];

  if (minScore > 0) {
    args.push('--min-score', String(minScore));
  }
  if (wordBias > 0) {
    args.push('--word-bias', String(wordBias));
  }
  if (bestOf > 1) {
    args.push('--best-of', String(bestOf));
  }
  if (avoidFile && opts.overlapPenalty > 0) {
    args.push('--avoid-words', avoidFile, '--overlap-penalty', String(opts.overlapPenalty));
  }
  if (opts.foldDiacritics) {
    args.push('--fold-diacritics');
  }

  const { stdout } = await execFileAsync(xwordsBin, args, {
    maxBuffer: 10 * 1024 * 1024,
  });
  const parsed = JSON.parse(stdout);
  return {
    date,
    difficulty,
    title,
    author: parsed.author || 'Rebusache',
    copyright: parsed.copyright || `${year} Rebusache`,
    width: parsed.width,
    height: parsed.height,
    seed: parsed.seed ?? seed,
    words_source: logicalWordlist,
    fold_diacritics: Boolean(parsed.fold_diacritics),
    grid: parsed.grid,
    across: parsed.across,
    down: parsed.down,
  };
}

async function generateGridWithXwords({
  xwordsBin,
  wordsDir,
  date,
  difficulty,
  opts,
  prepared,
  dexClient = null,
}) {
  const preset = DIFFICULTY_PRESETS[difficulty];
  const maxAttempts = dexClient
    ? (opts.maxGridAttempts ?? preset.maxGridAttempts ?? 1)
    : 3;

  let lastErr = null;
  let bestRejected = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const seed = deriveSeed(date, difficulty, opts.seedSalt, attempt);
    let puzzle;
    try {
      puzzle = await runXwordsOnce({ xwordsBin, wordsDir, date, difficulty, seed, opts, prepared });
    } catch (err) {
      lastErr = err;
      continue;
    }

    if (!dexClient) {
      return { puzzle, dexDefinitions: null, dexSummary: null, attempts: attempt + 1 };
    }

    const dexSummary = await evaluateGridWithDex(puzzle, dexClient, preset.dexGate);
    if (dexSummary.passed) {
      return {
        puzzle,
        dexDefinitions: dexSummary.dexDefinitions,
        dexSummary,
        attempts: attempt + 1,
      };
    }

    if (!bestRejected || isBetterDexSummary(dexSummary, bestRejected.dexSummary)) {
      bestRejected = { puzzle, dexSummary, attempts: attempt + 1 };
    }
  }

  if (bestRejected) {
    const { invalid, obscure, sensitive, colloquial, specialist } = bestRejected.dexSummary.counts;
    const flaggedPreview = bestRejected.dexSummary.flagged
      .filter((f) => ['invalid', 'obscure', 'sensitive'].includes(f.status))
      .slice(0, 8)
      .map((f) => `${f.word}(${f.status})`)
      .join(', ');
    throw new Error(
      `no grid passed DEX gate after ${maxAttempts} attempts (best@${bestRejected.attempts}: ` +
        `inv=${invalid} obs=${obscure} sens=${sensitive} col=${colloquial} spec=${specialist}` +
        `${flaggedPreview ? `; flagged: ${flaggedPreview}` : ''})`,
    );
  }

  throw new Error(
    `xwords failed for ${date} (${difficulty}): ${lastErr instanceof Error ? lastErr.message : String(lastErr)}`,
  );
}

// -------------------- OpenAI-compatible LLM clue generator --------------------

const DEX_OPENAI_TOOL = {
  type: 'function',
  function: {
    name: 'get_dex_definitions',
    description:
      'Look up Romanian dictionary definitions from dexonline.ro (DEX) for one or more words to ensure factually accurate crossword clues. Pass multiple words in a single call whenever possible.',
    parameters: {
      type: 'object',
      properties: {
        words: {
          type: 'array',
          items: { type: 'string' },
          description: 'List of Romanian words to look up in dexonline.ro.',
        },
      },
      required: ['words'],
    },
  },
};

class ToolsUnsupportedError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ToolsUnsupportedError';
  }
}

class OpenAiClueClient {
  constructor(opts) {
    this.baseUrl = opts.baseUrl.replace(/\/+$/, '');
    this.endpoint = this.baseUrl.endsWith('/chat/completions')
      ? this.baseUrl
      : `${this.baseUrl}/chat/completions`;
    this.apiKey = opts.apiKey;
    this.model = opts.model;
    this.temperature = opts.temperature;
    this.maxRetries = opts.maxRetries;
    this.timeoutMs = opts.timeoutMs;
    // Progression: 'json_schema' -> 'json_object' -> 'none'
    this.jsonFormatMode = 'json_schema';
    this.supportsTemperature = Number.isFinite(opts.temperature);
    this.supportsTools = true;
  }

  async sendCompletion(messages, { tools = null, jsonSchema = null } = {}) {
    let lastError = null;
    const useTools = Boolean(tools && tools.length > 0 && this.supportsTools);

    for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);

      try {
        const body = {
          model: this.model,
          messages,
        };

        if (this.supportsTemperature) {
          body.temperature = this.temperature;
        }
        if (useTools) {
          body.tools = tools;
          body.tool_choice = 'auto';
        } else if (this.jsonFormatMode === 'json_schema' && jsonSchema) {
          body.response_format = {
            type: 'json_schema',
            json_schema: {
              name: 'crossword_clues',
              strict: true,
              schema: jsonSchema,
            },
          };
        } else if (this.jsonFormatMode === 'json_object' || (this.jsonFormatMode === 'json_schema' && !jsonSchema)) {
          body.response_format = { type: 'json_object' };
        }

        const headers = {
          'Content-Type': 'application/json',
        };
        if (this.apiKey) {
          headers.Authorization = `Bearer ${this.apiKey}`;
        }

        const res = await fetch(this.endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
          signal: controller.signal,
        });

        clearTimeout(timer);

        if (!res.ok) {
          const errText = await res.text().catch(() => '');
          // Auto-downgrade incompatible optional params for non-OpenAI providers / reasoning models
          if (res.status === 400) {
            if (useTools && /\b(tools|tool_choice|function)\b/i.test(errText)) {
              this.supportsTools = false;
              throw new ToolsUnsupportedError(
                `Provider/model rejected OpenAI tool calling: ${errText.slice(0, 200)}`,
              );
            }
            if (!useTools && /response_format|json_schema|json_object/i.test(errText)) {
              if (this.jsonFormatMode === 'json_schema') {
                this.jsonFormatMode = 'json_object';
                attempt--;
                continue;
              }
              if (this.jsonFormatMode === 'json_object') {
                this.jsonFormatMode = 'none';
                attempt--;
                continue;
              }
            }
            if (this.supportsTemperature && /temperature/i.test(errText)) {
              this.supportsTemperature = false;
              attempt--;
              continue;
            }
          }

          const retryable = res.status === 429 || res.status >= 500 || res.status === 408;
          const err = new Error(`LLM HTTP ${res.status}: ${errText.slice(0, 300)}`);
          if (!retryable || attempt >= this.maxRetries) {
            throw err;
          }

          const retryAfter = Number(res.headers.get('retry-after'));
          const delayMs =
            Number.isFinite(retryAfter) && retryAfter > 0
              ? Math.min(retryAfter * 1000, 30_000)
              : Math.min(1500 * 2 ** (attempt - 1) + Math.random() * 500, 20_000);
          await sleep(delayMs);
          lastError = err;
          continue;
        }

        const payload = await res.json();
        const message = payload?.choices?.[0]?.message;
        if (!message) {
          throw new Error('LLM response did not contain a message.');
        }
        return message;
      } catch (err) {
        clearTimeout(timer);
        if (err instanceof ToolsUnsupportedError) throw err;
        lastError = err;
        if (attempt >= this.maxRetries) break;
        const delayMs = Math.min(1500 * 2 ** (attempt - 1) + Math.random() * 400, 15_000);
        await sleep(delayMs);
      }
    }

    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  async chatJson(
    systemPrompt,
    userPrompt,
    { tools = null, onToolCall = null, jsonSchema = null, fewShotMessages = [], maxToolRounds = 6 } = {},
  ) {
    const messages = [
      { role: 'system', content: systemPrompt },
      ...(Array.isArray(fewShotMessages) ? fewShotMessages : []),
      { role: 'user', content: userPrompt },
    ];

    for (let round = 0; round <= maxToolRounds; round++) {
      const allowToolsThisTurn = Boolean(tools && onToolCall && round < maxToolRounds);
      const message = await this.sendCompletion(messages, {
        tools: allowToolsThisTurn ? tools : null,
        jsonSchema: allowToolsThisTurn ? null : jsonSchema,
      });

      const toolCalls = Array.isArray(message.tool_calls) ? message.tool_calls : [];
      if (allowToolsThisTurn && toolCalls.length > 0) {
        messages.push({
          role: 'assistant',
          content: message.content ?? null,
          tool_calls: toolCalls,
        });

        for (const call of toolCalls) {
          let toolOutput;
          try {
            toolOutput = await onToolCall(call);
          } catch (err) {
            toolOutput = JSON.stringify({
              error: err instanceof Error ? err.message : String(err),
            });
          }
          messages.push({
            role: 'tool',
            tool_call_id: call.id,
            content: typeof toolOutput === 'string' ? toolOutput : JSON.stringify(toolOutput),
          });
        }
        continue;
      }

      const content = message.content;
      if (typeof content !== 'string' || !content.trim()) {
        throw new Error('LLM returned an empty message content.');
      }
      return extractJsonObject(content);
    }

    throw new Error('LLM exceeded maximum tool-calling rounds without returning final JSON.');
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function extractJsonObject(rawText) {
  // Remove reasoning blocks if emitted by thinking models
  let cleaned = rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

  // Unwrap fenced code block if present
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  }

  try {
    const parsed = JSON.parse(cleaned);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed;
    }
  } catch {
    // Fall through to brace extraction
  }

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    const slice = cleaned.slice(firstBrace, lastBrace + 1);
    const parsed = JSON.parse(slice);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed;
    }
  }

  throw new Error(`Could not parse JSON object from LLM response: ${rawText.slice(0, 200)}`);
}

const MAX_CLUE_WORDS = 20;
const MIN_VERBATIM_DEX_WORDS = 12;

function normalizeForCopyCheck(text) {
  return foldRomanian(text)
    .toLocaleLowerCase('ro-RO')
    .replace(/[^\p{L}\d\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function longestCommonWordRun(a, b) {
  const wordsA = normalizeForCopyCheck(a).split(' ').filter(Boolean);
  const wordsB = normalizeForCopyCheck(b).split(' ').filter(Boolean);
  if (wordsA.length === 0 || wordsB.length === 0) return 0;
  let prev = new Array(wordsB.length + 1).fill(0);
  let best = 0;
  for (const wa of wordsA) {
    const cur = new Array(wordsB.length + 1).fill(0);
    for (let j = 1; j <= wordsB.length; j++) {
      if (wa === wordsB[j - 1]) {
        cur[j] = prev[j - 1] + 1;
        if (cur[j] > best) best = cur[j];
      }
    }
    prev = cur;
  }
  return best;
}

function dexGlossText(entry) {
  if (!entry || !Array.isArray(entry.definitions) || entry.definitions.length === 0) return null;
  return entry.definitions.map((d) => String(d?.text || '')).join(' ');
}

function validateClue(clueRaw, answer, dexText = null) {
  if (typeof clueRaw !== 'string') return { ok: false, reason: 'lipsă' };
  let clue = normalizeRomanianText(clueRaw).replace(/^["„”]+|["„”]+$/g, '').trim();
  if (/^(?:tbd|todo|\.{2,}|…+|definiți[ae] pentru)/i.test(clue)) {
    return { ok: false, reason: 'placeholder — scrie o definiție reală', rejectedClue: clue };
  }
  if (/…|\.\.\./.test(clue)) {
    return { ok: false, reason: 'conține text trunchiat (…)', rejectedClue: clue };
  }
  const artifact = findDictionaryArtifact(clue);
  if (artifact) {
    return { ok: false, reason: `conține elemente de dicționar: ${artifact}`, rejectedClue: clue };
  }
  if (/\([^)]*\s[^)]*\)/.test(clue)) {
    return {
      ok: false,
      reason: 'conține paranteze explicative de dicționar — reformulează fără paranteze',
      rejectedClue: clue,
    };
  }
  const wordCount = (clue.match(/[\p{L}\d]+/gu) || []).length;
  if (wordCount > MAX_CLUE_WORDS) {
    return {
      ok: false,
      reason: `prea lungă (${wordCount} cuvinte; maxim ${MAX_CLUE_WORDS}) — fii concis`,
      rejectedClue: clue,
    };
  }
  if (dexText && longestCommonWordRun(clue, dexText) >= MIN_VERBATIM_DEX_WORDS) {
    return {
      ok: false,
      reason: 'copiată din glosa DEX — reformulează cu propriile cuvinte',
      rejectedClue: clue,
    };
  }
  if (clue.length < 4) {
    return { ok: false, reason: 'prea scurtă', rejectedClue: clue };
  }
  if (/^(?:v\.|vz\.?|vezi)\s+/i.test(clue)) {
    return { ok: false, reason: 'trimitere de dicționar', rejectedClue: clue };
  }

  // Ensure the answer (or a diacritic-folded variant) does not appear as a standalone word inside the clue
  const foldedAnswer = foldRomanian(answer);
  if (foldedAnswer.length >= 3) {
    const tokens = clue.match(/\p{L}+/gu) || [];
    const matchedToken = tokens.find((tok) => foldRomanian(tok) === foldedAnswer);
    if (matchedToken) {
      return {
        ok: false,
        reason: `conține cuvântul interzis „${matchedToken}”`,
        forbiddenToken: matchedToken,
        rejectedClue: clue,
      };
    }
  }

  // Capitalize first letter and ensure clean sentence ending
  const chars = Array.from(clue);
  chars[0] = chars[0].toLocaleUpperCase('ro-RO');
  clue = chars.join('');
  if (!/[.!?…]$/.test(clue)) {
    clue += '.';
  }

  return { ok: true, clue };
}

function buildCluePrompts(slots, difficulty, { repairHistory = null, dexDefinitions = null, dexMode = 'off' } = {}) {
  const preset = DIFFICULTY_PRESETS[difficulty];
  const isRepair = Boolean(repairHistory && repairHistory.size > 0);

  const groundingRules = [];
  if (dexMode === 'prefetch') {
    groundingRules.push(
      '5. Folosește glosa DEX atașată ca sursă factuală; dacă sunt mai multe sensuri, alege-l pe cel mai familiar și reformulează natural, fără abrevieri tehnice.',
    );
  } else if (dexMode === 'tool') {
    groundingRules.push(
      '5. Apelează `get_dex_definitions` (grupând cuvintele într-un singur apel) pentru cuvintele rare, regionale, scurte, arhaice sau nesigure înainte de a scrie JSON-ul final. Reformulează natural, fără abrevieri tehnice.',
    );
  }

  const systemPrompt = [
    'Ești redactor de rebusuri în limba română („Rebusache”).',
    `Nivel: ${preset.clueStyle}`,
    'Reguli:',
    '1. Definiții concise de rebus (3–12 cuvinte, niciodată mai mult de 20), cu diacritice corecte (ă, â, î, ș, ț — cu virgulă). Fără introduceri de tip „Cuvânt care înseamnă”. Reformulează cu propriile cuvinte — NU copia glosa DEX, nici integral, nici în fragmente lungi: păstrează doar sensul principal, fără paranteze explicative, enumerări lungi, „etc.” sau fragmente trunchiate („…”/„...”).',
    '2. NU folosi cuvântul-răspuns, variante fără/cu alte diacritice sau cuvinte evidente din aceeași familie lexicală (ex.: pentru „PĂȘI” nu folosi „pași”; pentru „PIUA” nu folosi „piuă”; pentru „URMA” nu folosi „urmă”).',
    '3. Respectă forma gramaticală (infinitiv (ex. „A alerga”), plural, genul exact). Exprimă natural registrul (înv., reg., rar) fără etichete brute de dicționar precum „(pop. și fam.)”, „(rar)”, „(Fam.)”, „(s. f.)”, „(vb. IV.)”, fără simboluri „♦”/„◊”, fără numerotare de sensuri („1.”, „2.”) și fără prescurtări precum „p. ext.”.',
    '4. Răspunde STRICT cu un obiect JSON valid având exact cheile cerute și definițiile ca string.',
    ...groundingRules,
  ].join('\n');

  const lines = slots.map((s) => {
    const history = repairHistory?.get(s.id);
    const dexKey = normalizeRomanianText(s.answer).toLocaleLowerCase('ro-RO');
    const dexEntry = dexDefinitions?.get(dexKey);
    const dexText = dexEntry
      ? formatDexEntryForPrompt(dexEntry, { maxChars: 220, answer: s.answer })
      : null;

    let line = dexText ? `- ${s.id}: ${s.answer} — ${dexText}` : `- ${s.id}: ${s.answer}`;
    if (history && history.length > 0) {
      const last = history[history.length - 1];
      const forbiddenList = [...new Set(history.map((h) => h.forbiddenToken).filter(Boolean))];
      const parts = [];
      if (last.rejectedClue) {
        parts.push(`Respinsă: „${last.rejectedClue}” (${last.reason})`);
      } else {
        parts.push(`Respinsă: ${last.reason}`);
      }
      if (forbiddenList.length > 0) {
        parts.push(`NU folosi: ${forbiddenList.map((t) => `„${t}”`).join(', ')}`);
      }
      line += `\n  [${parts.join(' | ')}]`;
    }
    return line;
  });

  const header = isRepair
    ? `Corectează definițiile respinse (${preset.label}):`
    : `Scrie definiții de rebus (${preset.label}) pentru:`;

  const userPrompt = [
    header,
    ...lines,
    '',
    'Returnează doar obiectul JSON cu definiția completă în limba română pentru fiecare cod din listă.',
  ].join('\n');

  let fewShotMessages = [];
  if (dexMode !== 'tool') {
    if (isRepair) {
      fewShotMessages = [
        {
          role: 'user',
          content: [
            `Corectează definițiile respinse (${preset.label}):`,
            dexMode === 'prefetch'
              ? '- X1: PĂȘI — (vb. IV.) 1. A face unul sau mai mulți pași, a înainta mergând pe jos; a călca.'
              : '- X1: PĂȘI',
            '  [Respinsă: „A face unul sau mai mulți pași.” (conține cuvântul interzis „pași”) | NU folosi: „pași”]',
          ].join('\n'),
        },
        {
          role: 'assistant',
          content: JSON.stringify({
            X1: 'A înainta mergând pe jos; a călca.',
          }),
        },
      ];
    } else {
      fewShotMessages = [
        {
          role: 'user',
          content: [
            `Scrie definiții de rebus (${preset.label}) pentru:`,
            dexMode === 'prefetch'
              ? '- X1: CAIAC — (s. n.) Ambarcațiune ușoară de sport, propulsată cu o padelă cu două pale.'
              : '- X1: CAIAC',
            dexMode === 'prefetch'
              ? '- Y2: PĂȘI — (vb. IV.) 1. A face unul sau mai mulți pași, a înainta mergând pe jos; a călca.'
              : '- Y2: PĂȘI',
            dexMode === 'prefetch'
              ? '- Z3: CIOLAN — (s. n.) Os (mare) de animal (tăiat, cu sau fără carne pe el) sau os de om.'
              : '- Z3: CIOLAN',
          ].join('\n'),
        },
        {
          role: 'assistant',
          content: JSON.stringify({
            X1: 'Ambarcațiune ușoară de sport, condusă cu padela.',
            Y2: 'A înainta mergând pe jos; a călca.',
            Z3: 'Os mare de animal, cu sau fără carne.',
          }),
        },
      ];
    }
  }

  return { systemPrompt, userPrompt, fewShotMessages };
}

async function handleDexToolCall(call, dexClient) {
  const fnName = call?.function?.name;
  if (fnName !== 'get_dex_definitions') {
    return JSON.stringify({ error: `Unknown tool: ${fnName}` });
  }

  let parsedArgs = {};
  try {
    parsedArgs =
      typeof call.function.arguments === 'string'
        ? JSON.parse(call.function.arguments)
        : call.function.arguments || {};
  } catch {
    return JSON.stringify({ error: 'Invalid JSON arguments.' });
  }

  const rawWords = Array.isArray(parsedArgs.words)
    ? parsedArgs.words
    : typeof parsedArgs.word === 'string'
      ? [parsedArgs.word]
      : [];

  if (rawWords.length === 0) {
    return JSON.stringify({ definitions: {}, note: 'No words provided.' });
  }

  const results = await dexClient.lookupMany(rawWords);
  const out = {};
  for (const w of rawWords) {
    const key = normalizeRomanianText(String(w)).toLocaleLowerCase('ro-RO');
    const entry = results.get(key);
    out[w] = formatDexEntryForPrompt(entry, { maxChars: 220, answer: w }) || 'Nu a fost găsit în dexonline.ro.';
  }
  return JSON.stringify({ definitions: out });
}

function buildCluesJsonSchema(slots) {
  const properties = {};
  const required = [];
  for (const s of slots) {
    properties[s.id] = { type: 'string' };
    required.push(s.id);
  }
  return {
    type: 'object',
    properties,
    required,
    additionalProperties: false,
  };
}

function chunkArray(items, chunkSize) {
  const chunks = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    chunks.push(items.slice(i, i + chunkSize));
  }
  return chunks;
}

async function fillCluesForPuzzle(
  puzzle,
  llmClient,
  {
    skipLlm,
    dexClient,
    dexMode,
    batchSize = 15,
    prefetchedDexDefinitions = null,
    clueHistory = [],
  },
) {
  const slots = [
    ...puzzle.across.map((e) => ({
      id: `A${e.number}`,
      direction: 'across',
      entry: e,
      answer: e.answer,
      length: e.length,
    })),
    ...puzzle.down.map((e) => ({
      id: `D${e.number}`,
      direction: 'down',
      entry: e,
      answer: e.answer,
      length: e.length,
    })),
  ];

  if (skipLlm) {
    for (const s of slots) {
      s.entry.clue = `Definiție de test (${s.length} litere, poziția ${s.id}).`;
    }
    return puzzle;
  }

  let effectiveDexMode = dexClient ? dexMode : 'off';
  let dexDefinitions = null;

  if (effectiveDexMode === 'tool' && !llmClient.supportsTools) {
    effectiveDexMode = 'prefetch';
  }

  if (effectiveDexMode === 'prefetch' && dexClient) {
    dexDefinitions = prefetchedDexDefinitions ?? (await dexClient.lookupMany(slots.map((s) => s.answer)));
  }

  const MAX_CLUE_ROUNDS = 5;
  const resolvedClues = new Map();
  const resolvedRecords = new Map();
  const priorClues = Array.isArray(clueHistory) ? clueHistory : [];
  let pending = slots;
  const repairHistory = new Map();

  for (let round = 1; round <= MAX_CLUE_ROUNDS && pending.length > 0; round++) {
    const roundBatchSize =
      round === 1 ? Math.max(1, batchSize) : Math.max(1, Math.min(batchSize, round === 2 ? 5 : 3));
    const batches = chunkArray(pending, roundBatchSize);
    const jsonMap = {};

    for (let bIdx = 0; bIdx < batches.length; bIdx++) {
      const batch = batches[bIdx];
      let batchResult;
      try {
        const { systemPrompt, userPrompt, fewShotMessages } = buildCluePrompts(batch, puzzle.difficulty, {
          repairHistory: round > 1 ? repairHistory : null,
          dexDefinitions,
          dexMode: effectiveDexMode,
        });
        const jsonSchema = buildCluesJsonSchema(batch);

        if (effectiveDexMode === 'tool' && dexClient) {
          batchResult = await llmClient.chatJson(systemPrompt, userPrompt, {
            tools: [DEX_OPENAI_TOOL],
            onToolCall: (call) => handleDexToolCall(call, dexClient),
            jsonSchema,
            fewShotMessages,
          });
        } else {
          batchResult = await llmClient.chatJson(systemPrompt, userPrompt, {
            jsonSchema,
            fewShotMessages,
          });
        }
      } catch (err) {
        if (err instanceof ToolsUnsupportedError && dexClient) {
          console.warn(
            `[dex] Provider rejected OpenAI tool calling; falling back to prefetch DEX grounding.`,
          );
          effectiveDexMode = 'prefetch';
          dexDefinitions = await dexClient.lookupMany(pending.map((s) => s.answer));
          bIdx--;
          continue;
        }
        throw err;
      }

      Object.assign(jsonMap, batchResult);
    }

    const nextPending = [];

    for (const slot of pending) {
      // Accept exact slot id ("A1"), lowercase ("a1"), or exact answer word as fallback
      const candidate =
        jsonMap[slot.id] ??
        jsonMap[slot.id.toLowerCase()] ??
        jsonMap[slot.answer] ??
        jsonMap[slot.answer.toLowerCase()];

      let slotDexText = null;
      if (dexDefinitions) {
        const dexKey = normalizeRomanianText(slot.answer).toLocaleLowerCase('ro-RO');
        slotDexText = dexGlossText(dexDefinitions.get(dexKey));
      }
      const check = validateClue(candidate, slot.answer, slotDexText);
      if (check.ok) {
        const candidateRecord = makeClueRecord(slot.answer, check.clue);
        const conflict =
          findSimilarClue(candidateRecord, priorClues) ??
          findSimilarClue(candidateRecord, resolvedRecords.values());
        if (!conflict) {
          resolvedClues.set(slot.id, check.clue);
          resolvedRecords.set(slot.id, candidateRecord);
        } else {
          nextPending.push(slot);
          const list = repairHistory.get(slot.id) ?? [];
          list.push({
            reason: `prea asemănătoare cu definiția pentru „${conflict.answer}”: „${conflict.clue}” — reformulează diferit`,
            rejectedClue: check.clue,
            forbiddenToken: check.forbiddenToken ?? null,
          });
          repairHistory.set(slot.id, list);
        }
      } else {
        nextPending.push(slot);
        const list = repairHistory.get(slot.id) ?? [];
        list.push({
          reason: check.reason,
          rejectedClue: check.rejectedClue ?? null,
          forbiddenToken: check.forbiddenToken ?? null,
        });
        repairHistory.set(slot.id, list);
      }
    }

    pending = nextPending;
  }

  if (pending.length > 0) {
    const failedSummary = pending
      .map((s) => {
        const history = repairHistory.get(s.id);
        const last = history?.[history.length - 1];
        if (!last) return `${s.id}(${s.answer})`;
        const snippet = last.rejectedClue ? ` -> „${last.rejectedClue.slice(0, 200)}”` : '';
        return `${s.id}(${s.answer}: ${last.reason}${snippet})`;
      })
      .join(', ');
    throw new Error(
      `LLM failed to produce valid clues after ${MAX_CLUE_ROUNDS} rounds for: ${failedSummary}`,
    );
  }

  for (const s of slots) {
    s.entry.clue = resolvedClues.get(s.id);
  }

  return puzzle;
}

// -------------------- Maintenance commands --------------------

function runMigrate(opts) {
  const indexPath = join(opts.outputDir, 'index.json');
  if (!existsSync(indexPath)) {
    console.log('No index.json found; nothing to migrate.');
    return;
  }

  const rawIndex = JSON.parse(readFileSync(indexPath, 'utf8'));
  const wasManifestObfuscated = isObfuscatedEnvelope(rawIndex);
  const manifest = decodeManifest(rawIndex, opts.obfKey);

  let migratedCount = 0;
  let alreadyObfuscatedCount = 0;
  const legacyDirsToCheck = new Set();

  for (const [date, dayEntry] of Object.entries(manifest.days || {})) {
    for (const diff of DIFFICULTIES) {
      const info = dayEntry?.[diff];
      if (!info) continue;

      const currentPath = resolvePublicFile(opts.outputDir, info.file);
      if (!existsSync(currentPath)) {
        console.warn(`[warn] Missing file referenced by manifest: ${info.file}`);
        continue;
      }

      const rawPuzzle = JSON.parse(readFileSync(currentPath, 'utf8'));
      const expectedRelPath = puzzleFilePath(date, diff, opts.obfKey);
      const expectedFullPath = resolvePublicFile(opts.outputDir, expectedRelPath);

      if (isObfuscatedEnvelope(rawPuzzle) && info.file === expectedRelPath) {
        alreadyObfuscatedCount++;
        continue;
      }

      const puzzle = decodePuzzle(rawPuzzle, date, diff, opts.obfKey);
      const newInfo = writeObfuscatedPuzzle(opts.outputDir, puzzle, opts.obfKey);
      dayEntry[diff] = newInfo;
      migratedCount++;

      if (currentPath !== expectedFullPath && existsSync(currentPath)) {
        rmSync(currentPath, { force: true });
        legacyDirsToCheck.add(dirname(currentPath));
      }
    }
  }

  // Clean up now-empty legacy date directories (e.g. `web/public/puzzles/2026-12-26`)
  for (const dir of legacyDirsToCheck) {
    try {
      rmdirSync(dir);
    } catch {
      // Directory not empty or already removed
    }
  }

  if (migratedCount > 0 || !wasManifestObfuscated) {
    saveManifestAtomic(opts.outputDir, manifest, opts.obfKey);
  }

  console.log(
    `Migration complete: ${migratedCount} puzzle(s) obfuscated, ${alreadyObfuscatedCount} already obfuscated, manifest ${
      wasManifestObfuscated ? 'already obfuscated' : 'obfuscated'
    }.`,
  );
}

function runStats(opts) {
  const manifest = loadManifest(opts.outputDir, opts.obfKey);
  const dates = Object.keys(manifest.days).sort();
  if (dates.length === 0) {
    console.log(`No puzzles found in ${relative(REPO_ROOT, opts.outputDir)}.`);
    return;
  }

  const today = localIsoDate();
  let totalPuzzles = 0;
  let futureSlots = 0;
  let weekendDays = 0;
  let missingFiles = 0;
  const incompleteDays = [];
  const weekends = new Set();

  for (const date of dates) {
    const scheduled = getScheduledDifficulty(date);
    if (!scheduled) continue;
    weekendDays++;
    weekends.add(getWeekendCycleFriday(date));
    if (date > today) futureSlots++;
    const day = manifest.days[date];
    if (!day?.[scheduled]) {
      incompleteDays.push(`${date} (missing: ${scheduled})`);
    } else {
      totalPuzzles++;
      const fullPath = resolvePublicFile(opts.outputDir, day[scheduled].file);
      if (!existsSync(fullPath)) missingFiles++;
    }
  }

  console.log(`Puzzles directory : ${relative(REPO_ROOT, opts.outputDir)}`);
  console.log(`Date range        : ${dates[0]} .. ${dates[dates.length - 1]}`);
  console.log(`Weekends          : ${weekends.size}`);
  console.log(`Weekend days      : ${weekendDays} (${futureSlots} scheduled in the future relative to ${today})`);
  console.log(`Total puzzles     : ${totalPuzzles}`);
  if (missingFiles > 0) {
    console.log(`Missing files     : ${missingFiles} (run with --force to regenerate)`);
  }
  if (incompleteDays.length > 0) {
    console.log(`Incomplete days   : ${incompleteDays.slice(0, 10).join('; ')}${incompleteDays.length > 10 ? ' ...' : ''}`);
  }
}

function runInspect(opts) {
  parseIsoDateStrict(opts.inspectDate);
  const manifest = loadManifest(opts.outputDir, opts.obfKey);
  const day = manifest.days[opts.inspectDate];
  if (!day) {
    throw new Error(`No puzzles found for date ${opts.inspectDate}.`);
  }

  const results = {};
  for (const diff of opts.difficulties) {
    const info = day[diff];
    if (!info) continue;
    const fullPath = resolvePublicFile(opts.outputDir, info.file);
    const raw = JSON.parse(readFileSync(fullPath, 'utf8'));
    results[diff] = decodePuzzle(raw, opts.inspectDate, diff, opts.obfKey);
  }

  console.log(JSON.stringify(results, null, 2));
}

// -------------------- Main batch pipeline --------------------

async function main() {
  loadDotEnv(resolve(REPO_ROOT, '.env'));
  const opts = parseArgs(process.argv.slice(2));

  if (opts.help) {
    printUsage();
    return;
  }

  if (opts.migrate) {
    runMigrate(opts);
    return;
  }

  if (opts.stats) {
    runStats(opts);
    return;
  }

  if (opts.inspectDate) {
    runInspect(opts);
    return;
  }

  const manifest = loadManifest(opts.outputDir, opts.obfKey);
  const existingDates = Object.keys(manifest.days).sort();

  const isContinue = opts.continueFromLatest && !opts.start;
  const tasks = [];
  let skippedExisting = 0;
  let rangeStart = null;
  let rangeEnd = null;
  let rangeDays = 0;
  let backfillDays = 0;
  let backfillCount = 0;

  const existingFileFor = (date, difficulty) => {
    const existing = manifest.days[date]?.[difficulty];
    return existing && existsSync(resolvePublicFile(opts.outputDir, existing.file))
      ? existing
      : null;
  };

  if (isContinue) {
    // Extension starts the day after the latest scheduled date.
    const extensionStart =
      existingDates.length > 0
        ? addDaysIso(existingDates[existingDates.length - 1], 1)
        : localIsoDate();
    parseIsoDateStrict(extensionStart);

    let extensionEnd;
    if (opts.end) {
      parseIsoDateStrict(opts.end);
      extensionEnd = opts.end;
    } else {
      const numDays = opts.days !== null ? opts.days : 1;
      if (!Number.isInteger(numDays) || numDays < 1) {
        throw new Error(`--days must be a positive integer (got ${opts.days}).`);
      }
      extensionEnd = addDaysIso(extensionStart, numDays - 1);
    }

    const extensionDates =
      extensionEnd < extensionStart ? [] : enumerateDates(extensionStart, extensionEnd);
    rangeStart = extensionStart;
    rangeEnd = extensionEnd;
    rangeDays = extensionDates.length;

    // Backfill missing scheduled slots on existing dates (gaps left by failures/interrupts).
    const backfillDates = new Set();
    for (const date of existingDates) {
      if (opts.end && date > opts.end) continue;
      const difficulty = getScheduledDifficulty(date);
      if (!difficulty || !opts.difficulties.includes(difficulty)) continue;
      if (!existingFileFor(date, difficulty)) {
        tasks.push({ date, difficulty });
        backfillDates.add(date);
      }
    }
    backfillDays = backfillDates.size;
    backfillCount = tasks.length;

    for (const date of extensionDates) {
      const difficulty = getScheduledDifficulty(date);
      if (!difficulty || !opts.difficulties.includes(difficulty)) continue;
      tasks.push({ date, difficulty });
    }
  } else {
    // Determine start & end dates
    const startDate = opts.start ?? localIsoDate();
    parseIsoDateStrict(startDate);

    let endDate = opts.end;
    if (endDate) {
      parseIsoDateStrict(endDate);
    } else {
      const numDays = opts.days !== null ? opts.days : 1;
      if (!Number.isInteger(numDays) || numDays < 1) {
        throw new Error(`--days must be a positive integer (got ${opts.days}).`);
      }
      endDate = addDaysIso(startDate, numDays - 1);
    }

    const dates = enumerateDates(startDate, endDate);
    rangeStart = startDate;
    rangeEnd = endDate;
    rangeDays = dates.length;

    // Build work queue: only Friday easy, Saturday medium, Sunday hard.
    const planned = buildWeekendTasks(dates, opts.difficulties, existingFileFor, {
      force: opts.force,
    });
    tasks.push(...planned.tasks);
    skippedExisting = planned.skippedExisting;
  }

  console.log('=== Rebusache Puzzle Generation Pipeline ===');
  if (isContinue) {
    if (backfillDays > 0) {
      console.log(
        `Backfill     : ${backfillCount} missing puzzle(s) on ${backfillDays} existing day(s)`,
      );
    }
    console.log(
      rangeDays > 0
        ? `New days     : ${rangeStart} .. ${rangeEnd} (${rangeDays} day(s))`
        : `New days     : none (--end ${opts.end} is before ${rangeStart})`,
    );
  } else {
    console.log(`Date range   : ${rangeStart} .. ${rangeEnd} (${rangeDays} day(s))`);
  }
  console.log(`Difficulties : ${opts.difficulties.join(', ')}`);
  console.log('Schedule     : Friday=easy, Saturday=medium, Sunday=hard (unlock 02:00 local)');
  console.log(
    isContinue
      ? `To generate  : ${tasks.length} puzzle(s)`
      : `To generate  : ${tasks.length} puzzle(s) (${skippedExisting} already exist, skipped)`,
  );
  console.log(
    `LLM          : ${opts.skipLlm ? 'DISABLED (--skip-llm)' : `${opts.model} @ ${opts.baseUrl}`}`,
  );
  console.log(
    `DEX ground   : ${
      opts.dexMode === 'off'
        ? 'OFF'
        : `${opts.dexMode} (${opts.dexBaseUrl}, cache: ${relative(REPO_ROOT, opts.dexCache)})`
    }`,
  );
  console.log(`Output dir   : ${relative(REPO_ROOT, opts.outputDir)}`);

  if (opts.dryRun) {
    console.log('\n[dry-run] Planned tasks:');
    for (const t of tasks.slice(0, 30)) {
      console.log(`  - ${t.date} / ${t.difficulty}`);
    }
    if (tasks.length > 30) {
      console.log(`  ... and ${tasks.length - 30} more`);
    }
    return;
  }

  if (tasks.length === 0) {
    console.log(
      skippedExisting > 0
        ? '\nEverything in the requested range is already generated. Use --force to regenerate.'
        : '\nNo scheduled weekend puzzles in the requested range (Friday=easy, Saturday=medium, Sunday=hard).',
    );
    return;
  }

  const isLocalLlm = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d+)?\b/i.test(
    opts.baseUrl,
  );
  if (!opts.skipLlm && !opts.apiKey && !isLocalLlm) {
    throw new Error(
      'Missing LLM API key. Set LLM_API_KEY (or OPENAI_API_KEY) in .env / environment, pass --api-key, or use --skip-llm for testing.',
    );
  }

  ensureXwordsBinary(opts.xwordsBin);

  const llmClient = opts.skipLlm ? null : new OpenAiClueClient(opts);
  const dexClient =
    opts.dexMode !== 'off'
      ? createDexClient({
          baseUrl: opts.dexBaseUrl,
          cachePath: opts.dexCache,
          delayMs: opts.dexDelayMs,
        })
      : null;

  let stopRequested = false;
  process.on('SIGINT', () => {
    if (stopRequested) {
      dexClient?.flushCache();
      process.exit(130);
    }
    stopRequested = true;
    console.log('\n[SIGINT] Stopping cleanly after in-flight puzzle(s) finish...');
  });

  const taskKeys = new Set(tasks.map((t) => slotKey(t.date, t.difficulty)));
  const historyStore = loadHistoryStore(
    opts.outputDir,
    manifest,
    opts.obfKey,
    taskKeys,
    opts.foldDiacritics,
  );
  console.log(
    `History      : ${historyStore.size} puzzle(s) loaded outside the regeneration set`,
  );
  console.log(
    `Recency      : cooldown=${opts.recencyDays}d, min-multiplier=${opts.recencyMinMultiplier}, hard-exclude=${opts.hardExcludeDays}d, overlap-penalty=${opts.overlapPenalty}`,
  );

  const hardWindows = [];
  if (opts.hardExcludeDays > 0) {
    hardWindows.push(opts.hardExcludeDays);
    const halfWindow = Math.floor(opts.hardExcludeDays / 2);
    if (halfWindow > 0 && halfWindow !== opts.hardExcludeDays) {
      hardWindows.push(halfWindow);
    }
    hardWindows.push(0);
  } else {
    hardWindows.push(0);
  }

  const cleanupPrepared = (prepared) => {
    if (!prepared) return;
    for (const file of prepared.cleanupFiles) {
      try {
        rmSync(file, { force: true });
      } catch {
        // Ignore cleanup failures for temporary wordlists
      }
    }
  };

  let succeeded = 0;
  let failed = 0;
  const failures = [];
  const startedAt = Date.now();

  for (let idx = 0; idx < tasks.length && !stopRequested; idx++) {
    const { date, difficulty } = tasks[idx];
    const tag = `[${idx + 1}/${tasks.length}] ${date} ${difficulty.padEnd(6)}`;
    const t0 = Date.now();
    let prepared = null;

    try {
      let gridResult = null;
      for (let windowIdx = 0; windowIdx < hardWindows.length; windowIdx++) {
        const windowDays = hardWindows[windowIdx];
        prepared = prepareTaskGeneration({
          date,
          difficulty,
          opts,
          historyStore,
          hardExcludeDays: windowDays,
        });
        try {
          gridResult = await generateGridWithXwords({
            xwordsBin: opts.xwordsBin,
            wordsDir: opts.wordsDir,
            date,
            difficulty,
            opts,
            prepared,
            dexClient,
          });
          if (windowIdx > 0) {
            console.log(
              `${' '.repeat(tag.length)} recovered with hard exclusion relaxed to ${windowDays}d`,
            );
          }
          break;
        } catch (err) {
          cleanupPrepared(prepared);
          prepared = null;
          if (windowIdx === hardWindows.length - 1) throw err;
          const msg = err instanceof Error ? err.message : String(err);
          console.warn(
            `${tag} grid failed with hard exclusion ${windowDays}d (${msg.slice(0, 140)}); relaxing to ${hardWindows[windowIdx + 1]}d`,
          );
        }
      }
      if (!gridResult) {
        throw new Error('xwords grid generation failed with every hard-exclusion window');
      }

      const { puzzle, dexDefinitions, dexSummary, attempts } = gridResult;
      const clueHistory = [...historyStore.values()].flatMap((slot) => slot.clues);
      await fillCluesForPuzzle(puzzle, llmClient, {
        skipLlm: opts.skipLlm,
        dexClient,
        dexMode: opts.dexMode,
        batchSize: opts.batchSize,
        prefetchedDexDefinitions: dexDefinitions,
        clueHistory,
      });

      const previousInfo = manifest.days[date]?.[difficulty] ?? null;
      const info = writeObfuscatedPuzzle(opts.outputDir, puzzle, opts.obfKey);
      if (!manifest.days[date]) manifest.days[date] = {};
      manifest.days[date][difficulty] = info;
      saveManifestAtomic(opts.outputDir, manifest, opts.obfKey);
      if (
        previousInfo &&
        previousInfo.file !== info.file &&
        !isFileReferencedByManifest(manifest, previousInfo.file, { date, difficulty })
      ) {
        rmSync(resolvePublicFile(opts.outputDir, previousInfo.file), { force: true });
      }
      historyStore.set(
        slotKey(date, difficulty),
        puzzleHistoryRecord(puzzle, opts.foldDiacritics),
      );

      succeeded++;
      const sec = ((Date.now() - t0) / 1000).toFixed(1);
      let dexNote = '';
      if (dexSummary) {
        const { invalid, obscure, sensitive, colloquial, specialist } = dexSummary.counts;
        dexNote = dexSummary.passed
          ? ` [DEX ok@${attempts}]`
          : ` [DEX best@${attempts}: inv=${invalid} obs=${obscure} sens=${sensitive} col=${colloquial} spec=${specialist}]`;
      }
      const excludedNote = prepared?.hardExcludedCount
        ? ` [excluded ${prepared.hardExcludedCount} recent word(s)]`
        : '';
      console.log(
        `${tag} OK (${puzzle.width}x${puzzle.height}, ${info.wordCount} words, ${sec}s)${dexNote}${excludedNote} -> ${info.file}`,
      );
      if (dexSummary && !dexSummary.passed && dexSummary.flagged.length > 0) {
        const preview = dexSummary.flagged
          .filter((f) => ['invalid', 'obscure', 'sensitive'].includes(f.status))
          .slice(0, 6)
          .map((f) => `${f.word}(${f.status})`)
          .join(', ');
        if (preview) {
          console.log(`${' '.repeat(tag.length)}   flagged: ${preview}`);
        }
      }
    } catch (err) {
      failed++;
      const msg = err instanceof Error ? err.message : String(err);
      failures.push({ date, difficulty, msg });
      console.error(`${tag} FAILED: ${msg}`);
    } finally {
      cleanupPrepared(prepared);
    }
  }
  dexClient?.flushCache();

  const prunedOrphans = pruneOrphanPuzzleFiles(opts.outputDir, manifest);
  const totalSec = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log('\n=== Summary ===');
  if (prunedOrphans > 0) {
    console.log(`Orphans   : ${prunedOrphans} unreferenced puzzle file(s) removed`);
  }
  console.log(`Generated : ${succeeded}`);
  if (!isContinue) {
    console.log(`Skipped   : ${skippedExisting}`);
  }
  console.log(`Failed    : ${failed}`);
  if (dexClient) {
    const ds = dexClient.getStats();
    console.log(
      `DEX       : ${ds.cacheHits} cache hit(s), ${ds.networkFetches} fetched (${ds.found} found, ${ds.notFound} not found, ${ds.errors} err)`,
    );
  }
  console.log(`Elapsed   : ${totalSec}s`);

  if (failures.length > 0) {
    console.error('\nFailed items (re-run the same command to retry only these):');
    for (const f of failures) {
      console.error(`  - ${f.date} ${f.difficulty}: ${f.msg}`);
    }
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
