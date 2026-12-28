import type { Difficulty, PuzzleManifest } from '../types/puzzle';
import { getEffectiveNow } from './devParams';
import { getLocalIsoDate, parseIsoDate } from './romanian';

const RELEASE_HOUR = 2;
export const RELEASE_TIME_LABEL = '02:00';

const WEEKDAY_TO_DIFFICULTY: Record<number, Difficulty> = {
  5: 'easy',
  6: 'normal',
  0: 'hard',
};

const RELEASE_DAY_OFFSET: Record<Difficulty, number> = {
  easy: 0,
  normal: 1,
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
  normal: 'sâmbătă',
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
    normal: addIsoDays(cycleFridayIso, 1),
    hard: addIsoDays(cycleFridayIso, 2),
  };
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

/**
 * Latest date whose 02:00 release moment has passed. Used to gate the manifest:
 * a puzzle dated D is hidden until local D 02:00.
 */
export function getReleaseCutoffDate(now: Date = getEffectiveNow()): string {
  const today = getLocalIsoDate(now);
  return now.getHours() >= RELEASE_HOUR ? today : addIsoDays(today, -1);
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

export function getIsoWeekNumber(iso: string): number {
  const parsed = parseIsoDate(iso);
  if (!parsed) return 1;
  const date = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day));
  const dayNumber = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNumber);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  return Math.ceil(
    ((date.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7,
  );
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
