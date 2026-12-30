import type {
  Difficulty,
  PuzzleManifest,
  SavedPuzzleState,
} from '../types/puzzle';
import {
  computeMaxScore,
  computeScoreBreakdown,
  DIFFICULTIES,
  roundToTenth,
} from './scoring';
import {
  getActiveCycleFriday,
  getCycleAnchorFriday,
  getEditionNumber,
  getPreviousCycleFriday,
  getWeekendReleaseDates,
  isPuzzleReleased,
} from './schedule';
import { getLocalIsoDate, RO_DIACRITICS } from './romanian';

const DIACRITIC_SET = new Set<string>(RO_DIACRITICS);

export interface DifficultyStats {
  difficulty: Difficulty;
  completed: number;
  inProgress: number;
  available: number;
  completionRate: number;
  totalPoints: number;
  totalMaxPoints: number;
  avgScorePct: number | null;
  avgSeconds: number | null;
  fastestSeconds: number | null;
  fastestDate: string | null;
  bestScore: number | null;
  bestScoreMax: number | null;
  bestScoreDate: string | null;
  perfectCount: number;
  noRevealsCount: number;
  avgChecks: number | null;
  avgReveals: number | null;
}

export interface WeekendTrendEntry {
  cycleFriday: string;
  editionNumber: number;
  pointsByDifficulty: Record<Difficulty, number>;
  totalPoints: number;
  maxPoints: number;
  completedCount: number;
  availableCount: number;
  statusByDifficulty: Record<
    Difficulty,
    'completed' | 'in_progress' | 'unstarted' | 'unavailable'
  >;
}

export interface ScoreTierBucket {
  id: 'perfect' | 'excellent' | 'solid' | 'assisted';
  label: string;
  rangeLabel: string;
  count: number;
  pct: number;
}

export interface WeekdayActivity {
  /** 0 = Monday ... 6 = Sunday */
  dayIndex: number;
  shortLabel: string;
  longLabel: string;
  count: number;
}

export interface BestWeekendRecord {
  cycleFriday: string;
  editionNumber: number;
  points: number;
  maxPoints: number;
  completedCount: number;
}

export interface DetailedStats {
  completedCount: number;
  inProgressCount: number;
  availableCount: number;
  archiveProgressPct: number;
  totalPoints: number;
  totalMaxPointsOfCompleted: number;
  averageScorePct: number | null;
  currentStreak: number;
  longestStreak: number;
  activeWeekends: number;
  perfectWeekends: number;
  perfectScoreCount: number;
  noRevealsCount: number;
  pureSolveCount: number;
  totalElapsedSeconds: number;
  completedElapsedSeconds: number;
  averageElapsedSeconds: number | null;
  totalLettersFilled: number;
  totalDiacriticsFilled: number;
  totalChecksUsed: number;
  totalRevealsUsed: number;
  avgChecksPerCompleted: number | null;
  avgRevealsPerCompleted: number | null;
  totalCheckPenalty: number;
  totalRevealPenalty: number;
  firstSolvedDate: string | null;
  lastSolvedDate: string | null;
  byDifficulty: Record<Difficulty, DifficultyStats>;
  weekendTrend: WeekendTrendEntry[];
  scoreTiers: ScoreTierBucket[];
  weekdayActivity: WeekdayActivity[];
  favoriteWeekday: WeekdayActivity | null;
  bestWeekend: BestWeekendRecord | null;
}

const WEEKDAY_META: Array<{ shortLabel: string; longLabel: string }> = [
  { shortLabel: 'Lu', longLabel: 'Luni' },
  { shortLabel: 'Ma', longLabel: 'Marți' },
  { shortLabel: 'Mi', longLabel: 'Miercuri' },
  { shortLabel: 'Jo', longLabel: 'Joi' },
  { shortLabel: 'Vi', longLabel: 'Vineri' },
  { shortLabel: 'Sâ', longLabel: 'Sâmbătă' },
  { shortLabel: 'Du', longLabel: 'Duminică' },
];

function getCompletedTimestamp(state: SavedPuzzleState): number | null {
  for (const candidate of [state.completedAt, state.updatedAt]) {
    if (!candidate) continue;
    const timestamp = Date.parse(candidate);
    if (!Number.isNaN(timestamp)) return timestamp;
  }
  return null;
}

function createEmptyDifficultyStats(difficulty: Difficulty): DifficultyStats {
  return {
    difficulty,
    completed: 0,
    inProgress: 0,
    available: 0,
    completionRate: 0,
    totalPoints: 0,
    totalMaxPoints: 0,
    avgScorePct: null,
    avgSeconds: null,
    fastestSeconds: null,
    fastestDate: null,
    bestScore: null,
    bestScoreMax: null,
    bestScoreDate: null,
    perfectCount: 0,
    noRevealsCount: 0,
    avgChecks: null,
    avgReveals: null,
  };
}

/** Formats cumulative time cleanly: "45s", "14m 20s", "2h 15m". */
export function formatTotalDuration(totalSeconds: number): string {
  const secs = Math.max(0, Math.round(totalSeconds));
  if (secs === 0) return '0m';
  const hours = Math.floor(secs / 3600);
  const mins = Math.floor((secs % 3600) / 60);
  const remSecs = secs % 60;
  if (hours > 0) {
    return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  }
  if (mins > 0) {
    return remSecs > 0 ? `${mins}m ${remSecs}s` : `${mins}m`;
  }
  return `${remSecs}s`;
}

export function formatRoNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value);
  if (rounded === 0) return '0';
  const sign = rounded < 0 ? '−' : '';
  const digits = Math.abs(rounded).toString();
  return `${sign}${digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}

/**
 * Formats large cumulative counters compactly once they reach `threshold` (default 10.000):
 * - < 10.000 -> exact Romanian integer ("9.999")
 * - 10.000..99.949 -> 1 decimal with `k`, omitting `,0` ("10k", "12,5k", "99,9k")
 * - 99.950..999.499 -> whole `k` ("100k", "156k")
 * - >= 999.500 -> `M` ("1M", "1,2M", "12,5M", "125M")
 */
export function formatCompactRoNumber(
  value: number,
  threshold = 10_000,
): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value);
  if (rounded === 0) return '0';
  const sign = rounded < 0 ? '−' : '';
  const abs = Math.abs(rounded);

  if (abs < threshold) {
    return formatRoNumber(rounded);
  }

  if (abs < 999_500) {
    if (abs < 99_950) {
      const kTenths = Math.round(abs / 100); // tenths of a thousand
      const whole = Math.floor(kTenths / 10);
      const tenth = kTenths % 10;
      return tenth > 0 ? `${sign}${whole},${tenth}k` : `${sign}${whole}k`;
    }
    return `${sign}${Math.round(abs / 1_000)}k`;
  }

  if (abs < 99_950_000) {
    const mTenths = Math.round(abs / 100_000);
    const whole = Math.floor(mTenths / 10);
    const tenth = mTenths % 10;
    return tenth > 0 ? `${sign}${whole},${tenth}M` : `${sign}${whole}M`;
  }

  const millions = Math.round(abs / 1_000_000);
  const wholeStr = millions.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${sign}${wholeStr}M`;
}

export function computeDetailedStats(
  savedMap: Record<string, SavedPuzzleState>,
  manifest: PuzzleManifest | null,
  now: Date,
  previewMode = false,
): DetailedStats {
  const byDifficulty: Record<Difficulty, DifficultyStats> = {
    easy: createEmptyDifficultyStats('easy'),
    medium: createEmptyDifficultyStats('medium'),
    hard: createEmptyDifficultyStats('hard'),
  };

  // Accumulators per difficulty
  const diffScorePctSum: Record<Difficulty, number> = { easy: 0, medium: 0, hard: 0 };
  const diffTimedCount: Record<Difficulty, number> = { easy: 0, medium: 0, hard: 0 };
  const diffTimedSum: Record<Difficulty, number> = { easy: 0, medium: 0, hard: 0 };
  const diffChecksSum: Record<Difficulty, number> = { easy: 0, medium: 0, hard: 0 };
  const diffRevealsSum: Record<Difficulty, number> = { easy: 0, medium: 0, hard: 0 };

  let completedCount = 0;
  let inProgressCount = 0;
  let totalPoints = 0;
  let totalMaxPointsOfCompleted = 0;
  let scorePctSum = 0;
  let perfectScoreCount = 0;
  let noRevealsCount = 0;
  let pureSolveCount = 0;
  let totalElapsedSeconds = 0;
  let completedElapsedSeconds = 0;
  let timedCompletedCount = 0;
  let totalLettersFilled = 0;
  let totalDiacriticsFilled = 0;
  let totalChecksUsed = 0;
  let totalRevealsUsed = 0;
  let totalCheckPenalty = 0;
  let totalRevealPenalty = 0;
  let firstSolvedTimestamp = Infinity;
  let lastSolvedTimestamp = -Infinity;
  let firstSolvedDate: string | null = null;
  let lastSolvedDate: string | null = null;

  const tierCounts = {
    perfect: 0,
    excellent: 0,
    solid: 0,
    assisted: 0,
  };

  const weekdayCounts = [0, 0, 0, 0, 0, 0, 0];
  const completedByCycle = new Map<string, Set<Difficulty>>();
  const allCyclesSet = new Set<string>();

  // Gather released puzzles from manifest
  let availableCount = 0;
  if (manifest) {
    for (const [date, entries] of Object.entries(manifest.days)) {
      if (!previewMode && !isPuzzleReleased(date, now)) continue;
      for (const diff of DIFFICULTIES) {
        if (!entries[diff]) continue;
        availableCount++;
        byDifficulty[diff].available++;
        allCyclesSet.add(getCycleAnchorFriday(date));
      }
    }
  }

  for (const state of Object.values(savedMap)) {
    const filledValues = Object.values(state.cells ?? {})
      .map((c) => c.value)
      .filter(Boolean);
    const hasProgress = filledValues.length > 0;
    const elapsed = Math.max(0, state.elapsedSeconds ?? 0);

    if (hasProgress || state.status === 'completed') {
      totalElapsedSeconds += elapsed;
      totalLettersFilled += filledValues.length;
      for (const ch of filledValues) {
        if (DIACRITIC_SET.has(ch)) {
          totalDiacriticsFilled++;
        }
      }
    }

    const cycleFriday = getCycleAnchorFriday(state.date);
    if (state.status === 'completed' || hasProgress) {
      allCyclesSet.add(cycleFriday);
    }

    const diffStats = byDifficulty[state.difficulty];

    if (state.status === 'completed') {
      completedCount++;
      diffStats.completed++;

      const score = Math.max(0, state.score ?? 0);
      const maxScore = Math.max(0, state.maxScore ?? 0);
      totalPoints += score;
      totalMaxPointsOfCompleted += maxScore;
      diffStats.totalPoints += score;
      diffStats.totalMaxPoints += maxScore;

      const pct = maxScore > 0 ? Math.min(100, (score / maxScore) * 100) : 100;
      scorePctSum += pct;
      diffScorePctSum[state.difficulty] += pct;

      const checks = Math.max(0, state.checksUsed ?? 0);
      const reveals = Math.max(0, state.revealsUsed ?? 0);
      totalChecksUsed += checks;
      totalRevealsUsed += reveals;
      diffChecksSum[state.difficulty] += checks;
      diffRevealsSum[state.difficulty] += reveals;

      const breakdown = computeScoreBreakdown(state);
      totalCheckPenalty = roundToTenth(totalCheckPenalty + breakdown.checkPenalty);
      totalRevealPenalty = roundToTenth(totalRevealPenalty + breakdown.revealPenalty);

      const isPerfect = maxScore > 0 && score >= maxScore;
      if (isPerfect) {
        perfectScoreCount++;
        diffStats.perfectCount++;
        tierCounts.perfect++;
      } else if (pct >= 90) {
        tierCounts.excellent++;
      } else if (pct >= 75) {
        tierCounts.solid++;
      } else {
        tierCounts.assisted++;
      }

      if (reveals === 0) {
        noRevealsCount++;
        diffStats.noRevealsCount++;
        if (checks === 0) {
          pureSolveCount++;
        }
      }

      if (elapsed > 0) {
        completedElapsedSeconds += elapsed;
        timedCompletedCount++;
        diffTimedCount[state.difficulty]++;
        diffTimedSum[state.difficulty] += elapsed;
        if (
          diffStats.fastestSeconds === null ||
          elapsed < diffStats.fastestSeconds
        ) {
          diffStats.fastestSeconds = elapsed;
          diffStats.fastestDate = state.date;
        }
      }

      if (diffStats.bestScore === null || score > diffStats.bestScore) {
        diffStats.bestScore = score;
        diffStats.bestScoreMax = maxScore;
        diffStats.bestScoreDate = state.date;
      }

      let cycleDiffs = completedByCycle.get(cycleFriday);
      if (!cycleDiffs) {
        cycleDiffs = new Set<Difficulty>();
        completedByCycle.set(cycleFriday, cycleDiffs);
      }
      cycleDiffs.add(state.difficulty);

      const completedTimestamp = getCompletedTimestamp(state);
      if (completedTimestamp !== null) {
        const dt = new Date(completedTimestamp);
        const mondayIdx = (dt.getDay() + 6) % 7;
        weekdayCounts[mondayIdx]++;

        if (completedTimestamp < firstSolvedTimestamp) {
          firstSolvedTimestamp = completedTimestamp;
          firstSolvedDate = getLocalIsoDate(dt);
        }
        if (completedTimestamp > lastSolvedTimestamp) {
          lastSolvedTimestamp = completedTimestamp;
          lastSolvedDate = getLocalIsoDate(dt);
        }
      }
    } else if (hasProgress) {
      inProgressCount++;
      diffStats.inProgress++;
    }
  }

  // Finalize per-difficulty averages
  for (const diff of DIFFICULTIES) {
    const d = byDifficulty[diff];
    d.completionRate =
      d.available > 0 ? Math.min(100, Math.round((d.completed / d.available) * 100)) : 0;
    if (d.completed > 0) {
      d.avgScorePct = Math.round(diffScorePctSum[diff] / d.completed);
      d.avgChecks = Number((diffChecksSum[diff] / d.completed).toFixed(1));
      d.avgReveals = Number((diffRevealsSum[diff] / d.completed).toFixed(1));
    }
    if (diffTimedCount[diff] > 0) {
      d.avgSeconds = Math.round(diffTimedSum[diff] / diffTimedCount[diff]);
    }
  }

  // Streaks (longest and current)
  const sortedCompletedCycles = [...completedByCycle.keys()].sort();
  let longestStreak = 0;
  let runningStreak = 0;
  let previousCycle: string | null = null;

  for (const cycleFriday of sortedCompletedCycles) {
    if (previousCycle && getPreviousCycleFriday(cycleFriday) === previousCycle) {
      runningStreak++;
    } else {
      runningStreak = 1;
    }
    longestStreak = Math.max(longestStreak, runningStreak);
    previousCycle = cycleFriday;
  }

  const activeCycleFriday = getActiveCycleFriday(now);
  const previousActiveCycle = getPreviousCycleFriday(activeCycleFriday);
  let currentStreak = 0;
  let streakCursor: string | null = null;
  if (completedByCycle.has(activeCycleFriday)) {
    streakCursor = activeCycleFriday;
  } else if (completedByCycle.has(previousActiveCycle)) {
    streakCursor = previousActiveCycle;
  }
  while (streakCursor && completedByCycle.has(streakCursor)) {
    currentStreak++;
    streakCursor = getPreviousCycleFriday(streakCursor);
  }

  const perfectWeekends = [...completedByCycle.values()].filter(
    (diffs) => diffs.size === DIFFICULTIES.length,
  ).length;

  // Build chronological weekend trend (last 10 editions)
  const sortedAllCycles = [...allCyclesSet].sort();
  const weekendEntriesAll: WeekendTrendEntry[] = sortedAllCycles.map((cycleFriday) => {
    const dates = getWeekendReleaseDates(cycleFriday);
    const pointsByDifficulty: Record<Difficulty, number> = {
      easy: 0,
      medium: 0,
      hard: 0,
    };
    const statusByDifficulty: WeekendTrendEntry['statusByDifficulty'] = {
      easy: 'unavailable',
      medium: 'unavailable',
      hard: 'unavailable',
    };
    let cycleTotal = 0;
    let cycleMax = 0;
    let cycleCompleted = 0;
    let cycleAvailable = 0;

    for (const diff of DIFFICULTIES) {
      const date = dates[diff];
      const info = manifest?.days[date]?.[diff];
      const released = previewMode || isPuzzleReleased(date, now);
      const saved = savedMap[`${date}:${diff}`];
      const isAvailable = Boolean(info) && released;

      if (isAvailable) {
        cycleAvailable++;
        cycleMax += saved?.maxScore ?? computeMaxScore(diff, info?.letterCount);
      } else if (saved) {
        cycleMax += saved.maxScore;
      }

      if (saved?.status === 'completed') {
        const pts = Math.max(0, saved.score);
        pointsByDifficulty[diff] = pts;
        cycleTotal += pts;
        cycleCompleted++;
        statusByDifficulty[diff] = 'completed';
      } else if (
        saved &&
        Object.values(saved.cells ?? {}).some((c) => Boolean(c.value))
      ) {
        statusByDifficulty[diff] = 'in_progress';
      } else if (isAvailable) {
        statusByDifficulty[diff] = 'unstarted';
      }
    }

    return {
      cycleFriday,
      editionNumber: getEditionNumber(cycleFriday),
      pointsByDifficulty,
      totalPoints: cycleTotal,
      maxPoints: cycleMax,
      completedCount: cycleCompleted,
      availableCount: cycleAvailable,
      statusByDifficulty,
    };
  });

  // Best weekend record across all editions
  let bestWeekend: BestWeekendRecord | null = null;
  for (const entry of weekendEntriesAll) {
    if (entry.completedCount === 0) continue;
    if (
      !bestWeekend ||
      entry.totalPoints > bestWeekend.points ||
      (entry.totalPoints === bestWeekend.points &&
        entry.completedCount > bestWeekend.completedCount)
    ) {
      bestWeekend = {
        cycleFriday: entry.cycleFriday,
        editionNumber: entry.editionNumber,
        points: entry.totalPoints,
        maxPoints: entry.maxPoints,
        completedCount: entry.completedCount,
      };
    }
  }

  const weekendTrend = weekendEntriesAll.slice(-10);

  const scoreTiers: ScoreTierBucket[] = [
    {
      id: 'perfect',
      label: 'Perfect',
      rangeLabel: '100%',
      count: tierCounts.perfect,
      pct: completedCount > 0 ? Math.round((tierCounts.perfect / completedCount) * 100) : 0,
    },
    {
      id: 'excellent',
      label: 'Excelent',
      rangeLabel: '90–99%',
      count: tierCounts.excellent,
      pct: completedCount > 0 ? Math.round((tierCounts.excellent / completedCount) * 100) : 0,
    },
    {
      id: 'solid',
      label: 'Solid',
      rangeLabel: '75–89%',
      count: tierCounts.solid,
      pct: completedCount > 0 ? Math.round((tierCounts.solid / completedCount) * 100) : 0,
    },
    {
      id: 'assisted',
      label: 'Cu indicii',
      rangeLabel: '< 75%',
      count: tierCounts.assisted,
      pct: completedCount > 0 ? Math.round((tierCounts.assisted / completedCount) * 100) : 0,
    },
  ];

  const weekdayActivity: WeekdayActivity[] = WEEKDAY_META.map((meta, idx) => ({
    dayIndex: idx,
    shortLabel: meta.shortLabel,
    longLabel: meta.longLabel,
    count: weekdayCounts[idx],
  }));

  let favoriteWeekday: WeekdayActivity | null = null;
  for (const item of weekdayActivity) {
    if (item.count > 0 && (!favoriteWeekday || item.count > favoriteWeekday.count)) {
      favoriteWeekday = item;
    }
  }

  return {
    completedCount,
    inProgressCount,
    availableCount,
    archiveProgressPct:
      availableCount > 0
        ? Math.min(100, Math.round((completedCount / availableCount) * 100))
        : 0,
    totalPoints,
    totalMaxPointsOfCompleted,
    averageScorePct:
      completedCount > 0 ? Math.round(scorePctSum / completedCount) : null,
    currentStreak,
    longestStreak,
    activeWeekends: completedByCycle.size,
    perfectWeekends,
    perfectScoreCount,
    noRevealsCount,
    pureSolveCount,
    totalElapsedSeconds,
    completedElapsedSeconds,
    averageElapsedSeconds:
      timedCompletedCount > 0
        ? Math.round(completedElapsedSeconds / timedCompletedCount)
        : null,
    totalLettersFilled,
    totalDiacriticsFilled,
    totalChecksUsed,
    totalRevealsUsed,
    avgChecksPerCompleted:
      completedCount > 0
        ? Number((totalChecksUsed / completedCount).toFixed(1))
        : null,
    avgRevealsPerCompleted:
      completedCount > 0
        ? Number((totalRevealsUsed / completedCount).toFixed(1))
        : null,
    totalCheckPenalty,
    totalRevealPenalty,
    firstSolvedDate,
    lastSolvedDate,
    byDifficulty,
    weekendTrend,
    scoreTiers,
    weekdayActivity,
    favoriteWeekday,
    bestWeekend,
  };
}
