// Shared puzzle & manifest obfuscation codec.
// Pure ESM, zero external dependencies — runs identically in browsers and Node.js.
// Designed to deter casual inspection of future puzzles and solutions in static files.

export const CODEC_VERSION = 1;

const DEFAULT_OBFUSCATION_KEY = 'r3bu$ach3::v1::g4z3t4-d3-cuv1nt3::2026';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function rotl32(x, k) {
  return ((x << k) | (x >>> (32 - k))) >>> 0;
}

function mix32(h) {
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

function fnv1a32(bytes, seed = 0x811c9dc5) {
  let h = seed >>> 0;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * Derives four non-zero 32-bit state words from key material, context, and IV.
 */
function deriveState(keyStr, contextStr, iv) {
  const material = encoder.encode(`${keyStr}|${contextStr}`);
  const combined = new Uint8Array(material.length + iv.length);
  combined.set(material, 0);
  combined.set(iv, material.length);

  let s0 = mix32(fnv1a32(combined, 0x811c9dc5) ^ 0x9e3779b9);
  let s1 = mix32(fnv1a32(combined, 0x243f6a88) ^ s0 ^ 0x7f4a7c15);
  let s2 = mix32(fnv1a32(combined, 0xb7e15162) ^ s1 ^ 0xbf58476d);
  let s3 = mix32(fnv1a32(combined, 0x6a09e667) ^ s2 ^ 0x94d049bb);

  // Ensure xoshiro state is never all-zero
  if ((s0 | s1 | s2 | s3) === 0) {
    s0 = 0x12345678;
    s1 = 0x9abcdef0;
  }
  return [s0, s1, s2, s3];
}

/**
 * Generates deterministic pseudo-random bytes using xoshiro128**.
 */
function createKeystream(keyStr, contextStr, iv) {
  let [s0, s1, s2, s3] = deriveState(keyStr, contextStr, iv);

  const nextU32 = () => {
    const result = Math.imul(rotl32(Math.imul(s1, 5) >>> 0, 7), 9) >>> 0;
    const t = (s1 << 9) >>> 0;

    s2 ^= s0;
    s3 ^= s1;
    s1 ^= s2;
    s0 ^= s3;
    s2 ^= t;
    s3 = rotl32(s3, 11);

    return result;
  };

  // Warm up the generator
  for (let i = 0; i < 12; i++) nextU32();

  let word = 0;
  let remaining = 0;

  return () => {
    if (remaining === 0) {
      word = nextU32();
      remaining = 4;
    }
    const byte = word & 0xff;
    word >>>= 8;
    remaining--;
    return byte;
  };
}

function randomBytes(length) {
  const out = new Uint8Array(length);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(out);
  } else {
    for (let i = 0; i < length; i++) {
      out[i] = Math.floor(Math.random() * 256);
    }
  }
  return out;
}

function bytesToBase64(bytes) {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function base64ToBytes(base64) {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(base64, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function resolveKey(customKey) {
  if (typeof customKey === 'string' && customKey.trim().length > 0) {
    return customKey.trim();
  }
  return DEFAULT_OBFUSCATION_KEY;
}

/**
 * Checks whether a parsed JSON value is an obfuscated envelope `{ v: 1, d: "..." }`.
 */
export function isObfuscatedEnvelope(value) {
  return (
    typeof value === 'object' &&
    value !== null &&
    value.v === CODEC_VERSION &&
    typeof value.d === 'string'
  );
}

/**
 * Computes an opaque 16-hex-char slug for a (date, difficulty) puzzle pair.
 */
export function puzzleSlug(date, difficulty, customKey) {
  const key = resolveKey(customKey);
  const bytesA = encoder.encode(`${key}|slug-a|${date}|${difficulty}`);
  const bytesB = encoder.encode(`${key}|slug-b|${difficulty}|${date}`);
  const hi = mix32(fnv1a32(bytesA, 0x811c9dc5));
  const lo = mix32(fnv1a32(bytesB, 0x243f6a88) ^ hi);
  return `${hi.toString(16).padStart(8, '0')}${lo.toString(16).padStart(8, '0')}`;
}

/**
 * Relative public path for an obfuscated puzzle file.
 */
export function puzzleFilePath(date, difficulty, customKey) {
  return `puzzles/data/${puzzleSlug(date, difficulty, customKey)}.json`;
}

/**
 * Obfuscates an arbitrary JSON-serializable payload with a context string and random 8-byte IV.
 */
export function encodePayload(data, context, customKey) {
  const key = resolveKey(customKey);
  const plain = encoder.encode(JSON.stringify(data));
  const checksum = fnv1a32(plain, 0x811c9dc5);

  const framed = new Uint8Array(4 + plain.length);
  framed[0] = (checksum >>> 24) & 0xff;
  framed[1] = (checksum >>> 16) & 0xff;
  framed[2] = (checksum >>> 8) & 0xff;
  framed[3] = checksum & 0xff;
  framed.set(plain, 4);

  const iv = randomBytes(8);
  const nextByte = createKeystream(key, context, iv);

  const out = new Uint8Array(iv.length + framed.length);
  out.set(iv, 0);
  let prev = iv[iv.length - 1];
  for (let i = 0; i < framed.length; i++) {
    const ks = nextByte();
    const cipherByte = (framed[i] ^ ks ^ ((prev + i * 31) & 0xff)) & 0xff;
    out[iv.length + i] = cipherByte;
    prev = cipherByte;
  }

  return {
    v: CODEC_VERSION,
    d: bytesToBase64(out),
  };
}

/**
 * Decodes an obfuscated envelope `{ v: 1, d: "..." }` back to its JSON value.
 */
export function decodePayload(envelope, context, customKey) {
  if (!isObfuscatedEnvelope(envelope)) {
    throw new Error('Format de date invalid sau versiune nesuportată.');
  }
  const key = resolveKey(customKey);
  const raw = base64ToBytes(envelope.d);
  if (raw.length < 12) {
    throw new Error('Pachetul obfuscated este trunchiat.');
  }

  const iv = raw.subarray(0, 8);
  const cipher = raw.subarray(8);
  const nextByte = createKeystream(key, context, iv);

  const framed = new Uint8Array(cipher.length);
  let prev = iv[iv.length - 1];
  for (let i = 0; i < cipher.length; i++) {
    const ks = nextByte();
    const cipherByte = cipher[i];
    framed[i] = (cipherByte ^ ks ^ ((prev + i * 31) & 0xff)) & 0xff;
    prev = cipherByte;
  }

  const expectedChecksum =
    (((framed[0] << 24) | (framed[1] << 16) | (framed[2] << 8) | framed[3]) >>> 0);
  const plain = framed.subarray(4);
  const actualChecksum = fnv1a32(plain, 0x811c9dc5);

  if (expectedChecksum !== actualChecksum) {
    throw new Error('Nu s-au putut decoda datele rebusului (cheie sau conținut invalid).');
  }

  return JSON.parse(decoder.decode(plain));
}

export function encodeManifest(manifest, customKey) {
  return encodePayload(manifest, 'manifest:v1', customKey);
}

export function decodeManifest(raw, customKey) {
  if (isObfuscatedEnvelope(raw)) {
    return decodePayload(raw, 'manifest:v1', customKey);
  }
  return raw;
}

export function encodePuzzle(puzzle, customKey) {
  const context = `puzzle:v1:${puzzle.date}:${puzzle.difficulty}`;
  return encodePayload(puzzle, context, customKey);
}

export function decodePuzzle(raw, date, difficulty, customKey) {
  if (isObfuscatedEnvelope(raw)) {
    return decodePayload(raw, `puzzle:v1:${date}:${difficulty}`, customKey);
  }
  return raw;
}
