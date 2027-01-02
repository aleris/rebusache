import { describe, expect, it } from 'vitest';
import type { PuzzleData, PuzzleManifest } from '../types/puzzle';
import {
  CODEC_VERSION,
  decodeManifest,
  decodePayload,
  decodePuzzle,
  encodeManifest,
  encodePayload,
  encodePuzzle,
  isObfuscatedEnvelope,
  puzzleFilePath,
  puzzleSlug,
  type ObfuscatedEnvelope,
} from './puzzleCodec';

const samplePuzzle: PuzzleData = {
  date: '2026-12-25',
  difficulty: 'easy',
  title: 'Vinerea',
  author: 'Autor',
  copyright: '© 2026',
  width: 2,
  height: 1,
  words_source: 'test',
  fold_diacritics: true,
  grid: ['ȘA'],
  across: [{ number: 1, row: 0, col: 0, length: 2, answer: 'ȘA', clue: 'Salut' }],
  down: [],
};

const sampleManifest: PuzzleManifest = {
  latestDate: '2026-12-25',
  days: {
    '2026-12-25': {
      easy: { file: 'puzzles/data/abc.json', width: 2, height: 1, wordCount: 1 },
    },
  },
};

const tamperLastByte = (envelope: ObfuscatedEnvelope): ObfuscatedEnvelope => {
  const binary = atob(envelope.d);
  const last = binary.charCodeAt(binary.length - 1) ^ 0xff;
  const tampered = `${binary.slice(0, -1)}${String.fromCharCode(last)}`;
  return { v: envelope.v, d: btoa(tampered) };
};

describe('obfuscated envelope detection', () => {
  it('accepts only { v: 1, d: string } objects', () => {
    expect(isObfuscatedEnvelope({ v: 1, d: '' })).toBe(true);
    expect(isObfuscatedEnvelope({ v: 1, d: 'abc', extra: true })).toBe(true);
    expect(isObfuscatedEnvelope(null)).toBe(false);
    expect(isObfuscatedEnvelope(undefined)).toBe(false);
    expect(isObfuscatedEnvelope('str')).toBe(false);
    expect(isObfuscatedEnvelope([])).toBe(false);
    expect(isObfuscatedEnvelope({ v: 2, d: 'abc' })).toBe(false);
    expect(isObfuscatedEnvelope({ v: 1 })).toBe(false);
    expect(isObfuscatedEnvelope({ v: 1, d: 123 })).toBe(false);
    expect(CODEC_VERSION).toBe(1);
  });
});

describe('puzzle slugs and paths', () => {
  it('produces deterministic 16-hex slugs sensitive to date, difficulty, and key', () => {
    const slug = puzzleSlug('2026-12-25', 'easy');
    expect(slug).toMatch(/^[0-9a-f]{16}$/);
    expect(puzzleSlug('2026-12-25', 'easy')).toBe(slug);
    expect(puzzleSlug('2026-12-26', 'easy')).not.toBe(slug);
    expect(puzzleSlug('2026-12-25', 'medium')).not.toBe(slug);
    expect(puzzleSlug('2026-12-25', 'easy', 'custom-key')).not.toBe(slug);
  });

  it('treats blank custom keys as the default key and trims non-blank ones', () => {
    const slug = puzzleSlug('2026-12-25', 'easy');
    expect(puzzleSlug('2026-12-25', 'easy', '')).toBe(slug);
    expect(puzzleSlug('2026-12-25', 'easy', '   ')).toBe(slug);
    expect(puzzleSlug('2026-12-25', 'easy', '  custom-key  ')).toBe(
      puzzleSlug('2026-12-25', 'easy', 'custom-key'),
    );
  });

  it('builds the public puzzle file path from the slug', () => {
    expect(puzzleFilePath('2026-12-25', 'hard', 'k')).toBe(
      `puzzles/data/${puzzleSlug('2026-12-25', 'hard', 'k')}.json`,
    );
  });
});

describe('encodePayload / decodePayload', () => {
  it('round-trips arbitrary JSON-serializable values including Romanian diacritics', () => {
    const value = {
      text: 'Șarpe, țestoasă, ă, â, î',
      list: [1, 'doi', null, true, false],
      nested: { empty: '', zero: 0 },
    };
    const envelope = encodePayload(value, 'context:v1');
    expect(envelope.v).toBe(CODEC_VERSION);
    expect(envelope.d.length).toBeGreaterThan(0);
    expect(decodePayload(envelope, 'context:v1')).toEqual(value);
  });

  it('uses a fresh random IV per encode call', () => {
    const first = encodePayload({ answer: 42 }, 'context:v1');
    const second = encodePayload({ answer: 42 }, 'context:v1');
    expect(first.d).not.toBe(second.d);
    expect(decodePayload(first, 'context:v1')).toEqual({ answer: 42 });
    expect(decodePayload(second, 'context:v1')).toEqual({ answer: 42 });
  });

  it('supports custom keys with trim/blank fallback semantics', () => {
    const defaultEnvelope = encodePayload({ ok: true }, 'ctx');
    expect(decodePayload(defaultEnvelope, 'ctx', '   ')).toEqual({ ok: true });

    const customEnvelope = encodePayload({ ok: true }, 'ctx', '  secret  ');
    expect(decodePayload(customEnvelope, 'ctx', 'secret')).toEqual({ ok: true });
    expect(() => decodePayload(defaultEnvelope, 'ctx', 'secret')).toThrow(
      /Nu s-au putut decoda/,
    );
    expect(() => decodePayload(customEnvelope, 'ctx')).toThrow(
      /Nu s-au putut decoda/,
    );
  });

  it('rejects a wrong context, wrong key, or tampered ciphertext via checksum', () => {
    const envelope = encodePayload({ value: 'payload' }, 'ctx-a');
    expect(() => decodePayload(envelope, 'ctx-b')).toThrow(
      /Nu s-au putut decoda/,
    );
    expect(() => decodePayload(envelope, 'ctx-a', 'other-key')).toThrow(
      /Nu s-au putut decoda/,
    );
    expect(() => decodePayload(tamperLastByte(envelope), 'ctx-a')).toThrow(
      /Nu s-au putut decoda/,
    );
  });

  it('rejects malformed envelopes and truncated payloads', () => {
    expect(() =>
      decodePayload({ v: 2, d: '' } as unknown as ObfuscatedEnvelope, 'ctx'),
    ).toThrow(/Format de date invalid/);
    expect(() =>
      decodePayload(null as unknown as ObfuscatedEnvelope, 'ctx'),
    ).toThrow(/Format de date invalid/);
    expect(() =>
      decodePayload({ v: 1, d: btoa('\0'.repeat(11)) }, 'ctx'),
    ).toThrow(/trunchiat/);
    expect(() => decodePayload({ v: 1, d: '' }, 'ctx')).toThrow(/trunchiat/);
  });
});

describe('manifest and puzzle wrappers', () => {
  it('round-trips manifests under the manifest context', () => {
    const envelope = encodeManifest(sampleManifest);
    expect(decodeManifest(envelope)).toEqual(sampleManifest);
    expect(() => decodePayload(envelope, 'puzzle:v1:2026-12-25:easy')).toThrow(
      /Nu s-au putut decoda/,
    );
  });

  it('returns un-obfuscated manifest and puzzle data unchanged', () => {
    expect(decodeManifest(sampleManifest)).toBe(sampleManifest);
    expect(decodePuzzle(samplePuzzle, '2026-12-25', 'easy')).toBe(samplePuzzle);
  });

  it('round-trips puzzles under their date/difficulty context and optional key', () => {
    const envelope = encodePuzzle(samplePuzzle, 'key-1');
    expect(decodePuzzle(envelope, '2026-12-25', 'easy', 'key-1')).toEqual(
      samplePuzzle,
    );
    expect(() => decodePuzzle(envelope, '2026-12-26', 'easy', 'key-1')).toThrow(
      /Nu s-au putut decoda/,
    );
    expect(() => decodePuzzle(envelope, '2026-12-25', 'hard', 'key-1')).toThrow(
      /Nu s-au putut decoda/,
    );
    expect(() => decodePuzzle(envelope, '2026-12-25', 'easy')).toThrow(
      /Nu s-au putut decoda/,
    );
  });

  it('rejects a manifest envelope passed to decodePuzzle and vice versa', () => {
    const manifestEnvelope = encodeManifest(sampleManifest);
    expect(() =>
      decodePuzzle(manifestEnvelope, '2026-12-25', 'easy'),
    ).toThrow(/Nu s-au putut decoda/);

    const puzzleEnvelope = encodePuzzle(samplePuzzle);
    expect(() => decodeManifest(puzzleEnvelope)).toThrow(/Nu s-au putut decoda/);
  });
});
