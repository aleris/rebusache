import { describe, expect, it } from 'vitest';
import type { PuzzleManifest } from '../types/puzzle';
import {
  DIFFICULTY_RELEASE_DAY_RO,
  EDITION_SERIES_START_FRIDAY,
  getActiveCycleFriday,
  getCompactReleaseCountdown,
  getCycleAnchorFriday,
  getEditionNumber,
  getNextPuzzleRelease,
  getPreviousCycleFriday,
  getRelativeReleaseStatus,
  getReleaseCutoffDate,
  getReleaseDateForDifficulty,
  getReleaseTooltipText,
  getRoWeekdayName,
  getScheduledDifficulty,
  getWeekCycleFriday,
  getWeekendReleaseDates,
  hasCycleEntries,
  hasUnreleasedPuzzleInCycle,
  isPuzzleReleased,
  resolveDisplayCycleFriday,
} from './schedule';

const localDate = (
  year: number,
  month: number,
  day: number,
  hour = 12,
  minute = 0,
  second = 0,
) => new Date(year, month - 1, day, hour, minute, second, 0);

describe('scheduled difficulty & release weekday mapping', () => {
  it('maps Friday/Saturday/Sunday to easy/medium/hard', () => {
    expect(getScheduledDifficulty('2026-12-25')).toBe('easy');
    expect(getScheduledDifficulty('2026-12-26')).toBe('medium');
    expect(getScheduledDifficulty('2026-12-27')).toBe('hard');
    expect(getScheduledDifficulty('2027-01-01')).toBe('easy');
    expect(getScheduledDifficulty('2026-12-28')).toBeNull();
    expect(getScheduledDifficulty('2026-12-31')).toBeNull();
    expect(getScheduledDifficulty('bad')).toBeNull();
  });

  it('exposes release weekdays in Romanian', () => {
    expect(DIFFICULTY_RELEASE_DAY_RO).toEqual({
      easy: 'vineri',
      medium: 'sâmbătă',
      hard: 'duminică',
    });
  });

  it('computes release dates from a Friday cycle anchor', () => {
    expect(getReleaseDateForDifficulty('2026-12-25', 'easy')).toBe('2026-12-25');
    expect(getReleaseDateForDifficulty('2026-12-25', 'medium')).toBe('2026-12-26');
    expect(getReleaseDateForDifficulty('2026-12-25', 'hard')).toBe('2026-12-27');
    expect(getReleaseDateForDifficulty('bad', 'easy')).toBe('bad');

    // Month and year rollover.
    expect(getWeekendReleaseDates('2026-12-31')).toEqual({
      easy: '2026-12-31',
      medium: '2027-01-01',
      hard: '2027-01-02',
    });
    expect(getWeekendReleaseDates('bad')).toEqual({
      easy: 'bad',
      medium: 'bad',
      hard: 'bad',
    });
  });
});

describe('cycle anchors', () => {
  it('finds the previous cycle Friday', () => {
    expect(getPreviousCycleFriday('2027-01-01')).toBe('2026-12-25');
    expect(getPreviousCycleFriday('2026-12-25')).toBe('2026-12-18');
    expect(getPreviousCycleFriday('bad')).toBe('bad');
  });

  it('anchors each date to its containing weekend Friday', () => {
    expect(getCycleAnchorFriday('2027-01-01')).toBe('2027-01-01');
    expect(getCycleAnchorFriday('2027-01-02')).toBe('2027-01-01');
    expect(getCycleAnchorFriday('2027-01-03')).toBe('2027-01-01');
    expect(getCycleAnchorFriday('2027-01-04')).toBe('2027-01-01');
    expect(getCycleAnchorFriday('2027-01-05')).toBe('2027-01-01');
    expect(getCycleAnchorFriday('2027-01-07')).toBe('2027-01-01');
    expect(getCycleAnchorFriday('bad')).toBe('bad');
  });

  it('anchors the Monday-based week to its Friday', () => {
    expect(getWeekCycleFriday(localDate(2026, 12, 28))).toBe('2027-01-01');
    expect(getWeekCycleFriday(localDate(2026, 12, 31))).toBe('2027-01-01');
    expect(getWeekCycleFriday(localDate(2027, 1, 1))).toBe('2027-01-01');
    expect(getWeekCycleFriday(localDate(2027, 1, 2))).toBe('2027-01-01');
    expect(getWeekCycleFriday(localDate(2027, 1, 3))).toBe('2027-01-01');
  });

  it('selects the active cycle Friday using the 02:00 Friday release gate', () => {
    expect(getActiveCycleFriday(localDate(2027, 1, 1, 1, 59, 59))).toBe('2026-12-25');
    expect(getActiveCycleFriday(localDate(2027, 1, 1, 2, 0, 0))).toBe('2027-01-01');
    expect(getActiveCycleFriday(localDate(2027, 1, 1, 3))).toBe('2027-01-01');
    expect(getActiveCycleFriday(localDate(2027, 1, 2))).toBe('2027-01-01');
    expect(getActiveCycleFriday(localDate(2027, 1, 3))).toBe('2027-01-01');
    expect(getActiveCycleFriday(localDate(2027, 1, 4))).toBe('2027-01-01');
    expect(getActiveCycleFriday(localDate(2026, 12, 31))).toBe('2026-12-25');
  });
});

describe('release gates', () => {
  it('unlocks a puzzle exactly at local 02:00 on its date', () => {
    expect(isPuzzleReleased('2026-12-25', localDate(2026, 12, 25, 1, 59, 59))).toBe(
      false,
    );
    expect(isPuzzleReleased('2026-12-25', localDate(2026, 12, 25, 2, 0, 0))).toBe(
      true,
    );
    expect(isPuzzleReleased('2026-12-25', localDate(2026, 12, 25, 12))).toBe(true);
    expect(isPuzzleReleased('bad', localDate(2026, 12, 25, 12))).toBe(false);
  });

  it('reports whether a weekend cycle still has an unreleased puzzle', () => {
    expect(hasUnreleasedPuzzleInCycle('2026-12-25', localDate(2026, 12, 25, 3))).toBe(
      true,
    );
    expect(hasUnreleasedPuzzleInCycle('2026-12-25', localDate(2026, 12, 27, 3))).toBe(
      false,
    );
    // Monday after the cycle still resolves to that weekend.
    expect(hasUnreleasedPuzzleInCycle('2026-12-28', localDate(2026, 12, 28, 12))).toBe(
      false,
    );
    // Saturday resolves to the new cycle anchored on Friday Jan 1.
    expect(hasUnreleasedPuzzleInCycle('2027-01-02', localDate(2027, 1, 1, 3))).toBe(
      true,
    );
    expect(hasUnreleasedPuzzleInCycle('2027-01-02', localDate(2027, 1, 3, 3))).toBe(
      false,
    );
  });

  it('computes the release cutoff date used to gate the manifest', () => {
    expect(getReleaseCutoffDate(localDate(2027, 1, 2, 1, 59, 59))).toBe('2027-01-01');
    expect(getReleaseCutoffDate(localDate(2027, 1, 2, 2, 0, 0))).toBe('2027-01-02');
  });

  it('finds the next scheduled unreleased puzzle within the next week', () => {
    expect(getNextPuzzleRelease(localDate(2026, 12, 31, 12))).toEqual({
      date: '2027-01-01',
      difficulty: 'easy',
      daysUntil: 1,
    });
    expect(getNextPuzzleRelease(localDate(2027, 1, 1, 1))).toEqual({
      date: '2027-01-01',
      difficulty: 'easy',
      daysUntil: 0,
    });
    expect(getNextPuzzleRelease(localDate(2027, 1, 1, 3))).toEqual({
      date: '2027-01-02',
      difficulty: 'medium',
      daysUntil: 1,
    });
    expect(getNextPuzzleRelease(localDate(2027, 1, 2, 3))).toEqual({
      date: '2027-01-03',
      difficulty: 'hard',
      daysUntil: 1,
    });
    expect(getNextPuzzleRelease(localDate(2027, 1, 3, 3))).toEqual({
      date: '2027-01-08',
      difficulty: 'easy',
      daysUntil: 5,
    });
    expect(getNextPuzzleRelease(localDate(2026, 12, 30, 12))).toEqual({
      date: '2027-01-01',
      difficulty: 'easy',
      daysUntil: 2,
    });
  });
});

describe('release countdown and tooltip copy', () => {
  it('returns compact countdowns for today through multi-day waits', () => {
    // Already released
    expect(
      getCompactReleaseCountdown('2026-12-25', localDate(2026, 12, 25, 3)),
    ).toBeNull();

    // Today but before 02:00
    expect(
      getCompactReleaseCountdown('2026-12-25', localDate(2026, 12, 25, 1)),
    ).toBe('Astăzi');

    const now = localDate(2026, 12, 25, 12);
    expect(getCompactReleaseCountdown('2026-12-26', now)).toBe('Mâine');
    expect(getCompactReleaseCountdown('2026-12-27', now)).toBe('Poimâine');
    expect(getCompactReleaseCountdown('2026-12-28', now)).toBe('În 3 zile');
    expect(getCompactReleaseCountdown('2027-01-14', now)).toBe('În 20 de zile');
    expect(getCompactReleaseCountdown('2027-01-15', now)).toBe('În 21 de zile');
    expect(getCompactReleaseCountdown('2027-04-05', now)).toBe('În 101 zile');
    expect(getCompactReleaseCountdown('bad', now)).toBe('Nepublicat');
  });

  it('returns relative release status strings', () => {
    const now = localDate(2026, 12, 25, 12);
    expect(getRelativeReleaseStatus('2026-12-25', localDate(2026, 12, 25, 3))).toBe(
      'Deschis',
    );
    expect(
      getRelativeReleaseStatus('2026-12-25', localDate(2026, 12, 25, 1)),
    ).toBe('Se deschide astăzi');
    expect(getRelativeReleaseStatus('2026-12-26', now)).toBe('Se deschide mâine');
    expect(getRelativeReleaseStatus('2026-12-27', now)).toBe('Se deschide poimâine');
    expect(getRelativeReleaseStatus('2026-12-28', now)).toBe(
      'Se deschide în 3 zile',
    );
    expect(getRelativeReleaseStatus('2027-01-14', now)).toBe(
      'Se deschide în 20 de zile',
    );
    expect(getRelativeReleaseStatus('bad', now)).toBe('Se deschide ');
  });

  it('returns tooltip strings with the formatted release date', () => {
    const now = localDate(2026, 12, 25, 12);
    expect(getReleaseTooltipText('2026-12-25', localDate(2026, 12, 25, 1))).toBe(
      'Va fi publicat astăzi',
    );
    expect(getReleaseTooltipText('2026-12-26', now)).toBe('Va fi publicat mâine');
    expect(getReleaseTooltipText('2026-12-27', now)).toBe(
      'Va fi publicat poimâine',
    );
    expect(getReleaseTooltipText('2026-12-28', now)).toBe(
      'Va fi publicat în 3 zile, pe data 28 decembrie 2026',
    );
    expect(getReleaseTooltipText('2027-01-14', now)).toBe(
      'Va fi publicat în 20 de zile, pe data 14 ianuarie 2027',
    );
    expect(getReleaseTooltipText('bad', now)).toBe(
      'Va fi publicat pe data bad',
    );
  });

  it('names Romanian weekdays', () => {
    expect(getRoWeekdayName('2026-12-25')).toBe('vineri');
    expect(getRoWeekdayName('2026-12-26')).toBe('sâmbătă');
    expect(getRoWeekdayName('2026-12-27')).toBe('duminică');
    expect(getRoWeekdayName('2026-12-28')).toBe('luni');
    expect(getRoWeekdayName('2026-12-29')).toBe('marți');
    expect(getRoWeekdayName('2026-12-30')).toBe('miercuri');
    expect(getRoWeekdayName('2026-12-31')).toBe('joi');
    expect(getRoWeekdayName('bad')).toBe('');
  });
});

describe('edition numbering and manifest cycle resolution', () => {
  const dayInfo = { file: 'f.json', width: 5, height: 5, wordCount: 1 };

  it('numbers editions sequentially from the first published weekend', () => {
    expect(EDITION_SERIES_START_FRIDAY).toBe('2026-12-25');
    expect(getEditionNumber('2026-12-25')).toBe(1);
    expect(getEditionNumber('2027-01-01')).toBe(2);
    expect(getEditionNumber('2027-01-08')).toBe(3);
    expect(getEditionNumber('2026-12-18')).toBe(1);
    expect(getEditionNumber('bad')).toBe(1);
  });

  it('detects whether a cycle has any manifest entries', () => {
    const manifest: PuzzleManifest = {
      latestDate: '2026-12-26',
      days: {
        '2026-12-26': { medium: dayInfo },
      },
    };
    expect(hasCycleEntries(manifest, '2026-12-25')).toBe(true);
    expect(hasCycleEntries(manifest, '2027-01-01')).toBe(false);
    expect(hasCycleEntries({ latestDate: '', days: {} }, '2026-12-25')).toBe(false);
  });

  it('prefers the active cycle when it has data, otherwise falls back to the latest archived cycle', () => {
    const now = localDate(2027, 1, 2, 12);

    const activeManifest: PuzzleManifest = {
      latestDate: '2027-01-02',
      days: { '2027-01-02': { medium: dayInfo } },
    };
    expect(resolveDisplayCycleFriday(activeManifest, now)).toBe('2027-01-01');

    const archivedManifest: PuzzleManifest = {
      latestDate: '2026-12-27',
      days: { '2026-12-26': { medium: dayInfo } },
    };
    expect(resolveDisplayCycleFriday(archivedManifest, now)).toBe('2026-12-25');

    const staleLatestManifest: PuzzleManifest = {
      latestDate: '2027-01-10',
      days: { '2026-12-25': { easy: dayInfo } },
    };
    expect(resolveDisplayCycleFriday(staleLatestManifest, now)).toBe('2027-01-01');

    const emptyManifest: PuzzleManifest = {
      latestDate: '',
      days: {},
    };
    expect(resolveDisplayCycleFriday(emptyManifest, now)).toBe('2027-01-01');

    expect(resolveDisplayCycleFriday(null, now)).toBe('2027-01-01');
  });
});
