import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SavedPuzzleState } from '../types/puzzle';
import { SCORING_VERSION } from './scoring';
import {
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
