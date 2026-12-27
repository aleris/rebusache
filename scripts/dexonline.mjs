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

const CACHE_SCHEMA_VERSION = 2;

const FOLD_MAP = {
  ă: 'a',
  â: 'a',
  î: 'i',
  ș: 's',
  ş: 's',
  ț: 't',
  ţ: 't',
};

const NON_DEFINITION_SOURCES = new Set([
  'doom 2',
  'doom 3',
  'ortografic',
  'mdo',
  'sinonime',
  'antonime',
  'argou',
  'dfl',
  'gallicisme',
]);

// Tier 1 = canonical modern DEX; Tier 2 = concise modern fallbacks; Tier 3 = historical/regional
const SOURCE_META = new Map([
  ["dex '16", { tier: 1, rank: 100 }],
  ["dex '09", { tier: 1, rank: 98 }],
  ['nodex', { tier: 2, rank: 85 }],
  ['dexi', { tier: 2, rank: 80 }],
  ["mdn '00", { tier: 2, rank: 75 }],
  ["dex '98", { tier: 2, rank: 70 }],
  ['dlrlc', { tier: 3, rank: 60 }],
  ['mda2', { tier: 3, rank: 55 }],
  ['dlrm', { tier: 3, rank: 50 }],
  ['dn', { tier: 3, rank: 45 }],
  ['cade', { tier: 3, rank: 35 }],
  ['șăineanu, ed. vi', { tier: 3, rank: 30 }],
  ['scriban', { tier: 3, rank: 25 }],
  ['dexonline', { tier: 3, rank: 20 }],
]);

const DEFAULT_SOURCE_META = { tier: 4, rank: 10 };

function normalizeSourceKey(sourceName) {
  return String(sourceName ?? '').trim().toLowerCase();
}

function isNonDefinitionSource(sourceName) {
  return NON_DEFINITION_SOURCES.has(normalizeSourceKey(sourceName));
}

function getSourceMeta(sourceName) {
  return SOURCE_META.get(normalizeSourceKey(sourceName)) ?? DEFAULT_SOURCE_META;
}

function normalizeRomanian(text) {
  return String(text ?? '')
    .replace(/ş/g, 'ș')
    .replace(/Ş/g, 'Ș')
    .replace(/ţ/g, 'ț')
    .replace(/Ţ/g, 'Ț');
}

function foldRomanianLower(text) {
  return Array.from(stripStressAccents(normalizeRomanian(text)).toLocaleLowerCase('ro-RO'))
    .map((ch) => FOLD_MAP[ch] ?? ch)
    .join('');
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

function truncateOnWord(text, maxLength) {
  if (!maxLength || text.length <= maxLength) return text;
  const cut = text.slice(0, Math.max(1, maxLength - 1));
  const lastSpace = cut.lastIndexOf(' ');
  const trimmed = (lastSpace > maxLength * 0.55 ? cut.slice(0, lastSpace) : cut).replace(
    /[–—\-;,:\s◊♦]+$/,
    '',
  );
  return `${trimmed}…`;
}

/**
 * Cleans dictionary metadata, citations, etymologies, and trailing idioms from a DEX definition.
 */
export function cleanDefinitionText(rawText, maxLength = 220) {
  let text = normalizeRomanian(String(rawText ?? '')).replace(/\s+/g, ' ').trim();
  if (!text) return '';

  // Strip MDA2 citation brackets and pronunciation/variant/plural brackets
  text = text
    .replace(/\s*\[At:[^\]]*\]/g, '')
    .replace(/\s*\[(?:Pr\.|Sil\.|Scris și:|Var\.|Pl\.|Acc\.|F\.|Și:|Gen\.|Sg\.)[^\]]*\]/gi, '')
    .replace(/\(\s*\)/g, '');

  // Drop trailing idioms/expressions starting at `◊` when a real definition precedes it
  const lozengeIdx = text.indexOf('◊');
  if (lozengeIdx >= 20) {
    text = text.slice(0, lozengeIdx);
  }

  // Strip trailing etymology clauses
  text = text
    .replace(
      /(?:\s+[–—-]\s+|\s*[–—]\s*)(?:Din|Cf\.|Lat\.|Sl\.|Fr\.|Germ\.|Tc\.|Magh\.|Gr\.|Ngr\.|Bg\.|Scr\.|Rus\.|Pol\.|It\.|Engl\.|V\.|Et\.|De la|Onomatopee|Probabil|După|Format|Contaminare|Derivat|[A-ZĂÂÎȘȚ][a-zăâîșț-]+\s*\+\s*suf\.).*$/i,
      '',
    )
    .replace(/\s*\/(?:<|Din|Cf\.|Et\.|Lat\.|Fr\.|Germ\.|Sl\.|Tc\.|Magh\.|Gr\.).*$/i, '')
    .replace(/\s*\(<[^)]+\)\s*$/g, '')
    .replace(/\s+/g, ' ')
    .replace(/[–—\-;,:\s◊♦]+$/, '')
    .trim();

  if (!text) return '';
  return truncateOnWord(text, maxLength);
}

function htmlRepToRawPlainText(html) {
  if (!html) return '';
  const stripped = String(html)
    .replace(/<sup\b[^>]*>[\s\S]*?<\/sup>/gi, '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '');
  return normalizeRomanian(decodeHtmlEntities(stripped)).replace(/\s+/g, ' ').trim();
}

/**
 * Converts a dexonline `htmlRep` snippet into clean, compact plain text.
 */
export function htmlRepToPlainText(html, maxLength = 220) {
  return cleanDefinitionText(htmlRepToRawPlainText(html), maxLength);
}

function stripStressAccents(text) {
  // Remove dictionary stress/tonic marks (acute/grave, including precomposed forms like `ắ`/`ấ`)
  // while keeping canonical Romanian letters (ă, â, î, ș, ț).
  return text.normalize('NFD').replace(/[\u0300\u0301]/g, '').normalize('NFC');
}

function extractHeadwordInfo(htmlRep, plainText) {
  let rawHead = '';
  if (htmlRep) {
    const bMatch = String(htmlRep).match(/<b\b[^>]*>([\s\S]*?)<\/b>/i);
    if (bMatch) {
      rawHead = normalizeRomanian(
        decodeHtmlEntities(
          bMatch[1].replace(/<sup\b[^>]*>[\s\S]*?<\/sup>/gi, '').replace(/<[^>]+>/g, ''),
        ),
      )
        .replace(/\s+/g, ' ')
        .trim();
    }
  }

  const normalizedPlain = normalizeRomanian(String(plainText ?? '')).replace(/\s+/g, ' ').trim();
  if (!rawHead) {
    const beforeMarker = normalizedPlain.split(
      /\s+(?:s\.\s*[mfn]\.|s\.(?=\s|$)|subst\.|vb\.|adj\.|adv\.|interj\.|prep\.|conj\.|pron\.|elem\.|pref\.|suf\.|sfp?|smp?|sns|sni|sn|sm|sf|vtr|vi|vt|vr|av|pp|ppr|f\.|m\.|n\.)(?=\s|$|[;,.)])|\s*\[|[,;]/i,
    )[0];
    rawHead = (beforeMarker || normalizedPlain.split(/\s+/)[0] || '').trim();
  }

  let head = stripStressAccents(rawHead)
    .replace(/^[*❍\s]+/, '')
    .replace(/^\d+[.)]\s*/, '')
    .replace(/^a\s+(?:se\s+)?/i, '')
    .replace(/\s*\(a\s+~\)\s*/gi, ' ')
    .replace(/\s+(?:mă|te|se|ne|vă)\s+~.*$/i, '')
    .replace(/\s*~.*$/, '')
    .replace(/\s+\d+[.)]?$/, '')
    .split(/[,;]/)[0]
    .trim()
    .replace(/\s+/g, ' ');

  head = head.replace(/^[-–—]+|[-–—]+$/g, '').replace(/[.:!?()]+$/g, '').trim();
  const headLower = head.toLocaleLowerCase('ro-RO');
  const isMultiWord = /\s/.test(headLower);

  let headerSlice = stripStressAccents(normalizedPlain).toLocaleLowerCase('ro-RO');
  const cutMatch = headerSlice.match(/\s+(?:\d+[.)]\s|\[at:)/i);
  if (cutMatch && cutMatch.index !== undefined) {
    headerSlice = headerSlice.slice(0, cutMatch.index);
  }
  const posCut = headerSlice.match(
    /\s+(?:s\.\s*[mfn]\.|subst\.|vb\.|adj\.|adv\.|interj\.|prep\.|conj\.|pron\.|elem\.|pref\.|suf\.|sfp?|smp?|sns|sni|sn|sm|sf|vtr|vi|vt|vr)\b/i,
  );
  if (posCut && posCut.index !== undefined && posCut.index > 0) {
    headerSlice = headerSlice.slice(0, posCut.index);
  }
  headerSlice = headerSlice.slice(0, 70).trim();

  return {
    headword: headLower,
    isMultiWord,
    headerSlice,
  };
}

function extractPosGroup(plainText) {
  const snippet = normalizeRomanian(String(plainText ?? '')).replace(/\s+/g, ' ').trim();
  // Strip leading headword token(s) before scanning for POS marker
  const afterHead = snippet.slice(0, 70);
  if (/^a\s+(?:se\s+)?[A-ZĂÂÎȘȚ]/i.test(afterHead) && /\b(?:vb\.|vtr|vi|vt|vr|tranz\.|intranz\.|refl\.)\b/i.test(afterHead)) {
    return 'vb';
  }
  const tail = afterHead.replace(/^[*❍\s]*(?:\d+[.)]\s*)?[^\s,;]+/, '');

  if (/\b(?:vb\.|tranz\.|intranz\.|refl\.)/i.test(tail) || /\b(?:vtr|vi|vt|vr)\b/.test(tail)) {
    return 'vb';
  }
  if (/(?<![a-zăâîșț])v(?=\s+(?:v\.|vz\.?)\b)/i.test(tail)) return 'vb';
  if (/\bs\.\s*m\.|\bsmp?\b|\bm\.(?=\s|$|[;,)])/i.test(tail)) return 'sm';
  if (/\bs\.\s*f\.|\bsfp?\b|\bf\.(?=\s|$|[;,)])/i.test(tail)) return 'sf';
  if (/\bs\.\s*n\.|\bsns\b|\bsni\b|\bsn\b|\bn\.(?=\s|$|[;,)])/i.test(tail)) return 'sn';
  if (/\b(?:subst\.|s\.(?=\s|$|[;,)]))/i.test(tail)) return 's';
  if (/\badj\./i.test(tail)) return 'adj';
  if (/\badv\.|\bav\b/i.test(tail)) return 'adv';
  if (/\binterj\.|\bint\./i.test(tail) || /\s(?:i|sn,\s*i)(?=\s+(?:\[|\(|$))/.test(tail)) return 'interj';
  if (/\bprep\.|\bpp\b/i.test(tail)) return 'prep';
  if (/\bconj\./i.test(tail) || /,\s*c(?=\s+(?:v\.|vz\.?|\[|\())/.test(tail)) return 'conj';
  if (/\bpron\.|\bppr\b/i.test(tail)) return 'pron';
  if (/\b(?:pref\.|suf\.|elem\.)/i.test(tail)) return 'pref';
  return 'other';
}

const PROSE_STOP_WORDS = new Set([
  'care',
  'pentru',
  'sau',
  'în',
  'de',
  'la',
  'cu',
  'din',
  'pe',
  'o',
  'un',
  'al',
  'faptul',
  'acțiunea',
  'actiunea',
  'starea',
  'persoană',
  'persoana',
  'obiect',
  'plantă',
  'planta',
  'animal',
  'unitate',
  'loc',
  'parte',
]);

function parseBareCrossRef(plainText) {
  const text = normalizeRomanian(String(plainText ?? '')).replace(/\s+/g, ' ').trim();
  if (!text || text.length > 90) return null;
  if (/[–—]\s*v\./i.test(text) || /\s+-\s+v\./i.test(text)) return null;

  const cadeMatch = text.match(
    /^[*❍\s]*[A-ZĂÂÎȘȚa-zăâîșț-]+\s*=\s*([A-ZĂÂÎȘȚa-zăâîșț-]+)\d*\.?\s*$/,
  );
  if (cadeMatch) {
    return stripStressAccents(cadeMatch[1]).toLocaleLowerCase('ro-RO').replace(/\d+$/, '');
  }

  const refMatch = text.match(/^(.+?)\b(?:v\.|vz\.?)\s+([a-zăâîșțA-ZĂÂÎȘȚ-]+)\d*\.?\s*$/i);
  if (!refMatch) return null;

  const prefix = refMatch[1].trim();
  if (/\.\s+[A-ZĂÂÎȘȚ]/.test(prefix.replace(/\b(?:s|vb|adj|adv|f|m|n|pl|sg|prep|conj|interj|pron|elem|i|ii|iii|iv)\./gi, ''))) {
    return null;
  }

  const tokens = stripStressAccents(prefix)
    .toLocaleLowerCase('ro-RO')
    .split(/[^a-zăâîșț0-9-]+/)
    .filter(Boolean);
  if (tokens.length === 0 || tokens.length > 10) return null;
  for (const tok of tokens) {
    if (PROSE_STOP_WORDS.has(tok)) return null;
  }

  return stripStressAccents(refMatch[2]).toLocaleLowerCase('ro-RO').replace(/\d+$/, '');
}

function computeRelevance(headInfo, queryExact, queryFolded, crossRefTargets) {
  if (!queryExact) return 0;
  if (!headInfo.isMultiWord && headInfo.headword === queryExact) return 0;
  if (!headInfo.isMultiWord && crossRefTargets.has(headInfo.headword)) return 0.5;

  const headerTokens = headInfo.headerSlice.split(/[^a-zăâîșț-]+/).filter(Boolean);
  if (headerTokens.includes(queryExact)) return 1;

  for (const tok of headerTokens) {
    if (tok.startsWith('-') && tok.length >= 2) {
      const suffix = tok.slice(1);
      if (queryExact.endsWith(suffix) && headInfo.headword.length >= 2) {
        const minPrefix = Math.max(2, headInfo.headword.length - 2);
        if (queryExact.slice(0, minPrefix) === headInfo.headword.slice(0, minPrefix)) {
          return 1;
        }
      }
    }
  }

  if (
    !headInfo.isMultiWord &&
    headInfo.headword.length >= 4 &&
    queryExact.startsWith(headInfo.headword) &&
    queryExact.length - headInfo.headword.length <= 3
  ) {
    return 1;
  }

  if (!headInfo.isMultiWord && foldRomanianLower(headInfo.headword) === queryFolded) return 2;
  return 99;
}

function obscurityPenalty(plainText, posGroup) {
  let penalty = posGroup === 'interj' || posGroup === 'prep' || posGroup === 'conj' ? 3 : 0;
  if (/\((?:Rar|Înv\.|Îvr|Îvp|Arg\.|La pl\.)/i.test(plainText.slice(0, 90))) {
    penalty += 1;
  }
  return penalty;
}

function definitionBodyText(plainText) {
  const cleaned = cleanDefinitionText(plainText, 400);
  const stripped = cleaned.replace(
    /^(?:[*❍\s]*(?:\d+[.)]\s*)?)?(?:a\s+(?:se\s+)?)?[A-ZĂÂÎȘȚa-zăâîșț'-]+(?:\s*,\s*[-A-ZĂÂÎȘȚa-zăâîșț()'~.\d]+)*\s+(?:s\.\s*[mfn]\.(?:\s*și\s*[mfn]\.)?(?:\s*pl\.)?|subst\.|vb\.\s*(?:IV|I{1,3})?\.?|adj\.,?|adv\.,?|interj\.|prep\.|conj\.|pron\.|elem\.|pref\.|suf\.|sfp?|smp?|sns|sni|sn|sm|sf|vtr|vi|vt|vr|av|pp|ppr|f\.|m\.|n\.)\s*(?:(?:tranz\.|intranz\.|refl\.|și\s+tranz\.|și\s+intranz\.|și\s+refl\.|IV\.?|I{1,3}\.?|\d+[.)])\s*)*/i,
    '',
  );
  return stripped || cleaned;
}

function bodyFingerprint(plainText) {
  return stripStressAccents(definitionBodyText(plainText))
    .toLocaleLowerCase('ro-RO')
    .replace(/[^a-zăâîșț]/g, '')
    .slice(0, 45);
}

function contentWordSet(plainText) {
  const words = stripStressAccents(definitionBodyText(plainText))
    .toLocaleLowerCase('ro-RO')
    .split(/[^a-zăâîșț]+/)
    .filter((w) => w.length >= 4);
  return new Set(words);
}

function jaccardSimilarity(setA, setB) {
  if (setA.size === 0 && setB.size === 0) return 1;
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const w of setA) {
    if (setB.has(w)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function isCircularDefinition(item) {
  const body = definitionBodyText(item.text);
  return /(?:Acțiunea|Faptul|Starea)\s+de\s+a\b/i.test(body) || body.length < 65;
}

function selectBestDefinitionsWithMeta(rawDefinitions, maxDefs = 2, maxLength = 220, queryWord = '') {
  if (!Array.isArray(rawDefinitions) || rawDefinitions.length === 0) {
    return { definitions: [], crossRefTarget: null };
  }

  const queryExact = stripStressAccents(normalizeRomanian(String(queryWord ?? '').trim()))
    .toLocaleLowerCase('ro-RO');
  const queryFolded = foldRomanianLower(queryExact);

  const parsedAll = rawDefinitions
    .map((def, idx) => {
      const source = String(def.sourceName || def.source || 'DEX');
      const meta = getSourceMeta(source);
      const htmlRep = def.htmlRep || '';
      const rawPlain = htmlRep
        ? htmlRepToRawPlainText(htmlRep)
        : normalizeRomanian(String(def.internalRep || def.text || '')).replace(/\s+/g, ' ').trim();
      const text = cleanDefinitionText(rawPlain, maxLength);
      const headInfo = extractHeadwordInfo(htmlRep, rawPlain);
      const posGroup = extractPosGroup(rawPlain);
      const crossRefTarget = parseBareCrossRef(rawPlain);
      return {
        source,
        sourceKey: normalizeSourceKey(source),
        tier: meta.tier,
        rank: meta.rank,
        idx,
        rawPlain,
        text,
        headword: headInfo.headword,
        headInfo,
        posGroup,
        crossRefTarget,
        obscurity: obscurityPenalty(rawPlain, posGroup),
        relevance: 0,
      };
    })
    .filter((item) => item.text.length >= 8);

  if (parsedAll.length === 0) {
    return { definitions: [], crossRefTarget: null };
  }

  const realDictItems = parsedAll.filter((item) => !isNonDefinitionSource(item.source));
  const parsed = realDictItems.length > 0 ? realDictItems : parsedAll;

  // Pass 1: collect cross-ref targets from bare stubs matching the query word
  const crossRefTargets = new Set();
  let primaryCrossRefTarget = null;
  let primaryCrossRefTier = Infinity;
  let primaryCrossRefRank = -1;

  if (queryExact) {
    for (const item of parsed) {
      if (!item.crossRefTarget) continue;
      const matchesQuery =
        !item.headInfo.isMultiWord &&
        (item.headword === queryExact || foldRomanianLower(item.headword) === queryFolded);
      if (!matchesQuery) continue;
      crossRefTargets.add(item.crossRefTarget);
      if (
        item.tier < primaryCrossRefTier ||
        (item.tier === primaryCrossRefTier && item.rank > primaryCrossRefRank)
      ) {
        primaryCrossRefTarget = item.crossRefTarget;
        primaryCrossRefTier = item.tier;
        primaryCrossRefRank = item.rank;
      }
    }
  }

  // Pass 2: compute relevance scores
  for (const item of parsed) {
    item.relevance = computeRelevance(item.headInfo, queryExact, queryFolded, crossRefTargets);
  }

  const nonStub = parsed.filter((item) => !item.crossRefTarget);
  const exactNonStub = nonStub.filter((item) => item.relevance === 0);
  const crossRefNonStub = nonStub.filter((item) => item.relevance === 0.5);
  const minExactTier =
    exactNonStub.length > 0 ? Math.min(...exactNonStub.map((x) => x.tier)) : Infinity;
  const minCrossRefTier =
    crossRefNonStub.length > 0 ? Math.min(...crossRefNonStub.map((x) => x.tier)) : Infinity;
  const ignoreCrossRef = exactNonStub.length > 0 && minExactTier <= minCrossRefTier;

  const groupA = nonStub.filter((item) =>
    ignoreCrossRef ? item.relevance === 0 || item.relevance === 1 : item.relevance <= 1,
  );
  const groupB = nonStub.filter((item) => item.relevance === 2);

  let pool;
  if (groupA.length > 0) {
    pool = groupA;
  } else if (groupB.length > 0) {
    pool = groupB;
  } else if (primaryCrossRefTarget) {
    return { definitions: [], crossRefTarget: primaryCrossRefTarget };
  } else {
    pool = nonStub;
  }

  if (pool.length === 0) {
    return { definitions: [], crossRefTarget: primaryCrossRefTarget };
  }

  // Single-tier locking
  const minTier = Math.min(...pool.map((x) => x.tier));
  let tierPool = pool.filter((x) => x.tier === minTier);
  if (minTier > 1) {
    const maxRank = Math.max(...tierPool.map((x) => x.rank));
    tierPool = tierPool.filter((x) => x.rank === maxRank);
  }

  const sortScore = (item) => item.obscurity + (item.relevance >= 1 ? 0.5 : 0);
  tierPool.sort((a, b) => {
    const diffScore = sortScore(a) - sortScore(b);
    if (diffScore !== 0) return diffScore;
    if (b.rank !== a.rank) return b.rank - a.rank;
    return a.idx - b.idx;
  });

  const picked = [];
  const seenBodies = new Set();
  const seenHeadPos = new Map();

  for (const item of tierPool) {
    const bodySig = bodyFingerprint(item.rawPlain);
    if (bodySig && seenBodies.has(bodySig)) continue;

    const headPosKey = `${item.headword}|${item.posGroup}`;
    const existingForKey = seenHeadPos.get(headPosKey);
    const words = contentWordSet(item.rawPlain);

    if (existingForKey) {
      const fromDifferentSource = existingForKey.some((e) => e.sourceKey !== item.sourceKey);
      if (fromDifferentSource) continue;
      const tooSimilar = existingForKey.some((e) => jaccardSimilarity(e.words, words) >= 0.45);
      if (tooSimilar) continue;
    }

    if (bodySig) seenBodies.add(bodySig);
    if (!existingForKey) {
      seenHeadPos.set(headPosKey, [{ sourceKey: item.sourceKey, words }]);
    } else {
      existingForKey.push({ sourceKey: item.sourceKey, words });
    }

    picked.push(item);
    if (picked.length >= maxDefs) break;
  }

  // Circular-definition helper (e.g., PIUA -> include PIUĂ, CERCUIT -> include CERCUI)
  if (picked.length === 1 && maxDefs >= 2 && isCircularDefinition(picked[0])) {
    const baseText = stripStressAccents(picked[0].text).toLocaleLowerCase('ro-RO');
    const baseTokens = new Set(baseText.split(/[^a-zăâîșț-]+/).filter(Boolean));
    const candidates = nonStub
      .filter((item) => {
        if (item.tier !== minTier) return false;
        if (!item.headword || item.headword === picked[0].headword) return false;
        if (item.relevance > 2) return false;
        return baseTokens.has(item.headword);
      })
      .sort((a, b) => {
        if (a.obscurity !== b.obscurity) return a.obscurity - b.obscurity;
        if (b.rank !== a.rank) return b.rank - a.rank;
        return a.idx - b.idx;
      });

    if (candidates.length > 0) {
      picked.push(candidates[0]);
    }
  }

  return {
    definitions: picked.map((item) => ({ source: item.source, text: item.text })),
    crossRefTarget: primaryCrossRefTarget,
  };
}

/**
 * Selects up to `maxDefs` high-quality, non-redundant definitions from a dexonline payload.
 */
export function selectBestDefinitions(rawDefinitions, maxDefs = 2, maxLength = 220, queryWord = '') {
  return selectBestDefinitionsWithMeta(rawDefinitions, maxDefs, maxLength, queryWord).definitions;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function stripRedundantLeadingHeadword(text, queryWord) {
  if (!queryWord) return text;
  const queryExact = stripStressAccents(normalizeRomanian(queryWord)).toLocaleLowerCase('ro-RO');
  if (!queryExact) return text;

  const headInfo = extractHeadwordInfo('', text);
  if (headInfo.isMultiWord || headInfo.headword !== queryExact) {
    return text;
  }

  const headerWindow = text.slice(0, 65);
  const posUnit =
    '(?:s\\.\\s*[mfn]\\.(?:\\s*și\\s*[mfn]\\.)?(?:\\s*pl\\.)?|subst\\.|vb\\.(?:\\s*(?:IV|I{1,3})\\.?)?|adj\\.|adv\\.|interj\\.|prep\\.|conj\\.|pron\\.|elem\\.|pref\\.|suf\\.)';
  const posRe = new RegExp(`\\s+(${posUnit}(?:\\s*,\\s*${posUnit})*)\\s*[:.,]?\\s*`, 'i');
  const posMatch = headerWindow.match(posRe);

  if (posMatch && posMatch.index !== undefined && posMatch.index > 0) {
    const beforePos = text.slice(0, posMatch.index);
    // Guard against matching a marker inside a definition sentence
    if (!/\.\s+[A-ZĂÂÎȘȚ]/.test(beforePos) && beforePos.split(/\s+/).length <= 8) {
      const pos = posMatch[1].replace(/[,:;]+$/, '').trim();
      let rest = text.slice(posMatch.index + posMatch[0].length).trim();
      if (/^vb\./i.test(pos)) {
        rest = rest.replace(
          /^(?:(?:Tranz\.|Intranz\.|Refl\.)(?:\s+și\s+(?:tranz|intranz|refl)\.)?\s*)/i,
          '',
        );
      }
      if (rest && rest.length >= 4) {
        return `(${pos}) ${rest}`;
      }
    }
  }

  // Fallback for NODEX single-letter gender tags like `OVĂ ove f. ...` or `ION ~i m. ...`
  const nodexMatch = text.match(
    /^(?:a\s+(?:se\s+)?)?[A-ZĂÂÎȘȚa-zăâîșț'-]+(?:\s+~[^\s]+|\s+[a-zăâîșț-]+)?(?:\s+\([^)]*\))?\s+([mfn]\.(?:\s*și\s*[mfn]\.)?)\s+([A-ZĂÂÎȘȚ(1].+)$/,
  );
  if (nodexMatch) {
    const pos = nodexMatch[1].trim();
    const rest = nodexMatch[2].trim();
    if (rest && rest.length >= 4) {
      return `(${pos}) ${rest}`;
    }
  }

  return text;
}

/**
 * Formats a cached/fetched DEX entry into a compact single-line summary for LLM prompts.
 */
export function formatDexEntryForPrompt(entry, maxCharsOrOpts = 220) {
  if (!entry || !Array.isArray(entry.definitions) || entry.definitions.length === 0) {
    return null;
  }

  const opts =
    typeof maxCharsOrOpts === 'number' ? { maxChars: maxCharsOrOpts } : maxCharsOrOpts || {};
  const maxChars = Number.isFinite(opts.maxChars) ? Math.max(40, opts.maxChars) : 220;
  const queryWord = String(opts.answer || entry.word || '').trim();

  // Re-run tiering, relevance filtering, and deduplication on the fly for legacy v1 cache entries
  const selected = selectBestDefinitionsWithMeta(entry.definitions, 2, maxChars, queryWord).definitions;
  if (selected.length === 0) {
    return null;
  }

  const parts = selected
    .map((d) => stripRedundantLeadingHeadword(cleanDefinitionText(d.text, maxChars), queryWord))
    .filter(Boolean);

  if (parts.length === 0) return null;
  if (parts.length === 1) {
    return truncateOnWord(parts[0], maxChars);
  }

  const sep = ' / ';
  const available = maxChars - sep.length;
  let [first, second] = parts;
  if (first.length + second.length > available) {
    const half = Math.floor(available / 2);
    if (first.length <= half) {
      second = truncateOnWord(second, available - first.length);
    } else if (second.length <= half) {
      first = truncateOnWord(first, available - second.length);
    } else {
      first = truncateOnWord(first, half);
      second = truncateOnWord(second, available - first.length);
    }
  }
  return `${first}${sep}${second}`;
}

function isSuspectLegacyEntry(key, entry) {
  if (!entry || typeof entry !== 'object') return true;
  if (entry.v === CACHE_SCHEMA_VERSION) return false;

  const defs = entry.definitions;
  if (!Array.isArray(defs) || defs.length === 0) return true;

  const firstRaw = normalizeRomanian(String(defs[0]?.text || '')).replace(/\s+/g, ' ').trim();
  if (parseBareCrossRef(firstRaw)) return true;

  const queryExact = stripStressAccents(normalizeRomanian(key)).toLocaleLowerCase('ro-RO');
  const queryFolded = foldRomanianLower(queryExact);
  const crossRefTargets = new Set();
  for (const d of defs) {
    const raw = normalizeRomanian(String(d?.text || '')).replace(/\s+/g, ' ').trim();
    const target = parseBareCrossRef(raw);
    if (target) {
      const h = extractHeadwordInfo('', raw);
      if (!h.isMultiWord && (h.headword === queryExact || foldRomanianLower(h.headword) === queryFolded)) {
        crossRefTargets.add(target);
      }
    }
  }

  const hasRelevant = defs.some((d) => {
    const raw = normalizeRomanian(String(d?.text || '')).replace(/\s+/g, ' ').trim();
    if (parseBareCrossRef(raw)) return false;
    const h = extractHeadwordInfo('', raw);
    return computeRelevance(h, queryExact, queryFolded, crossRefTargets) <= 2;
  });
  return !hasRelevant;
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
        const { definitions, crossRefTarget } = selectBestDefinitionsWithMeta(
          payload?.definitions,
          maxDefs,
          220,
          normalizedKey,
        );
        const entry = {
          v: CACHE_SCHEMA_VERSION,
          word: normalizedKey,
          definitions,
          fetchedAt: new Date().toISOString(),
        };
        if (definitions.length === 0 && crossRefTarget && crossRefTarget !== normalizedKey) {
          entry.crossRef = crossRefTarget;
        }
        return entry;
      } catch (err) {
        clearTimeout(timer);
        lastErr = err;
        if (attempt >= maxRetries) break;
        await sleep(800 * attempt);
      }
    }

    throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
  }

  async function lookup(rawWord, { refresh = false, followCrossRef = true } = {}) {
    const key = normalizeRomanian(String(rawWord ?? '').trim()).toLocaleLowerCase('ro-RO');
    if (!key) {
      return { word: '', definitions: [] };
    }

    if (!refresh && Object.prototype.hasOwnProperty.call(cache, key) && !isSuspectLegacyEntry(key, cache[key])) {
      stats.cacheHits++;
      return cache[key];
    }

    if (inflight.has(key)) {
      return inflight.get(key);
    }

    const promise = (async () => {
      let result;
      try {
        result = await scheduleThrottled(async () => {
          stats.networkFetches++;
          return fetchWordFromNetwork(key);
        });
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

      // Follow 1-hop bare cross-reference OUTSIDE `scheduleThrottled` to avoid queue deadlock
      if (result.definitions.length === 0 && result.crossRef && followCrossRef && result.crossRef !== key) {
        const target = await lookup(result.crossRef, { refresh, followCrossRef: false });
        if (target?.definitions?.length > 0) {
          result.definitions = target.definitions;
        }
      }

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
    })();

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
