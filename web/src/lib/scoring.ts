import type { Difficulty, SavedPuzzleState } from '../types/puzzle';

export const SCORING_VERSION = 2;

export interface DifficultyConfig {
  id: Difficulty;
  label: string;
  shortLabel: string;
  gridHint: string;
  /** Fixed maximum score for a puzzle of this difficulty */
  maxScore: number;
  /** Fallback playable letter count if manifest/state omits letterCount */
  typicalLetters: number;
  /** Previous v1 points-per-letter scale, used only to migrate legacy saves */
  legacyPointsPerLetter: number;
}

export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'medium', 'hard'] as const;

export const DIFFICULTY_CONFIG: Record<Difficulty, DifficultyConfig> = {
  easy: {
    id: 'easy',
    label: 'Ușor',
    shortLabel: 'Ușor',
    gridHint: '5×5 · cuvinte uzuale',
    maxScore: 25,
    typicalLetters: 21,
    legacyPointsPerLetter: 6,
  },
  medium: {
    id: 'medium',
    label: 'Echilibrat',
    shortLabel: 'Echilibrat',
    gridHint: '8×8 · nivel echilibrat',
    maxScore: 50,
    typicalLetters: 51,
    legacyPointsPerLetter: 8,
  },
  hard: {
    id: 'hard',
    label: 'Greu',
    shortLabel: 'Greu',
    gridHint: '11×11 · vocabular bogat',
    maxScore: 100,
    typicalLetters: 96,
    legacyPointsPerLetter: 10,
  },
};

export function isDifficulty(value: string | undefined): value is Difficulty {
  return value === 'easy' || value === 'medium' || value === 'hard';
}

export function resolveLetterCount(
  difficulty: Difficulty,
  playableLetterCount?: number,
): number {
  if (
    typeof playableLetterCount === 'number' &&
    Number.isFinite(playableLetterCount) &&
    playableLetterCount > 0
  ) {
    return Math.floor(playableLetterCount);
  }
  return DIFFICULTY_CONFIG[difficulty].typicalLetters;
}

export function computeMaxScore(
  difficulty: Difficulty,
  _playableLetterCount?: number,
): number {
  return DIFFICULTY_CONFIG[difficulty].maxScore;
}

/** Rounds a non-negative score/penalty cleanly to 1 decimal place. */
export function roundToTenth(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.round((value + 1e-12) * 10) / 10;
}

/**
 * Formats a score using Romanian separators (`.` thousands, `,` decimal),
 * showing 1 decimal digit only when fractional (never trailing `,0`).
 */
export function formatScore(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round((Math.abs(value) + 1e-12) * 10) / 10;
  if (rounded === 0) return '0';
  const sign = value < 0 ? '−' : '';
  const whole = Math.floor(rounded + 1e-12);
  const tenth = Math.round((rounded - whole) * 10);
  const wholeStr = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return tenth > 0 ? `${sign}${wholeStr},${tenth}` : `${sign}${wholeStr}`;
}

function sanitizeCount(count: number): number {
  if (!Number.isFinite(count) || count <= 0) return 0;
  return Math.floor(count);
}

/** Exact unrounded remaining achievable score from reveal & wrong-check counts. */
export function computeExactCurrentMax(
  difficulty: Difficulty,
  playableLetterCount: number | undefined,
  revealedCount: number,
  checkWrongCount: number,
): number {
  const maxScore = DIFFICULTY_CONFIG[difficulty].maxScore;
  const n = resolveLetterCount(difficulty, playableLetterCount);
  const r = sanitizeCount(revealedCount);
  const w = sanitizeCount(checkWrongCount);
  const den = 2 * n;
  const penaltyUnits = 2 * r + w;

  if (penaltyUnits === 0) return maxScore;
  if (penaltyUnits >= den) return 0;
  return (maxScore * (den - penaltyUnits)) / den;
}

/**
 * Remaining achievable score rounded to 1 decimal place for in-progress display.
 * - Zero penalties -> exact maxScore
 * - Penalties >= 100% (e.g. reveal all) -> exact 0
 * - Strictly between 0 and maxScore -> clamped to [0.1, maxScore - 0.1]
 */
export function computeDisplayCurrentMax(
  difficulty: Difficulty,
  playableLetterCount: number | undefined,
  revealedCount: number,
  checkWrongCount: number,
): number {
  const maxScore = DIFFICULTY_CONFIG[difficulty].maxScore;
  const n = resolveLetterCount(difficulty, playableLetterCount);
  const r = sanitizeCount(revealedCount);
  const w = sanitizeCount(checkWrongCount);
  const den = 2 * n;
  const penaltyUnits = 2 * r + w;

  if (penaltyUnits === 0) return maxScore;
  if (penaltyUnits >= den) return 0;

  const exact = (maxScore * (den - penaltyUnits)) / den;
  return Math.min(maxScore - 0.1, Math.max(0.1, roundToTenth(exact)));
}

/**
 * Final integer score awarded upon puzzle completion.
 * - Zero penalties -> exact maxScore (25 / 50 / 100)
 * - Penalties >= 100% (e.g. reveal all with nothing filled) -> exact 0
 * - Strictly in between -> exact integer ceiling of remaining score, capped at maxScore - 1
 *   so a penalized puzzle can never steal a 100% perfect score, and solving >= 1 letter
 *   without exceeding penalties always earns at least 1 pt.
 */
export function computeFinalScore(
  difficulty: Difficulty,
  playableLetterCount: number | undefined,
  revealedCount: number,
  checkWrongCount: number,
): number {
  const maxScore = DIFFICULTY_CONFIG[difficulty].maxScore;
  const n = resolveLetterCount(difficulty, playableLetterCount);
  const r = sanitizeCount(revealedCount);
  const w = sanitizeCount(checkWrongCount);
  const den = 2 * n;
  const penaltyUnits = 2 * r + w;

  if (penaltyUnits === 0) return maxScore;
  if (penaltyUnits >= den) return 0;

  const num = maxScore * (den - penaltyUnits);
  const ceilScore = Math.floor((num + den - 1) / den);
  return Math.max(1, Math.min(maxScore - 1, ceilScore));
}

export function computeCheckWrongPenalty(
  difficulty: Difficulty,
  wrongLetterCount: number,
  playableLetterCount?: number,
): number {
  const w = sanitizeCount(wrongLetterCount);
  if (w === 0) return 0;
  const maxScore = DIFFICULTY_CONFIG[difficulty].maxScore;
  const n = resolveLetterCount(difficulty, playableLetterCount);
  return Math.max(0.1, roundToTenth((maxScore * w) / (2 * n)));
}

export function computeRevealPenalty(
  difficulty: Difficulty,
  revealedLetterCount: number,
  playableLetterCount?: number,
): number {
  const r = sanitizeCount(revealedLetterCount);
  if (r === 0) return 0;
  const maxScore = DIFFICULTY_CONFIG[difficulty].maxScore;
  const n = resolveLetterCount(difficulty, playableLetterCount);
  return Math.max(0.1, roundToTenth((maxScore * r) / n));
}

export function getCheckWrongUnitPenalty(
  difficulty: Difficulty,
  playableLetterCount?: number,
): number {
  return computeCheckWrongPenalty(difficulty, 1, playableLetterCount);
}

export function getRevealUnitPenalty(
  difficulty: Difficulty,
  playableLetterCount?: number,
): number {
  return computeRevealPenalty(difficulty, 1, playableLetterCount);
}

export interface ScoreBreakdown {
  totalMax: number;
  letterCount: number;
  /** Unrounded exact remaining score before 1-decimal or completion rounding */
  exactCurrentMax: number;
  /** 1-decimal remaining achievable score (matches in-progress ScorePill max) */
  currentMax: number;
  /** Final integer score that will be (or was) awarded on completion */
  projectedFinalScore: number;
  /** Verified earned points while in progress (1-decimal), or finalized integer score when completed */
  earned: number;
  displayScore: number;
  displayMax: number;
  /** Total penalty deducted from totalMax (exact 1-decimal while in progress; totalMax - earned when completed) */
  totalPenalty: number;
  /** Combined 1-decimal penalty before completion rounding (checkPenalty + revealPenalty, capped at totalMax) */
  rawTotalPenalty: number;
  checkPenalty: number;
  checkWrongCount: number;
  revealPenalty: number;
  revealedCount: number;
  checkWrongUnitPenalty: number;
  revealUnitPenalty: number;
  hasPenalty: boolean;
  isFlooredAtZero: boolean;
  isCompleted: boolean;
  /** True when final integer score differs from 1-decimal currentMax */
  wasRoundedAtCompletion: boolean;
  /** True when ceiling rounding hit maxScore and was capped at maxScore - 1 due to penalties */
  wasCappedBelowPerfect: boolean;
}

export function computeScoreBreakdown(
  state: SavedPuzzleState,
  knownLetterCount?: number,
): ScoreBreakdown {
  const normalized =
    state.scoringVersion === SCORING_VERSION
      ? state
      : migrateSavedPuzzleState(state, knownLetterCount).state;

  const difficulty = normalized.difficulty;
  const totalMax = DIFFICULTY_CONFIG[difficulty].maxScore;
  const letterCount = resolveLetterCount(
    difficulty,
    knownLetterCount ?? normalized.letterCount,
  );
  const isCompleted = normalized.status === 'completed';

  const revealedCount = sanitizeCount(normalized.revealsUsed ?? 0);
  const checkWrongCount = sanitizeCount(normalized.checkWrongCount ?? 0);
  const hasRecordedPenaltyCounts = revealedCount > 0 || checkWrongCount > 0;

  const checkWrongUnitPenalty = getCheckWrongUnitPenalty(difficulty, letterCount);
  const revealUnitPenalty = getRevealUnitPenalty(difficulty, letterCount);

  let exactCurrentMax = computeExactCurrentMax(
    difficulty,
    letterCount,
    revealedCount,
    checkWrongCount,
  );
  let currentMax = computeDisplayCurrentMax(
    difficulty,
    letterCount,
    revealedCount,
    checkWrongCount,
  );
  let projectedFinalScore = computeFinalScore(
    difficulty,
    letterCount,
    revealedCount,
    checkWrongCount,
  );

  // Fallback for migrated states that had a reduced score without recorded counts
  if (!hasRecordedPenaltyCounts && normalized.score < totalMax) {
    const clampedScore = Math.max(0, Math.min(totalMax, normalized.score));
    exactCurrentMax = clampedScore;
    currentMax =
      clampedScore <= 0
        ? 0
        : Math.min(totalMax - 0.1, Math.max(0.1, roundToTenth(clampedScore)));
    projectedFinalScore =
      clampedScore <= 0
        ? 0
        : Math.max(1, Math.min(totalMax - 1, Math.ceil(clampedScore)));
  }

  const checkPenalty = computeCheckWrongPenalty(
    difficulty,
    checkWrongCount,
    letterCount,
  );
  const revealPenalty = computeRevealPenalty(
    difficulty,
    revealedCount,
    letterCount,
  );

  const hasPenalty = hasRecordedPenaltyCounts || currentMax < totalMax;
  const rawTotalPenalty = hasRecordedPenaltyCounts
    ? roundToTenth((totalMax * (2 * revealedCount + checkWrongCount)) / (2 * letterCount))
    : roundToTenth(Math.max(0, totalMax - currentMax));

  const verifiedCorrectCount = Object.values(normalized.cells ?? {}).filter(
    (cell) => cell.status === 'correct',
  ).length;

  let earned: number;
  if (isCompleted) {
    earned = hasRecordedPenaltyCounts
      ? projectedFinalScore
      : Math.max(0, Math.min(totalMax, Math.round(normalized.score)));
  } else {
    const exactEarnedNum = totalMax * (2 * verifiedCorrectCount - checkWrongCount);
    if (exactEarnedNum <= 0 || exactCurrentMax <= 0) {
      earned = 0;
    } else {
      const exactEarned = exactEarnedNum / (2 * letterCount);
      if (exactEarned >= exactCurrentMax - 1e-12) {
        earned = currentMax;
      } else {
        earned = Math.min(currentMax, Math.max(0.1, roundToTenth(exactEarned)));
      }
    }
  }

  const displayScore = earned;
  const displayMax = isCompleted ? totalMax : currentMax;
  const totalPenalty = isCompleted
    ? roundToTenth(Math.max(0, totalMax - earned))
    : roundToTenth(Math.max(0, totalMax - currentMax));

  const isFlooredAtZero =
    currentMax === 0 &&
    (hasRecordedPenaltyCounts
      ? 2 * revealedCount + checkWrongCount > 2 * letterCount
      : rawTotalPenalty > totalMax);

  const wasCappedBelowPerfect =
    hasPenalty &&
    exactCurrentMax > totalMax - 1 &&
    projectedFinalScore === totalMax - 1;

  const wasRoundedAtCompletion =
    isCompleted && hasPenalty && Math.abs(currentMax - earned) > 1e-9;

  return {
    totalMax,
    letterCount,
    exactCurrentMax,
    currentMax,
    projectedFinalScore,
    earned,
    displayScore,
    displayMax,
    totalPenalty,
    rawTotalPenalty,
    checkPenalty,
    checkWrongCount,
    revealPenalty,
    revealedCount,
    checkWrongUnitPenalty,
    revealUnitPenalty,
    hasPenalty,
    isFlooredAtZero,
    isCompleted,
    wasRoundedAtCompletion,
    wasCappedBelowPerfect,
  };
}

export interface MigrationResult {
  state: SavedPuzzleState;
  migrated: boolean;
}

/**
 * Migrates a legacy v1 (6/8/10 pts/letter) SavedPuzzleState to v2 (25/50/100 proportional).
 * Idempotent: returns { state, migrated: false } if already on SCORING_VERSION.
 */
export function migrateSavedPuzzleState(
  state: SavedPuzzleState,
  knownLetterCount?: number,
): MigrationResult {
  const cfg = DIFFICULTY_CONFIG[state.difficulty];
  if (!cfg) {
    return { state, migrated: false };
  }

  if (state.scoringVersion === SCORING_VERSION) {
    // If puzzle opened with an exact letterCount and state didn't have it yet, attach it cleanly
    if (
      knownLetterCount &&
      knownLetterCount > 0 &&
      state.letterCount !== Math.floor(knownLetterCount)
    ) {
      const n = Math.floor(knownLetterCount);
      const r = sanitizeCount(state.revealsUsed ?? 0);
      const w = sanitizeCount(state.checkWrongCount ?? 0);
      const updated: SavedPuzzleState = {
        ...state,
        letterCount: n,
        checkPenalty: computeCheckWrongPenalty(state.difficulty, w, n),
        revealPenalty: computeRevealPenalty(state.difficulty, r, n),
        score:
          state.status === 'completed'
            ? state.score
            : computeDisplayCurrentMax(state.difficulty, n, r, w),
      };
      return { state: updated, migrated: true };
    }
    return { state, migrated: false };
  }

  const legacyRate = cfg.legacyPointsPerLetter;
  const legacyCheckRate = legacyRate / 2;
  const oldMax = Math.max(0, Number.isFinite(state.maxScore) ? state.maxScore : 0);
  const oldScore = Math.max(0, Number.isFinite(state.score) ? state.score : 0);

  let letterCount: number;
  if (knownLetterCount && knownLetterCount > 0) {
    letterCount = Math.floor(knownLetterCount);
  } else if (state.letterCount && state.letterCount > 0) {
    letterCount = Math.floor(state.letterCount);
  } else if (oldMax > 0 && oldMax % legacyRate === 0) {
    const inferred = oldMax / legacyRate;
    letterCount = inferred >= 10 && inferred <= 200 ? inferred : cfg.typicalLetters;
  } else {
    letterCount = cfg.typicalLetters;
  }

  const revealsUsed = sanitizeCount(state.revealsUsed ?? 0);
  let checkWrongCount: number;
  if (
    typeof state.checkWrongCount === 'number' &&
    Number.isFinite(state.checkWrongCount) &&
    state.checkWrongCount >= 0
  ) {
    checkWrongCount = Math.floor(state.checkWrongCount);
  } else if (
    typeof state.checkPenalty === 'number' &&
    Number.isFinite(state.checkPenalty) &&
    state.checkPenalty > 0
  ) {
    checkWrongCount = Math.round(state.checkPenalty / legacyCheckRate);
  } else {
    const oldTotalPenalty = Math.max(0, oldMax - oldScore);
    const oldRevealPenalty =
      typeof state.revealPenalty === 'number' && Number.isFinite(state.revealPenalty)
        ? Math.max(0, state.revealPenalty)
        : revealsUsed * legacyRate;
    const oldCheckPenalty = Math.max(
      0,
      oldTotalPenalty - Math.min(oldTotalPenalty, oldRevealPenalty),
    );
    checkWrongCount =
      oldCheckPenalty > 0 ? Math.round(oldCheckPenalty / legacyCheckRate) : 0;
  }

  const newMax = cfg.maxScore;
  const newCheckPenalty = computeCheckWrongPenalty(
    state.difficulty,
    checkWrongCount,
    letterCount,
  );
  const newRevealPenalty = computeRevealPenalty(
    state.difficulty,
    revealsUsed,
    letterCount,
  );

  const hasCounts = revealsUsed > 0 || checkWrongCount > 0;
  let newScore: number;

  if (state.status === 'completed') {
    if (hasCounts) {
      newScore = computeFinalScore(
        state.difficulty,
        letterCount,
        revealsUsed,
        checkWrongCount,
      );
    } else if (oldMax > 0 && oldScore < oldMax) {
      if (oldScore <= 0) {
        newScore = 0;
      } else {
        const scaled = (oldScore / oldMax) * newMax;
        newScore = Math.max(1, Math.min(newMax - 1, Math.ceil(scaled)));
      }
    } else {
      newScore = newMax;
    }
  } else {
    if (hasCounts || oldMax <= 0 || oldScore >= oldMax) {
      newScore = computeDisplayCurrentMax(
        state.difficulty,
        letterCount,
        revealsUsed,
        checkWrongCount,
      );
    } else if (oldScore <= 0) {
      newScore = 0;
    } else {
      const scaled = (oldScore / oldMax) * newMax;
      newScore = Math.min(newMax - 0.1, Math.max(0.1, roundToTenth(scaled)));
    }
  }

  return {
    migrated: true,
    state: {
      ...state,
      maxScore: newMax,
      score: newScore,
      letterCount,
      scoringVersion: SCORING_VERSION,
      revealsUsed,
      checkWrongCount,
      checkPenalty: newCheckPenalty,
      revealPenalty: newRevealPenalty,
    },
  };
}
