import type { Difficulty, SavedPuzzleState } from '../types/puzzle';

export interface DifficultyConfig {
  id: Difficulty;
  label: string;
  shortLabel: string;
  gridHint: string;
  /** Points awarded per playable letter in the grid */
  pointsPerLetter: number;
  /** Fallback letter count if manifest omits letterCount */
  typicalLetters: number;
  penalties: {
    /** Points deducted for each wrong letter flagged during a check */
    checkWrongPerLetter: number;
    /** Points deducted for each letter revealed */
    revealPerLetter: number;
  };
}

export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'medium', 'hard'] as const;

export const DIFFICULTY_CONFIG: Record<Difficulty, DifficultyConfig> = {
  easy: {
    id: 'easy',
    label: 'Ușor',
    shortLabel: 'Ușor',
    gridHint: '5×5 · cuvinte uzuale',
    pointsPerLetter: 6,
    typicalLetters: 21,
    penalties: {
      checkWrongPerLetter: 3,
      revealPerLetter: 6,
    },
  },
  medium: {
    id: 'medium',
    label: 'Echilibrat',
    shortLabel: 'Echilibrat',
    gridHint: '8×8 · nivel echilibrat',
    pointsPerLetter: 8,
    typicalLetters: 52,
    penalties: {
      checkWrongPerLetter: 4,
      revealPerLetter: 8,
    },
  },
  hard: {
    id: 'hard',
    label: 'Greu',
    shortLabel: 'Greu',
    gridHint: '11×11 · vocabular bogat',
    pointsPerLetter: 10,
    typicalLetters: 96,
    penalties: {
      checkWrongPerLetter: 5,
      revealPerLetter: 10,
    },
  },
};

export function isDifficulty(value: string | undefined): value is Difficulty {
  return value === 'easy' || value === 'medium' || value === 'hard';
}

export function computeMaxScore(
  difficulty: Difficulty,
  playableLetterCount?: number,
): number {
  const cfg = DIFFICULTY_CONFIG[difficulty];
  const letters =
    playableLetterCount && playableLetterCount > 0
      ? playableLetterCount
      : cfg.typicalLetters;
  return letters * cfg.pointsPerLetter;
}

export function computeCheckWrongPenalty(
  difficulty: Difficulty,
  wrongLetterCount: number,
): number {
  if (wrongLetterCount <= 0) return 0;
  return wrongLetterCount * DIFFICULTY_CONFIG[difficulty].penalties.checkWrongPerLetter;
}

export function computeRevealPenalty(
  difficulty: Difficulty,
  revealedLetterCount: number,
): number {
  if (revealedLetterCount <= 0) return 0;
  return revealedLetterCount * DIFFICULTY_CONFIG[difficulty].penalties.revealPerLetter;
}

export function subtractPenalty(currentScore: number, penalty: number): number {
  return Math.max(0, currentScore - penalty);
}

export interface ScoreBreakdown {
  totalMax: number;
  currentMax: number;
  earned: number;
  displayScore: number;
  displayMax: number;
  totalPenalty: number;
  checkPenalty: number;
  checkWrongCount: number;
  revealPenalty: number;
  revealedCount: number;
  hasPenalty: boolean;
  isFlooredAtZero: boolean;
  isCompleted: boolean;
}

export function computeScoreBreakdown(state: SavedPuzzleState): ScoreBreakdown {
  const totalMax = Math.max(0, state.maxScore);
  const currentMax = Math.max(0, state.score);
  const isCompleted = state.status === 'completed';
  const totalPenalty = Math.max(0, totalMax - currentMax);
  const revealedCount = Math.max(0, state.revealsUsed ?? 0);
  const revealPenalty =
    typeof state.revealPenalty === 'number'
      ? Math.max(0, state.revealPenalty)
      : computeRevealPenalty(state.difficulty, revealedCount);
  const checkPenalty =
    typeof state.checkPenalty === 'number'
      ? Math.max(0, state.checkPenalty)
      : Math.max(0, totalPenalty - Math.min(totalPenalty, revealPenalty));
  const checkWrongRate = DIFFICULTY_CONFIG[state.difficulty].penalties.checkWrongPerLetter;
  const checkWrongCount =
    typeof state.checkWrongCount === 'number'
      ? Math.max(0, state.checkWrongCount)
      : checkPenalty > 0 && checkWrongRate > 0
        ? Math.round(checkPenalty / checkWrongRate)
        : 0;
  const pointsPerLetter = DIFFICULTY_CONFIG[state.difficulty].pointsPerLetter;
  const verifiedCorrectCount = Object.values(state.cells ?? {}).filter(
    (cell) => cell.status === 'correct',
  ).length;
  const earned = isCompleted
    ? currentMax
    : Math.max(0, verifiedCorrectCount * pointsPerLetter - checkPenalty);
  const displayScore = earned;
  const displayMax = isCompleted ? totalMax : currentMax;
  const hasPenalty = currentMax < totalMax;
  const isFlooredAtZero = currentMax === 0 && checkPenalty + revealPenalty > totalMax;

  return {
    totalMax,
    currentMax,
    earned,
    displayScore,
    displayMax,
    totalPenalty,
    checkPenalty,
    checkWrongCount,
    revealPenalty,
    revealedCount,
    hasPenalty,
    isFlooredAtZero,
    isCompleted,
  };
}
