import type { Difficulty } from '../types/puzzle';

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

export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'normal', 'hard'] as const;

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
  normal: {
    id: 'normal',
    label: 'Normal',
    shortLabel: 'Normal',
    gridHint: '8×8 · nivel mediu',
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
  return value === 'easy' || value === 'normal' || value === 'hard';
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
