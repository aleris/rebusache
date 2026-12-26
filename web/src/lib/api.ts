import type { Difficulty, PuzzleData, PuzzleManifest } from '../types/puzzle';
import { decodeManifest, decodePuzzle, puzzleFilePath } from './puzzleCodec';
import { formatRoDateLong, getLocalIsoDate } from './romanian';

let rawManifestCache: PuzzleManifest | null = null;
let filteredManifestCache: { forDate: string; includeFuture: boolean; manifest: PuzzleManifest } | null = null;
const puzzleCache = new Map<string, PuzzleData>();

function getCodecKey(): string | undefined {
  const envKey = import.meta.env.VITE_PUZZLE_KEY as string | undefined;
  return envKey && envKey.trim().length > 0 ? envKey.trim() : undefined;
}

/**
 * In local dev mode (`pnpm dev`), passing `?preview=1` allows inspecting future puzzles.
 * Always disabled in production builds.
 */
function allowFuturePreview(): boolean {
  if (!import.meta.env.DEV || typeof window === 'undefined') return false;
  try {
    const search = new URLSearchParams(window.location.search);
    if (search.get('preview') === '1') return true;
    const hashQueryIndex = window.location.hash.indexOf('?');
    if (hashQueryIndex >= 0) {
      const hashSearch = new URLSearchParams(window.location.hash.slice(hashQueryIndex + 1));
      if (hashSearch.get('preview') === '1') return true;
    }
  } catch {
    // Ignore URL parsing errors
  }
  return false;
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

function filterManifestForDate(
  fullManifest: PuzzleManifest,
  localToday: string,
  includeFuture: boolean,
): PuzzleManifest {
  if (includeFuture) {
    return fullManifest;
  }

  const visibleDays: PuzzleManifest['days'] = {};
  const visibleDates: string[] = [];

  for (const [date, entry] of Object.entries(fullManifest.days)) {
    if (date <= localToday) {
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

export async function fetchManifest(): Promise<PuzzleManifest> {
  const localToday = getLocalIsoDate();
  const includeFuture = allowFuturePreview();

  if (
    filteredManifestCache &&
    filteredManifestCache.forDate === localToday &&
    filteredManifestCache.includeFuture === includeFuture
  ) {
    return filteredManifestCache.manifest;
  }

  const fullManifest = await fetchRawManifest();
  const visibleManifest = filterManifestForDate(fullManifest, localToday, includeFuture);
  filteredManifestCache = {
    forDate: localToday,
    includeFuture,
    manifest: visibleManifest,
  };
  return visibleManifest;
}

export async function fetchPuzzle(
  date: string,
  difficulty: Difficulty,
): Promise<PuzzleData> {
  const localToday = getLocalIsoDate();
  const includeFuture = allowFuturePreview();

  if (!includeFuture && date > localToday) {
    throw new Error(
      `Rebusul din ${formatRoDateLong(date)} nu a fost publicat încă. Revino în ziua respectivă!`,
    );
  }

  const cacheKey = `${date}:${difficulty}`;
  const cached = puzzleCache.get(cacheKey);
  if (cached) return cached;

  const manifest = await fetchManifest();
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

export function resolveTodayDate(manifest: PuzzleManifest): string {
  const localToday = getLocalIsoDate();
  if (manifest.days[localToday]) {
    return localToday;
  }
  return manifest.latestDate;
}
