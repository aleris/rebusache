import rawPuzzleIndex from 'virtual:puzzle-index';
import type { Difficulty, PuzzleData, PuzzleManifest } from '../types/puzzle';
import { getEffectiveNow, isDevPreviewEnabled } from './devParams';
import { decodeManifest, decodePuzzle, puzzleFilePath } from './puzzleCodec';
import { formatRoDateLong } from './romanian';
import {
  getReleaseCutoffDate,
  getRoWeekdayName,
  isPuzzleReleased,
} from './schedule';

let rawManifestCache: PuzzleManifest | null = null;
let filteredManifestCache: {
  cutoffDate: string;
  includeFuture: boolean;
  manifest: PuzzleManifest;
} | null = null;
const puzzleCache = new Map<string, PuzzleData>();

function getCodecKey(): string | undefined {
  const envKey = import.meta.env.VITE_PUZZLE_KEY as string | undefined;
  return envKey && envKey.trim().length > 0 ? envKey.trim() : undefined;
}

function assetUrl(relativePath: string): string {
  const base = import.meta.env.BASE_URL || './';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}${relativePath.replace(/^\/+/, '')}`;
}

function getRawManifest(): PuzzleManifest {
  if (rawManifestCache) return rawManifestCache;
  const decoded = decodeManifest(rawPuzzleIndex, getCodecKey());
  rawManifestCache = decoded;
  return decoded;
}

function filterManifestForRelease(
  fullManifest: PuzzleManifest,
  cutoffDate: string,
  includeFuture: boolean,
): PuzzleManifest {
  if (includeFuture) {
    return fullManifest;
  }

  const visibleDays: PuzzleManifest['days'] = {};
  const visibleDates: string[] = [];

  for (const [date, entry] of Object.entries(fullManifest.days)) {
    if (date <= cutoffDate) {
      visibleDays[date] = entry;
      visibleDates.push(date);
    }
  }

  visibleDates.sort();
  const latestVisible = visibleDates[visibleDates.length - 1] ?? '';

  return {
    latestDate: latestVisible,
    days: visibleDays,
  };
}

export function getManifestSync(now: Date = getEffectiveNow()): PuzzleManifest {
  const cutoffDate = getReleaseCutoffDate(now);
  const includeFuture = isDevPreviewEnabled();

  if (
    filteredManifestCache &&
    filteredManifestCache.cutoffDate === cutoffDate &&
    filteredManifestCache.includeFuture === includeFuture
  ) {
    return filteredManifestCache.manifest;
  }

  const visibleManifest = filterManifestForRelease(
    getRawManifest(),
    cutoffDate,
    includeFuture,
  );
  filteredManifestCache = {
    cutoffDate,
    includeFuture,
    manifest: visibleManifest,
  };
  return visibleManifest;
}

export interface ManifestLoadResult {
  manifest: PuzzleManifest | null;
  error: string | null;
}

export function loadManifest(
  now: Date = getEffectiveNow(),
  fallbackError = 'Eroare la încărcare.',
): ManifestLoadResult {
  try {
    return { manifest: getManifestSync(now), error: null };
  } catch (err: unknown) {
    return {
      manifest: null,
      error: err instanceof Error ? err.message : fallbackError,
    };
  }
}

export async function fetchPuzzle(
  date: string,
  difficulty: Difficulty,
  now: Date = getEffectiveNow(),
): Promise<PuzzleData> {
  const includeFuture = isDevPreviewEnabled();

  if (!includeFuture && !isPuzzleReleased(date, now)) {
    throw new Error(
      `Rebusul din ${formatRoDateLong(date)} nu a fost publicat încă. Se deschide ${getRoWeekdayName(
        date,
      )}.`,
    );
  }

  const cacheKey = `${date}:${difficulty}`;
  const cached = puzzleCache.get(cacheKey);
  if (cached) return cached;

  const manifest = getManifestSync(now);
  const entry = manifest.days[date]?.[difficulty];
  if (!entry) {
    throw new Error(`Rebusul pentru ${date} (${difficulty}) nu a fost găsit.`);
  }

  const codecKey = getCodecKey();
  const filePath = entry.file || puzzleFilePath(date, difficulty, codecKey);

  const res = await fetch(assetUrl(filePath));
  if (!res.ok) {
    throw new Error(`Rebusul pentru ${date} (${difficulty}) nu a fost găsit.`);
  }
  const raw = (await res.json()) as unknown;
  const data = decodePuzzle(raw, date, difficulty, codecKey);
  puzzleCache.set(cacheKey, data);
  return data;
}
