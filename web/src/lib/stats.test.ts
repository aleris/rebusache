import { describe, expect, it } from 'vitest';
import type { PuzzleManifest, SavedPuzzleState } from '../types/puzzle';
import { SCORING_VERSION } from './scoring';
import {
  computeDetailedStats,
  formatCompactRoNumber,
  formatRoNumber,
  formatTotalDuration,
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

describe('formatTotalDuration', () => {
  it('formats seconds, minutes, and hours compactly', () => {
    expect(formatTotalDuration(0)).toBe('0m');
    expect(formatTotalDuration(-10)).toBe('0m');
    expect(formatTotalDuration(45)).toBe('45s');
    expect(formatTotalDuration(59.6)).toBe('1m');
    expect(formatTotalDuration(60)).toBe('1m');
    expect(formatTotalDuration(65)).toBe('1m 5s');
    expect(formatTotalDuration(3599)).toBe('59m 59s');
    expect(formatTotalDuration(3600)).toBe('1h');
    expect(formatTotalDuration(3660)).toBe('1h 1m');
    expect(formatTotalDuration(7259)).toBe('2h');
    expect(formatTotalDuration(7325)).toBe('2h 2m');
  });
});

describe('computeDetailedStats edge cases', () => {
  const localNow = (
    year: number,
    month: number,
    day: number,
    hour = 12,
  ) => new Date(year, month - 1, day, hour, 0, 0, 0);

  it('returns a coherent empty summary with no manifest or saves', () => {
    const stats = computeDetailedStats({}, null, localNow(2027, 1, 3));

    expect(stats.completedCount).toBe(0);
    expect(stats.inProgressCount).toBe(0);
    expect(stats.availableCount).toBe(0);
    expect(stats.archiveProgressPct).toBe(0);
    expect(stats.totalPoints).toBe(0);
    expect(stats.totalMaxPointsOfCompleted).toBe(0);
    expect(stats.averageScorePct).toBeNull();
    expect(stats.currentStreak).toBe(0);
    expect(stats.longestStreak).toBe(0);
    expect(stats.activeWeekends).toBe(0);
    expect(stats.perfectWeekends).toBe(0);
    expect(stats.perfectScoreCount).toBe(0);
    expect(stats.noRevealsCount).toBe(0);
    expect(stats.pureSolveCount).toBe(0);
    expect(stats.totalElapsedSeconds).toBe(0);
    expect(stats.completedElapsedSeconds).toBe(0);
    expect(stats.averageElapsedSeconds).toBeNull();
    expect(stats.totalLettersFilled).toBe(0);
    expect(stats.totalDiacriticsFilled).toBe(0);
    expect(stats.totalChecksUsed).toBe(0);
    expect(stats.totalRevealsUsed).toBe(0);
    expect(stats.avgChecksPerCompleted).toBeNull();
    expect(stats.avgRevealsPerCompleted).toBeNull();
    expect(stats.totalCheckPenalty).toBe(0);
    expect(stats.totalRevealPenalty).toBe(0);
    expect(stats.firstSolvedDate).toBeNull();
    expect(stats.lastSolvedDate).toBeNull();
    expect(stats.byDifficulty.easy).toMatchObject({
      available: 0,
      completed: 0,
      inProgress: 0,
      completionRate: 0,
      avgScorePct: null,
      avgSeconds: null,
      fastestSeconds: null,
      bestScore: null,
      avgChecks: null,
      avgReveals: null,
    });
    expect(stats.weekendTrend).toEqual([]);
    expect(stats.bestWeekend).toBeNull();
    expect(stats.favoriteWeekday).toBeNull();
    expect(stats.weekdayActivity.map((d) => d.count)).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(stats.scoreTiers.map((t) => [t.id, t.count, t.pct])).toEqual([
      ['perfect', 0, 0],
      ['excellent', 0, 0],
      ['solid', 0, 0],
      ['assisted', 0, 0],
    ]);
  });

  it('aggregates performance, tiers, time, weekdays, weekend trend, and penalties', () => {
    const manifest: PuzzleManifest = {
      latestDate: '2027-01-02',
      days: {
        '2026-12-25': {
          easy: { file: 'e25.json', width: 5, height: 5, wordCount: 8, letterCount: 21 },
        },
        '2026-12-26': {
          medium: { file: 'm26.json', width: 8, height: 8, wordCount: 16, letterCount: 51 },
        },
        '2026-12-27': {
          hard: { file: 'h27.json', width: 11, height: 11, wordCount: 24, letterCount: 96 },
        },
        '2027-01-01': {
          easy: { file: 'e1.json', width: 5, height: 5, wordCount: 8, letterCount: 21 },
        },
        '2027-01-02': {
          medium: { file: 'm2.json', width: 8, height: 8, wordCount: 16, letterCount: 51 },
        },
      },
    };

    const saved: Record<string, SavedPuzzleState> = {
      '2026-12-25:easy': completedPuzzle('2026-12-25', 'easy', 25, 25, 21, {
        elapsedSeconds: 120,
        completedAt: '2026-12-25T10:00:00',
        updatedAt: '2026-12-25T10:00:00',
      }),
      '2026-12-26:medium': completedPuzzle('2026-12-26', 'medium', 45, 50, 51, {
        checksUsed: 2,
        revealsUsed: 1,
        checkWrongCount: 2,
        checkPenalty: 1,
        revealPenalty: 1,
        elapsedSeconds: 240,
        completedAt: '2026-12-26T11:00:00',
        updatedAt: '2026-12-26T11:00:00',
      }),
      '2026-12-27:hard': completedPuzzle('2026-12-27', 'hard', 70, 100, 96, {
        checksUsed: 3,
        revealsUsed: 0,
        checkWrongCount: 2,
        checkPenalty: 1,
        elapsedSeconds: 0,
        completedAt: '2026-12-27T12:00:00',
        updatedAt: '2026-12-27T12:00:00',
      }),
      '2027-01-01:easy': {
        ...completedPuzzle('2027-01-01', 'easy', 25, 25, 21, {
          elapsedSeconds: 60,
          updatedAt: '2027-01-01T12:00:00',
        }),
        status: 'in_progress',
        completedAt: undefined,
        cells: {
          '0,0': { value: 'Ă', status: 'normal' },
          '0,1': { value: 'A', status: 'normal' },
        },
      },
      '2027-01-02:medium': completedPuzzle('2027-01-02', 'medium', 40, 50, 51, {
        checksUsed: 5,
        revealsUsed: 2,
        checkWrongCount: 4,
        checkPenalty: 2,
        revealPenalty: 2,
        elapsedSeconds: 300,
        completedAt: '2027-01-02T23:00:00',
        updatedAt: '2027-01-02T23:00:00',
      }),
    };

    const stats = computeDetailedStats(
      saved,
      manifest,
      localNow(2027, 1, 3),
    );

    expect(stats.completedCount).toBe(4);
    expect(stats.inProgressCount).toBe(1);
    expect(stats.availableCount).toBe(5);
    expect(stats.archiveProgressPct).toBe(80);
    expect(stats.totalPoints).toBe(180);
    expect(stats.totalMaxPointsOfCompleted).toBe(225);
    expect(stats.averageScorePct).toBe(85);
    expect(stats.perfectScoreCount).toBe(1);
    expect(stats.noRevealsCount).toBe(2);
    expect(stats.pureSolveCount).toBe(1);
    expect(stats.totalElapsedSeconds).toBe(720);
    expect(stats.completedElapsedSeconds).toBe(660);
    expect(stats.averageElapsedSeconds).toBe(220);
    expect(stats.totalLettersFilled).toBe(221);
    expect(stats.totalDiacriticsFilled).toBe(5);
    expect(stats.totalChecksUsed).toBe(10);
    expect(stats.totalRevealsUsed).toBe(3);
    expect(stats.avgChecksPerCompleted).toBe(2.5);
    expect(stats.avgRevealsPerCompleted).toBe(0.8);
    expect(stats.totalCheckPenalty).toBe(4);
    expect(stats.totalRevealPenalty).toBe(3);
    expect(stats.currentStreak).toBe(2);
    expect(stats.longestStreak).toBe(2);
    expect(stats.activeWeekends).toBe(2);
    expect(stats.perfectWeekends).toBe(1);
    expect(stats.firstSolvedDate).toBe('2026-12-25');
    expect(stats.lastSolvedDate).toBe('2027-01-02');

    expect(stats.byDifficulty.easy).toMatchObject({
      available: 2,
      completed: 1,
      inProgress: 1,
      completionRate: 50,
      totalPoints: 25,
      totalMaxPoints: 25,
      avgScorePct: 100,
      avgSeconds: 120,
      fastestSeconds: 120,
      fastestDate: '2026-12-25',
      bestScore: 25,
      bestScoreMax: 25,
      bestScoreDate: '2026-12-25',
      perfectCount: 1,
      noRevealsCount: 1,
      avgChecks: 0,
      avgReveals: 0,
    });
    expect(stats.byDifficulty.medium).toMatchObject({
      available: 2,
      completed: 2,
      inProgress: 0,
      completionRate: 100,
      totalPoints: 85,
      totalMaxPoints: 100,
      avgScorePct: 85,
      avgSeconds: 270,
      fastestSeconds: 240,
      fastestDate: '2026-12-26',
      bestScore: 45,
      bestScoreMax: 50,
      bestScoreDate: '2026-12-26',
      perfectCount: 0,
      noRevealsCount: 0,
      avgChecks: 3.5,
      avgReveals: 1.5,
    });
    expect(stats.byDifficulty.hard).toMatchObject({
      available: 1,
      completed: 1,
      inProgress: 0,
      completionRate: 100,
      totalPoints: 70,
      totalMaxPoints: 100,
      avgScorePct: 70,
      avgSeconds: null,
      fastestSeconds: null,
      fastestDate: null,
      bestScore: 70,
      bestScoreMax: 100,
      bestScoreDate: '2026-12-27',
      perfectCount: 0,
      noRevealsCount: 1,
      avgChecks: 3,
      avgReveals: 0,
    });

    expect(stats.scoreTiers.map((t) => [t.id, t.count, t.pct])).toEqual([
      ['perfect', 1, 25],
      ['excellent', 1, 25],
      ['solid', 1, 25],
      ['assisted', 1, 25],
    ]);
    expect(stats.favoriteWeekday?.longLabel).toBe('Sâmbătă');
    expect(
      stats.weekdayActivity.map((d) => [d.longLabel, d.count]),
    ).toEqual([
      ['Luni', 0],
      ['Marți', 0],
      ['Miercuri', 0],
      ['Joi', 0],
      ['Vineri', 1],
      ['Sâmbătă', 2],
      ['Duminică', 1],
    ]);

    expect(stats.weekendTrend).toEqual([
      {
        cycleFriday: '2026-12-25',
        editionNumber: 1,
        pointsByDifficulty: { easy: 25, medium: 45, hard: 70 },
        totalPoints: 140,
        maxPoints: 175,
        completedCount: 3,
        availableCount: 3,
        statusByDifficulty: {
          easy: 'completed',
          medium: 'completed',
          hard: 'completed',
        },
      },
      {
        cycleFriday: '2027-01-01',
        editionNumber: 2,
        pointsByDifficulty: { easy: 0, medium: 40, hard: 0 },
        totalPoints: 40,
        maxPoints: 75,
        completedCount: 1,
        availableCount: 2,
        statusByDifficulty: {
          easy: 'in_progress',
          medium: 'completed',
          hard: 'unavailable',
        },
      },
    ]);
    expect(stats.bestWeekend).toEqual({
      cycleFriday: '2026-12-25',
      editionNumber: 1,
      points: 140,
      maxPoints: 175,
      completedCount: 3,
    });
  });

  it('gates manifest availability by release time unless previewMode is enabled', () => {
    const manifest: PuzzleManifest = {
      latestDate: '2026-12-27',
      days: {
        '2026-12-25': {
          easy: { file: 'e.json', width: 5, height: 5, wordCount: 8, letterCount: 21 },
        },
        '2026-12-27': {
          hard: { file: 'h.json', width: 11, height: 11, wordCount: 24, letterCount: 96 },
        },
      },
    };
    const now = localNow(2026, 12, 25, 12);

    const normal = computeDetailedStats({}, manifest, now);
    expect(normal.availableCount).toBe(1);
    expect(normal.byDifficulty.easy.available).toBe(1);
    expect(normal.byDifficulty.hard.available).toBe(0);
    expect(normal.weekendTrend).toHaveLength(1);
    expect(normal.weekendTrend[0]).toMatchObject({
      statusByDifficulty: {
        easy: 'unstarted',
        medium: 'unavailable',
        hard: 'unavailable',
      },
      availableCount: 1,
      maxPoints: 25,
    });

    const preview = computeDetailedStats({}, manifest, now, true);
    expect(preview.availableCount).toBe(2);
    expect(preview.byDifficulty.hard.available).toBe(1);
    expect(preview.weekendTrend[0]).toMatchObject({
      statusByDifficulty: {
        easy: 'unstarted',
        medium: 'unavailable',
        hard: 'unstarted',
      },
      availableCount: 2,
      maxPoints: 125,
    });
  });

  it('tracks streak boundaries from active/previous cycle and breaks on gaps', () => {
    const saved: Record<string, SavedPuzzleState> = {
      '2026-12-11:easy': completedPuzzle('2026-12-11', 'easy', 25, 25, 21),
      '2026-12-25:easy': completedPuzzle('2026-12-25', 'easy', 25, 25, 21),
      '2027-01-01:easy': completedPuzzle('2027-01-01', 'easy', 25, 25, 21),
      '2027-01-08:easy': completedPuzzle('2027-01-08', 'easy', 25, 25, 21),
    };

    // Active cycle Jan 15 is empty, so the streak starts from the previous cycle Jan 8.
    const stats = computeDetailedStats(saved, null, localNow(2027, 1, 16));
    expect(stats.longestStreak).toBe(3);
    expect(stats.currentStreak).toBe(3);

    const withActive = computeDetailedStats(
      {
        ...saved,
        '2027-01-15:easy': completedPuzzle('2027-01-15', 'easy', 25, 25, 21),
      },
      null,
      localNow(2027, 1, 16),
    );
    expect(withActive.longestStreak).toBe(4);
    expect(withActive.currentStreak).toBe(4);
  });

  it('breaks best-weekend ties by completed count and keeps only the last 10 editions', () => {
    const weekDates = [
      '2026-10-02',
      '2026-10-09',
      '2026-10-16',
      '2026-10-23',
      '2026-10-30',
      '2026-11-06',
      '2026-11-13',
      '2026-11-20',
      '2026-11-27',
      '2026-12-04',
      '2026-12-11',
      '2026-12-18',
    ];
    const saved: Record<string, SavedPuzzleState> = {};
    for (const date of weekDates) {
      saved[`${date}:easy`] = completedPuzzle(date, 'easy', 25, 25, 21);
    }
    // Second cycle in a tie: two completions totaling 25 pts beats one completion of 25.
    saved['2027-01-01:easy'] = completedPuzzle('2027-01-01', 'easy', 10, 25, 21);
    saved['2027-01-02:medium'] = completedPuzzle('2027-01-02', 'medium', 15, 50, 51);
    saved['2027-01-08:easy'] = completedPuzzle('2027-01-08', 'easy', 25, 25, 21);

    const stats = computeDetailedStats(saved, null, localNow(2027, 1, 10));
    expect(stats.weekendTrend).toHaveLength(10);
    expect(stats.weekendTrend[0].cycleFriday).toBe('2026-10-30');
    expect(stats.weekendTrend[stats.weekendTrend.length - 1].cycleFriday).toBe(
      '2027-01-08',
    );

    // Dec 25 cycle has one completion at 25 pts; Jan 1 cycle has two completions at 25 pts.
    saved['2026-12-25:easy'] = completedPuzzle('2026-12-25', 'easy', 25, 25, 21);
    const tie = computeDetailedStats(saved, null, localNow(2027, 1, 10));
    expect(tie.bestWeekend).toMatchObject({
      cycleFriday: '2027-01-01',
      points: 25,
      completedCount: 2,
    });
  });
});
