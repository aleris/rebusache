import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PuzzleData, PuzzleManifest } from '../types/puzzle';
import { encodePuzzle, puzzleFilePath } from './puzzleCodec';

const fullManifest: PuzzleManifest = {
  latestDate: '2027-01-01',
  days: {
    '2026-12-25': {
      easy: {
        file: 'puzzles/data/easy-25.json',
        width: 2,
        height: 1,
        wordCount: 1,
        letterCount: 2,
      },
    },
    '2026-12-26': {
      medium: {
        file: 'puzzles/data/medium-26.json',
        width: 2,
        height: 1,
        wordCount: 1,
        letterCount: 2,
      },
    },
    '2026-12-27': {
      hard: {
        file: '',
        width: 2,
        height: 1,
        wordCount: 1,
        letterCount: 2,
      },
    },
    '2027-01-01': {
      easy: {
        file: 'puzzles/data/future.json',
        width: 2,
        height: 1,
        wordCount: 1,
        letterCount: 2,
      },
    },
  },
};

const samplePuzzle: PuzzleData = {
  date: '2026-12-25',
  difficulty: 'easy',
  title: 'Test',
  author: 'Test',
  copyright: '',
  width: 2,
  height: 1,
  words_source: 'test',
  fold_diacritics: true,
  grid: ['ȘA'],
  across: [{ number: 1, row: 0, col: 0, length: 2, answer: 'ȘA', clue: 'Salut' }],
  down: [],
};

const localDate = (
  year: number,
  month: number,
  day: number,
  hour = 12,
  minute = 0,
) => new Date(year, month - 1, day, hour, minute, 0, 0);

const loadApi = async (raw: unknown = fullManifest) => {
  vi.resetModules();
  vi.doMock('virtual:puzzle-index', () => ({ default: raw }));
  return import('./api');
};

const setWindowLocation = (search = '', hash = '') => {
  vi.stubGlobal('window', { location: { search, hash } });
};

const fetchResponse = (body: unknown, ok = true) =>
  ({ ok, json: async () => body }) as unknown as Response;

describe('manifest loading and release gating', () => {
  beforeEach(() => {
    vi.stubEnv('DEV', true);
    vi.stubEnv('VITE_PUZZLE_KEY', 'test-key');
    setWindowLocation();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.doUnmock('virtual:puzzle-index');
    vi.resetModules();
  });

  it('filters future days using the 02:00 release cutoff and recomputes latestDate', async () => {
    const api = await loadApi();

    const atFakeRelease = api.getManifestSync(localDate(2026, 12, 25, 12));
    expect(Object.keys(atFakeRelease.days)).toEqual(['2026-12-25']);
    expect(atFakeRelease.latestDate).toBe('2026-12-25');

    const beforeSaturdayRelease = api.getManifestSync(
      localDate(2026, 12, 26, 1, 59),
    );
    expect(Object.keys(beforeSaturdayRelease.days)).toEqual(['2026-12-25']);
    expect(beforeSaturdayRelease.latestDate).toBe('2026-12-25');

    const atSaturdayRelease = api.getManifestSync(localDate(2026, 12, 26, 2, 0));
    expect(Object.keys(atSaturdayRelease.days)).toEqual([
      '2026-12-25',
      '2026-12-26',
    ]);
    expect(atSaturdayRelease.latestDate).toBe('2026-12-26');
  });

  it('returns an empty manifest when no day has been released yet', async () => {
    const api = await loadApi();
    const manifest = api.getManifestSync(localDate(2026, 12, 24, 12));
    expect(manifest.days).toEqual({});
    expect(manifest.latestDate).toBe('');
  });

  it('returns the unfiltered manifest when dev preview is enabled', async () => {
    setWindowLocation('?preview=1');
    const api = await loadApi();
    const manifest = api.getManifestSync(localDate(2026, 12, 25, 12));
    expect(manifest).toBe(fullManifest);
    expect(Object.keys(manifest.days)).toContain('2027-01-01');
    expect(manifest.latestDate).toBe('2027-01-01');
  });

  it('caches filtered manifests per cutoff date and preview flag', async () => {
    const api = await loadApi();
    const first = api.getManifestSync(localDate(2026, 12, 25, 12));
    const sameCutoff = api.getManifestSync(localDate(2026, 12, 25, 23));
    expect(sameCutoff).toBe(first);

    const nextCutoff = api.getManifestSync(localDate(2026, 12, 26, 2));
    expect(nextCutoff).not.toBe(first);
    expect(nextCutoff.latestDate).toBe('2026-12-26');
  });

  it('loadManifest returns the manifest and null error on success', async () => {
    const api = await loadApi();
    const result = api.loadManifest(localDate(2026, 12, 25, 12));
    expect(result.error).toBeNull();
    expect(result.manifest?.latestDate).toBe('2026-12-25');
  });

  it('loadManifest reports Error messages and the fallback for non-Error throws', async () => {
    const invalidRaw = { v: 2, d: '' };
    const apiWithInvalid = await loadApi(invalidRaw);
    const invalidResult = apiWithInvalid.loadManifest(localDate(2026, 12, 25, 12));
    expect(invalidResult.manifest).toBeNull();
    expect(typeof invalidResult.error).toBe('string');
    expect(invalidResult.error!.length).toBeGreaterThan(0);

    const throwingRaw = Object.defineProperty({}, 'days', {
      get() {
        throw 'boom';
      },
    });
    const apiWithThrow = await loadApi(throwingRaw);
    const thrownResult = apiWithThrow.loadManifest(
      localDate(2026, 12, 25, 12),
      'Eroare personalizată.',
    );
    expect(thrownResult).toEqual({
      manifest: null,
      error: 'Eroare personalizată.',
    });
  });
});

describe('fetchPuzzle', () => {
  beforeEach(() => {
    vi.stubEnv('DEV', true);
    vi.stubEnv('VITE_PUZZLE_KEY', 'test-key');
    setWindowLocation();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.doUnmock('virtual:puzzle-index');
    vi.resetModules();
  });

  it('rejects unreleased puzzles before touching the network', async () => {
    const api = await loadApi();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      api.fetchPuzzle('2026-12-25', 'easy', localDate(2026, 12, 25, 1, 59)),
    ).rejects.toThrow(/nu a fost publicat încă/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects missing manifest entries after the release gate', async () => {
    const api = await loadApi();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      api.fetchPuzzle('2026-12-25', 'medium', localDate(2026, 12, 25, 12)),
    ).rejects.toThrow(/nu a fost găsit/);
    await expect(
      api.fetchPuzzle('2026-12-28', 'easy', localDate(2026, 12, 28, 12)),
    ).rejects.toThrow(/nu a fost găsit/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('fetches and decodes plain puzzle JSON using the manifest file path', async () => {
    const api = await loadApi();
    const fetchMock = vi.fn(async () => fetchResponse(samplePuzzle));
    vi.stubGlobal('fetch', fetchMock);

    const puzzle = await api.fetchPuzzle(
      '2026-12-25',
      'easy',
      localDate(2026, 12, 25, 12),
    );
    expect(puzzle).toEqual(samplePuzzle);
    const base = import.meta.env.BASE_URL || './';
    const normalizedBase = base.endsWith('/') ? base : `${base}/`;
    expect(fetchMock).toHaveBeenCalledWith(
      `${normalizedBase}puzzles/data/easy-25.json`,
    );
  });

  it('falls back to the codec-derived file path when entry.file is empty', async () => {
    const api = await loadApi();
    const fetchMock = vi.fn(async (_url: string) => fetchResponse(samplePuzzle));
    vi.stubGlobal('fetch', fetchMock);

    await api.fetchPuzzle('2026-12-27', 'hard', localDate(2026, 12, 27, 12));
    const calledUrl = fetchMock.mock.calls[0][0];
    expect(calledUrl.endsWith(puzzleFilePath('2026-12-27', 'hard', 'test-key'))).toBe(
      true,
    );
  });

  it('decodes obfuscated envelopes using the configured codec key', async () => {
    const api = await loadApi();
    const envelope = encodePuzzle(samplePuzzle, 'test-key');
    const fetchMock = vi.fn(async () => fetchResponse(envelope));
    vi.stubGlobal('fetch', fetchMock);

    const puzzle = await api.fetchPuzzle(
      '2026-12-25',
      'easy',
      localDate(2026, 12, 25, 12),
    );
    expect(puzzle).toEqual(samplePuzzle);
  });

  it('throws when the puzzle request is not ok', async () => {
    const api = await loadApi();
    const fetchMock = vi.fn(async () => fetchResponse({}, false));
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      api.fetchPuzzle('2026-12-25', 'easy', localDate(2026, 12, 25, 12)),
    ).rejects.toThrow(/nu a fost găsit/);
  });

  it('caches fetched puzzles by date and difficulty', async () => {
    const api = await loadApi();
    const fetchMock = vi.fn(async () => fetchResponse(samplePuzzle));
    vi.stubGlobal('fetch', fetchMock);

    const now = localDate(2026, 12, 25, 12);
    const first = await api.fetchPuzzle('2026-12-25', 'easy', now);
    const second = await api.fetchPuzzle('2026-12-25', 'easy', now);
    expect(second).toBe(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('bypasses release gates when dev preview is enabled', async () => {
    setWindowLocation('?preview=1');
    const api = await loadApi();
    const fetchMock = vi.fn(async (_url: string) => fetchResponse(samplePuzzle));
    vi.stubGlobal('fetch', fetchMock);

    await api.fetchPuzzle('2027-01-01', 'easy', localDate(2026, 12, 25, 12));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0].endsWith('puzzles/data/future.json')).toBe(
      true,
    );
  });
});
