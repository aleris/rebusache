import { describe, expect, it } from 'vitest';
import type { PuzzleManifest, SavedPuzzleState } from '../types/puzzle';
import { SCORING_VERSION } from './scoring';
import {
  computeDetailedStats,
  formatCompactRoNumber,
  formatRoNumber,
} from './stats';

function completedPuzzle(
  date: string,
  difficulty: 'easy' | 'medium' | 'hard',
  score: number,
  maxScore: number,
  letterCount: number,
  extras: Partial<SavedPuzzleState> = {},
): SavedPuzzleState {
  const cells: SavedPuzzleState['cells'] = {};
  for (let i = 0; i < letterCount; i++) {
    cells[`0,${i}`] = { value: i === 0 ? 'Ă' : 'A', status: 'correct' };
  }
  return {
    date,
    difficulty,
    cells,
    score,
    maxScore,
    letterCount,
    scoringVersion: SCORING_VERSION,
    checksUsed: 0,
    revealsUsed: 0,
    checkWrongCount: 0,
    checkPenalty: 0,
    revealPenalty: 0,
    revealedWords: [],
    elapsedSeconds: 180,
    status: 'completed',
    updatedAt: `${date}T12:00:00.000Z`,
    completedAt: `${date}T12:00:00.000Z`,
    ...extras,
  };
}

describe('formatRoNumber', () => {
  it('formats integers with Romanian dot thousands separators', () => {
    expect(formatRoNumber(0)).toBe('0');
    expect(formatRoNumber(-0)).toBe('0');
    expect(formatRoNumber(7)).toBe('7');
    expect(formatRoNumber(175)).toBe('175');
    expect(formatRoNumber(999)).toBe('999');
    expect(formatRoNumber(1000)).toBe('1.000');
    expect(formatRoNumber(9100)).toBe('9.100');
    expect(formatRoNumber(156000)).toBe('156.000');
    expect(formatRoNumber(1234567)).toBe('1.234.567');
    expect(formatRoNumber(-12500)).toBe('−12.500');
    expect(formatRoNumber(Number.NaN)).toBe('0');
  });
});

describe('formatCompactRoNumber', () => {
  it('keeps numbers below threshold exact', () => {
    expect(formatCompactRoNumber(0)).toBe('0');
    expect(formatCompactRoNumber(175)).toBe('175');
    expect(formatCompactRoNumber(1500)).toBe('1.500');
    expect(formatCompactRoNumber(9999)).toBe('9.999');
  });

  it('switches cleanly to Romanian k notation at 10.000 and rounds edge boundaries properly', () => {
    expect(formatCompactRoNumber(10_000)).toBe('10k');
    expect(formatCompactRoNumber(10_049)).toBe('10k');
    expect(formatCompactRoNumber(10_050)).toBe('10,1k');
    expect(formatCompactRoNumber(12_000)).toBe('12k');
    expect(formatCompactRoNumber(12_450)).toBe('12,5k');
    expect(formatCompactRoNumber(99_949)).toBe('99,9k');
    expect(formatCompactRoNumber(99_950)).toBe('100k');
    expect(formatCompactRoNumber(156_000)).toBe('156k');
    expect(formatCompactRoNumber(999_499)).toBe('999k');
  });

  it('switches cleanly to M notation at 999.500+', () => {
    expect(formatCompactRoNumber(999_500)).toBe('1M');
    expect(formatCompactRoNumber(1_000_000)).toBe('1M');
    expect(formatCompactRoNumber(1_250_000)).toBe('1,3M');
    expect(formatCompactRoNumber(12_500_000)).toBe('12,5M');
    expect(formatCompactRoNumber(125_000_000)).toBe('125M');
  });

  it('handles negative numbers, custom threshold, and non-finite inputs', () => {
    expect(formatCompactRoNumber(-12_450)).toBe('−12,5k');
    expect(formatCompactRoNumber(1_500, 1_000)).toBe('1,5k');
    expect(formatCompactRoNumber(Number.NaN)).toBe('0');
    expect(formatCompactRoNumber(Number.POSITIVE_INFINITY)).toBe('0');
  });
});

describe('computeDetailedStats with 25/50/100 scoring', () => {
  const manifest: PuzzleManifest = {
    latestDate: '2026-12-27',
    days: {
      '2026-12-25': {
        easy: { file: 'e.json', width: 5, height: 5, wordCount: 8, letterCount: 21 },
      },
      '2026-12-26': {
        medium: { file: 'm.json', width: 8, height: 8, wordCount: 16, letterCount: 51 },
      },
      '2026-12-27': {
        hard: { file: 'h.json', width: 11, height: 11, wordCount: 24, letterCount: 96 },
      },
    },
  };

  it('totals a perfect weekend to 175 pts with 100% accuracy', () => {
    const saved: Record<string, SavedPuzzleState> = {
      '2026-12-25:easy': completedPuzzle('2026-12-25', 'easy', 25, 25, 21),
      '2026-12-26:medium': completedPuzzle('2026-12-26', 'medium', 50, 50, 51),
      '2026-12-27:hard': completedPuzzle('2026-12-27', 'hard', 100, 100, 96),
    };

    const stats = computeDetailedStats(
      saved,
      manifest,
      new Date('2026-12-30T12:00:00'),
    );

    expect(stats.totalPoints).toBe(175);
    expect(stats.totalMaxPointsOfCompleted).toBe(175);
    expect(stats.averageScorePct).toBe(100);
    expect(stats.perfectScoreCount).toBe(3);
    expect(stats.perfectWeekends).toBe(1);
    expect(stats.bestWeekend?.points).toBe(175);
    expect(stats.bestWeekend?.maxPoints).toBe(175);
    expect(stats.totalCheckPenalty).toBe(0);
    expect(stats.totalRevealPenalty).toBe(0);
  });

  it('classifies reveal-all 0-pt and 1-wrong-check penalized puzzles into accurate tiers', () => {
    const saved: Record<string, SavedPuzzleState> = {
      // Easy reveal-all -> 0 / 25 (assisted)
      '2026-12-25:easy': completedPuzzle('2026-12-25', 'easy', 0, 25, 21, {
        revealsUsed: 21,
        revealPenalty: 25,
      }),
      // Medium 1 wrong check -> 49 / 50 = 98% (excellent, NOT perfect)
      '2026-12-26:medium': completedPuzzle('2026-12-26', 'medium', 49, 50, 51, {
        checksUsed: 1,
        checkWrongCount: 1,
        checkPenalty: 0.5,
      }),
      // Hard perfect -> 100 / 100 (perfect)
      '2026-12-27:hard': completedPuzzle('2026-12-27', 'hard', 100, 100, 96),
    };

    const stats = computeDetailedStats(
      saved,
      manifest,
      new Date('2026-12-30T12:00:00'),
    );

    expect(stats.totalPoints).toBe(149);
    expect(stats.perfectScoreCount).toBe(1);
    expect(stats.scoreTiers.find((t) => t.id === 'perfect')?.count).toBe(1);
    expect(stats.scoreTiers.find((t) => t.id === 'excellent')?.count).toBe(1);
    expect(stats.scoreTiers.find((t) => t.id === 'assisted')?.count).toBe(1);
    expect(stats.totalCheckPenalty).toBe(0.5);
    expect(stats.totalRevealPenalty).toBe(25);
  });
});
