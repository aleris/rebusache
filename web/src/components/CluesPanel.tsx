import React, { useEffect, useRef } from 'react';
import type { SavedCell } from '../types/puzzle';
import type { GridModel, IndexedWord } from '../lib/crossword';
import { isWordFilled } from '../lib/crossword';

interface CluesPanelProps {
  model: GridModel;
  savedCells: Record<string, SavedCell>;
  activeWordKey?: string;
  onSelectWord: (word: IndexedWord) => void;
}

export const CluesPanel: React.FC<CluesPanelProps> = ({
  model,
  savedCells,
  activeWordKey,
  onSelectWord,
}) => {
  const activeItemRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    activeItemRef.current?.scrollIntoView({
      block: 'nearest',
      behavior: 'smooth',
    });
  }, [activeWordKey]);

  const renderColumn = (
    words: IndexedWord[],
    title: string,
    arrow: string,
    extraClass: string,
  ) => (
    <section className={`clues-col ${extraClass}`} aria-label={title}>
      <h2 className="clues-heading">
        <span>{title}</span>
        <span className="clues-heading-arrow" aria-hidden="true">
          {arrow}
        </span>
      </h2>
      <ul className="clues-list">
        {words.map((word) => {
          const isActive = word.key === activeWordKey;
          const filled = isWordFilled(word, savedCells);
          return (
            <li key={word.key}>
              <button
                ref={isActive ? activeItemRef : undefined}
                type="button"
                className={`clue-item ${isActive ? 'active' : ''} ${
                  filled ? 'filled' : ''
                }`}
                onClick={() => onSelectWord(word)}
              >
                <span className="clue-num">{word.number}.</span>
                <span className="clue-text">{word.clue}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );

  return (
    <aside className="clues-columns" aria-label="Definiții">
      {renderColumn(model.acrossWords, 'Orizontal', '→', 'clues-col-across')}
      {renderColumn(model.downWords, 'Vertical', '↓', 'clues-col-down')}
    </aside>
  );
};
