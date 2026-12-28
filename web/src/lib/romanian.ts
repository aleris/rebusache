export const RO_DIACRITICS = ['Ă', 'Â', 'Î', 'Ș', 'Ț'] as const;

/**
 * Standard Romanian Programmers shortcuts (Alt + key) for users on US/EN keyboards.
 */
export const ALT_DIACRITIC_MAP: Record<string, string> = {
  a: 'Ă',
  q: 'Â',
  i: 'Î',
  s: 'Ș',
  t: 'Ț',
};

const FOLD_MAP: Record<string, string> = {
  Ă: 'A',
  Â: 'A',
  Î: 'I',
  Ș: 'S',
  Ş: 'S',
  Ț: 'T',
  Ţ: 'T',
};

const VALID_RO_LETTER = /^[A-ZĂÂÎȘȚ]$/;

/**
 * Normalizes a single character typed by the user into uppercase Romanian script.
 * Maps legacy cedilla characters (Ş/Ţ) to canonical Romanian comma-below (Ș/Ț).
 * Returns null if the input is not a valid Romanian/Latin letter.
 */
export function normalizeRomanianChar(raw: string): string | null {
  if (!raw) return null;
  // Take the last grapheme-like character when mobile keyboards send multi-char buffers
  const chars = Array.from(raw.trim());
  if (chars.length === 0) return null;
  const ch = chars[chars.length - 1]
    .replace('ş', 'ș')
    .replace('Ş', 'Ș')
    .replace('ţ', 'ț')
    .replace('Ţ', 'Ț')
    .toLocaleUpperCase('ro-RO');

  if (VALID_RO_LETTER.test(ch)) {
    return ch;
  }
  return null;
}

/**
 * Folds Romanian diacritics to ASCII base letters (Ă/Â->A, Î->I, Ș->S, Ț->T).
 */
export function foldRomanian(text: string): string {
  return Array.from(text.toLocaleUpperCase('ro-RO'))
    .map((ch) => FOLD_MAP[ch] ?? ch)
    .join('');
}

/**
 * Romanian-aware comparison: accepts both exact Romanian diacritics and base ASCII
 * letters (e.g., typing S or Ș matches Ș), while preserving exact Romanian letters
 * in the grid and showing canonical diacritics when revealed/completed.
 */
export function charsMatch(entered: string, expected: string): boolean {
  if (!entered || !expected) return false;
  return foldRomanian(entered) === foldRomanian(expected);
}

const RO_MONTHS = [
  'ianuarie',
  'februarie',
  'martie',
  'aprilie',
  'mai',
  'iunie',
  'iulie',
  'august',
  'septembrie',
  'octombrie',
  'noiembrie',
  'decembrie',
];

const RO_MONTHS_SHORT = [
  'ian',
  'feb',
  'mar',
  'apr',
  'mai',
  'iun',
  'iul',
  'aug',
  'sep',
  'oct',
  'nov',
  'dec',
];

export const RO_WEEKDAYS_SHORT = ['Lu', 'Ma', 'Mi', 'Jo', 'Vi', 'Sâ', 'Du'];

export function getLocalIsoDate(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseIsoDate(iso: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
}

export function formatRoDateLong(iso: string): string {
  const parsed = parseIsoDate(iso);
  if (!parsed) return iso;
  const monthName = RO_MONTHS[parsed.month - 1] ?? String(parsed.month);
  return `${parsed.day} ${monthName} ${parsed.year}`;
}

export function formatRoDateShort(iso: string): string {
  const parsed = parseIsoDate(iso);
  if (!parsed) return iso;
  const monthName = RO_MONTHS_SHORT[parsed.month - 1] ?? String(parsed.month);
  return `${parsed.day} ${monthName}`;
}

function addDaysToIso(iso: string, deltaDays: number): string {
  const parsed = parseIsoDate(iso);
  if (!parsed) return iso;
  const date = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day));
  date.setUTCDate(date.getUTCDate() + deltaDays);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(
    2,
    '0',
  )}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

/** Formats a Friday-anchored weekend as "29 ianuarie – 31 ianuarie 2027". */
export function formatRoWeekendRange(fridayIso: string): string {
  const friday = parseIsoDate(fridayIso);
  if (!friday) return fridayIso;
  const sunday = parseIsoDate(addDaysToIso(fridayIso, 2));
  if (!sunday) return fridayIso;
  const fridayMonth = RO_MONTHS[friday.month - 1] ?? String(friday.month);
  const sundayMonth = RO_MONTHS[sunday.month - 1] ?? String(sunday.month);

  if (friday.year === sunday.year && friday.month === sunday.month) {
    return `${friday.day}–${sunday.day} ${fridayMonth} ${friday.year}`;
  }
  if (friday.year === sunday.year) {
    return `${friday.day} ${fridayMonth} – ${sunday.day} ${sundayMonth} ${friday.year}`;
  }
  return `${friday.day} ${fridayMonth} ${friday.year} – ${sunday.day} ${sundayMonth} ${sunday.year}`;
}

/** Compact weekend range for calendar rows, e.g. "29–31 ian". */
export function formatRoWeekendShort(fridayIso: string): string {
  const friday = parseIsoDate(fridayIso);
  if (!friday) return fridayIso;
  const sunday = parseIsoDate(addDaysToIso(fridayIso, 2));
  if (!sunday) return fridayIso;
  const fridayMonth =
    RO_MONTHS_SHORT[friday.month - 1] ?? String(friday.month);
  const sundayMonth =
    RO_MONTHS_SHORT[sunday.month - 1] ?? String(sunday.month);

  if (friday.month === sunday.month && friday.year === sunday.year) {
    return `${friday.day}–${sunday.day} ${fridayMonth}`;
  }
  return `${friday.day} ${fridayMonth} – ${sunday.day} ${sundayMonth}`;
}

export function formatRoMonthYear(year: number, monthIndex: number): string {
  const name = RO_MONTHS[monthIndex] ?? '';
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${year}`;
}

export function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
