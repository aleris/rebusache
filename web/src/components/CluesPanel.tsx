import React, { useEffect, useRef } from 'react';
import { ExternalLink } from 'lucide-react';
import type { SavedCell } from '../types/puzzle';
import type { GridModel, IndexedWord } from '../lib/crossword';
import { isWordFilled, isWordSolved } from '../lib/crossword';

interface CluesPanelProps {
  model: GridModel;
  savedCells: Record<string, SavedCell>;
  activeWordKey?: string;
  hoveredWordKeys: ReadonlySet<string>;
  showAnswerWords?: boolean;
  onSelectWord: (word: IndexedWord) => void;
  onHoverWord: (wordKey: string | null) => void;
}

export const CluesPanel: React.FC<CluesPanelProps> = ({
  model,
  savedCells,
  activeWordKey,
  hoveredWordKeys,
  showAnswerWords = false,
  onSelectWord,
  onHoverWord,
}) => {
  const activeItemRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const item = activeItemRef.current;
    const list = item?.closest<HTMLElement>('.clues-list');
    if (!item || !list || list.scrollHeight <= list.clientHeight) return;

    const listRect = list.getBoundingClientRect();
    const itemRect = item.getBoundingClientRect();
    const margin = 4;
    const maxScroll = list.scrollHeight - list.clientHeight;
    const topTarget = Math.max(
      0,
      list.scrollTop - (listRect.top + margin - itemRect.top),
    );

    let targetTop: number | null = null;
    if (itemRect.top < listRect.top + margin) {
      targetTop = topTarget;
    } else if (itemRect.bottom > listRect.bottom - margin) {
      targetTop = Math.min(
        topTarget,
        maxScroll,
        list.scrollTop + (itemRect.bottom - (listRect.bottom - margin)),
      );
    }

    if (targetTop !== null && Math.abs(targetTop - list.scrollTop) > 0.5) {
      list.scrollTo({
        top: targetTop,
        behavior: 'smooth',
      });
    }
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
      <ul className="clues-list" onPointerLeave={() => onHoverWord(null)}>
        {words.map((word) => {
          const isActive = word.key === activeWordKey;
          const isHovered = hoveredWordKeys.has(word.key);
          const filled = isWordFilled(word, savedCells);
          const solved = isWordSolved(word, savedCells);
          return (
            <li key={word.key} className="clue-row">
              <button
                ref={isActive ? activeItemRef : undefined}
                type="button"
                className={`clue-item ${isActive ? 'active' : ''} ${
                  isHovered ? 'is-hovered' : ''
                } ${filled ? 'filled' : ''} ${solved ? 'solved' : ''}`}
                onClick={() => onSelectWord(word)}
                onPointerEnter={(e) => {
                  if (e.pointerType !== 'touch') {
                    onHoverWord(word.key);
                  }
                }}
                onPointerMove={(e) => {
                  if (e.pointerType !== 'touch') {
                    onHoverWord(word.key);
                  }
                }}
              >
                <span className="clue-num">{word.number}.</span>
                <span className="clue-body">
                  <span className="clue-text">{word.clue}</span>
                  {import.meta.env.DEV && showAnswerWords && (
                    <>
                      {' '}
                      <span className="clue-dev-answer">{word.answer}</span>
                    </>
                  )}
                </span>
              </button>
              {solved && (
                <a
                  className="clue-dex-link"
                  href={`https://dexonline.ro/definitie/${encodeURIComponent(
                    word.answer.toLowerCase(),
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Deschide „${word.answer}” pe dexonline`}
                  title="Vezi definiția pe dexonline"
                  onPointerEnter={(e) => {
                    if (e.pointerType !== 'touch') {
                      onHoverWord(word.key);
                    }
                  }}
                  onPointerMove={(e) => {
                    if (e.pointerType !== 'touch') {
                      onHoverWord(word.key);
                    }
                  }}
                >
                  <ExternalLink size={13} aria-hidden="true" />
                </a>
              )}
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
