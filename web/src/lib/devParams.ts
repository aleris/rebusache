function parseFlag(value: string | null): boolean | null {
  if (value === null) return null;
  const normalized = value.trim().toLowerCase();
  if (normalized === '' || normalized === '1' || normalized === 'true') {
    return true;
  }
  return false;
}

function readHashQuery(routerSearch?: string): string {
  if (typeof routerSearch === 'string') return routerSearch;
  const hashQueryIndex = window.location.hash.indexOf('?');
  return hashQueryIndex >= 0 ? window.location.hash.slice(hashQueryIndex) : '';
}

function readDevParam(paramName: string, routerSearch?: string): string | null {
  try {
    const hashQuery = readHashQuery(routerSearch);
    if (hashQuery) {
      const hashValue = new URLSearchParams(hashQuery).get(paramName);
      if (hashValue !== null) return hashValue;
    }

    return new URLSearchParams(window.location.search).get(paramName);
  } catch {
    // Ignore URL parsing errors
    return null;
  }
}

function hasDevQueryFlag(paramName: string, routerSearch?: string): boolean {
  if (!import.meta.env.DEV || typeof window === 'undefined') return false;
  const flag = parseFlag(readDevParam(paramName, routerSearch));
  return flag ?? false;
}

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseDevIsoDate(value: string | null): Date | null {
  if (value === null) return null;
  const match = ISO_DATE_PATTERN.exec(value.trim());
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day, 12, 0, 0, 0);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date;
}

/**
 * In local dev mode, `?date=YYYY-MM-DD` simulates local noon on that date so the
 * release gates, active weekend cycle, and archive reflect how the app looks then.
 * Always disabled in production builds; invalid dates are ignored.
 */
export function getDevDateOverride(routerSearch?: string): Date | null {
  if (!import.meta.env.DEV || typeof window === 'undefined') return null;
  return parseDevIsoDate(readDevParam('date', routerSearch));
}

/** Current time, or the dev `?date=YYYY-MM-DD` override when active. */
export function getEffectiveNow(routerSearch?: string): Date {
  return getDevDateOverride(routerSearch) ?? new Date();
}

/**
 * In local dev mode (`pnpm dev`), passing `?preview=1` (or `?preview` / `?preview=true`)
 * allows inspecting future puzzles. Always disabled in production builds.
 */
export function isDevPreviewEnabled(routerSearch?: string): boolean {
  if (!import.meta.env.DEV) return false;
  return hasDevQueryFlag('preview', routerSearch);
}

/**
 * In local dev mode (`pnpm dev`), passing `?reveal=1` (or `?reveal` / `?reveal=true`)
 * displays each clue's answer word right after the clue text.
 * Always disabled in production builds.
 */
export function isDevClueRevealEnabled(routerSearch?: string): boolean {
  if (!import.meta.env.DEV) return false;
  return hasDevQueryFlag('reveal', routerSearch);
}
