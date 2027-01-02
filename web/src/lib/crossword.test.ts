import { describe, expect, it } from 'vitest';
import type { PuzzleData, SavedCell } from '../types/puzzle';
import {
  buildGridModel,
  cellKey,
  countFilledCells,
  evaluatePuzzleCompletion,
  findAdvanceCell,
  findEntryLandingCell,
  findNextOpenCell,
  findRetreatCell,
  getActiveWordKey,
  isCellLocked,
  isWordFilled,
  isWordSolved,
  wordKey,
} from './crossword';

function makePuzzle(overrides: Partial<PuzzleData> = {}): PuzzleData {
  return {
    date: '2026-12-25',
    difficulty: 'easy',
    title: 'Test',
    author: 'Test',
    copyright: '',
    width: 3,
    height: 3,
    words_source: '',
    fold_diacritics: false,
    grid: ['ABC', 'DE.', '#FG'],
    across: [
      { number: 1, row: 0, col: 0, length: 3, answer: 'ABC', clue: 'a' },
      { number: 2, row: 1, col: 0, length: 2, answer: 'DE', clue: 'b' },
      { number: 3, row: 2, col: 1, length: 2, answer: 'FG', clue: 'c' },
    ],
    down: [
      { number: 1, row: 0, col: 0, length: 2, answer: 'AD', clue: 'd' },
      { number: 2, row: 0, col: 1, length: 2, answer: 'BE', clue: 'e' },
      { number: 4, row: 0, col: 2, length: 1, answer: 'C', clue: 'f' },
    ],
    ...overrides,
  };
}

function cellsFromEntries(entries: Record<string, string>): Record<string, SavedCell> {
  const cells: Record<string, SavedCell> = {};
  for (const [key, value] of Object.entries(entries)) {
    cells[key] = { value, status: 'normal' };
  }
  return cells;
}

const solvedCells = (): Record<string, SavedCell> =>
  cellsFromEntries({
    '0,0': 'A',
    '0,1': 'B',
    '0,2': 'C',
    '1,0': 'D',
    '1,1': 'E',
    '2,1': 'F',
    '2,2': 'G',
  });

describe('buildGridModel', () => {
  it('indexes playable cells, blocks, numbering, and word keys', () => {
    const model = buildGridModel(makePuzzle());

    expect(model.width).toBe(3);
    expect(model.height).toBe(3);
    expect(model.playableCellCount).toBe(7);
    expect(Object.keys(model.wordsByKey).sort()).toEqual(
      ['across:1', 'across:2', 'across:3', 'down:1', 'down:2', 'down:4'].sort(),
    );
    expect(model.acrossWords.map((w) => w.key)).toEqual(['across:1', 'across:2', 'across:3']);
    expect(model.downWords.map((w) => w.key)).toEqual(['down:1', 'down:2', 'down:4']);
    expect(model.orderedWords.map((w) => w.key)).toEqual([
      'across:1',
      'across:2',
      'across:3',
      'down:1',
      'down:2',
      'down:4',
    ]);

    const topLeft = model.cells[0][0];
    expect(topLeft).toMatchObject({
      row: 0,
      col: 0,
      key: '0,0',
      isBlock: false,
      answer: 'A',
      number: 1,
      startsAcross: true,
      startsDown: true,
      acrossWordKey: 'across:1',
      downWordKey: 'down:1',
    });

    const middleLeft = model.cells[1][0];
    expect(middleLeft).toMatchObject({
      answer: 'D',
      number: 2,
      startsAcross: true,
      startsDown: false,
      acrossWordKey: 'across:2',
      downWordKey: 'down:1',
    });

    const block = model.cells[1][2];
    expect(block.isBlock).toBe(true);
    expect(block.answer).toBe('');
    expect(block.acrossWordKey).toBeUndefined();
    expect(block.downWordKey).toBeUndefined();

    expect(model.cells[0][2]).toMatchObject({
      number: 4,
      startsAcross: false,
      startsDown: true,
      acrossWordKey: 'across:1',
      downWordKey: 'down:4',
    });

    const acrossWord = model.wordsByKey['across:1'];
    expect(acrossWord.direction).toBe('across');
    expect(acrossWord.cells).toEqual([
      { row: 0, col: 0 },
      { row: 0, col: 1 },
      { row: 0, col: 2 },
    ]);
    const downWord = model.wordsByKey['down:1'];
    expect(downWord.direction).toBe('down');
    expect(downWord.cells).toEqual([
      { row: 0, col: 0 },
      { row: 1, col: 0 },
    ]);
  });

  it('treats ., #, space, and missing characters as blocks and pads short rows', () => {
    const model = buildGridModel(
      makePuzzle({
        width: 4,
        height: 3,
        grid: ['A.# ', ' B', 'C  D'],
        across: [],
        down: [],
      }),
    );

    expect(model.playableCellCount).toBe(4);
    expect(model.cells[0].map((c) => c.isBlock)).toEqual([false, true, true, true]);
    expect(model.cells[1].map((c) => c.isBlock)).toEqual([true, false, true, true]);
    expect(model.cells[2].map((c) => c.answer)).toEqual(['C', '', '', 'D']);
  });

  it('pads entirely missing rows as blocks', () => {
    const model = buildGridModel(
      makePuzzle({ width: 2, height: 3, grid: ['AB'], across: [], down: [] }),
    );
    expect(model.cells[1].every((c) => c.isBlock)).toBe(true);
    expect(model.cells[2].every((c) => c.isBlock)).toBe(true);
    expect(model.playableCellCount).toBe(2);
  });

  it('records out-of-bounds word cells without mapping missing grid cells', () => {
    const model = buildGridModel(
      makePuzzle({
        width: 2,
        height: 2,
        grid: ['AB', 'CD'],
        across: [{ number: 1, row: 1, col: 1, length: 3, answer: 'CXY', clue: 'edge' }],
        down: [],
      }),
    );

    expect(model.wordsByKey['across:1'].cells).toEqual([
      { row: 1, col: 1 },
      { row: 1, col: 2 },
      { row: 1, col: 3 },
    ]);
    expect(model.cells[1][1].startsAcross).toBe(true);
    expect(model.cells[1][1].number).toBe(1);
  });
});

describe('cell/word key helpers and locking', () => {
  it('builds stable composite keys', () => {
    expect(cellKey(2, 14)).toBe('2,14');
    expect(wordKey('across', 7)).toBe('across:7');
    expect(wordKey('down', 7)).toBe('down:7');
  });

  it('locks only revealed and correct cells', () => {
    expect(isCellLocked(undefined)).toBe(false);
    expect(isCellLocked({ value: 'A', status: 'normal' })).toBe(false);
    expect(isCellLocked({ value: 'A', status: 'draft' })).toBe(false);
    expect(isCellLocked({ value: 'A', status: 'wrong' })).toBe(false);
    expect(isCellLocked({ value: 'A', status: 'correct' })).toBe(true);
    expect(isCellLocked({ value: 'A', status: 'revealed' })).toBe(true);
  });
});

describe('getActiveWordKey', () => {
  const model = buildGridModel(makePuzzle());

  it('returns the word for the requested direction with fallback to the other direction', () => {
    expect(getActiveWordKey(model, { row: 0, col: 0 }, 'across')).toBe('across:1');
    expect(getActiveWordKey(model, { row: 0, col: 0 }, 'down')).toBe('down:1');
    expect(getActiveWordKey(model, { row: 2, col: 1 }, 'across')).toBe('across:3');
    expect(getActiveWordKey(model, { row: 2, col: 1 }, 'down')).toBe('across:3');
  });

  it('returns undefined for blocks and out-of-bounds coordinates', () => {
    expect(getActiveWordKey(model, { row: 1, col: 2 }, 'across')).toBeUndefined();
    expect(getActiveWordKey(model, { row: 9, col: 9 }, 'down')).toBeUndefined();
  });

  it('returns undefined for an open cell not covered by any word', () => {
    const empty = buildGridModel(makePuzzle({ across: [], down: [] }));
    expect(getActiveWordKey(empty, { row: 0, col: 0 }, 'across')).toBeUndefined();
  });
});

describe('findNextOpenCell', () => {
  it('jumps over blocks within the row/column and returns null at grid edges', () => {
    const model = buildGridModel(
      makePuzzle({ width: 3, height: 1, grid: ['A.B'], across: [], down: [] }),
    );

    expect(findNextOpenCell(model, 0, 0, 0, 1)).toEqual({ row: 0, col: 2 });
    expect(findNextOpenCell(model, 0, 0, 0, -1)).toBeNull();
    expect(findNextOpenCell(model, 0, 2, 0, -1)).toEqual({ row: 0, col: 0 });
    expect(findNextOpenCell(model, 0, 0, 1, 0)).toBeNull();
  });

  it('finds the immediate next open cell along rows and columns', () => {
    const model = buildGridModel(makePuzzle());
    expect(findNextOpenCell(model, 0, 0, 0, 1)).toEqual({ row: 0, col: 1 });
    expect(findNextOpenCell(model, 0, 0, 1, 0)).toEqual({ row: 1, col: 0 });
    // Block at (1,2) followed by the right edge yields null.
    expect(findNextOpenCell(model, 1, 1, 0, 1)).toBeNull();
  });
});

describe('findEntryLandingCell', () => {
  const model = buildGridModel(makePuzzle());
  const word = model.wordsByKey['across:1'];

  it('selects the first cell without a saved value', () => {
    expect(findEntryLandingCell(word, {})).toEqual({ row: 0, col: 0 });
    expect(findEntryLandingCell(word, cellsFromEntries({ '0,0': 'A' }))).toEqual({
      row: 0,
      col: 1,
    });
    // Empty string counts as not filled.
    expect(
      findEntryLandingCell(word, cellsFromEntries({ '0,0': 'A', '0,1': '' })),
    ).toEqual({ row: 0, col: 1 });
  });

  it('returns the word start when every cell is filled, including locked cells', () => {
    const filled: Record<string, SavedCell> = {
      '0,0': { value: 'A', status: 'correct' },
      '0,1': { value: 'B', status: 'revealed' },
      '0,2': { value: 'C', status: 'normal' },
    };
    expect(findEntryLandingCell(word, filled)).toEqual({ row: 0, col: 0 });
  });
});

describe('findAdvanceCell', () => {
  const model = buildGridModel(makePuzzle());

  it('advances to the next cell inside the active word', () => {
    expect(findAdvanceCell(model, { row: 0, col: 0 }, 'across', {})).toEqual({
      row: 0,
      col: 1,
    });
    expect(findAdvanceCell(model, { row: 0, col: 0 }, 'down', {})).toEqual({
      row: 1,
      col: 0,
    });
  });

  it('skips locked cells later in the word', () => {
    const saved: Record<string, SavedCell> = {
      '0,1': { value: 'B', status: 'revealed' },
    };
    expect(findAdvanceCell(model, { row: 0, col: 0 }, 'across', saved)).toEqual({
      row: 0,
      col: 2,
    });
  });

  it('falls back to the immediate next cell in the word when later cells are locked', () => {
    const saved: Record<string, SavedCell> = {
      '0,2': { value: 'C', status: 'correct' },
    };
    expect(findAdvanceCell(model, { row: 0, col: 1 }, 'across', saved)).toEqual({
      row: 0,
      col: 2,
    });
  });

  it('jumps to the next open cell past a block at the end of a word', () => {
    const gapModel = buildGridModel(
      makePuzzle({
        width: 4,
        height: 1,
        grid: ['AB.C'],
        across: [
          { number: 1, row: 0, col: 0, length: 2, answer: 'AB', clue: 'a' },
          { number: 2, row: 0, col: 3, length: 1, answer: 'C', clue: 'b' },
        ],
        down: [],
      }),
    );
    expect(
      findAdvanceCell(gapModel, { row: 0, col: 1 }, 'across', {}),
    ).toEqual({ row: 0, col: 3 });
  });

  it('jumps to the next open cell down a column at the end of a down word', () => {
    expect(findAdvanceCell(model, { row: 1, col: 1 }, 'down', {})).toEqual({
      row: 2,
      col: 1,
    });
  });

  it('stays put when no open cell exists further in the direction', () => {
    expect(findAdvanceCell(model, { row: 0, col: 2 }, 'across', {})).toEqual({
      row: 0,
      col: 2,
    });
    expect(findAdvanceCell(model, { row: 2, col: 2 }, 'down', {})).toEqual({
      row: 2,
      col: 2,
    });
  });

  it('moves past blocks even when the current cell has no active word', () => {
    const gapModel = buildGridModel(
      makePuzzle({ width: 3, height: 1, grid: ['A.B'], across: [], down: [] }),
    );
    expect(findAdvanceCell(gapModel, { row: 0, col: 0 }, 'across', {})).toEqual({
      row: 0,
      col: 2,
    });
    expect(findAdvanceCell(gapModel, { row: 0, col: 2 }, 'across', {})).toEqual({
      row: 0,
      col: 2,
    });
  });
});

describe('findRetreatCell', () => {
  it('moves to the previous open cell and jumps over blocks', () => {
    const model = buildGridModel(
      makePuzzle({ width: 3, height: 1, grid: ['A.B'], across: [], down: [] }),
    );
    expect(findRetreatCell(model, { row: 0, col: 2 }, 'across')).toEqual({
      row: 0,
      col: 0,
    });
    expect(findRetreatCell(model, { row: 0, col: 0 }, 'across')).toBeNull();
    expect(findRetreatCell(model, { row: 0, col: 2 }, 'down')).toBeNull();
  });
});

describe('word fill & solve checks', () => {
  const model = buildGridModel(makePuzzle());

  it('detects filled words regardless of correctness', () => {
    const word = model.wordsByKey['across:2'];
    expect(isWordFilled(word, cellsFromEntries({ '1,0': 'D' }))).toBe(false);
    expect(
      isWordFilled(word, cellsFromEntries({ '1,0': 'D', '1,1': '' })),
    ).toBe(false);
    expect(
      isWordFilled(word, cellsFromEntries({ '1,0': 'X', '1,1': 'Y' })),
    ).toBe(true);
  });

  it('detects solved words exactly', () => {
    const word = model.wordsByKey['across:2'];
    expect(isWordSolved(word, cellsFromEntries({ '1,0': 'D', '1,1': 'E' }))).toBe(
      true,
    );
    expect(isWordSolved(word, cellsFromEntries({ '1,0': 'D' }))).toBe(false);
    expect(
      isWordSolved(word, cellsFromEntries({ '1,0': 'D', '1,1': 'X' })),
    ).toBe(false);
    expect(
      isWordSolved(word, cellsFromEntries({ '1,0': 'D', '1,1': '' })),
    ).toBe(false);
  });

  it('accepts folded diacritics when solving a word', () => {
    const diacriticModel = buildGridModel(
      makePuzzle({
        width: 2,
        height: 1,
        grid: ['ȘA'],
        across: [
          { number: 1, row: 0, col: 0, length: 2, answer: 'ȘA', clue: 'da' },
        ],
        down: [],
      }),
    );
    const word = diacriticModel.wordsByKey['across:1'];
    expect(isWordSolved(word, cellsFromEntries({ '0,0': 'S', '0,1': 'A' }))).toBe(
      true,
    );
    expect(isWordSolved(word, cellsFromEntries({ '0,0': 'Ș', '0,1': 'A' }))).toBe(
      true,
    );
    expect(isWordSolved(word, cellsFromEntries({ '0,0': 'S', '0,1': 'B' }))).toBe(
      false,
    );
  });
});

describe('countFilledCells', () => {
  it('counts only non-block cells with a non-empty value', () => {
    const model = buildGridModel(makePuzzle());
    const saved: Record<string, SavedCell> = {
      ...cellsFromEntries({ '0,0': 'A', '1,1': 'E' }),
      '0,1': { value: '', status: 'normal' },
      // Saved value on a block cell must not count.
      '2,0': { value: 'X', status: 'normal' },
    };
    expect(countFilledCells(model, saved)).toBe(2);
    expect(countFilledCells(model, {})).toBe(0);
    expect(countFilledCells(model, solvedCells())).toBe(7);
  });
});

describe('evaluatePuzzleCompletion', () => {
  const model = buildGridModel(makePuzzle());

  it('reports filled and correct when every playable cell matches', () => {
    const result = evaluatePuzzleCompletion(model, solvedCells());
    expect(result).toEqual({ allFilled: true, allCorrect: true });
  });

  it('ignores saved values on block cells', () => {
    const saved = solvedCells();
    saved['2,0'] = { value: 'Z', status: 'wrong' };
    expect(evaluatePuzzleCompletion(model, saved)).toEqual({
      allFilled: true,
      allCorrect: true,
    });
  });

  it('reports allFilled true but allCorrect false on a wrong letter', () => {
    const saved = solvedCells();
    saved['2,2'] = { value: 'X', status: 'wrong' };
    expect(evaluatePuzzleCompletion(model, saved)).toEqual({
      allFilled: true,
      allCorrect: false,
    });
  });

  it('reports both false when any playable cell is empty', () => {
    const saved = solvedCells();
    delete saved['2,2'];
    expect(evaluatePuzzleCompletion(model, saved)).toEqual({
      allFilled: false,
      allCorrect: false,
    });
  });

  it('accepts folded diacritics for grid answers', () => {
    const diacriticModel = buildGridModel(
      makePuzzle({
        width: 2,
        height: 1,
        grid: ['ȘA'],
        across: [
          { number: 1, row: 0, col: 0, length: 2, answer: 'ȘA', clue: 'da' },
        ],
        down: [],
      }),
    );
    expect(
      evaluatePuzzleCompletion(
        diacriticModel,
        cellsFromEntries({ '0,0': 'S', '0,1': 'A' }),
      ),
    ).toEqual({ allFilled: true, allCorrect: true });
  });
});
