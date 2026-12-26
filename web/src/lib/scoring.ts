import type { Difficulty } from '../types/puzzle';

export interface DifficultyConfig {
  id: Difficulty;
  label: string;
  shortLabel: string;
  gridHint: string;
  baseScore: number;
  penalties: {
    checkChar: number;
    checkWord: number;
    checkAll: number;
    revealWord: number;
  };
}

export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'normal', 'hard'] as const;

export const DIFFICULTY_CONFIG: Record<Difficulty, DifficultyConfig> = {
  easy: {
    id: 'easy',
    label: 'Ușor',
    shortLabel: 'Ușor',
    gridHint: '6×6 · cuvinte uzuale',
    baseScore: 100,
    penalties: {
      checkChar: 2,
      checkWord: 5,
      checkAll: 15,
      revealWord: 20,
    },
  },
  normal: {
    id: 'normal',
    label: 'Normal',
    shortLabel: 'Normal',
    gridHint: '9×9 · nivel mediu',
    baseScore: 250,
    penalties: {
      checkChar: 4,
      checkWord: 10,
      checkAll: 30,
      revealWord: 45,
    },
  },
  hard: {
    id: 'hard',
    label: 'Greu',
    shortLabel: 'Greu',
    gridHint: '10×10 · vocabular bogat',
    baseScore: 500,
    penalties: {
      checkChar: 6,
      checkWord: 18,
      checkAll: 50,
      revealWord: 80,
    },
  },
};

export function isDifficulty(value: string | undefined): value is Difficulty {
  return value === 'easy' || value === 'normal' || value === 'hard';
}

export function subtractPenalty(currentScore: number, penalty: number): number {
  return Math.max(0, currentScore - penalty);
}
