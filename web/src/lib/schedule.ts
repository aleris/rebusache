import type { Difficulty, PuzzleManifest } from '../types/puzzle';
import { getEffectiveNow } from './devParams';
import { formatRoDateLong, getLocalIsoDate, parseIsoDate } from './romanian';

const RELEASE_HOUR = 2;

const WEEKDAY_TO_DIFFICULTY: Record<number, Difficulty> = {
  5: 'easy',
  6: 'medium',
  0: 'hard',
};

const RELEASE_DAY_OFFSET: Record<Difficulty, number> = {
  easy: 0,
  medium: 1,
  hard: 2,
};

const RO_WEEKDAYS_LONG = [
  'duminică',
  'luni',
  'marți',
  'miercuri',
  'joi',
  'vineri',
  'sâmbătă',
];

export const DIFFICULTY_RELEASE_DAY_RO: Record<Difficulty, string> = {
  easy: 'vineri',
  medium: 'sâmbătă',
  hard: 'duminică',
};

function addIsoDays(iso: string, deltaDays: number): string {
  const parsed = parseIsoDate(iso);
  if (!parsed) return iso;
  const date = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day));
  date.setUTCDate(date.getUTCDate() + deltaDays);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getIsoWeekday(iso: string): number | null {
  const parsed = parseIsoDate(iso);
  if (!parsed) return null;
  return new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day)).getUTCDay();
}

export function getScheduledDifficulty(iso: string): Difficulty | null {
  const weekday = getIsoWeekday(iso);
  return weekday === null ? null : WEEKDAY_TO_DIFFICULTY[weekday] ?? null;
}

export function getReleaseDateForDifficulty(
  cycleFridayIso: string,
  difficulty: Difficulty,
): string {
  return addIsoDays(cycleFridayIso, RELEASE_DAY_OFFSET[difficulty]);
}

export function getWeekendReleaseDates(
  cycleFridayIso: string,
): Record<Difficulty, string> {
  return {
    easy: cycleFridayIso,
    medium: addIsoDays(cycleFridayIso, 1),
    hard: addIsoDays(cycleFridayIso, 2),
  };
}

/** Friday anchor of the weekend cycle immediately before `cycleFridayIso`. */
export function getPreviousCycleFriday(cycleFridayIso: string): string {
  return addIsoDays(cycleFridayIso, -7);
}

/**
 * Friday anchor of the weekend cycle for a date.
 * Friday -> same day, Saturday/Sunday -> preceding Friday, Monday-Thursday -> most recent Friday.
 */
export function getCycleAnchorFriday(iso: string): string {
  const weekday = getIsoWeekday(iso);
  if (weekday === null) return iso;
  if (weekday === 5) return iso;
  if (weekday === 6) return addIsoDays(iso, -1);
  if (weekday === 0) return addIsoDays(iso, -2);
  return addIsoDays(iso, -(weekday + 2));
}

function getReleaseAt(dateIso: string): Date | null {
  const parsed = parseIsoDate(dateIso);
  if (!parsed) return null;
  return new Date(
    parsed.year,
    parsed.month - 1,
    parsed.day,
    RELEASE_HOUR,
    0,
    0,
    0,
  );
}

export function isPuzzleReleased(
  dateIso: string,
  now: Date = getEffectiveNow(),
): boolean {
  const releaseAt = getReleaseAt(dateIso);
  return Boolean(releaseAt && now.getTime() >= releaseAt.getTime());
}

/** True when the puzzle's weekend cycle still has at least one unreleased puzzle. */
export function hasUnreleasedPuzzleInCycle(
  dateIso: string,
  now: Date = getEffectiveNow(),
): boolean {
  const cycleDates = getWeekendReleaseDates(getCycleAnchorFriday(dateIso));
  return Object.values(cycleDates).some((d) => !isPuzzleReleased(d, now));
}

function formatRoDaysUnit(days: number): string {
  const mod100 = days % 100;
  return mod100 >= 1 && mod100 <= 19 ? 'zile' : 'de zile';
}

/** Compact relative countdown for puzzle cards ("Astăzi", "Mâine", "Poimâine", "În 4 zile"). */
export function getCompactReleaseCountdown(
  dateIso: string,
  now: Date = getEffectiveNow(),
): string | null {
  if (isPuzzleReleased(dateIso, now)) return null;
  const today = parseIsoDate(getLocalIsoDate(now));
  const target = parseIsoDate(dateIso);
  if (!today || !target) {
    const weekday = getRoWeekdayName(dateIso);
    return weekday
      ? `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)}`
      : 'Nepublicat';
  }
  const days = Math.round(
    (Date.UTC(target.year, target.month - 1, target.day) -
      Date.UTC(today.year, today.month - 1, today.day)) /
      86_400_000,
  );
  if (days <= 0) return 'Astăzi';
  if (days === 1) return 'Mâine';
  if (days === 2) return 'Poimâine';
  return `În ${days} ${formatRoDaysUnit(days)}`;
}

/** Status line for a puzzle button: "Deschis" or the relative wait ("mâine", "poimâine", ...). */
export function getRelativeReleaseStatus(
  dateIso: string,
  now: Date = getEffectiveNow(),
): string {
  if (isPuzzleReleased(dateIso, now)) return 'Deschis';
  const today = parseIsoDate(getLocalIsoDate(now));
  const target = parseIsoDate(dateIso);
  if (!today || !target) return `Se deschide ${getRoWeekdayName(dateIso)}`;
  const days = Math.round(
    (Date.UTC(target.year, target.month - 1, target.day) -
      Date.UTC(today.year, today.month - 1, today.day)) /
      86_400_000,
  );
  if (days <= 0) return 'Se deschide astăzi';
  if (days === 1) return 'Se deschide mâine';
  if (days === 2) return 'Se deschide poimâine';
  return `Se deschide în ${days} ${formatRoDaysUnit(days)}`;
}

/** Rich tooltip text for a locked puzzle cell. */
export function getReleaseTooltipText(
  dateIso: string,
  now: Date = getEffectiveNow(),
): string {
  const today = parseIsoDate(getLocalIsoDate(now));
  const target = parseIsoDate(dateIso);
  if (!today || !target) return `Va fi publicat pe data ${formatRoDateLong(dateIso)}`;
  const days = Math.round(
    (Date.UTC(target.year, target.month - 1, target.day) -
      Date.UTC(today.year, today.month - 1, today.day)) /
      86_400_000,
  );
  if (days <= 0) return 'Va fi publicat astăzi';
  if (days === 1) return 'Va fi publicat mâine';
  if (days === 2) return 'Va fi publicat poimâine';
  return `Va fi publicat în ${days} ${formatRoDaysUnit(days)}, pe data ${formatRoDateLong(dateIso)}`;
}

/** True from Friday 02:00 through Sunday, when the weekend puzzles are being released. */
export function isPuzzleReleasePeriod(now: Date = getEffectiveNow()): boolean {
  const weekday = now.getDay();
  if (weekday === 5) return now.getHours() >= RELEASE_HOUR;
  return weekday === 6 || weekday === 0;
}

export interface NextPuzzleRelease {
  date: string;
  difficulty: Difficulty;
  daysUntil: number;
}

/** Next scheduled puzzle that has not unlocked yet. */
export function getNextPuzzleRelease(
  now: Date = getEffectiveNow(),
): NextPuzzleRelease | null {
  const today = getLocalIsoDate(now);
  for (let offset = 0; offset <= 7; offset++) {
    const date = addIsoDays(today, offset);
    const difficulty = getScheduledDifficulty(date);
    if (!difficulty || isPuzzleReleased(date, now)) continue;
    return { date, difficulty, daysUntil: offset };
  }
  return null;
}

/**
 * Latest date whose 02:00 release moment has passed. Used to gate the manifest:
 * a puzzle dated D is hidden until local D 02:00.
 */
export function getReleaseCutoffDate(now: Date = getEffectiveNow()): string {
  const today = getLocalIsoDate(now);
  return now.getHours() >= RELEASE_HOUR ? today : addIsoDays(today, -1);
}

/**
 * Friday anchor of the Monday-based week containing `now`.
 * Monday-Thursday point to the upcoming Friday; Friday-Sunday point to this week's Friday.
 */
export function getWeekCycleFriday(now: Date = getEffectiveNow()): string {
  const today = getLocalIsoDate(now);
  const weekday = now.getDay();
  return addIsoDays(today, weekday === 0 ? -2 : 5 - weekday);
}

/**
 * Friday anchor of the cycle whose Friday 02:00 release moment has passed most recently.
 * This keeps the current weekend visible through the week until the next Friday 02:00.
 */
export function getActiveCycleFriday(now: Date = getEffectiveNow()): string {
  const today = getLocalIsoDate(now);
  const weekday = now.getDay();
  if (weekday === 5) {
    return now.getHours() >= RELEASE_HOUR ? today : addIsoDays(today, -7);
  }
  if (weekday === 6) return addIsoDays(today, -1);
  if (weekday === 0) return addIsoDays(today, -2);
  return addIsoDays(today, -(weekday + 2));
}

export function getRoWeekdayName(dateIso: string): string {
  const weekday = getIsoWeekday(dateIso);
  return weekday === null ? '' : RO_WEEKDAYS_LONG[weekday] ?? '';
}

/** Friday anchor of the first published weekend (25–27 Dec 2026). Issue numbering starts at 1 here. */
export const EDITION_SERIES_START_FRIDAY = '2026-12-25';

/** Sequential issue number for a weekend cycle, counted from the first published weekend. */
export function getEditionNumber(cycleFridayIso: string): number {
  const start = parseIsoDate(EDITION_SERIES_START_FRIDAY);
  const cycle = parseIsoDate(cycleFridayIso);
  if (!start || !cycle) return 1;
  const startUtc = Date.UTC(start.year, start.month - 1, start.day);
  const cycleUtc = Date.UTC(cycle.year, cycle.month - 1, cycle.day);
  const weekDiff = Math.floor((cycleUtc - startUtc) / (7 * 86_400_000));
  return Math.max(1, weekDiff + 1);
}

export function hasCycleEntries(
  manifest: PuzzleManifest,
  cycleFridayIso: string,
): boolean {
  const dates = getWeekendReleaseDates(cycleFridayIso);
  return (Object.keys(dates) as Difficulty[]).some((difficulty) => {
    const date = dates[difficulty];
    return Boolean(manifest.days[date]?.[difficulty]);
  });
}

/**
 * Cycle shown on the landing page: the active cycle when it has data, otherwise the
 * most recent archived cycle. Falls back to the active cycle when no data is loaded.
 */
export function resolveDisplayCycleFriday(
  manifest: PuzzleManifest | null,
  now: Date = getEffectiveNow(),
): string {
  const activeFriday = getActiveCycleFriday(now);
  if (manifest) {
    if (hasCycleEntries(manifest, activeFriday)) return activeFriday;
    if (manifest.latestDate) {
      const latestFriday = getCycleAnchorFriday(manifest.latestDate);
      if (hasCycleEntries(manifest, latestFriday)) return latestFriday;
    }
  }
  return activeFriday;
}
