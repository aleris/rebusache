#!/usr/bin/env node
/**
 * Builds the frequency-ranked Romanian crossword wordlist (`ro_freq.txt` + `ro_freq.bincode`).
 *
 * Combines:
 *   1. `xwords/words/ro_dex_080.txt` (canonical DEX-derived crossword candidates)
 *   2. `rspeer/wordfreq` `small_ro.msgpack.gz` (CC-BY-SA 4.0: Wikipedia + OpenSubtitles + OSCAR + Twitter)
 *   3. `hermitdave/FrequencyWords` `2018/ro/ro_full.txt` (CC-BY-SA 4.0: OpenSubtitles)
 *
 * Score bands (1..100):
 *   - 55..100 : Present in wordfreq small_ro (Zipf 3.0..6.0+ mapped linearly)
 *   - 15..52  : Present in FrequencyWords ro_full only (normalized Zipf 0.5..3.5+)
 *   - 10      : DEX-only (rare/obscure) OR explicitly demoted foreign/typo/prefix collision
 *
 * Zero external npm dependencies (requires Node.js 18+).
 */

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const REPO_ROOT = resolve(__dirname, '..');

const WORDFREQ_URL =
  'https://raw.githubusercontent.com/rspeer/wordfreq/master/wordfreq/data/small_ro.msgpack.gz';
const FREQWORDS_URL =
  'https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/ro/ro_full.txt';

const DEFAULT_SOURCE = resolve(REPO_ROOT, 'xwords/words/ro_dex_080.txt');
const DEFAULT_OUTPUT = resolve(REPO_ROOT, 'xwords/words/ro_freq.txt');
const DEFAULT_CACHE_DIR = resolve(REPO_ROOT, '.cache/wordlist-sources');
const DEFAULT_XWORDS_BIN = resolve(REPO_ROOT, 'xwords/target/release/xwords');

const VALID_RO_WORD = /^[A-ZĂÂÎȘȚ]+$/;

/**
 * Verified foreign/typo/abbreviation/prefix-only collisions that get artificially
 * inflated by subtitles or web text despite lacking a familiar modern Romanian DEX sense.
 * Keep real everyday Romanian words (e.g. SUB, BAR, CAR, FAR, PIN, POD, TIP, TON,
 * TUB, TUR, VAL, VAR, VAS, VIN, VIS, VOT, ZOO, POP, TOP, SET, WEB, NET).
 */
const DEMOTE_WORDS = new Set([
  // Verified English / foreign / typo / archaic-only / prefix-only collisions in 3-4 letters
  'ALL',
  'ART',
  'ICE',
  'DIE',
  'UNE',
  'INC',
  'BUT',
  'CIT',
  'DUP',
  'PÂN',
  'OBI',
  'MDA',
  'OFF',
  'MAN',
  'VAN',
  'IAN',
  'LIA',
  'CEA',
  'BIG',
  'NEW',
  'NOW',
  'WIN',
  'WAR',
  'THE',
  'OUT',
  'ONE',
  'GET',
  'FOR',
  'NOT',
  'AND',
  'YOU',
  'ARE',
  'CAN',
  'DAY',
  'END',
  'HER',
  'HIS',
  'HOW',
  'LET',
  'MAY',
  'OLD',
  'OUR',
  'RUN',
  'SAY',
  'SEE',
  'SHE',
  'TOO',
  'TWO',
  'USE',
  'WAY',
  'WHO',
  'WHY',
  'YES',
  'RED',
  'HOT',
  'BAD',
  'FUN',
  'KID',
  'BOY',
  'GUY',
  'JOB',
  'LAW',
  'LOW',
  'MAD',
  'MAP',
  'MIX',
  'PAY',
  'RAW',
  'ROW',
  'SAD',
  'SIT',
  'TRY',
  'WET',
  'WON',
  'YET',
  'AERO',
  'NEO',
  'NON',
  'PRE',
]);

/**
 * Short (<=4 letters) and diacritic-folded duplicate candidates whose spelling
 * has no exact DEX headword sense (verified via `classifyDexEntry`), including
 * wrong-diacritic forms such as CARA instead of CĂRA. Demoted so grids never
 * select them; the exact DEX spelling remains available as its own entry.
 */
const DEX_INVALID_WORDS = new Set([
  'AA', 'AB', 'ACERA', 'ACI', 'ACU', 'AD', 'ADES', 'AGA', 'AGRO', 'ALLA',
  'ALĂ', 'ANTI', 'AROMA', 'ATA', 'AZ', 'BAND', 'BI', 'BIO', 'BORTOS', 'BOS',
  'CANTAR', 'CAPO', 'CARA', 'COMANAC', 'DAL', 'DARABAN', 'DEC', 'DIS', 'DÂRA', 'DĂ',
  'EE', 'EGO', 'ELIN', 'EN', 'EX', 'FASULE', 'FOTO', 'FUNDA', 'FĂ', 'GIPS',
  'GRIS', 'HADARAG', 'HALALAIE', 'HE', 'HIGH', 'HOC', 'HOPA', 'HU', 'IARĂ', 'ILAR',
  'IN', 'INCORPORA', 'IO', 'JAZ', 'KILO', 'LIE', 'LINO', 'MA', 'MALIN', 'MANICHIURA',
  'MARAZ', 'MART', 'META', 'MOTO', 'MĂI', 'NEC', 'NUMA', 'OA', 'OBIDA', 'OGLINDA',
  'OH', 'OL', 'ORIGINA', 'OT', 'OTEL', 'PALAVRAGI', 'PATE', 'PAȘA', 'PENI', 'PIA',
  'POANTA', 'POI', 'POSOMORI', 'PRESURA', 'PRIMBLA', 'PUMĂ', 'PĂI', 'ROȘ', 'RUM', 'SAFE',
  'SALTAR', 'SCOS', 'SCRI', 'SEMI', 'SFRANCIOC', 'SIL', 'SLIM', 'SMIRNA', 'SPANCHIU', 'SS',
  'SST', 'STAMPILA', 'STAN', 'STRĂ', 'SUA', 'TAFT', 'TAMBURA', 'TARA', 'TAVA', 'TELE',
  'TICNI', 'TIS', 'TOCMA', 'TRI', 'TRIERA', 'UU', 'VESTEJI', 'VESTEJIT', 'VICE', 'VLAH',
  'ZAHAR', 'ZIUĂ', 'ZO',
]);

function normalizeRomanianWord(raw) {
  let out = '';
  for (const ch of String(raw ?? '').trim().toLocaleUpperCase('ro-RO')) {
    let mapped = ch;
    switch (ch) {
      case 'Ş':
        mapped = 'Ș';
        break;
      case 'Ţ':
        mapped = 'Ț';
        break;
      case 'Ä':
      case 'Å':
      case 'Á':
      case 'À':
        mapped = 'A';
        break;
      case 'É':
      case 'È':
      case 'Ê':
      case 'Ë':
        mapped = 'E';
        break;
      case 'Í':
      case 'Ì':
      case 'Ï':
        mapped = 'I';
        break;
      case 'Ö':
      case 'Ó':
      case 'Ò':
      case 'Ô':
        mapped = 'O';
        break;
      case 'Ü':
      case 'Ú':
      case 'Ù':
      case 'Û':
        mapped = 'U';
        break;
      case 'Ç':
        mapped = 'C';
        break;
      default:
        break;
    }
    if (!VALID_RO_WORD.test(mapped)) {
      return null;
    }
    out += mapped;
  }
  return out.length >= 2 ? out : null;
}

/**
 * Compact MessagePack decoder sufficient for wordfreq cBpack payloads.
 * Supports: nil, bool, fixint, uint8/16/32, fixstr, str8/16, fixarray, array16/32, fixmap, map16.
 */
function unpackMsgpack(buf) {
  let pos = 0;
  const decoder = new TextDecoder('utf-8');

  function readStr(len) {
    const slice = buf.subarray(pos, pos + len);
    pos += len;
    return decoder.decode(slice);
  }

  function readArray(len) {
    const arr = new Array(len);
    for (let i = 0; i < len; i++) {
      arr[i] = read();
    }
    return arr;
  }

  function readMap(len) {
    const obj = {};
    for (let i = 0; i < len; i++) {
      const k = read();
      obj[k] = read();
    }
    return obj;
  }

  function read() {
    if (pos >= buf.length) {
      throw new Error(`Unexpected end of MessagePack buffer at offset ${pos}`);
    }
    const b = buf[pos++];
    if (b <= 0x7f) return b;
    if (b >= 0x80 && b <= 0x8f) return readMap(b & 0x0f);
    if (b >= 0x90 && b <= 0x9f) return readArray(b & 0x0f);
    if (b >= 0xa0 && b <= 0xbf) return readStr(b & 0x1f);
    if (b === 0xc0) return null;
    if (b === 0xc2) return false;
    if (b === 0xc3) return true;
    if (b === 0xcc) return buf[pos++];
    if (b === 0xcd) {
      const v = buf.readUInt16BE(pos);
      pos += 2;
      return v;
    }
    if (b === 0xce) {
      const v = buf.readUInt32BE(pos);
      pos += 4;
      return v;
    }
    if (b === 0xd9) return readStr(buf[pos++]);
    if (b === 0xda) {
      const n = buf.readUInt16BE(pos);
      pos += 2;
      return readStr(n);
    }
    if (b === 0xdc) {
      const n = buf.readUInt16BE(pos);
      pos += 2;
      return readArray(n);
    }
    if (b === 0xdd) {
      const n = buf.readUInt32BE(pos);
      pos += 4;
      return readArray(n);
    }
    if (b === 0xde) {
      const n = buf.readUInt16BE(pos);
      pos += 2;
      return readMap(n);
    }
    throw new Error(`Unsupported MessagePack byte 0x${b.toString(16)} at offset ${pos - 1}`);
  }

  return read();
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

async function fetchOrReadCache(url, cacheFile, refresh) {
  if (!refresh && existsSync(cacheFile)) {
    return readFileSync(cacheFile);
  }
  console.log(`[download] ${url}`);
  const res = await fetch(url, {
    headers: { 'User-Agent': 'RebusacheWordlistBuilder/1.0' },
  });
  if (!res.ok) {
    throw new Error(`Failed to download ${url}: HTTP ${res.status}`);
  }
  const bytes = Buffer.from(await res.arrayBuffer());
  mkdirSync(dirname(cacheFile), { recursive: true });
  writeFileSync(cacheFile, bytes);
  return bytes;
}

function parseWordfreq(gzippedBuf) {
  const unpacked = unpackMsgpack(gunzipSync(gzippedBuf));
  if (!Array.isArray(unpacked) || unpacked.length < 2) {
    throw new Error('Unexpected wordfreq cBpack structure (expected [header, ...buckets]).');
  }
  const header = unpacked[0];
  if (!header || header.format !== 'cB' || header.version !== 1) {
    throw new Error(`Unexpected wordfreq header: ${JSON.stringify(header)}`);
  }

  const map = new Map();
  for (let i = 1; i < unpacked.length; i++) {
    const bucket = unpacked[i];
    if (!Array.isArray(bucket)) continue;
    const idx = i - 1;
    const zipf = 9.0 - idx / 100.0;
    for (const rawWord of bucket) {
      const norm = normalizeRomanianWord(rawWord);
      if (!norm) continue;
      const prev = map.get(norm);
      if (prev === undefined || zipf > prev) {
        map.set(norm, zipf);
      }
    }
  }
  return map;
}

function parseFrequencyWords(textBuf) {
  const text = textBuf.toString('utf8');
  const map = new Map();
  let totalTokens = 0;

  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(/\s+/);
    if (parts.length !== 2 || !/^\d+$/.test(parts[1])) continue;
    const count = Number(parts[1]);
    if (count <= 0) continue;
    const norm = normalizeRomanianWord(parts[0]);
    if (!norm) continue;
    map.set(norm, (map.get(norm) ?? 0) + count);
    totalTokens += count;
  }

  if (totalTokens === 0 || map.size === 0) {
    throw new Error('Unexpected FrequencyWords ro_full.txt content (0 entries parsed).');
  }
  return { map, totalTokens };
}

function loadDexCandidates(sourcePath) {
  if (!existsSync(sourcePath)) {
    throw new Error(`Source wordlist not found: ${sourcePath}`);
  }
  const content = readFileSync(sourcePath, 'utf8');
  const set = new Set();
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const norm = normalizeRomanianWord(line);
    if (norm) set.add(norm);
  }
  return [...set].sort();
}

function printUsage() {
  console.log(`
Build frequency-ranked Romanian crossword wordlist (ro_freq.txt + ro_freq.bincode)

Usage:
  node scripts/build-wordlist.mjs [options]

Options:
  --source <path>      Base DEX candidate list (default: xwords/words/ro_dex_080.txt)
  --output <path>      Output scored wordlist path (default: xwords/words/ro_freq.txt)
  --cache-dir <path>   Cache folder for downloaded corpora (default: .cache/wordlist-sources)
  --xwords-bin <path>  Path to xwords binary (default: xwords/target/release/xwords)
  --no-bincode         Write only the .txt file without compiling .bincode
  --refresh            Re-download corpora ignoring local cache
  -h, --help           Show this help message
`);
}

function parseArgs(argv) {
  const opts = {
    source: DEFAULT_SOURCE,
    output: DEFAULT_OUTPUT,
    cacheDir: DEFAULT_CACHE_DIR,
    xwordsBin: DEFAULT_XWORDS_BIN,
    buildBincode: true,
    refresh: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case '-h':
      case '--help':
        opts.help = true;
        break;
      case '--source':
        opts.source = resolve(process.cwd(), argv[++i]);
        break;
      case '--output':
        opts.output = resolve(process.cwd(), argv[++i]);
        break;
      case '--cache-dir':
        opts.cacheDir = resolve(process.cwd(), argv[++i]);
        break;
      case '--xwords-bin':
        opts.xwordsBin = resolve(process.cwd(), argv[++i]);
        break;
      case '--no-bincode':
        opts.buildBincode = false;
        break;
      case '--refresh':
        opts.refresh = true;
        break;
      default:
        throw new Error(`Unknown option: ${arg}. Run with --help for usage.`);
    }
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printUsage();
    return;
  }

  const wfBuf = await fetchOrReadCache(
    WORDFREQ_URL,
    resolve(opts.cacheDir, 'small_ro.msgpack.gz'),
    opts.refresh,
  );
  const fwBuf = await fetchOrReadCache(
    FREQWORDS_URL,
    resolve(opts.cacheDir, 'ro_full.txt'),
    opts.refresh,
  );

  const wfMap = parseWordfreq(wfBuf);
  const { map: fwMap, totalTokens } = parseFrequencyWords(fwBuf);
  const candidates = loadDexCandidates(opts.source);

  console.log(
    `[sources] wordfreq: ${wfMap.size} words | FrequencyWords: ${fwMap.size} words (${totalTokens.toLocaleString()} tokens) | DEX base: ${candidates.length} unique words`,
  );

  let fromWf = 0;
  let fromFw = 0;
  let dexOnly = 0;
  let demoted = 0;

  const scored = candidates.map((word) => {
    if (DEMOTE_WORDS.has(word) || DEX_INVALID_WORDS.has(word)) {
      demoted++;
      return { word, score: 10 };
    }

    const wfZipf = wfMap.get(word);
    if (wfZipf !== undefined) {
      fromWf++;
      const score = Math.round(55 + clamp((wfZipf - 3.0) / 3.0, 0, 1) * 45);
      return { word, score };
    }

    const fwCount = fwMap.get(word);
    if (fwCount !== undefined && fwCount >= 1) {
      fromFw++;
      const zipfFw = Math.log10((fwCount / totalTokens) * 1e9);
      const score = Math.round(15 + clamp((zipfFw - 0.5) / 3.0, 0, 1) * 37);
      return { word, score };
    }

    dexOnly++;
    return { word, score: 10 };
  });

  scored.sort((a, b) => b.score - a.score || a.word.localeCompare(b.word, 'ro'));

  const header = [
    '# Frequency-ranked Romanian crossword wordlist for Rebusache (generated by scripts/build-wordlist.mjs)',
    '# Sources:',
    '#   - xwords/words/ro_dex_080.txt (Scrabble loc-baza-6.0 filtered by DEX lexeme frequency)',
    '#   - rspeer/wordfreq small_ro.msgpack.gz (CC-BY-SA 4.0: Wikipedia, OpenSubtitles, OSCAR, Twitter)',
    '#   - hermitdave/FrequencyWords 2018/ro/ro_full.txt (CC-BY-SA 4.0: OpenSubtitles)',
    '# Score bands (1..100):',
    '#   55..100 : wordfreq small_ro (Zipf 3.0..6.0+ -> 55..100)',
    '#   15..52  : FrequencyWords ro_full only (normalized Zipf 0.5..3.5+ -> 15..52)',
    '#   10      : DEX-only (rare/obscure) or explicitly demoted foreign/typo/prefix collision',
    `# Total unique words: ${scored.length} (wordfreq: ${fromWf}, freqwords-only: ${fromFw}, dex-only: ${dexOnly}, demoted: ${demoted})`,
    '#',
  ];

  mkdirSync(dirname(opts.output), { recursive: true });
  const lines = [...header, ...scored.map((e) => `${e.word}\t${e.score}`)];
  writeFileSync(opts.output, `${lines.join('\n')}\n`, 'utf8');
  console.log(`[write] ${relative(REPO_ROOT, opts.output)} (${scored.length} words)`);

  console.log('\nScore threshold stats:');
  for (const thresh of [80, 70, 65, 60, 55, 45, 40, 35, 25, 15, 10]) {
    const subset = scored.filter((e) => e.score >= thresh);
    const lens = {};
    for (let k = 3; k <= 9; k++) {
      lens[k] = subset.filter((e) => e.word.length === k).length;
    }
    console.log(
      `  >= ${String(thresh).padStart(2)}: ${String(subset.length).padStart(5)} words | len 3..9: ${JSON.stringify(lens)}`,
    );
  }

  if (opts.buildBincode) {
    if (!existsSync(opts.xwordsBin)) {
      throw new Error(
        `xwords binary not found at ${opts.xwordsBin}. Run \`cd xwords && cargo build --release\` or pass --no-bincode.`,
      );
    }
    console.log(`\n[bincode] Compiling ${relative(REPO_ROOT, opts.output)} with ${relative(REPO_ROOT, opts.xwordsBin)}...`);
    const result = spawnSync(
      opts.xwordsBin,
      ['--build-trie', opts.output],
      { stdio: 'inherit' },
    );
    if (result.status !== 0) {
      throw new Error(`xwords --build-trie exited with status ${result.status}`);
    }
  }
}

main().catch((err) => {
  console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
