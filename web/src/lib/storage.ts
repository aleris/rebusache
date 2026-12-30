import type { Difficulty, SavedPuzzleState } from '../types/puzzle';
import {
  computeMaxScore,
  DIFFICULTIES,
  migrateSavedPuzzleState,
  resolveLetterCount,
  SCORING_VERSION,
} from './scoring';
import { getCycleAnchorFriday, getPreviousCycleFriday } from './schedule';
import { getLocalIsoDate } from './romanian';

const PUZZLE_PREFIX = 'rebusache:puzzle:';

function storageKey(date: string, difficulty: Difficulty): string {
  return `${PUZZLE_PREFIX}${date}:${difficulty}`;
}

export function createInitialPuzzleState(
  date: string,
  difficulty: Difficulty,
  playableLetterCount?: number,
): SavedPuzzleState {
  const maxScore = computeMaxScore(difficulty, playableLetterCount);
  const letterCount = resolveLetterCount(difficulty, playableLetterCount);
  return {
    date,
    difficulty,
    cells: {},
    score: maxScore,
    maxScore,
    letterCount,
    scoringVersion: SCORING_VERSION,
    checksUsed: 0,
    revealsUsed: 0,
    checkWrongCount: 0,
    checkPenalty: 0,
    revealPenalty: 0,
    revealedWords: [],
    elapsedSeconds: 0,
    status: 'in_progress',
    updatedAt: new Date().toISOString(),
  };
}

export function loadPuzzleState(
  date: string,
  difficulty: Difficulty,
  knownLetterCount?: number,
): SavedPuzzleState | null {
  try {
    const key = storageKey(date, difficulty);
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedPuzzleState;
    if (!parsed || typeof parsed !== 'object' || !parsed.cells) return null;
    const { state, migrated } = migrateSavedPuzzleState(parsed, knownLetterCount);
    if (migrated) {
      window.localStorage.setItem(key, JSON.stringify(state));
    }
    return state;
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
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith(PUZZLE_PREFIX)) {
        keys.push(key);
      }
    }
    for (const key of keys) {
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as SavedPuzzleState;
      if (parsed?.date && parsed?.difficulty) {
        const { state, migrated } = migrateSavedPuzzleState(parsed);
        if (migrated) {
          window.localStorage.setItem(key, JSON.stringify(state));
        }
        results[`${state.date}:${state.difficulty}`] = state;
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return results;
}

export interface HistorySummary {
  completedCount: number;
  inProgressCount: number;
  totalPoints: number;
  activeWeekends: number;
  completedByDifficulty: Record<Difficulty, number>;
  perfectWeekends: number;
  longestStreak: number;
  firstSolvedDate: string | null;
}

function getCompletedTimestamp(state: SavedPuzzleState): number | null {
  for (const candidate of [state.completedAt, state.updatedAt]) {
    if (!candidate) continue;
    const timestamp = Date.parse(candidate);
    if (!Number.isNaN(timestamp)) return timestamp;
  }
  return null;
}

export function computeHistorySummary(
  savedMap: Record<string, SavedPuzzleState>,
): HistorySummary {
  let completedCount = 0;
  let inProgressCount = 0;
  let totalPoints = 0;
  let firstSolvedTimestamp = Infinity;
  let firstSolvedDate: string | null = null;
  const completedByDifficulty: Record<Difficulty, number> = {
    easy: 0,
    medium: 0,
    hard: 0,
  };
  const completedByCycle = new Map<string, Set<Difficulty>>();

  for (const state of Object.values(savedMap)) {
    const hasProgress = Object.values(state.cells).some((c) => Boolean(c.value));
    if (state.status === 'completed') {
      completedCount++;
      totalPoints += state.score;
      completedByDifficulty[state.difficulty]++;

      const cycleFriday = getCycleAnchorFriday(state.date);
      let cycleDifficulties = completedByCycle.get(cycleFriday);
      if (!cycleDifficulties) {
        cycleDifficulties = new Set<Difficulty>();
        completedByCycle.set(cycleFriday, cycleDifficulties);
      }
      cycleDifficulties.add(state.difficulty);

      const completedTimestamp = getCompletedTimestamp(state);
      if (completedTimestamp !== null && completedTimestamp < firstSolvedTimestamp) {
        firstSolvedTimestamp = completedTimestamp;
        firstSolvedDate = getLocalIsoDate(new Date(completedTimestamp));
      }
    } else if (hasProgress) {
      inProgressCount++;
    }
  }

  const sortedCycles = [...completedByCycle.keys()].sort();
  let longestStreak = 0;
  let currentStreak = 0;
  let previousCycle: string | null = null;

  for (const cycleFriday of sortedCycles) {
    if (previousCycle && getPreviousCycleFriday(cycleFriday) === previousCycle) {
      currentStreak++;
    } else {
      currentStreak = 1;
    }
    longestStreak = Math.max(longestStreak, currentStreak);
    previousCycle = cycleFriday;
  }

  const perfectWeekends = [...completedByCycle.values()].filter(
    (difficulties) => difficulties.size === DIFFICULTIES.length,
  ).length;

  return {
    completedCount,
    inProgressCount,
    totalPoints,
    activeWeekends: completedByCycle.size,
    completedByDifficulty,
    perfectWeekends,
    longestStreak,
    firstSolvedDate,
  };
}
