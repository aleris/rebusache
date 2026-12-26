import type { Difficulty, SavedPuzzleState, UserPreferences } from '../types/puzzle';
import { computeMaxScore } from './scoring';

const PUZZLE_PREFIX = 'rebusache:puzzle:';
const PREFS_KEY = 'rebusache:prefs';

function storageKey(date: string, difficulty: Difficulty): string {
  return `${PUZZLE_PREFIX}${date}:${difficulty}`;
}

export function createInitialPuzzleState(
  date: string,
  difficulty: Difficulty,
  playableLetterCount?: number,
): SavedPuzzleState {
  const maxScore = computeMaxScore(difficulty, playableLetterCount);
  return {
    date,
    difficulty,
    cells: {},
    score: maxScore,
    maxScore,
    checksUsed: 0,
    revealsUsed: 0,
    revealedWords: [],
    elapsedSeconds: 0,
    status: 'in_progress',
    updatedAt: new Date().toISOString(),
  };
}

export function loadPuzzleState(
  date: string,
  difficulty: Difficulty,
): SavedPuzzleState | null {
  try {
    const raw = window.localStorage.getItem(storageKey(date, difficulty));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedPuzzleState;
    if (!parsed || typeof parsed !== 'object' || !parsed.cells) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function savePuzzleState(state: SavedPuzzleState): void {
  try {
    window.localStorage.setItem(
      storageKey(state.date, state.difficulty),
      JSON.stringify({
        ...state,
        updatedAt: new Date().toISOString(),
      }),
    );
  } catch {
    // Ignore storage quota or private-mode errors gracefully
  }
}

export function getAllSavedPuzzles(): Record<string, SavedPuzzleState> {
  const results: Record<string, SavedPuzzleState> = {};
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!key || !key.startsWith(PUZZLE_PREFIX)) continue;
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as SavedPuzzleState;
      if (parsed?.date && parsed?.difficulty) {
        results[`${parsed.date}:${parsed.difficulty}`] = parsed;
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return results;
}

export function loadPreferences(): UserPreferences {
  const fallback: UserPreferences = {
    autoOpenToday: false,
    lastDifficulty: 'easy',
  };
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    return {
      autoOpenToday: Boolean(parsed.autoOpenToday),
      lastDifficulty:
        parsed.lastDifficulty === 'easy' ||
        parsed.lastDifficulty === 'normal' ||
        parsed.lastDifficulty === 'hard'
          ? parsed.lastDifficulty
          : 'easy',
    };
  } catch {
    return fallback;
  }
}

export function savePreferences(prefs: UserPreferences): void {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage write errors
  }
}

export function computeHistorySummary(savedMap: Record<string, SavedPuzzleState>): {
  completedCount: number;
  inProgressCount: number;
  totalPoints: number;
  activeDays: number;
} {
  let completedCount = 0;
  let inProgressCount = 0;
  let totalPoints = 0;
  const completedDays = new Set<string>();

  for (const state of Object.values(savedMap)) {
    const hasProgress = Object.values(state.cells).some((c) => Boolean(c.value));
    if (state.status === 'completed') {
      completedCount++;
      totalPoints += state.score;
      completedDays.add(state.date);
    } else if (hasProgress) {
      inProgressCount++;
    }
  }

  return {
    completedCount,
    inProgressCount,
    totalPoints,
    activeDays: completedDays.size,
  };
}
