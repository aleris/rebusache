import type { Difficulty, PuzzleData, PuzzleManifest } from '../types/puzzle';
import { getLocalIsoDate } from './romanian';

let manifestCache: PuzzleManifest | null = null;
const puzzleCache = new Map<string, PuzzleData>();

function assetUrl(relativePath: string): string {
  const base = import.meta.env.BASE_URL || './';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}${relativePath.replace(/^\/+/, '')}`;
}

export async function fetchManifest(): Promise<PuzzleManifest> {
  if (manifestCache) return manifestCache;
  const res = await fetch(assetUrl('puzzles/index.json'));
  if (!res.ok) {
    throw new Error(`Nu s-a putut încărca indexul rebusurilor (${res.status}).`);
  }
  const data = (await res.json()) as PuzzleManifest;
  manifestCache = data;
  return data;
}

export async function fetchPuzzle(
  date: string,
  difficulty: Difficulty,
): Promise<PuzzleData> {
  const cacheKey = `${date}:${difficulty}`;
  const cached = puzzleCache.get(cacheKey);
  if (cached) return cached;

  const manifest = await fetchManifest();
  const entry = manifest.days[date]?.[difficulty];
  const filePath = entry?.file ?? `puzzles/${date}/${difficulty}.json`;

  const res = await fetch(assetUrl(filePath));
  if (!res.ok) {
    throw new Error(`Rebusul pentru ${date} (${difficulty}) nu a fost găsit.`);
  }
  const data = (await res.json()) as PuzzleData;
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
