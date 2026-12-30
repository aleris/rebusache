export type Difficulty = 'easy' | 'medium' | 'hard';
export type Direction = 'across' | 'down';

export type CellStatus = 'normal' | 'draft' | 'correct' | 'wrong' | 'revealed';

export interface ClueEntry {
  number: number;
  row: number;
  col: number;
  length: number;
  answer: string;
  clue: string;
}

export interface PuzzleData {
  date: string;
  difficulty: Difficulty;
  title: string;
  author: string;
  copyright: string;
  width: number;
  height: number;
  seed?: number;
  words_source: string;
  fold_diacritics: boolean;
  grid: string[];
  across: ClueEntry[];
  down: ClueEntry[];
}

export interface ManifestPuzzleInfo {
  file: string;
  width: number;
  height: number;
  wordCount: number;
  letterCount?: number;
}

export interface PuzzleManifest {
  latestDate: string;
  days: Record<string, Partial<Record<Difficulty, ManifestPuzzleInfo>>>;
}

export interface SavedCell {
  value: string;
  status: CellStatus;
}

export interface SavedPuzzleState {
  date: string;
  difficulty: Difficulty;
  cells: Record<string, SavedCell>;
  /** Achievable score while in progress (1 decimal precision); finalized integer score once completed */
  score: number;
  /** Initial total maximum score for the puzzle (25 / 50 / 100) */
  maxScore: number;
  /** Number of playable letter cells in this puzzle (used for proportional scoring) */
  letterCount?: number;
  /** Scoring model version (2 = fixed 25/50/100 proportional scoring) */
  scoringVersion?: number;
  checksUsed: number;
  revealsUsed: number;
  checkWrongCount?: number;
  checkPenalty?: number;
  revealPenalty?: number;
  revealedWords: string[];
  elapsedSeconds: number;
  status: 'in_progress' | 'completed';
  updatedAt: string;
  completedAt?: string;
}
