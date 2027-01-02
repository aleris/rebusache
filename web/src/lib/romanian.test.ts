import { describe, expect, it } from 'vitest';
import {
  ALT_DIACRITIC_MAP,
  RO_DIACRITICS,
  RO_WEEKDAYS_SHORT,
  charsMatch,
  foldRomanian,
  formatDuration,
  formatRoDateCompact,
  formatRoDateLong,
  formatRoDateShort,
  formatRoMonthYear,
  formatRoWeekendRange,
  getLocalIsoDate,
  normalizeRomanianChar,
  parseIsoDate,
} from './romanian';

describe('Romanian character normalization', () => {
  it('exposes canonical diacritics and the programmers alt-key map', () => {
    expect(RO_DIACRITICS).toEqual(['Ă', 'Â', 'Î', 'Ș', 'Ț']);
    expect(ALT_DIACRITIC_MAP).toEqual({
      a: 'Ă',
      q: 'Â',
      i: 'Î',
      s: 'Ș',
      t: 'Ț',
    });
  });

  it('normalizes lowercase and uppercase letters to uppercase', () => {
    expect(normalizeRomanianChar('a')).toBe('A');
    expect(normalizeRomanianChar('ă')).toBe('Ă');
    expect(normalizeRomanianChar('â')).toBe('Â');
    expect(normalizeRomanianChar('î')).toBe('Î');
    expect(normalizeRomanianChar('ș')).toBe('Ș');
    expect(normalizeRomanianChar('ț')).toBe('Ț');
    expect(normalizeRomanianChar('Z')).toBe('Z');
  });

  it('converts legacy cedilla forms to comma-below forms', () => {
    expect(normalizeRomanianChar('ş')).toBe('Ș');
    expect(normalizeRomanianChar('Ş')).toBe('Ș');
    expect(normalizeRomanianChar('ţ')).toBe('Ț');
    expect(normalizeRomanianChar('Ţ')).toBe('Ț');
  });

  it('uses the last character when mobile keyboards send a multi-character buffer', () => {
    expect(normalizeRomanianChar('abc')).toBe('C');
    expect(normalizeRomanianChar('  x  ')).toBe('X');
    expect(normalizeRomanianChar('12ș')).toBe('Ș');
  });

  it('rejects empty, whitespace, digits, punctuation, and unsupported symbols', () => {
    expect(normalizeRomanianChar('')).toBeNull();
    expect(normalizeRomanianChar('   ')).toBeNull();
    expect(normalizeRomanianChar('1')).toBeNull();
    expect(normalizeRomanianChar('.')).toBeNull();
    expect(normalizeRomanianChar('ß')).toBeNull();
  });

  it('folds canonical and legacy diacritics to ASCII base letters', () => {
    expect(foldRomanian('ăâîșț')).toBe('AAIST');
    expect(foldRomanian('ĂÂÎȘȚ')).toBe('AAIST');
    expect(foldRomanian('şţ')).toBe('ST');
    expect(foldRomanian('Rebusache 2027')).toBe('REBUSACHE 2027');
  });

  it('compares letters across diacritic and ASCII forms', () => {
    expect(charsMatch('ș', 'S')).toBe(true);
    expect(charsMatch('s', 'Ș')).toBe(true);
    expect(charsMatch('Ş', 'Ș')).toBe(true);
    expect(charsMatch('ț', 'T')).toBe(true);
    expect(charsMatch('a', 'A')).toBe(true);
    expect(charsMatch('a', 'B')).toBe(false);
    expect(charsMatch('', 'A')).toBe(false);
    expect(charsMatch('A', '')).toBe(false);
  });
});

describe('ISO date helpers', () => {
  it('formats local dates as YYYY-MM-DD with zero padding', () => {
    expect(getLocalIsoDate(new Date(2027, 0, 2, 23, 59))).toBe('2027-01-02');
    expect(getLocalIsoDate(new Date(2026, 11, 25, 0, 0))).toBe('2026-12-25');
    expect(getLocalIsoDate(new Date(2026, 8, 5, 12, 0))).toBe('2026-09-05');
  });

  it('parses only strict YYYY-MM-DD strings', () => {
    expect(parseIsoDate('2026-12-25')).toEqual({ year: 2026, month: 12, day: 25 });
    expect(parseIsoDate('bad')).toBeNull();
    expect(parseIsoDate('2026-1-1')).toBeNull();
    expect(parseIsoDate('2026/12/25')).toBeNull();
    expect(parseIsoDate(' 2026-12-25 ')).toBeNull();
  });
});

describe('Romanian date formatting', () => {
  it('formats long dates with full month names', () => {
    expect(formatRoDateLong('2026-12-25')).toBe('25 decembrie 2026');
    expect(formatRoDateLong('2027-01-01')).toBe('1 ianuarie 2027');
    expect(formatRoDateLong('bad')).toBe('bad');
  });

  it('formats short and compact dates with abbreviated month names', () => {
    expect(formatRoDateShort('2026-12-25')).toBe('25 dec');
    expect(formatRoDateShort('2027-01-01')).toBe('1 ian');
    expect(formatRoDateShort('bad')).toBe('bad');

    expect(formatRoDateCompact('2026-12-25')).toBe('25 dec 2026');
    expect(formatRoDateCompact('2027-01-01')).toBe('1 ian 2027');
    expect(formatRoDateCompact('bad')).toBe('bad');
  });

  it('falls back to the numeric month for out-of-range month numbers', () => {
    expect(formatRoDateLong('2026-13-05')).toBe('5 13 2026');
    expect(formatRoDateShort('2026-13-05')).toBe('5 13');
    expect(formatRoDateCompact('2026-13-05')).toBe('5 13 2026');
  });

  it('formats weekend ranges within one month, across months, and across years', () => {
    expect(formatRoWeekendRange('2027-01-01')).toBe('1–3 ianuarie 2027');
    expect(formatRoWeekendRange('2026-12-25')).toBe('25–27 decembrie 2026');
    expect(formatRoWeekendRange('2026-07-31')).toBe(
      '31 iulie – 2 august 2026',
    );
    expect(formatRoWeekendRange('2026-12-31')).toBe(
      '31 decembrie 2026 – 2 ianuarie 2027',
    );
    expect(formatRoWeekendRange('bad')).toBe('bad');
  });

  it('formats month headings', () => {
    expect(formatRoMonthYear(2027, 0)).toBe('Ianuarie 2027');
    expect(formatRoMonthYear(2026, 11)).toBe('Decembrie 2026');
    expect(formatRoMonthYear(2027, 99)).toBe(' 2027');
  });

  it('exposes short weekday labels in Monday-first order', () => {
    expect(RO_WEEKDAYS_SHORT).toEqual(['Lu', 'Ma', 'Mi', 'Jo', 'Vi', 'Sâ', 'Du']);
  });
});

describe('formatDuration', () => {
  it('formats seconds as zero-padded mm:ss', () => {
    expect(formatDuration(0)).toBe('00:00');
    expect(formatDuration(9)).toBe('00:09');
    expect(formatDuration(65)).toBe('01:05');
    expect(formatDuration(600)).toBe('10:00');
    expect(formatDuration(3599)).toBe('59:59');
    expect(formatDuration(3600)).toBe('60:00');
  });
});
