#!/usr/bin/env node
/**
 * dexonline.ro Definition Lookup Tool & Library
 *
 * Fetches Romanian dictionary definitions from dexonline.ro's JSON endpoint
 * (`https://dexonline.ro/definitie/<word>/json`), ranks & deduplicates entries
 * from modern dictionaries (DEX '16, DEX '09, NODEX, DEXI, MDN '00, etc.),
 * and persists a local disk cache so repeated words are only fetched once.
 *
 * Can be imported by `scripts/generate-puzzles.mjs` or run directly as a CLI:
 *   node scripts/dexonline.mjs agud băuni aspri
 *   node scripts/dexonline.mjs --json urzi cian
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const REPO_ROOT = resolve(__dirname, '..');

export const DEFAULT_DEX_BASE_URL = 'https://dexonline.ro';
export const DEFAULT_DEX_CACHE_PATH = resolve(REPO_ROOT, '.cache/dexonline.json');
export const DEFAULT_DEX_DELAY_MS = 200;

// Higher score = preferred dictionary for modern Romanian crossword clues
const SOURCE_PRIORITY = new Map([
  ["DEX '16", 100],
  ["DEX '09", 95],
  ['NODEX', 90],
  ['DEXI', 85],
  ["MDN '00", 80],
  ["DEX '98", 75],
  ['DLRLC', 70],
  ['MDA2', 65],
  ['DLRM', 60],
  ['DN', 55],
  ['CADE', 45],
  ['Șăineanu, ed. VI', 40],
  ['SCRIBAN', 35],
]);

function sourceRank(sourceName) {
  return SOURCE_PRIORITY.get(sourceName) ?? 20;
}

function normalizeRomanian(text) {
  return String(text ?? '')
    .replace(/ş/g, 'ș')
    .replace(/Ş/g, 'Ș')
    .replace(/ţ/g, 'ț')
    .replace(/Ţ/g, 'Ț');
}

function decodeHtmlEntities(text) {
  const named = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
    ndash: '–',
    mdash: '—',
    hellip: '…',
    laquo: '«',
    raquo: '»',
    bdquo: '„',
    ldquo: '“',
    rdquo: '”',
  };

  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&([a-z]+);/gi, (full, name) => named[name.toLowerCase()] ?? full);
}

/**
 * Converts a dexonline `htmlRep` snippet into clean, compact plain text.
 */
export function htmlRepToPlainText(html, maxLength = 320) {
  if (!html) return '';
  let text = String(html)
    // Drop homonym superscripts like `<sup>2</sup>`
    .replace(/<sup\b[^>]*>[\s\S]*?<\/sup>/gi, '')
    // Replace block/line breaks with spaces
    .replace(/<br\s*\/?>/gi, ' ')
    // Strip all remaining HTML tags
    .replace(/<[^>]+>/g, '');

  text = normalizeRomanian(decodeHtmlEntities(text))
    // Drop trailing etymology section ("- Din ...", "– Din ...", "/Din ...") when overly long
    .replace(/\s+/g, ' ')
    .trim();

  if (text.length > maxLength) {
    const cut = text.slice(0, maxLength);
    const lastSpace = cut.lastIndexOf(' ');
    text = `${(lastSpace > maxLength * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[,;:\s]+$/, '')}…`;
  }
  return text;
}

function stripStressAccents(text) {
  // Remove dictionary stress/tonic marks (acute/grave, including precomposed forms like `ắ`/`ấ`)
  // while keeping canonical Romanian letters (ă, â, î, ș, ț).
  return text.normalize('NFD').replace(/[\u0300\u0301]/g, '').normalize('NFC');
}

function headwordSignature(plainText) {
  // Extract leading headword + rough part-of-speech token to avoid repeating the same sense
  // across DEX '16 / DEX '09 / DEX '98 while keeping distinct homonyms or POS (verb vs adj).
  const head = stripStressAccents(plainText)
    .slice(0, 60)
    .toLocaleLowerCase('ro-RO')
    .replace(/[^a-zăâîșț0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const tokens = head.split(' ').filter(Boolean);
  return tokens.slice(0, 3).join(' ');
}

function bodyFingerprint(plainText) {
  return stripStressAccents(plainText)
    .toLocaleLowerCase('ro-RO')
    .replace(/[^a-zăâîșț]/g, '')
    .slice(0, 70);
}

/**
 * Selects up to `maxDefs` high-quality, non-redundant definitions from a dexonline payload.
 */
export function selectBestDefinitions(rawDefinitions, maxDefs = 2, maxLength = 320) {
  if (!Array.isArray(rawDefinitions) || rawDefinitions.length === 0) {
    return [];
  }

  const ranked = rawDefinitions
    .map((def, idx) => ({
      source: String(def.sourceName || 'DEX'),
      rank: sourceRank(def.sourceName),
      idx,
      text: htmlRepToPlainText(def.htmlRep || def.internalRep || '', maxLength),
    }))
    .filter((item) => item.text.length >= 8)
    // Skip bare cross-references like "ASPRI... – ÎNĂSPRI..." if richer definitions exist
    .sort((a, b) => {
      const aStub = a.text.length < 35 && a.text.includes('…') ? 1 : 0;
      const bStub = b.text.length < 35 && b.text.includes('…') ? 1 : 0;
      if (aStub !== bStub) return aStub - bStub;
      if (b.rank !== a.rank) return b.rank - a.rank;
      return a.idx - b.idx;
    });

  const picked = [];
  const seenHeads = new Set();
  const seenBodies = new Set();

  for (const item of ranked) {
    const headSig = headwordSignature(item.text);
    const bodySig = bodyFingerprint(item.text);
    if (seenBodies.has(bodySig)) continue;
    // Prefer distinct headwords/senses first (e.g. ASPRI vb. + ASPRU adj.)
    if (picked.length > 0 && seenHeads.has(headSig)) continue;

    seenHeads.add(headSig);
    seenBodies.add(bodySig);
    picked.push({ source: item.source, text: item.text });
    if (picked.length >= maxDefs) break;
  }

  // Fallback: if all entries shared the same headword, still keep top entry(ies) with distinct bodies
  if (picked.length === 0 && ranked.length > 0) {
    picked.push({ source: ranked[0].source, text: ranked[0].text });
  }

  return picked;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Formats a cached/fetched DEX entry into a compact single-line summary for LLM prompts.
 */
export function formatDexEntryForPrompt(entry, maxChars = 380) {
  if (!entry || !Array.isArray(entry.definitions) || entry.definitions.length === 0) {
    return null;
  }
  const joined = entry.definitions.map((d) => `[${d.source}] ${d.text}`).join(' | ');
  if (joined.length <= maxChars) return joined;
  return `${joined.slice(0, maxChars - 1).trimEnd()}…`;
}

/**
 * Creates a throttled, disk-cached dexonline.ro lookup client.
 */
export function createDexClient(options = {}) {
  const baseUrl = (options.baseUrl || DEFAULT_DEX_BASE_URL).replace(/\/+$/, '');
  const cachePath = options.cachePath === null ? null : options.cachePath || DEFAULT_DEX_CACHE_PATH;
  const minDelayMs = Number.isFinite(options.delayMs) ? Math.max(0, options.delayMs) : DEFAULT_DEX_DELAY_MS;
  const timeoutMs = Number.isFinite(options.timeoutMs) ? Math.max(2000, options.timeoutMs) : 15_000;
  const maxDefs = Number.isFinite(options.maxDefs) ? Math.max(1, options.maxDefs) : 2;
  const maxRetries = Number.isFinite(options.maxRetries) ? Math.max(1, options.maxRetries) : 2;
  const userAgent = options.userAgent || 'RebusacheCrosswordPipeline/1.0 (+local-clue-grounding)';

  let cache = {};
  let dirtyCount = 0;

  if (cachePath && existsSync(cachePath)) {
    try {
      const parsed = JSON.parse(readFileSync(cachePath, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        cache = parsed;
      }
    } catch {
      cache = {};
    }
  }

  const inflight = new Map();
  let lastNetworkAt = 0;
  let rateQueue = Promise.resolve();

  const stats = {
    cacheHits: 0,
    networkFetches: 0,
    found: 0,
    notFound: 0,
    errors: 0,
  };

  function flushCache() {
    if (!cachePath || dirtyCount === 0) return;
    mkdirSync(dirname(cachePath), { recursive: true });
    const tmpPath = `${cachePath}.tmp.${process.pid}.${Math.random().toString(16).slice(2, 8)}`;
    writeFileSync(tmpPath, `${JSON.stringify(cache, null, 2)}\n`, 'utf8');
    renameSync(tmpPath, cachePath);
    dirtyCount = 0;
  }

  function scheduleThrottled(fn) {
    const task = rateQueue.then(async () => {
      const now = Date.now();
      const wait = lastNetworkAt + minDelayMs - now;
      if (wait > 0) {
        await sleep(wait);
      }
      lastNetworkAt = Date.now();
      return fn();
    });
    // Ensure queue continues even if one lookup fails
    rateQueue = task.catch(() => {});
    return task;
  }

  async function fetchWordFromNetwork(normalizedKey) {
    const url = `${baseUrl}/definitie/${encodeURIComponent(normalizedKey)}/json`;
    let lastErr = null;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetch(url, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'User-Agent': userAgent,
          },
          signal: controller.signal,
        });
        clearTimeout(timer);

        if (res.status === 404) {
          return { word: normalizedKey, definitions: [], fetchedAt: new Date().toISOString() };
        }
        if (!res.ok) {
          const retryable = res.status === 429 || res.status >= 500;
          const err = new Error(`dexonline HTTP ${res.status} for "${normalizedKey}"`);
          if (!retryable || attempt >= maxRetries) throw err;
          await sleep(1000 * attempt);
          lastErr = err;
          continue;
        }

        const payload = await res.json();
        const definitions = selectBestDefinitions(payload?.definitions, maxDefs);
        return {
          word: normalizedKey,
          definitions,
          fetchedAt: new Date().toISOString(),
        };
      } catch (err) {
        clearTimeout(timer);
        lastErr = err;
        if (attempt >= maxRetries) break;
        await sleep(800 * attempt);
      }
    }

    throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
  }

  async function lookup(rawWord, { refresh = false } = {}) {
    const key = normalizeRomanian(String(rawWord ?? '').trim()).toLocaleLowerCase('ro-RO');
    if (!key) {
      return { word: '', definitions: [] };
    }

    if (!refresh && Object.prototype.hasOwnProperty.call(cache, key)) {
      stats.cacheHits++;
      return cache[key];
    }

    if (inflight.has(key)) {
      return inflight.get(key);
    }

    const promise = scheduleThrottled(async () => {
      stats.networkFetches++;
      try {
        const result = await fetchWordFromNetwork(key);
        if (result.definitions.length > 0) {
          stats.found++;
        } else {
          stats.notFound++;
        }
        cache[key] = result;
        dirtyCount++;
        if (dirtyCount >= 10) {
          flushCache();
        }
        return result;
      } catch (err) {
        stats.errors++;
        return {
          word: key,
          definitions: [],
          error: err instanceof Error ? err.message : String(err),
        };
      } finally {
        inflight.delete(key);
      }
    });

    inflight.set(key, promise);
    return promise;
  }

  async function lookupMany(words, optionsArg = {}) {
    const unique = [
      ...new Set(
        words
          .map((w) => normalizeRomanian(String(w ?? '').trim()).toLocaleLowerCase('ro-RO'))
          .filter(Boolean),
      ),
    ];
    const entries = await Promise.all(unique.map((w) => lookup(w, optionsArg)));
    flushCache();
    const map = new Map();
    for (let i = 0; i < unique.length; i++) {
      map.set(unique[i], entries[i]);
    }
    return map;
  }

  return {
    lookup,
    lookupMany,
    flushCache,
    getStats: () => ({ ...stats }),
  };
}

// -------------------- Standalone CLI --------------------

async function runCli() {
  const args = process.argv.slice(2);
  let asJson = false;
  let refresh = false;
  let cachePath = DEFAULT_DEX_CACHE_PATH;
  let maxDefs = 2;
  const words = [];

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '-h' || arg === '--help') {
      console.log(`
dexonline.ro Definition Lookup Tool

Usage:
  node scripts/dexonline.mjs [options] <word1> [word2 ...]

Options:
  --json               Output structured JSON
  --refresh            Bypass local disk cache and re-fetch from dexonline.ro
  --max-defs <N>       Maximum distinct definitions per word (default: 2)
  --cache <path>       Cache file path (default: .cache/dexonline.json)
  --no-cache           Disable disk cache
  -h, --help           Show help
`);
      return;
    } else if (arg === '--json') {
      asJson = true;
    } else if (arg === '--refresh') {
      refresh = true;
    } else if (arg === '--no-cache') {
      cachePath = null;
    } else if (arg === '--cache' && i + 1 < args.length) {
      cachePath = resolve(process.cwd(), args[++i]);
    } else if (arg === '--max-defs' && i + 1 < args.length) {
      maxDefs = Math.max(1, Number(args[++i]) || 2);
    } else if (!arg.startsWith('-')) {
      words.push(arg);
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (words.length === 0) {
    console.error('Provide at least one Romanian word. Run with --help for usage.');
    process.exit(1);
  }

  const client = createDexClient({ cachePath, maxDefs });
  const results = await client.lookupMany(words, { refresh });

  if (asJson) {
    const out = {};
    for (const [word, entry] of results.entries()) {
      out[word] = entry;
    }
    console.log(JSON.stringify(out, null, 2));
    return;
  }

  for (const [word, entry] of results.entries()) {
    console.log(`\n=== ${word.toLocaleUpperCase('ro-RO')} ===`);
    if (entry.error) {
      console.log(`  [eroare] ${entry.error}`);
    } else if (!entry.definitions || entry.definitions.length === 0) {
      console.log('  (nu a fost găsit în dexonline)');
    } else {
      for (const def of entry.definitions) {
        console.log(`  [${def.source}] ${def.text}`);
      }
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === __filename) {
  runCli().catch((err) => {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
