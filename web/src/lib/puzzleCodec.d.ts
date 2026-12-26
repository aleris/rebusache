import type { Difficulty, PuzzleData, PuzzleManifest } from '../types/puzzle';

export const CODEC_VERSION: 1;

export interface ObfuscatedEnvelope {
  v: 1;
  d: string;
}

export function isObfuscatedEnvelope(value: unknown): value is ObfuscatedEnvelope;
export function puzzleSlug(date: string, difficulty: Difficulty, customKey?: string): string;
export function puzzleFilePath(date: string, difficulty: Difficulty, customKey?: string): string;
export function encodePayload(data: unknown, context: string, customKey?: string): ObfuscatedEnvelope;
export function decodePayload<T = unknown>(
  envelope: ObfuscatedEnvelope,
  context: string,
  customKey?: string,
): T;
export function encodeManifest(manifest: PuzzleManifest, customKey?: string): ObfuscatedEnvelope;
export function decodeManifest(raw: unknown, customKey?: string): PuzzleManifest;
export function encodePuzzle(puzzle: PuzzleData, customKey?: string): ObfuscatedEnvelope;
export function decodePuzzle(
  raw: unknown,
  date: string,
  difficulty: Difficulty,
  customKey?: string,
): PuzzleData;
