import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Direction, SavedCell } from '../types/puzzle';
import type { CellCoord, GridModel } from '../lib/crossword';
import { ALT_DIACRITIC_MAP, normalizeRomanianChar } from '../lib/romanian';

interface CrosswordGridProps {
  model: GridModel;
  savedCells: Record<string, SavedCell>;
  activeCell: CellCoord;
  direction: Direction;
  activeWordKey?: string;
  hoveredWordKeys: ReadonlySet<string>;
  hoveredCell: CellCoord | null;
  focusTrigger: number;
  onSelectCell: (coord: CellCoord) => void;
  onHoverCell: (coord: CellCoord | null) => void;
  onTypeLetter: (letter: string) => void;
  onBackspace: () => void;
  onDelete: () => void;
  onArrow: (key: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight') => void;
  onToggleDirection: () => void;
  onStepWord: (delta: 1 | -1) => void;
  onJumpWordEdge: (edge: 'start' | 'end') => void;
  onToggleDraft: () => void;
}

export const CrosswordGrid: React.FC<CrosswordGridProps> = ({
  model,
  savedCells,
  activeCell,
  direction,
  activeWordKey,
  hoveredWordKeys,
  hoveredCell,
  focusTrigger,
  onSelectCell,
  onHoverCell,
  onTypeLetter,
  onBackspace,
  onDelete,
  onArrow,
  onToggleDirection,
  onStepWord,
  onJumpWordEdge,
  onToggleDraft,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isFocused, setIsFocused] = useState(false);

  const focusInput = () => {
    inputRef.current?.focus({ preventScroll: true });
  };

  useEffect(() => {
    focusInput();
  }, [focusTrigger]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    // Romanian Programmers Alt shortcuts (Ă, Â, Î, Ș, Ț)
    if (e.altKey && !e.ctrlKey && !e.metaKey) {
      const codeChar = e.code.startsWith('Key') ? e.code.slice(3).toLowerCase() : '';
      const lower = e.key.toLowerCase();
      const mapped = ALT_DIACRITIC_MAP[codeChar] ?? ALT_DIACRITIC_MAP[lower];
      if (mapped) {
        e.preventDefault();
        onTypeLetter(mapped);
        return;
      }
      // Other Alt shortcuts are handled at page level
      return;
    }

    if (e.ctrlKey || e.metaKey) {
      return;
    }

    switch (e.key) {
      case 'ArrowUp':
      case 'ArrowDown':
      case 'ArrowLeft':
      case 'ArrowRight':
        e.preventDefault();
        onArrow(e.key);
        return;
      case 'Backspace':
        e.preventDefault();
        onBackspace();
        return;
      case 'Delete':
        e.preventDefault();
        onDelete();
        return;
      case ' ':
        e.preventDefault();
        onToggleDirection();
        return;
      case 'Tab':
        e.preventDefault();
        onStepWord(e.shiftKey ? -1 : 1);
        return;
      case 'Enter':
        e.preventDefault();
        onStepWord(1);
        return;
      case 'Home':
        e.preventDefault();
        onJumpWordEdge('start');
        return;
      case 'End':
        e.preventDefault();
        onJumpWordEdge('end');
        return;
      case '.':
        e.preventDefault();
        onToggleDraft();
        return;
      default:
        break;
    }

    // Standard single-character desktop typing (including native Romanian keyboards)
    if (e.key.length === 1 && !e.altKey) {
      const normalized = normalizeRomanianChar(e.key);
      if (normalized) {
        e.preventDefault();
        onTypeLetter(normalized);
      }
    }
  };

  // Fallback for mobile soft keyboards (IME / Android / iOS where keyDown key is 'Unidentified')
  const handleBeforeInput = (e: React.FormEvent<HTMLInputElement>) => {
    const native = e.nativeEvent as InputEvent;
    if (native.inputType === 'deleteContentBackward') {
      e.preventDefault();
      onBackspace();
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    e.target.value = '';
    const normalized = normalizeRomanianChar(raw);
    if (normalized) {
      onTypeLetter(normalized);
    }
  };

  const activeWordSet = useMemo(() => {
    const activeWord = activeWordKey
      ? model.wordsByKey[activeWordKey]
      : undefined;
    return new Set(activeWord?.cells.map((c) => `${c.row},${c.col}`) ?? []);
  }, [activeWordKey, model]);

  const hoveredWordCellSet = useMemo(() => {
    const set = new Set<string>();
    for (const key of hoveredWordKeys) {
      const word = model.wordsByKey[key];
      if (!word) continue;
      for (const c of word.cells) {
        set.add(`${c.row},${c.col}`);
      }
    }
    return set;
  }, [hoveredWordKeys, model]);

  const gridStyle = {
    '--cols': model.width,
    '--rows': model.height,
  } as React.CSSProperties;

  return (
    <div
      className={`grid-wrapper ${isFocused ? 'is-focused' : ''}`}
      onClick={focusInput}
    >
      <input
        ref={inputRef}
        type="text"
        className="grid-hidden-input"
        aria-label="Editare grilă rebus"
        inputMode="text"
        autoCapitalize="characters"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="done"
        data-lpignore="true"
        data-1p-ignore="true"
        data-bwignore="true"
        data-form-type="other"
        onFocus={() => setIsFocused(true)}
        onBlur={() => setIsFocused(false)}
        onKeyDown={handleKeyDown}
        onBeforeInput={handleBeforeInput}
        onChange={handleChange}
      />

      <div
        className="crossword-grid"
        style={gridStyle}
        role="grid"
        aria-label={`Grilă rebus ${model.width} pe ${model.height}, direcție ${
          direction === 'across' ? 'orizontal' : 'vertical'
        }`}
        onPointerLeave={() => onHoverCell(null)}
      >
        {model.cells.map((row) =>
          row.map((cell) => {
            if (cell.isBlock) {
              return (
                <div
                  key={cell.key}
                  className="grid-cell is-block"
                  role="gridcell"
                  aria-disabled="true"
                  onPointerEnter={(e) => {
                    if (e.pointerType !== 'touch') {
                      onHoverCell(null);
                    }
                  }}
                  onPointerMove={(e) => {
                    if (e.pointerType !== 'touch') {
                      onHoverCell(null);
                    }
                  }}
                />
              );
            }

            const isActive =
              activeCell.row === cell.row && activeCell.col === cell.col;
            const inWord = activeWordSet.has(cell.key);
            const isHoveredWord = hoveredWordCellSet.has(cell.key);
            const isHoveredCell =
              hoveredCell !== null &&
              hoveredCell.row === cell.row &&
              hoveredCell.col === cell.col;
            const saved = savedCells[cell.key];
            const status = saved?.status ?? 'normal';
            const value = saved?.value ?? '';

            const classes = [
              'grid-cell',
              inWord ? 'in-word' : '',
              isActive ? 'is-active' : '',
              isHoveredWord ? 'is-hover-word' : '',
              isHoveredCell ? 'is-hover-cell' : '',
              value && status !== 'normal' ? `status-${status}` : '',
            ]
              .filter(Boolean)
              .join(' ');

            return (
              <div
                key={cell.key}
                className={classes}
                role="gridcell"
                aria-selected={isActive}
                onPointerEnter={(e) => {
                  if (e.pointerType !== 'touch') {
                    onHoverCell({ row: cell.row, col: cell.col });
                  }
                }}
                onPointerMove={(e) => {
                  if (e.pointerType !== 'touch') {
                    onHoverCell({ row: cell.row, col: cell.col });
                  }
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectCell({ row: cell.row, col: cell.col });
                  focusInput();
                }}
              >
                {cell.number !== undefined && (
                  <span className="cell-meta" aria-hidden="true">
                    <span className="cell-num">{cell.number}</span>
                    {cell.startsAcross && (
                      <span className="cell-arrow cell-arrow-across">→</span>
                    )}
                    {cell.startsDown && (
                      <span className="cell-arrow cell-arrow-down">↓</span>
                    )}
                  </span>
                )}

                {value && status !== 'normal' && (
                  <span className={`cell-marker ${status}`} aria-hidden="true" />
                )}

                <span className="cell-char">{value}</span>

                {isActive && <span className="cell-cursor" aria-hidden="true" />}
              </div>
            );
          }),
        )}
      </div>
    </div>
  );
};
