import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getDevDateOverride,
  getEffectiveNow,
  isDevClueRevealEnabled,
  isDevPreviewEnabled,
} from './devParams';

const setWindowLocation = (search = '', hash = '') => {
  vi.stubGlobal('window', {
    location: { search, hash },
  });
};

describe('dev date override', () => {
  beforeEach(() => {
    vi.stubEnv('DEV', true);
    setWindowLocation();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('parses a router search date override at local noon', () => {
    const date = getDevDateOverride('?date=2026-12-25');
    expect(date).not.toBeNull();
    expect(date!.getFullYear()).toBe(2026);
    expect(date!.getMonth()).toBe(11);
    expect(date!.getDate()).toBe(25);
    expect(date!.getHours()).toBe(12);
    expect(date!.getMinutes()).toBe(0);
  });

  it('reads from the hash query first, then window.location.search', () => {
    setWindowLocation('?date=2027-01-02', '#/puzzle');
    expect(getDevDateOverride()?.getDate()).toBe(2);
    expect(getDevDateOverride()?.getMonth()).toBe(0);

    setWindowLocation('?date=2027-01-02', '#/puzzle?date=2026-12-25');
    const fromHash = getDevDateOverride();
    expect(fromHash?.getFullYear()).toBe(2026);
    expect(fromHash?.getMonth()).toBe(11);
    expect(fromHash?.getDate()).toBe(25);
  });

  it('prefers an explicit router search string over the window location', () => {
    setWindowLocation('?date=2027-01-02', '#/puzzle?date=2026-12-25');
    const date = getDevDateOverride('?date=2026-12-31');
    expect(date?.getFullYear()).toBe(2026);
    expect(date?.getMonth()).toBe(11);
    expect(date?.getDate()).toBe(31);
  });

  it('trims whitespace around a date value', () => {
    const date = getDevDateOverride('?date=%202026-12-25%20');
    expect(date?.getDate()).toBe(25);
  });

  it('ignores missing, malformed, and non-existent calendar dates', () => {
    expect(getDevDateOverride()).toBeNull();
    expect(getDevDateOverride('?other=1')).toBeNull();
    expect(getDevDateOverride('?date=bad')).toBeNull();
    expect(getDevDateOverride('?date=2026-1-1')).toBeNull();
    expect(getDevDateOverride('?date=2026-02-30')).toBeNull();
    expect(getDevDateOverride('?date=2026-13-01')).toBeNull();
    expect(getDevDateOverride('?date=2026-00-10')).toBeNull();
  });

  it('is disabled in production builds', () => {
    vi.stubEnv('DEV', false);
    setWindowLocation('?date=2026-12-25');
    expect(getDevDateOverride()).toBeNull();
    expect(getDevDateOverride('?date=2026-12-25')).toBeNull();
  });

  it('is disabled when window is unavailable', () => {
    vi.stubGlobal('window', undefined);
    expect(getDevDateOverride('?date=2026-12-25')).toBeNull();
  });

  it('surfaces the override through getEffectiveNow and falls back to the current time', () => {
    const date = getEffectiveNow('?date=2026-12-25');
    expect(date.getFullYear()).toBe(2026);
    expect(date.getMonth()).toBe(11);
    expect(date.getDate()).toBe(25);
    expect(date.getHours()).toBe(12);

    const before = Date.now();
    const now = getEffectiveNow();
    const after = Date.now();
    expect(now.getTime()).toBeGreaterThanOrEqual(before);
    expect(now.getTime()).toBeLessThanOrEqual(after);
  });
});

describe('dev preview and clue-reveal flags', () => {
  beforeEach(() => {
    vi.stubEnv('DEV', true);
    setWindowLocation();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('parses preview flag variants from router search', () => {
    expect(isDevPreviewEnabled()).toBe(false);
    expect(isDevPreviewEnabled('?preview=1')).toBe(true);
    expect(isDevPreviewEnabled('?preview')).toBe(true);
    expect(isDevPreviewEnabled('?preview=')).toBe(true);
    expect(isDevPreviewEnabled('?preview=true')).toBe(true);
    expect(isDevPreviewEnabled('?preview=TRUE')).toBe(true);
    expect(isDevPreviewEnabled('?preview=0')).toBe(false);
    expect(isDevPreviewEnabled('?preview=false')).toBe(false);
    expect(isDevPreviewEnabled('?preview=yes')).toBe(false);
  });

  it('parses reveal flag variants from router search', () => {
    expect(isDevClueRevealEnabled()).toBe(false);
    expect(isDevClueRevealEnabled('?reveal=1')).toBe(true);
    expect(isDevClueRevealEnabled('?reveal')).toBe(true);
    expect(isDevClueRevealEnabled('?reveal=true')).toBe(true);
    expect(isDevClueRevealEnabled('?reveal=0')).toBe(false);
    expect(isDevClueRevealEnabled('?reveal=false')).toBe(false);
  });

  it('reads flags from the window hash or search when no router search is supplied', () => {
    setWindowLocation('?preview=1', '#/');
    expect(isDevPreviewEnabled()).toBe(true);

    setWindowLocation('', '#/?reveal=1');
    expect(isDevClueRevealEnabled()).toBe(true);

    setWindowLocation('?preview=1', '#/?reveal=1');
    expect(isDevClueRevealEnabled()).toBe(true);
    expect(isDevPreviewEnabled()).toBe(true);
  });

  it('is disabled in production builds regardless of query flags', () => {
    vi.stubEnv('DEV', false);
    setWindowLocation('?preview=1&reveal=1', '#/?preview=1&reveal=1');
    expect(isDevPreviewEnabled()).toBe(false);
    expect(isDevPreviewEnabled('?preview=1')).toBe(false);
    expect(isDevClueRevealEnabled()).toBe(false);
    expect(isDevClueRevealEnabled('?reveal=1')).toBe(false);
  });

  it('is disabled when window is unavailable', () => {
    vi.stubGlobal('window', undefined);
    expect(isDevPreviewEnabled('?preview=1')).toBe(false);
    expect(isDevClueRevealEnabled('?reveal=1')).toBe(false);
  });
});
