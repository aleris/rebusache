import type { ClueEntry, Direction, PuzzleData, SavedCell } from '../types/puzzle';
import { charsMatch } from './romanian';

export interface CellCoord {
  row: number;
  col: number;
}

export interface GridCell {
  row: number;
  col: number;
  key: string;
  isBlock: boolean;
  answer: string;
  number?: number;
  startsAcross: boolean;
  startsDown: boolean;
  acrossWordKey?: string;
  downWordKey?: string;
}

export interface IndexedWord extends ClueEntry {
  key: string;
  direction: Direction;
  cells: CellCoord[];
}

export interface GridModel {
  width: number;
  height: number;
  cells: GridCell[][];
  wordsByKey: Record<string, IndexedWord>;
  acrossWords: IndexedWord[];
  downWords: IndexedWord[];
  orderedWords: IndexedWord[];
  playableCellCount: number;
}

export function cellKey(row: number, col: number): string {
  return `${row},${col}`;
}

export function wordKey(direction: Direction, number: number): string {
  return `${direction}:${number}`;
}

export function buildGridModel(puzzle: PuzzleData): GridModel {
  const cells: GridCell[][] = [];
  let playableCellCount = 0;

  for (let r = 0; r < puzzle.height; r++) {
    const rowChars = Array.from(puzzle.grid[r] ?? '');
    const rowCells: GridCell[] = [];
    for (let c = 0; c < puzzle.width; c++) {
      const ch = rowChars[c] ?? '.';
      const isBlock = ch === '.' || ch === '#' || ch === ' ';
      if (!isBlock) playableCellCount++;
      rowCells.push({
        row: r,
        col: c,
        key: cellKey(r, c),
        isBlock,
        answer: isBlock ? '' : ch,
        startsAcross: false,
        startsDown: false,
      });
    }
    cells.push(rowCells);
  }

  const wordsByKey: Record<string, IndexedWord> = {};

  const indexEntries = (entries: ClueEntry[], direction: Direction): IndexedWord[] =>
    entries.map((entry) => {
      const key = wordKey(direction, entry.number);
      const wordCells: CellCoord[] = [];
      for (let i = 0; i < entry.length; i++) {
        const r = direction === 'across' ? entry.row : entry.row + i;
        const c = direction === 'across' ? entry.col + i : entry.col;
        wordCells.push({ row: r, col: c });
        const cell = cells[r]?.[c];
        if (cell) {
          if (direction === 'across') {
            cell.acrossWordKey = key;
          } else {
            cell.downWordKey = key;
          }
          if (i === 0) {
            cell.number = entry.number;
            if (direction === 'across') {
              cell.startsAcross = true;
            } else {
              cell.startsDown = true;
            }
          }
        }
      }
      const indexed: IndexedWord = { ...entry, key, direction, cells: wordCells };
      wordsByKey[key] = indexed;
      return indexed;
    });

  const acrossWords = indexEntries(puzzle.across, 'across');
  const downWords = indexEntries(puzzle.down, 'down');
  const orderedWords = [...acrossWords, ...downWords];

  return {
    width: puzzle.width,
    height: puzzle.height,
    cells,
    wordsByKey,
    acrossWords,
    downWords,
    orderedWords,
    playableCellCount,
  };
}

export function isCellLocked(saved: SavedCell | undefined): boolean {
  return saved?.status === 'revealed' || saved?.status === 'correct';
}

export function getActiveWordKey(
  model: GridModel,
  coord: CellCoord,
  direction: Direction,
): string | undefined {
  const cell = model.cells[coord.row]?.[coord.col];
  if (!cell || cell.isBlock) return undefined;
  return direction === 'across'
    ? (cell.acrossWordKey ?? cell.downWordKey)
    : (cell.downWordKey ?? cell.acrossWordKey);
}

/**
 * Finds the next non-block cell moving by (dRow, dCol), jumping over any block cells.
 * Returns null if no non-block cell exists in that direction within the row/column.
 */
export function findNextOpenCell(
  model: GridModel,
  row: number,
  col: number,
  dRow: number,
  dCol: number,
): CellCoord | null {
  let r = row + dRow;
  let c = col + dCol;
  while (r >= 0 && r < model.height && c >= 0 && c < model.width) {
    if (!model.cells[r][c].isBlock) {
      return { row: r, col: c };
    }
    r += dRow;
    c += dCol;
  }
  return null;
}

/**
 * Finds the best starting cell when selecting a word: first empty cell, or start of word if all filled.
 */
export function findEntryLandingCell(
  word: IndexedWord,
  savedCells: Record<string, SavedCell>,
): CellCoord {
  for (const coord of word.cells) {
    const saved = savedCells[cellKey(coord.row, coord.col)];
    if (!saved?.value) {
      return coord;
    }
  }
  return word.cells[0];
}

/**
 * Finds the next cell to advance to after typing a letter in the current direction.
 * Prefers staying inside the current word; if at the end of the word, jumps over block cells
 * to the next open cell in that same row/column if available, otherwise stays at the current cell.
 */
export function findAdvanceCell(
  model: GridModel,
  coord: CellCoord,
  direction: Direction,
  savedCells: Record<string, SavedCell>,
): CellCoord {
  const activeKey = getActiveWordKey(model, coord, direction);
  if (activeKey) {
    const word = model.wordsByKey[activeKey];
    const idx = word.cells.findIndex((c) => c.row === coord.row && c.col === coord.col);
    if (idx >= 0) {
      // First look for next empty cell later in this word, or immediate next cell in word
      for (let i = idx + 1; i < word.cells.length; i++) {
        const candidate = word.cells[i];
        const saved = savedCells[cellKey(candidate.row, candidate.col)];
        if (!isCellLocked(saved)) {
          return candidate;
        }
      }
      if (idx + 1 < word.cells.length) {
        return word.cells[idx + 1];
      }
    }
  }

  // At the end of the current word: jump over block cells along the writing direction
  const dRow = direction === 'down' ? 1 : 0;
  const dCol = direction === 'across' ? 1 : 0;
  const jumped = findNextOpenCell(model, coord.row, coord.col, dRow, dCol);
  return jumped ?? coord;
}

/**
 * Moves to the previous open cell along the writing direction, jumping over block cells.
 */
export function findRetreatCell(
  model: GridModel,
  coord: CellCoord,
  direction: Direction,
): CellCoord | null {
  const dRow = direction === 'down' ? -1 : 0;
  const dCol = direction === 'across' ? -1 : 0;
  return findNextOpenCell(model, coord.row, coord.col, dRow, dCol);
}

export function isWordFilled(
  word: IndexedWord,
  savedCells: Record<string, SavedCell>,
): boolean {
  return word.cells.every((c) => Boolean(savedCells[cellKey(c.row, c.col)]?.value));
}

export function isWordSolved(
  word: IndexedWord,
  savedCells: Record<string, SavedCell>,
): boolean {
  const answerChars = Array.from(word.answer);
  return word.cells.every((c, i) => {
    const saved = savedCells[cellKey(c.row, c.col)];
    return Boolean(saved?.value) && charsMatch(saved.value, answerChars[i] ?? '');
  });
}

export function countFilledCells(
  model: GridModel,
  savedCells: Record<string, SavedCell>,
): number {
  let count = 0;
  for (let r = 0; r < model.height; r++) {
    for (let c = 0; c < model.width; c++) {
      const cell = model.cells[r][c];
      if (!cell.isBlock && savedCells[cell.key]?.value) {
        count++;
      }
    }
  }
  return count;
}

export function evaluatePuzzleCompletion(
  model: GridModel,
  savedCells: Record<string, SavedCell>,
): { allFilled: boolean; allCorrect: boolean } {
  let allFilled = true;
  let allCorrect = true;

  for (let r = 0; r < model.height; r++) {
    for (let c = 0; c < model.width; c++) {
      const cell = model.cells[r][c];
      if (cell.isBlock) continue;
      const val = savedCells[cell.key]?.value ?? '';
      if (!val) {
        allFilled = false;
        allCorrect = false;
      } else if (!charsMatch(val, cell.answer)) {
        allCorrect = false;
      }
    }
  }

  return { allFilled, allCorrect };
}
