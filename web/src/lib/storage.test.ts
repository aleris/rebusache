import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SavedPuzzleState } from '../types/puzzle';
import { SCORING_VERSION } from './scoring';
import {
  computeHistorySummary,
  createInitialPuzzleState,
  getAllSavedPuzzles,
  loadPuzzleState,
  savePuzzleState,
} from './storage';

class MemoryStorage implements Storage {
  private store = new Map<string, string>();
  get length() {
    return this.store.size;
  }
  clear() {
    this.store.clear();
  }
  getItem(key: string) {
    return this.store.has(key) ? this.store.get(key)! : null;
  }
  key(index: number) {
    return Array.from(this.store.keys())[index] ?? null;
  }
  removeItem(key: string) {
    this.store.delete(key);
  }
  setItem(key: string, value: string) {
    this.store.set(key, String(value));
  }
}

const originalWindow = globalThis.window;

describe('storage persistence & automatic v1 -> v2 migration', () => {
  let memoryStorage: MemoryStorage;

  beforeEach(() => {
    memoryStorage = new MemoryStorage();
    (globalThis as unknown as { window: { localStorage: Storage } }).window = {
      localStorage: memoryStorage,
    };
  });

  afterEach(() => {
    (globalThis as unknown as { window: typeof originalWindow }).window = originalWindow;
  });

  it('creates v2 initial puzzle states with fixed 25/50/100 max scores and letterCount', () => {
    const easy = createInitialPuzzleState('2026-12-25', 'easy', 21);
    expect(easy.maxScore).toBe(25);
    expect(easy.score).toBe(25);
    expect(easy.letterCount).toBe(21);
    expect(easy.scoringVersion).toBe(SCORING_VERSION);

    const med = createInitialPuzzleState('2026-12-26', 'medium', 52);
    expect(med.maxScore).toBe(50);
    expect(med.score).toBe(50);
    expect(med.letterCount).toBe(52);

    const hard = createInitialPuzzleState('2026-12-27', 'hard', 98);
    expect(hard.maxScore).toBe(100);
    expect(hard.score).toBe(100);
    expect(hard.letterCount).toBe(98);
  });

  it('auto-migrates legacy v1 saves on loadPuzzleState and persists v2 back to localStorage', () => {
    const legacy: SavedPuzzleState = {
      date: '2026-12-25',
      difficulty: 'easy',
      cells: { '0,0': { value: 'A', status: 'correct' } },
      score: 120, // 1 reveal (-6) out of 126
      maxScore: 126,
      checksUsed: 0,
      revealsUsed: 1,
      revealedWords: [],
      elapsedSeconds: 50,
      status: 'completed',
      updatedAt: '2026-12-25T10:00:00.000Z',
    };
    memoryStorage.setItem('rebusache:puzzle:2026-12-25:easy', JSON.stringify(legacy));

    const loaded = loadPuzzleState('2026-12-25', 'easy', 21);
    expect(loaded).not.toBeNull();
    expect(loaded!.scoringVersion).toBe(SCORING_VERSION);
    expect(loaded!.maxScore).toBe(25);
    expect(loaded!.score).toBe(24);
    expect(loaded!.letterCount).toBe(21);

    // Persisted in localStorage as v2 so subsequent reads don't re-migrate
    const rawAfter = JSON.parse(
      memoryStorage.getItem('rebusache:puzzle:2026-12-25:easy')!,
    ) as SavedPuzzleState;
    expect(rawAfter.scoringVersion).toBe(SCORING_VERSION);
    expect(rawAfter.maxScore).toBe(25);
    expect(rawAfter.score).toBe(24);
  });

  it('migrates all legacy puzzles in getAllSavedPuzzles while preserving existing v2 saves', () => {
    const legacyHard: SavedPuzzleState = {
      date: '2026-12-27',
      difficulty: 'hard',
      cells: { '0,0': { value: 'A', status: 'correct' } },
      score: 960,
      maxScore: 960,
      checksUsed: 0,
      revealsUsed: 0,
      revealedWords: [],
      elapsedSeconds: 600,
      status: 'completed',
      updatedAt: '2026-12-27T10:00:00.000Z',
    };
    memoryStorage.setItem('rebusache:puzzle:2026-12-27:hard', JSON.stringify(legacyHard));

    const v2Easy = createInitialPuzzleState('2026-12-25', 'easy', 21);
    v2Easy.status = 'completed';
    v2Easy.score = 24;
    v2Easy.revealsUsed = 1;
    savePuzzleState(v2Easy);

    const all = getAllSavedPuzzles();
    expect(all['2026-12-27:hard'].maxScore).toBe(100);
    expect(all['2026-12-27:hard'].score).toBe(100);
    expect(all['2026-12-27:hard'].scoringVersion).toBe(SCORING_VERSION);

    expect(all['2026-12-25:easy'].maxScore).toBe(25);
    expect(all['2026-12-25:easy'].score).toBe(24);
  });
});

describe('storage edge cases', () => {
  let memoryStorage: MemoryStorage;

  beforeEach(() => {
    memoryStorage = new MemoryStorage();
    (globalThis as unknown as { window: { localStorage: Storage } }).window = {
      localStorage: memoryStorage,
    };
  });

  afterEach(() => {
    (globalThis as unknown as { window: typeof originalWindow }).window = originalWindow;
  });

  it('returns null for missing, corrupt, or structurally invalid saves', () => {
    expect(loadPuzzleState('2026-12-25', 'easy')).toBeNull();

    memoryStorage.setItem('rebusache:puzzle:2026-12-25:easy', '{not-json');
    expect(loadPuzzleState('2026-12-25', 'easy')).toBeNull();

    memoryStorage.setItem('rebusache:puzzle:2026-12-25:easy', 'null');
    expect(loadPuzzleState('2026-12-25', 'easy')).toBeNull();

    memoryStorage.setItem(
      'rebusache:puzzle:2026-12-25:easy',
      JSON.stringify({ date: '2026-12-25', difficulty: 'easy' }),
    );
    expect(loadPuzzleState('2026-12-25', 'easy')).toBeNull();
  });

  it('refines a v2 save with a known letterCount and persists the update', () => {
    const initial = createInitialPuzzleState('2026-12-25', 'easy', 21);
    memoryStorage.setItem(
      'rebusache:puzzle:2026-12-25:easy',
      JSON.stringify(initial),
    );

    const loaded = loadPuzzleState('2026-12-25', 'easy', 23);
    expect(loaded?.letterCount).toBe(23);

    const rawAfter = JSON.parse(
      memoryStorage.getItem('rebusache:puzzle:2026-12-25:easy')!,
    ) as SavedPuzzleState;
    expect(rawAfter.letterCount).toBe(23);
  });

  it('swallows localStorage read and write failures', () => {
    const throwingStorage: Storage = {
      get length(): number {
        throw new Error('blocked');
      },
      clear() {},
      getItem() {
        throw new Error('blocked');
      },
      key() {
        throw new Error('blocked');
      },
      removeItem() {},
      setItem() {
        throw new Error('quota');
      },
    };
    (globalThis as unknown as { window: { localStorage: Storage } }).window = {
      localStorage: throwingStorage,
    };

    expect(loadPuzzleState('2026-12-25', 'easy')).toBeNull();
    expect(getAllSavedPuzzles()).toEqual({});
    const initial = createInitialPuzzleState('2026-12-25', 'easy', 21);
    expect(() => savePuzzleState(initial)).not.toThrow();
  });

  it('getAllSavedPuzzles ignores unrelated keys and malformed records', () => {
    memoryStorage.setItem('unrelated:key', JSON.stringify({ hello: 'world' }));
    memoryStorage.setItem(
      'rebusache:puzzle:invalid',
      JSON.stringify({ date: '2026-12-25' }),
    );
    const valid = createInitialPuzzleState('2026-12-25', 'easy', 21);
    savePuzzleState(valid);

    const all = getAllSavedPuzzles();
    expect(Object.keys(all)).toEqual(['2026-12-25:easy']);

    memoryStorage.clear();
    memoryStorage.setItem('rebusache:puzzle:broken', '{not-json');
    expect(getAllSavedPuzzles()).toEqual({});
  });
});

describe('computeHistorySummary', () => {
  const savedState = (
    date: string,
    difficulty: SavedPuzzleState['difficulty'],
    overrides: Partial<SavedPuzzleState> = {},
  ): SavedPuzzleState => ({
    ...createInitialPuzzleState(date, difficulty, 21),
    ...overrides,
  });

  const completedAt = (
    date: string,
    time: string,
    overrides: Partial<SavedPuzzleState> = {},
  ) =>
    savedState(date, 'easy', {
      status: 'completed',
      completedAt: `${date}T${time}:00`,
      updatedAt: `${date}T${time}:00`,
      cells: { '0,0': { value: 'A', status: 'correct' } },
      ...overrides,
    });

  it('returns zeroed counters for an empty archive', () => {
    expect(computeHistorySummary({})).toEqual({
      completedCount: 0,
      inProgressCount: 0,
      totalPoints: 0,
      activeWeekends: 0,
      completedByDifficulty: { easy: 0, medium: 0, hard: 0 },
      perfectWeekends: 0,
      longestStreak: 0,
      firstSolvedDate: null,
    });
  });

  it('summarizes completed puzzles, partial progress, streaks, and perfect weekends', () => {
    const saved: Record<string, SavedPuzzleState> = {
      '2026-12-11:easy': completedAt('2026-12-11', '09:00', { score: 25 }),
      '2026-12-25:easy': completedAt('2026-12-25', '18:00', { score: 25 }),
      '2026-12-26:medium': completedAt('2026-12-26', '10:00', {
        score: 49,
        difficulty: 'medium',
      }),
      '2026-12-27:hard': completedAt('2026-12-27', '11:00', {
        score: 100,
        difficulty: 'hard',
      }),
      // Invalid completedAt falls back to updatedAt.
      '2027-01-01:easy': {
        ...completedAt('2027-01-01', '10:00', { score: 23 }),
        completedAt: 'not-a-date',
      },
      '2027-01-02:medium': savedState('2027-01-02', 'medium', {
        cells: { '0,0': { value: 'B', status: 'normal' } },
      }),
      '2027-01-03:hard': savedState('2027-01-03', 'hard', { cells: {} }),
      '2027-01-08:easy': completedAt('2027-01-08', '12:00', { score: 25 }),
    };

    const summary = computeHistorySummary(saved);
    expect(summary.completedCount).toBe(6);
    expect(summary.inProgressCount).toBe(1);
    expect(summary.totalPoints).toBe(247);
    expect(summary.completedByDifficulty).toEqual({ easy: 4, medium: 1, hard: 1 });
    expect(summary.activeWeekends).toBe(4);
    expect(summary.perfectWeekends).toBe(1);
    expect(summary.longestStreak).toBe(3);
    expect(summary.firstSolvedDate).toBe('2026-12-11');
  });

  it('counts only unfinished puzzles with filled cells as in progress', () => {
    const summary = computeHistorySummary({
      '2027-01-01:easy': savedState('2027-01-01', 'easy', {
        cells: { '0,0': { value: 'A', status: 'normal' } },
      }),
      '2027-01-02:medium': savedState('2027-01-02', 'medium', { cells: {} }),
    });
    expect(summary.completedCount).toBe(0);
    expect(summary.inProgressCount).toBe(1);
    expect(summary.activeWeekends).toBe(0);
    expect(summary.longestStreak).toBe(0);
  });

  it('leaves firstSolvedDate null when completed saves have no valid timestamps', () => {
    const summary = computeHistorySummary({
      '2026-12-25:easy': savedState('2026-12-25', 'easy', {
        status: 'completed',
        score: 25,
        updatedAt: 'invalid',
        completedAt: 'also-invalid',
      }),
    });
    expect(summary.completedCount).toBe(1);
    expect(summary.firstSolvedDate).toBeNull();
  });
});
