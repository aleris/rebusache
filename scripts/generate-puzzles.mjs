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
import { existsSync, mkdirSync, readFileSync, renameSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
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
  createDexClient,
  DEFAULT_DEX_BASE_URL,
  DEFAULT_DEX_CACHE_PATH,
  DEFAULT_DEX_DELAY_MS,
  formatDexEntryForPrompt,
} from './dexonline.mjs';

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const REPO_ROOT = resolve(__dirname, '..');

const DIFFICULTIES = ['easy', 'normal', 'hard'];

const DIFFICULTY_PRESETS = {
  easy: {
    size: '5x5',
    label: 'Ușor',
    words: 'ro_dex_080',
    attemptTime: 5,
    maxTime: 30,
    clueStyle:
      'UȘOR: definiții directe, familiare, pe sensul cel mai cunoscut al cuvântului.',
  },
  normal: {
    size: '8x8',
    label: 'Normal',
    words: 'ro_dex_080',
    attemptTime: 5,
    maxTime: 45,
    clueStyle:
      'NORMAL: definiții clasice de rebus, concise, precise și variate.',
  },
  hard: {
    size: '11x11',
    label: 'Greu',
    words: 'ro_dex_080',
    attemptTime: 5,
    maxTime: 60,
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

// -------------------- CLI argument parsing --------------------

function printUsage() {
  console.log(`
Rebusache Local Puzzle Generation Pipeline

Usage:
  node scripts/generate-puzzles.mjs [options]

Batch Generation Options:
  --start <YYYY-MM-DD>      First date to generate (default: today; overrides --continue)
  --continue                Backfill missing puzzles, then generate new days after the latest date in index.json
  --days <N>                Number of days to generate (default: 1); with --continue, new days after the latest
  --end <YYYY-MM-DD>        Inclusive end date (alternative to --days)
  --difficulties <csv>      Comma-separated list: easy,normal,hard (default: easy,normal,hard)
  --force                   Overwrite existing puzzles instead of skipping them
  --concurrency <N>         Parallel puzzles to process at once (default: 1)
  --seed-salt <str>         Salt for deterministic grid seeds (default: rebusache-2026)
  --words <name>            Override xwords wordlist for all difficulties (default: ro_dex_080)
  --words-easy <name>       Override wordlist for easy puzzles
  --words-normal <name>     Override wordlist for normal puzzles
  --words-hard <name>       Override wordlist for hard puzzles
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
    concurrency: 1,
    seedSalt: 'rebusache-2026',
    wordsAll: null,
    wordsByDiff: {},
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
      case '--concurrency':
        opts.concurrency = Math.max(1, Math.min(16, Number(nextVal(i, arg)) || 1));
        i++;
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
      case '--words-normal':
        opts.wordsByDiff.normal = nextVal(i, arg);
        i++;
        break;
      case '--words-hard':
        opts.wordsByDiff.hard = nextVal(i, arg);
        i++;
        break;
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

async function generateGridWithXwords({ xwordsBin, wordsDir, date, difficulty, opts }) {
  const preset = DIFFICULTY_PRESETS[difficulty];
  const wordlist = opts.wordsByDiff[difficulty] || opts.wordsAll || preset.words;
  const title = formatTitle(date, difficulty);
  const year = date.slice(0, 4);

  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const seed = deriveSeed(date, difficulty, opts.seedSalt, attempt);
    const args = [
      '--generate',
      preset.size,
      '-w',
      wordlist,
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

    if (opts.foldDiacritics) {
      args.push('--fold-diacritics');
    }

    try {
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
        words_source: parsed.words_source || wordlist,
        fold_diacritics: Boolean(parsed.fold_diacritics),
        grid: parsed.grid,
        across: parsed.across,
        down: parsed.down,
      };
    } catch (err) {
      lastErr = err;
    }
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
    { tools = null, onToolCall = null, jsonSchema = null, maxToolRounds = 6 } = {},
  ) {
    const messages = [
      { role: 'system', content: systemPrompt },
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

function validateClue(clueRaw, answer) {
  if (typeof clueRaw !== 'string') return { ok: false, reason: 'lipsă' };
  let clue = normalizeRomanianText(clueRaw).replace(/^["„”]+|["„”]+$/g, '').trim();
  if (/^(?:tbd|todo|\.{2,}|…+|definiție pentru)/i.test(clue)) {
    return { ok: false, reason: 'placeholder — scrie o definiție reală', rejectedClue: clue };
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
    '1. Definiții concise (3–12 cuvinte), cu diacritice corecte (ă, â, î, ș, ț — cu virgulă). Fără introduceri de tip „Cuvânt care înseamnă”.',
    '2. NU folosi cuvântul-răspuns, variante fără/cu alte diacritice sau cuvinte evidente din aceeași familie lexicală (ex.: pentru „PĂȘI” nu folosi „pași”; pentru „PIUA” nu folosi „piuă”; pentru „URMA” nu folosi „urmă”).',
    '3. Respectă forma gramaticală (infinitiv (ex. „A alerga”), plural, genul exact). Exprimă natural registrul (înv., reg., rar) fără etichete brute de dicționar precum „(pop. și fam.)”, „(rar)”, „s. f.”, „vb. IV”.',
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

  return { systemPrompt, userPrompt };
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

async function fillCluesForPuzzle(puzzle, llmClient, { skipLlm, dexClient, dexMode, batchSize = 15 }) {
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
    dexDefinitions = await dexClient.lookupMany(slots.map((s) => s.answer));
  }

  const MAX_CLUE_ROUNDS = 4;
  const resolvedClues = new Map();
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
        const { systemPrompt, userPrompt } = buildCluePrompts(batch, puzzle.difficulty, {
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
          });
        } else {
          batchResult = await llmClient.chatJson(systemPrompt, userPrompt, { jsonSchema });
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

      const check = validateClue(candidate, slot.answer);
      if (check.ok) {
        resolvedClues.set(slot.id, check.clue);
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
        const snippet = last.rejectedClue ? ` -> „${last.rejectedClue.slice(0, 80)}”` : '';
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
  let futureDays = 0;
  let missingFiles = 0;
  const incompleteDays = [];

  for (const date of dates) {
    if (date > today) futureDays++;
    const day = manifest.days[date];
    const missingDiffs = [];
    for (const diff of DIFFICULTIES) {
      if (!day?.[diff]) {
        missingDiffs.push(diff);
      } else {
        totalPuzzles++;
        const fullPath = resolvePublicFile(opts.outputDir, day[diff].file);
        if (!existsSync(fullPath)) missingFiles++;
      }
    }
    if (missingDiffs.length > 0) {
      incompleteDays.push(`${date} (missing: ${missingDiffs.join(', ')})`);
    }
  }

  console.log(`Puzzles directory : ${relative(REPO_ROOT, opts.outputDir)}`);
  console.log(`Date range        : ${dates[0]} .. ${dates[dates.length - 1]}`);
  console.log(`Total days        : ${dates.length} (${futureDays} scheduled in the future relative to ${today})`);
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

    // Backfill missing difficulty slots on existing dates (gaps left by failures/interrupts).
    const backfillDates = new Set();
    for (const date of existingDates) {
      if (opts.end && date > opts.end) continue;
      for (const difficulty of opts.difficulties) {
        if (!existingFileFor(date, difficulty)) {
          tasks.push({ date, difficulty });
          backfillDates.add(date);
        }
      }
    }
    backfillDays = backfillDates.size;
    backfillCount = tasks.length;

    for (const date of extensionDates) {
      for (const difficulty of opts.difficulties) {
        tasks.push({ date, difficulty });
      }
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

    // Build work queue
    for (const date of dates) {
      for (const difficulty of opts.difficulties) {
        const existingFileOk = existingFileFor(date, difficulty);
        if (!opts.force && existingFileOk) {
          skippedExisting++;
          continue;
        }
        tasks.push({ date, difficulty });
      }
    }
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
      opts.skipLlm || opts.dexMode === 'off'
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
    console.log('\nEverything in the requested range is already generated. Use --force to regenerate.');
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
    !opts.skipLlm && opts.dexMode !== 'off'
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

  let nextIndex = 0;
  let succeeded = 0;
  let failed = 0;
  const failures = [];
  const startedAt = Date.now();

  const worker = async () => {
    while (!stopRequested) {
      const idx = nextIndex++;
      if (idx >= tasks.length) break;
      const { date, difficulty } = tasks[idx];
      const tag = `[${idx + 1}/${tasks.length}] ${date} ${difficulty.padEnd(6)}`;
      const t0 = Date.now();

      try {
        const puzzle = await generateGridWithXwords({
          xwordsBin: opts.xwordsBin,
          wordsDir: opts.wordsDir,
          date,
          difficulty,
          opts,
        });

        await fillCluesForPuzzle(puzzle, llmClient, {
          skipLlm: opts.skipLlm,
          dexClient,
          dexMode: opts.dexMode,
          batchSize: opts.batchSize,
        });

        const info = writeObfuscatedPuzzle(opts.outputDir, puzzle, opts.obfKey);
        if (!manifest.days[date]) manifest.days[date] = {};
        manifest.days[date][difficulty] = info;
        saveManifestAtomic(opts.outputDir, manifest, opts.obfKey);

        succeeded++;
        const sec = ((Date.now() - t0) / 1000).toFixed(1);
        console.log(
          `${tag} OK (${puzzle.width}x${puzzle.height}, ${info.wordCount} words, ${sec}s) -> ${info.file}`,
        );
      } catch (err) {
        failed++;
        const msg = err instanceof Error ? err.message : String(err);
        failures.push({ date, difficulty, msg });
        console.error(`${tag} FAILED: ${msg}`);
      }
    }
  };

  const workerCount = Math.min(opts.concurrency, tasks.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  dexClient?.flushCache();

  const totalSec = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log('\n=== Summary ===');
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
