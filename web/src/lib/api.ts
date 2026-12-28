import type { Difficulty, PuzzleData, PuzzleManifest } from '../types/puzzle';
import { getEffectiveNow, isDevPreviewEnabled } from './devParams';
import { decodeManifest, decodePuzzle, puzzleFilePath } from './puzzleCodec';
import { formatRoDateLong } from './romanian';
import {
  getReleaseCutoffDate,
  getRoWeekdayName,
  isPuzzleReleased,
  RELEASE_TIME_LABEL,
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

async function fetchRawManifest(): Promise<PuzzleManifest> {
  if (rawManifestCache) return rawManifestCache;
  const res = await fetch(assetUrl('puzzles/index.json'));
  if (!res.ok) {
    throw new Error(`Nu s-a putut încărca indexul rebusurilor (${res.status}).`);
  }
  const raw = (await res.json()) as unknown;
  const decoded = decodeManifest(raw, getCodecKey());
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

export async function fetchManifest(now: Date = getEffectiveNow()): Promise<PuzzleManifest> {
  const cutoffDate = getReleaseCutoffDate(now);
  const includeFuture = isDevPreviewEnabled();

  if (
    filteredManifestCache &&
    filteredManifestCache.cutoffDate === cutoffDate &&
    filteredManifestCache.includeFuture === includeFuture
  ) {
    return filteredManifestCache.manifest;
  }

  const fullManifest = await fetchRawManifest();
  const visibleManifest = filterManifestForRelease(
    fullManifest,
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
      )}, la ora ${RELEASE_TIME_LABEL}.`,
    );
  }

  const cacheKey = `${date}:${difficulty}`;
  const cached = puzzleCache.get(cacheKey);
  if (cached) return cached;

  const manifest = await fetchManifest(now);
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
