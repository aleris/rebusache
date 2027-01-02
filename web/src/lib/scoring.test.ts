import { describe, expect, it } from 'vitest';
import type { Difficulty, SavedPuzzleState } from '../types/puzzle';
import {
  computeCheckWrongPenalty,
  computeDisplayCurrentMax,
  computeExactCurrentMax,
  computeFinalScore,
  computeMaxScore,
  computeRevealPenalty,
  computeScoreBreakdown,
  DIFFICULTIES,
  DIFFICULTY_CONFIG,
  formatScore,
  getCheckWrongUnitPenalty,
  getRevealUnitPenalty,
  isDifficulty,
  migrateSavedPuzzleState,
  resolveLetterCount,
  roundToTenth,
  SCORING_VERSION,
} from './scoring';

function makeV2State(
  overrides: Partial<SavedPuzzleState> = {},
): SavedPuzzleState {
  const difficulty: Difficulty = overrides.difficulty ?? 'easy';
  const maxScore = DIFFICULTY_CONFIG[difficulty].maxScore;
  const letterCount = overrides.letterCount ?? DIFFICULTY_CONFIG[difficulty].typicalLetters;
  return {
    date: '2026-12-25',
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
    elapsedSeconds: 120,
    status: 'in_progress',
    updatedAt: '2026-12-25T10:00:00.000Z',
    ...overrides,
  };
}

function makeCells(count: number, status: 'normal' | 'correct' | 'revealed' | 'wrong' = 'correct') {
  const cells: SavedPuzzleState['cells'] = {};
  for (let i = 0; i < count; i++) {
    cells[`0,${i}`] = { value: 'A', status };
  }
  return cells;
}

describe('fixed 25 / 50 / 100 difficulty configuration', () => {
  it('assigns exact fixed max scores independent of letter count', () => {
    expect(computeMaxScore('easy')).toBe(25);
    expect(computeMaxScore('easy', 21)).toBe(25);
    expect(computeMaxScore('easy', 99)).toBe(25);

    expect(computeMaxScore('medium')).toBe(50);
    expect(computeMaxScore('medium', 50)).toBe(50);
    expect(computeMaxScore('medium', 52)).toBe(50);

    expect(computeMaxScore('hard')).toBe(100);
    expect(computeMaxScore('hard', 94)).toBe(100);
    expect(computeMaxScore('hard', 99)).toBe(100);
  });

  it('resolves letterCount with safe fallbacks for invalid inputs', () => {
    expect(resolveLetterCount('easy', undefined)).toBe(21);
    expect(resolveLetterCount('medium', 0)).toBe(51);
    expect(resolveLetterCount('hard', -5)).toBe(96);
    expect(resolveLetterCount('easy', Number.NaN)).toBe(21);
    expect(resolveLetterCount('medium', Number.POSITIVE_INFINITY)).toBe(51);
    expect(resolveLetterCount('hard', 97.8)).toBe(97);
  });

  it('computes expected per-letter unit penalties across actual archive sizes', () => {
    // Easy (25 pts, 21 letters): 25/42 = 0.595 -> 0.6; 25/21 = 1.19 -> 1.2
    expect(getCheckWrongUnitPenalty('easy', 21)).toBe(0.6);
    expect(getRevealUnitPenalty('easy', 21)).toBe(1.2);

    // Medium (50 pts, 50..52 letters): ~0.5 check, ~1.0 reveal
    for (const n of [50, 51, 52]) {
      expect(getCheckWrongUnitPenalty('medium', n)).toBe(0.5);
      expect(getRevealUnitPenalty('medium', n)).toBe(1);
    }

    // Hard (100 pts, 94..99 letters): 100/94=1.064->1.1, 100/95=1.053->1.1, 100/96..99<=1.042->1
    for (const n of [94, 95]) {
      expect(getCheckWrongUnitPenalty('hard', n)).toBe(0.5);
      expect(getRevealUnitPenalty('hard', n)).toBe(1.1);
    }
    for (const n of [96, 97, 98, 99]) {
      expect(getCheckWrongUnitPenalty('hard', n)).toBe(0.5);
      expect(getRevealUnitPenalty('hard', n)).toBe(1);
    }
  });
});

describe('formatScore & roundToTenth', () => {
  it('rounds cleanly to 1 decimal without floating-point artifacts', () => {
    expect(roundToTenth(0)).toBe(0);
    expect(roundToTenth(-3)).toBe(0);
    expect(roundToTenth(Number.NaN)).toBe(0);
    expect(roundToTenth(0.45)).toBe(0.5);
    expect(roundToTenth(1.05)).toBe(1.1);
    expect(roundToTenth(23.8095238)).toBe(23.8);
    expect(roundToTenth(49.5098039)).toBe(49.5);
    expect(roundToTenth(0.1 + 0.2)).toBe(0.3);
  });

  it('formats Romanian decimals cleanly and omits trailing ,0', () => {
    expect(formatScore(0)).toBe('0');
    expect(formatScore(-0)).toBe('0');
    expect(formatScore(0.04)).toBe('0');
    expect(formatScore(-0.04)).toBe('0');
    expect(formatScore(0.06)).toBe('0,1');
    expect(formatScore(1)).toBe('1');
    expect(formatScore(1.0)).toBe('1');
    expect(formatScore(23.8)).toBe('23,8');
    expect(formatScore(25)).toBe('25');
    expect(formatScore(49.5)).toBe('49,5');
    expect(formatScore(99.99)).toBe('100');
    expect(formatScore(1234)).toBe('1.234');
    expect(formatScore(1234.5)).toBe('1.234,5');
    expect(formatScore(-1.2)).toBe('−1,2');
    expect(formatScore(Number.NaN)).toBe('0');
    expect(formatScore(Number.POSITIVE_INFINITY)).toBe('0');
  });
});

describe('hard requirement: reveal-all with nothing filled always gives 0 points', () => {
  const sampleLetterCounts: Record<Difficulty, number[]> = {
    easy: [7, 13, 17, 19, 21, 23, 25, 29, 31],
    medium: [37, 43, 49, 50, 51, 52, 53, 59, 61],
    hard: [83, 89, 94, 95, 96, 97, 98, 99, 101, 137],
  };

  for (const diff of DIFFICULTIES) {
    it(`gives exact 0 for ${diff} across all tested grid sizes`, () => {
      for (const n of sampleLetterCounts[diff]) {
        expect(computeExactCurrentMax(diff, n, n, 0)).toBe(0);
        expect(computeDisplayCurrentMax(diff, n, n, 0)).toBe(0);
        expect(computeFinalScore(diff, n, n, 0)).toBe(0);

        // Over-revealing or adding extra wrong checks stays floored at 0
        expect(computeExactCurrentMax(diff, n, n + 5, 3)).toBe(0);
        expect(computeDisplayCurrentMax(diff, n, n + 5, 3)).toBe(0);
        expect(computeFinalScore(diff, n, n + 5, 3)).toBe(0);

        // Pure wrong-check saturation (2 * n wrong checks) also hits exact 0
        expect(computeExactCurrentMax(diff, n, 0, 2 * n)).toBe(0);
        expect(computeDisplayCurrentMax(diff, n, 0, 2 * n)).toBe(0);
        expect(computeFinalScore(diff, n, 0, 2 * n)).toBe(0);

        // Mixed saturation: half revealed + remaining in wrong checks = exact 0
        const halfR = Math.floor(n / 2);
        const remW = 2 * (n - halfR);
        expect(computeExactCurrentMax(diff, n, halfR, remW)).toBe(0);
        expect(computeDisplayCurrentMax(diff, n, halfR, remW)).toBe(0);
        expect(computeFinalScore(diff, n, halfR, remW)).toBe(0);
      }
    });
  }
});

describe('intermediary & boundary progression cases', () => {
  it('tracks Easy (25 pts, 21 letters) step-by-step during play and at completion', () => {
    // Zero penalties
    expect(computeDisplayCurrentMax('easy', 21, 0, 0)).toBe(25);
    expect(computeFinalScore('easy', 21, 0, 0)).toBe(25);

    // 1 wrong check: 25 * 41/42 = 24.4047 -> display 24.4, final capped at 24
    expect(computeDisplayCurrentMax('easy', 21, 0, 1)).toBe(24.4);
    expect(computeFinalScore('easy', 21, 0, 1)).toBe(24);

    // 2 wrong checks == 1 reveal: 25 * 40/42 = 23.8095 -> display 23.8, final ceil = 24
    expect(computeDisplayCurrentMax('easy', 21, 0, 2)).toBe(23.8);
    expect(computeFinalScore('easy', 21, 0, 2)).toBe(24);
    expect(computeDisplayCurrentMax('easy', 21, 1, 0)).toBe(23.8);
    expect(computeFinalScore('easy', 21, 1, 0)).toBe(24);

    // 2 reveals: 25 * 38/42 = 22.619 -> display 22.6, final ceil = 23
    expect(computeDisplayCurrentMax('easy', 21, 2, 0)).toBe(22.6);
    expect(computeFinalScore('easy', 21, 2, 0)).toBe(23);

    // 5 reveals (a full 5-letter word): 25 * 32/42 = 19.0476 -> display 19, final ceil = 20
    expect(computeDisplayCurrentMax('easy', 21, 5, 0)).toBe(19);
    expect(computeFinalScore('easy', 21, 5, 0)).toBe(20);

    // 10 reveals: 25 * 22/42 = 13.095 -> display 13.1, final ceil = 14
    expect(computeDisplayCurrentMax('easy', 21, 10, 0)).toBe(13.1);
    expect(computeFinalScore('easy', 21, 10, 0)).toBe(14);

    // 20 of 21 revealed (1 letter solved by player): 25 * 2/42 = 1.190 -> display 1.2, final ceil = 2
    expect(computeDisplayCurrentMax('easy', 21, 20, 0)).toBe(1.2);
    expect(computeFinalScore('easy', 21, 20, 0)).toBe(2);

    // 20 revealed + 1 wrong check: 25 * 1/42 = 0.595 -> display 0.6, final ceil = 1
    expect(computeDisplayCurrentMax('easy', 21, 20, 1)).toBe(0.6);
    expect(computeFinalScore('easy', 21, 20, 1)).toBe(1);

    // 20 revealed + 2 wrong checks -> exact 0
    expect(computeDisplayCurrentMax('easy', 21, 20, 2)).toBe(0);
    expect(computeFinalScore('easy', 21, 20, 2)).toBe(0);

    // 21 revealed -> exact 0
    expect(computeDisplayCurrentMax('easy', 21, 21, 0)).toBe(0);
    expect(computeFinalScore('easy', 21, 21, 0)).toBe(0);
  });

  it('tracks Medium (50 pts) across 50, 51, and 52 letters without erasing single penalties', () => {
    // 50 letters (exact 1 pt/letter, 0.5 pt/check)
    expect(computeDisplayCurrentMax('medium', 50, 0, 1)).toBe(49.5);
    expect(computeFinalScore('medium', 50, 0, 1)).toBe(49); // capped below perfect!
    expect(computeDisplayCurrentMax('medium', 50, 1, 0)).toBe(49);
    expect(computeFinalScore('medium', 50, 1, 0)).toBe(49); // exact integer, NOT 50!
    expect(computeDisplayCurrentMax('medium', 50, 25, 0)).toBe(25);
    expect(computeFinalScore('medium', 50, 25, 0)).toBe(25); // exact integer, NOT 26!
    expect(computeDisplayCurrentMax('medium', 50, 49, 0)).toBe(1);
    expect(computeFinalScore('medium', 50, 49, 0)).toBe(1);
    expect(computeDisplayCurrentMax('medium', 50, 49, 1)).toBe(0.5);
    expect(computeFinalScore('medium', 50, 49, 1)).toBe(1);
    expect(computeFinalScore('medium', 50, 50, 0)).toBe(0);

    // 51 letters (exact 1 reveal = 49.0196 -> capped at 49, NOT 50!)
    expect(computeDisplayCurrentMax('medium', 51, 0, 1)).toBe(49.5);
    expect(computeFinalScore('medium', 51, 0, 1)).toBe(49);
    expect(computeDisplayCurrentMax('medium', 51, 1, 0)).toBe(49);
    expect(computeFinalScore('medium', 51, 1, 0)).toBe(49);
    // 2 reveals: 50 * 49/51 = 48.039 -> ceil = 49
    expect(computeDisplayCurrentMax('medium', 51, 2, 0)).toBe(48);
    expect(computeFinalScore('medium', 51, 2, 0)).toBe(49);
    // 50 of 51 revealed (1 solved): 50/51 = 0.980 -> display 1, final = 1
    expect(computeDisplayCurrentMax('medium', 51, 50, 0)).toBe(1);
    expect(computeFinalScore('medium', 51, 50, 0)).toBe(1);
    expect(computeFinalScore('medium', 51, 51, 0)).toBe(0);

    // 52 letters
    expect(computeDisplayCurrentMax('medium', 52, 0, 1)).toBe(49.5);
    expect(computeFinalScore('medium', 52, 0, 1)).toBe(49);
    expect(computeDisplayCurrentMax('medium', 52, 1, 0)).toBe(49);
    expect(computeFinalScore('medium', 52, 1, 0)).toBe(49);
    expect(computeDisplayCurrentMax('medium', 52, 26, 0)).toBe(25);
    expect(computeFinalScore('medium', 52, 26, 0)).toBe(25); // exact integer!
    expect(computeFinalScore('medium', 52, 51, 0)).toBe(1);
    expect(computeFinalScore('medium', 52, 52, 0)).toBe(0);
  });

  it('tracks Hard (100 pts) across 94, 96, and 99 letters including exact integer boundaries', () => {
    // 96 letters
    expect(computeDisplayCurrentMax('hard', 96, 0, 1)).toBe(99.5);
    expect(computeFinalScore('hard', 96, 0, 1)).toBe(99);
    expect(computeDisplayCurrentMax('hard', 96, 1, 0)).toBe(99);
    expect(computeFinalScore('hard', 96, 1, 0)).toBe(99);
    // 24 reveals = exactly 75.0 (must stay 75, no float-epsilon bump to 76)
    expect(computeDisplayCurrentMax('hard', 96, 24, 0)).toBe(75);
    expect(computeFinalScore('hard', 96, 24, 0)).toBe(75);
    // 48 reveals = exactly 50.0
    expect(computeFinalScore('hard', 96, 48, 0)).toBe(50);
    // 95 reveals + 1 wrong = 100/192 = 0.52 -> display 0.5, final = 1
    expect(computeDisplayCurrentMax('hard', 96, 95, 1)).toBe(0.5);
    expect(computeFinalScore('hard', 96, 95, 1)).toBe(1);
    expect(computeFinalScore('hard', 96, 96, 0)).toBe(0);

    // 94 letters: 47 reveals = exact 50.0
    expect(computeFinalScore('hard', 94, 47, 0)).toBe(50);
    expect(computeFinalScore('hard', 94, 0, 1)).toBe(99);
    expect(computeFinalScore('hard', 94, 94, 0)).toBe(0);

    // 99 letters: 33 reveals = 66.666... -> display 66.7, final = 67
    expect(computeDisplayCurrentMax('hard', 99, 33, 0)).toBe(66.7);
    expect(computeFinalScore('hard', 99, 33, 0)).toBe(67);
    expect(computeDisplayCurrentMax('hard', 99, 98, 1)).toBe(0.5);
    expect(computeFinalScore('hard', 99, 98, 1)).toBe(1);
    expect(computeFinalScore('hard', 99, 99, 0)).toBe(0);
  });

  it('clamps extreme grid sizes so display never fakes full score or zero prematurely', () => {
    // Huge grid: 1 wrong check has exact penalty 0.0125 -> display must still drop to 24.9
    expect(computeDisplayCurrentMax('easy', 1000, 0, 1)).toBe(24.9);
    expect(computeFinalScore('easy', 1000, 0, 1)).toBe(24);

    // Huge grid: 1 half-letter left has exact score 0.0125 -> display must stay at least 0.1 and final 1
    expect(computeDisplayCurrentMax('easy', 1000, 999, 1)).toBe(0.1);
    expect(computeFinalScore('easy', 1000, 999, 1)).toBe(1);

    // Negative / NaN penalty counts sanitize safely to 0
    expect(computeDisplayCurrentMax('medium', 51, -3, -2)).toBe(50);
    expect(computeFinalScore('medium', 51, Number.NaN, -1)).toBe(50);
    expect(computeCheckWrongPenalty('hard', -4, 96)).toBe(0);
    expect(computeRevealPenalty('hard', 0, 96)).toBe(0);
  });

  it('is order-independent: incremental reveals match batch word reveals identically', () => {
    // Revealing 1 letter five times gives the same result as revealing a 5-letter word at once
    const afterBatch = computeDisplayCurrentMax('easy', 21, 5, 2);
    const finalBatch = computeFinalScore('easy', 21, 5, 2);
    expect(afterBatch).toBe(computeDisplayCurrentMax('easy', 21, 1 + 1 + 1 + 1 + 1, 1 + 1));
    expect(finalBatch).toBe(computeFinalScore('easy', 21, 1 + 1 + 1 + 1 + 1, 1 + 1));
  });
});

describe('exhaustive invariants across every (R, W) combination', () => {
  const cases: Array<{ diff: Difficulty; n: number }> = [
    { diff: 'easy', n: 21 },
    { diff: 'medium', n: 50 },
    { diff: 'medium', n: 51 },
    { diff: 'medium', n: 52 },
    { diff: 'hard', n: 94 },
    { diff: 'hard', n: 96 },
    { diff: 'hard', n: 99 },
  ];

  for (const { diff, n } of cases) {
    it(`satisfies bounds, monotonicity, and boundary guarantees for ${diff} (${n} letters)`, () => {
      const maxScore = DIFFICULTY_CONFIG[diff].maxScore;

      // Full sweep over all R = 0..n with W = 0, 1, 2, 5
      for (const w of [0, 1, 2, 5]) {
        let prevDisplay = maxScore + 1;
        let prevFinal = maxScore + 1;

        for (let r = 0; r <= n; r++) {
          const disp = computeDisplayCurrentMax(diff, n, r, w);
          const fin = computeFinalScore(diff, n, r, w);
          const penaltyUnits = 2 * r + w;

          // Bounds & integer check
          expect(disp).toBeGreaterThanOrEqual(0);
          expect(disp).toBeLessThanOrEqual(maxScore);
          expect(fin).toBeGreaterThanOrEqual(0);
          expect(fin).toBeLessThanOrEqual(maxScore);
          expect(Number.isInteger(fin)).toBe(true);

          // Monotonically non-increasing as reveals increase
          expect(disp).toBeLessThanOrEqual(prevDisplay);
          expect(fin).toBeLessThanOrEqual(prevFinal);
          prevDisplay = disp;
          prevFinal = fin;

          // Exact boundary guarantees
          if (penaltyUnits === 0) {
            expect(disp).toBe(maxScore);
            expect(fin).toBe(maxScore);
          } else if (penaltyUnits >= 2 * n) {
            expect(disp).toBe(0);
            expect(fin).toBe(0);
          } else {
            expect(disp).toBeGreaterThanOrEqual(0.1);
            expect(disp).toBeLessThanOrEqual(maxScore - 0.1);
            expect(fin).toBeGreaterThanOrEqual(1);
            expect(fin).toBeLessThanOrEqual(maxScore - 1);
          }
        }
      }

      // Monotonicity over W = 0..2n+2 with R = 0
      let prevDisplayW = maxScore + 1;
      let prevFinalW = maxScore + 1;
      for (let w = 0; w <= 2 * n + 2; w++) {
        const disp = computeDisplayCurrentMax(diff, n, 0, w);
        const fin = computeFinalScore(diff, n, 0, w);
        expect(disp).toBeLessThanOrEqual(prevDisplayW);
        expect(fin).toBeLessThanOrEqual(prevFinalW);
        prevDisplayW = disp;
        prevFinalW = fin;
      }
    });
  }
});

describe('computeScoreBreakdown', () => {
  it('computes untouched in-progress state cleanly', () => {
    const b = computeScoreBreakdown(makeV2State({ difficulty: 'easy', letterCount: 21 }));
    expect(b.totalMax).toBe(25);
    expect(b.currentMax).toBe(25);
    expect(b.projectedFinalScore).toBe(25);
    expect(b.earned).toBe(0);
    expect(b.displayScore).toBe(0);
    expect(b.displayMax).toBe(25);
    expect(b.totalPenalty).toBe(0);
    expect(b.hasPenalty).toBe(false);
    expect(b.isFlooredAtZero).toBe(false);
    expect(b.wasRoundedAtCompletion).toBe(false);
    expect(b.wasCappedBelowPerfect).toBe(false);
  });

  it('computes proportional verified earned score while in progress', () => {
    // 5 verified correct letters on Easy (21L): 25 * 5/21 = 5.952 -> 6
    const state = makeV2State({
      difficulty: 'easy',
      letterCount: 21,
      cells: makeCells(5, 'correct'),
    });
    const b = computeScoreBreakdown(state);
    expect(b.earned).toBe(6);
    expect(b.displayScore).toBe(6);
    expect(b.displayMax).toBe(25);
    expect(b.hasPenalty).toBe(false);
  });

  it('aligns earned === currentMax when all non-revealed letters are verified correct', () => {
    // Easy (21L): 3 revealed, 18 verified correct, 1 wrong check earlier
    const cells = {
      ...makeCells(18, 'correct'),
      '1,0': { value: 'B', status: 'revealed' as const },
      '1,1': { value: 'C', status: 'revealed' as const },
      '1,2': { value: 'D', status: 'revealed' as const },
    };
    const state = makeV2State({
      difficulty: 'easy',
      letterCount: 21,
      revealsUsed: 3,
      checkWrongCount: 1,
      cells,
    });
    const b = computeScoreBreakdown(state);
    // 25 * (42 - 6 - 1)/42 = 25 * 35/42 = 20.833 -> currentMax = 20.8, projectedFinal = 21
    expect(b.currentMax).toBe(20.8);
    expect(b.earned).toBe(20.8);
    expect(b.projectedFinalScore).toBe(21);
  });

  it('floors in-progress earned at 0 when wrong checks outweigh verified letters', () => {
    const state = makeV2State({
      difficulty: 'medium',
      letterCount: 51,
      checkWrongCount: 5,
      cells: makeCells(1, 'correct'),
    });
    const b = computeScoreBreakdown(state);
    expect(b.earned).toBe(0);
    expect(b.currentMax).toBe(47.5);
    expect(b.hasPenalty).toBe(true);
  });

  it('reports rounding up at completion for Easy with 1 reveal (23,8 -> 24)', () => {
    const state = makeV2State({
      difficulty: 'easy',
      letterCount: 21,
      status: 'completed',
      revealsUsed: 1,
      score: 24,
    });
    const b = computeScoreBreakdown(state);
    expect(b.earned).toBe(24);
    expect(b.displayScore).toBe(24);
    expect(b.displayMax).toBe(25);
    expect(b.currentMax).toBe(23.8);
    expect(b.rawTotalPenalty).toBe(1.2);
    expect(b.revealPenalty).toBe(1.2);
    expect(b.totalPenalty).toBe(1);
    expect(b.wasRoundedAtCompletion).toBe(true);
    expect(b.wasCappedBelowPerfect).toBe(false);
  });

  it('flags wasCappedBelowPerfect for 1 wrong check on Medium (49,5 -> 49)', () => {
    const state = makeV2State({
      difficulty: 'medium',
      letterCount: 51,
      status: 'completed',
      checkWrongCount: 1,
      score: 49,
    });
    const b = computeScoreBreakdown(state);
    expect(b.earned).toBe(49);
    expect(b.currentMax).toBe(49.5);
    expect(b.wasRoundedAtCompletion).toBe(true);
    expect(b.wasCappedBelowPerfect).toBe(true);
  });

  it('flags isFlooredAtZero only when penalties exceed 100%, not on exact reveal-all', () => {
    const exactRevealAll = makeV2State({
      difficulty: 'easy',
      letterCount: 21,
      status: 'completed',
      revealsUsed: 21,
      score: 0,
    });
    const b1 = computeScoreBreakdown(exactRevealAll);
    expect(b1.earned).toBe(0);
    expect(b1.currentMax).toBe(0);
    expect(b1.isFlooredAtZero).toBe(false);

    const exceeded = makeV2State({
      difficulty: 'easy',
      letterCount: 21,
      status: 'completed',
      revealsUsed: 21,
      checkWrongCount: 2,
      score: 0,
    });
    const b2 = computeScoreBreakdown(exceeded);
    expect(b2.earned).toBe(0);
    expect(b2.currentMax).toBe(0);
    expect(b2.isFlooredAtZero).toBe(true);
  });
});

describe('migrateSavedPuzzleState (v1 -> v2)', () => {
  it('migrates legacy completed perfect saves across all difficulties', () => {
    const legacyEasy: SavedPuzzleState = {
      date: '2026-12-25',
      difficulty: 'easy',
      cells: makeCells(21, 'correct'),
      score: 126,
      maxScore: 126,
      checksUsed: 0,
      revealsUsed: 0,
      revealedWords: [],
      elapsedSeconds: 90,
      status: 'completed',
      updatedAt: '2026-12-25T10:00:00.000Z',
      completedAt: '2026-12-25T10:01:30.000Z',
    };
    const resEasy = migrateSavedPuzzleState(legacyEasy);
    expect(resEasy.migrated).toBe(true);
    expect(resEasy.state.scoringVersion).toBe(SCORING_VERSION);
    expect(resEasy.state.letterCount).toBe(21);
    expect(resEasy.state.maxScore).toBe(25);
    expect(resEasy.state.score).toBe(25);

    const legacyMed: SavedPuzzleState = {
      ...legacyEasy,
      difficulty: 'medium',
      score: 416,
      maxScore: 416,
    };
    const resMed = migrateSavedPuzzleState(legacyMed);
    expect(resMed.state.letterCount).toBe(52);
    expect(resMed.state.maxScore).toBe(50);
    expect(resMed.state.score).toBe(50);

    const legacyHard: SavedPuzzleState = {
      ...legacyEasy,
      difficulty: 'hard',
      score: 980,
      maxScore: 980,
    };
    const resHard = migrateSavedPuzzleState(legacyHard);
    expect(resHard.state.letterCount).toBe(98);
    expect(resHard.state.maxScore).toBe(100);
    expect(resHard.state.score).toBe(100);
  });

  it('migrates legacy penalized saves and infers missing checkWrongCount from old score', () => {
    // Old Medium (51 letters -> max 408), 2 reveals (-16) + 3 wrong checks (-12) -> score 380
    // Omit checkWrongCount and checkPenalty to simulate earliest save format
    const legacy: SavedPuzzleState = {
      date: '2026-12-26',
      difficulty: 'medium',
      cells: makeCells(51, 'correct'),
      score: 380,
      maxScore: 408,
      checksUsed: 2,
      revealsUsed: 2,
      revealedWords: [],
      elapsedSeconds: 300,
      status: 'completed',
      updatedAt: '2026-12-26T10:00:00.000Z',
    };
    const { state, migrated } = migrateSavedPuzzleState(legacy);
    expect(migrated).toBe(true);
    expect(state.letterCount).toBe(51);
    expect(state.checkWrongCount).toBe(3);
    expect(state.revealsUsed).toBe(2);
    expect(state.maxScore).toBe(50);
    // 50 * (102 - 4 - 3) / 102 = 46.568 -> ceil = 47
    expect(state.score).toBe(47);
  });

  it('migrates legacy reveal-all save to exact 0', () => {
    const legacyRevealAll: SavedPuzzleState = {
      date: '2026-12-25',
      difficulty: 'easy',
      cells: makeCells(21, 'revealed'),
      score: 0,
      maxScore: 126,
      checksUsed: 0,
      revealsUsed: 21,
      revealedWords: [],
      elapsedSeconds: 45,
      status: 'completed',
      updatedAt: '2026-12-25T10:00:00.000Z',
    };
    const { state } = migrateSavedPuzzleState(legacyRevealAll);
    expect(state.maxScore).toBe(25);
    expect(state.score).toBe(0);
  });

  it('migrates legacy in-progress save to 1-decimal currentMax', () => {
    const legacyInProgress: SavedPuzzleState = {
      date: '2026-12-25',
      difficulty: 'easy',
      cells: makeCells(5, 'normal'),
      score: 123, // 1 wrong check (-3)
      maxScore: 126,
      checksUsed: 1,
      revealsUsed: 0,
      checkWrongCount: 1,
      checkPenalty: 3,
      revealPenalty: 0,
      revealedWords: [],
      elapsedSeconds: 60,
      status: 'in_progress',
      updatedAt: '2026-12-25T10:00:00.000Z',
    };
    const { state } = migrateSavedPuzzleState(legacyInProgress);
    expect(state.maxScore).toBe(25);
    expect(state.score).toBe(24.4);
    expect(state.checkPenalty).toBe(0.6);
  });

  it('falls back to proportional ratio if legacy completed save has reduced score without counts', () => {
    const legacyNoCounts: SavedPuzzleState = {
      date: '2026-12-27',
      difficulty: 'hard',
      cells: makeCells(96, 'correct'),
      score: 720, // 75% of 960, but counts were wiped/missing
      maxScore: 960,
      checksUsed: 0,
      revealsUsed: 0,
      revealedWords: [],
      elapsedSeconds: 500,
      status: 'completed',
      updatedAt: '2026-12-27T10:00:00.000Z',
    };
    const { state } = migrateSavedPuzzleState(legacyNoCounts);
    expect(state.maxScore).toBe(100);
    expect(state.score).toBe(75);
  });

  it('is idempotent on already-migrated v2 saves and refines missing letterCount when opened', () => {
    const v2 = makeV2State({
      difficulty: 'medium',
      letterCount: 51,
      revealsUsed: 1,
      score: 49,
    });
    const first = migrateSavedPuzzleState(v2);
    expect(first.migrated).toBe(false);
    expect(first.state).toBe(v2);

    // Opening a puzzle whose actual letter count is 52 updates in-progress letterCount
    const refined = migrateSavedPuzzleState(v2, 52);
    expect(refined.migrated).toBe(true);
    expect(refined.state.letterCount).toBe(52);
    expect(refined.state.score).toBe(49);

    // Completed v2 state preserves its finalized score even when letterCount is refined
    const completedV2 = makeV2State({
      difficulty: 'medium',
      letterCount: 51,
      status: 'completed',
      revealsUsed: 1,
      score: 49,
    });
    const refinedCompleted = migrateSavedPuzzleState(completedV2, 52);
    expect(refinedCompleted.state.letterCount).toBe(52);
    expect(refinedCompleted.state.score).toBe(49);
  });
});

describe('scoring edge cases', () => {
  it('recognizes only the supported difficulty identifiers', () => {
    expect(isDifficulty('easy')).toBe(true);
    expect(isDifficulty('medium')).toBe(true);
    expect(isDifficulty('hard')).toBe(true);
    expect(isDifficulty('expert')).toBe(false);
    expect(isDifficulty('')).toBe(false);
    expect(isDifficulty(undefined)).toBe(false);
  });

  it('floors penalties at the minimum 0.1 on very large grids', () => {
    expect(computeCheckWrongPenalty('easy', 1, 10_000)).toBe(0.1);
    expect(computeRevealPenalty('easy', 1, 10_000)).toBe(0.1);
    expect(getCheckWrongUnitPenalty('easy', 10_000)).toBe(0.1);
    expect(getRevealUnitPenalty('easy', 10_000)).toBe(0.1);
  });

  it('falls back to the recorded score when penalty counts are absent', () => {
    const state = makeV2State({
      difficulty: 'easy',
      letterCount: 21,
      score: 10,
      cells: makeCells(5, 'correct'),
    });
    const b = computeScoreBreakdown(state);
    expect(b.exactCurrentMax).toBe(10);
    expect(b.currentMax).toBe(10);
    expect(b.projectedFinalScore).toBe(10);
    expect(b.hasPenalty).toBe(true);
    expect(b.rawTotalPenalty).toBe(15);
    expect(b.totalPenalty).toBe(15);
    expect(b.earned).toBe(6);
    expect(b.isFlooredAtZero).toBe(false);
  });

  it('treats a zero recorded score without counts as zero without flagging over-penalty', () => {
    const inProgress = computeScoreBreakdown(
      makeV2State({
        difficulty: 'easy',
        letterCount: 21,
        score: 0,
        cells: makeCells(1, 'correct'),
      }),
    );
    expect(inProgress.exactCurrentMax).toBe(0);
    expect(inProgress.currentMax).toBe(0);
    expect(inProgress.projectedFinalScore).toBe(0);
    expect(inProgress.earned).toBe(0);
    expect(inProgress.rawTotalPenalty).toBe(25);
    expect(inProgress.isFlooredAtZero).toBe(false);

    const completed = computeScoreBreakdown(
      makeV2State({
        difficulty: 'easy',
        letterCount: 21,
        score: 0,
        status: 'completed',
      }),
    );
    expect(completed.earned).toBe(0);
    expect(completed.totalPenalty).toBe(25);
    expect(completed.wasRoundedAtCompletion).toBe(false);
  });

  it('clamps a recorded score above the maximum on completion', () => {
    const completed = computeScoreBreakdown(
      makeV2State({
        difficulty: 'easy',
        letterCount: 21,
        score: 99,
        status: 'completed',
      }),
    );
    expect(completed.earned).toBe(25);
    expect(completed.totalPenalty).toBe(0);
  });

  it('migrates legacy in-progress saves passed directly to computeScoreBreakdown', () => {
    const legacy = {
      ...makeV2State({
        difficulty: 'easy',
        letterCount: 21,
        score: 123,
        status: 'in_progress',
        revealsUsed: 0,
        checkWrongCount: 1,
        cells: makeCells(5, 'normal'),
      }),
      scoringVersion: undefined,
      maxScore: 126,
    };
    const b = computeScoreBreakdown(legacy);
    expect(b.totalMax).toBe(25);
    expect(b.letterCount).toBe(21);
    expect(b.currentMax).toBe(24.4);
    expect(b.checkWrongCount).toBe(1);
    expect(b.hasPenalty).toBe(true);
    expect(b.isCompleted).toBe(false);
  });

  it('honors a known letter count override in breakdown calculation', () => {
    const state = makeV2State({
      difficulty: 'easy',
      letterCount: 21,
      revealsUsed: 1,
      cells: makeCells(20, 'correct'),
      status: 'in_progress',
    });
    const narrow = computeScoreBreakdown(state);
    expect(narrow.letterCount).toBe(21);
    expect(narrow.currentMax).toBe(23.8);

    const wide = computeScoreBreakdown(state, 42);
    expect(wide.letterCount).toBe(42);
    expect(wide.currentMax).toBe(24.4);
    expect(wide.revealUnitPenalty).toBe(0.6);
    expect(wide.earned).toBe(11.9);
  });

  it('leaves unknown difficulty states untouched during migration', () => {
    const unknown = {
      ...makeV2State({ difficulty: 'easy' }),
      difficulty: 'expert' as Difficulty,
    };
    const result = migrateSavedPuzzleState(unknown);
    expect(result.migrated).toBe(false);
    expect(result.state).toBe(unknown);
  });
});
