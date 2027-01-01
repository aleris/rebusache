import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowRight, Check, Eraser, Eye, Pencil } from 'lucide-react';
import type { Difficulty, Direction } from '../types/puzzle';
import {
  computeRevealPenalty,
  formatScore,
  getCheckWrongUnitPenalty,
  getRevealUnitPenalty,
} from '../lib/scoring';
import { PopupMenu } from './PopupMenu';

export type PuzzleMenuId = 'nav' | 'check' | 'reveal' | 'clear' | null;

const DIACRITIC_KEYS: ReadonlyArray<{ ch: string; key: string }> = [
  { ch: 'Ă', key: 'A' },
  { ch: 'Â', key: 'Q' },
  { ch: 'Î', key: 'I' },
  { ch: 'Ș', key: 'S' },
  { ch: 'Ț', key: 'T' },
];

interface ActionToolbarProps {
  difficulty: Difficulty;
  direction: Direction;
  letterCount?: number;
  draftMode: boolean;
  openMenu: PuzzleMenuId;
  canRevealChar: boolean;
  activeWordRevealCount: number;
  onToggleMenu: (menu: Exclude<PuzzleMenuId, null>) => void;
  onCloseMenu: () => void;
  onDismissMenu: () => void;
  onCheckChar: () => void;
  onCheckWord: () => void;
  onCheckAll: () => void;
  onRevealChar: () => void;
  onRevealWord: () => void;
  onToggleDraft: () => void;
  onToggleDirection: () => void;
  onClearWord: () => void;
  onClearAll: () => void;
  onInsertDiacritic: (ch: string) => void;
}

export const ActionToolbar: React.FC<ActionToolbarProps> = ({
  difficulty,
  direction,
  letterCount,
  draftMode,
  openMenu,
  canRevealChar,
  activeWordRevealCount,
  onToggleMenu,
  onCloseMenu,
  onDismissMenu,
  onCheckChar,
  onCheckWord,
  onCheckAll,
  onRevealChar,
  onRevealWord,
  onToggleDraft,
  onToggleDirection,
  onClearWord,
  onClearAll,
  onInsertDiacritic,
}) => {
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const checkUnitPenalty = getCheckWrongUnitPenalty(difficulty, letterCount);
  const revealUnitPenalty = getRevealUnitPenalty(difficulty, letterCount);

  useEffect(() => {
    if (openMenu !== 'clear') {
      setConfirmClearAll(false);
    }
  }, [openMenu]);

  const charRevealCost = canRevealChar ? revealUnitPenalty : 0;
  const wordRevealCost = computeRevealPenalty(
    difficulty,
    activeWordRevealCount,
    letterCount,
  );

  return (
    <div className="controls-bar">

      {/* First row: Edit actions */}
      <div className="controls-actions">
        {/* Writing direction toggle */}
        <button
          type="button"
          className="news-btn"
          title="Comută direcția de scriere (orizontal ↔ vertical) — Spațiu"
          onClick={() => {
            onCloseMenu();
            onToggleDirection();
          }}
        >
          {direction === 'across' ? (
            <ArrowDown size={13} strokeWidth={2.1} />
          ) : (
            <ArrowRight size={13} strokeWidth={2.1} />
          )}
          <span>Direcție</span>
          <kbd className="btn-kbd">Spațiu</kbd>
        </button>

        {/* Draft toggle / mark */}
        <button
          type="button"
          className={`news-btn ${draftMode ? 'active' : ''}`}
          aria-pressed={draftMode}
          title="Marchează litera curentă ca ciornă sau scrie în mod ciornă (tasta .)"
          onClick={() => {
            onCloseMenu();
            onToggleDraft();
          }}
        >
          <Pencil size={12.5} strokeWidth={2.1} />
          <span>Ciornă</span>
          <kbd className="btn-kbd">.</kbd>
        </button>

        {/* Clear menu */}
        <div className="action-group" data-menu-root>
          <button
            type="button"
            className={`news-btn danger ${openMenu === 'clear' ? 'active' : ''}`}
            aria-expanded={openMenu === 'clear'}
            aria-haspopup="menu"
            onClick={() => onToggleMenu('clear')}
          >
            <Eraser size={13} strokeWidth={2.1} />
            <span>Golește</span>
            <span className="menu-dots" aria-hidden="true">
              ···
            </span>
            <kbd className="btn-kbd">Alt+G</kbd>
          </button>
          {openMenu === 'clear' && (
            <PopupMenu ariaLabel="Meniu golire" onDismiss={onDismissMenu}>
              <button
                type="button"
                className="popover-item"
                role="menuitem"
                onClick={() => {
                  onClearWord();
                  onCloseMenu();
                }}
              >
                <span>Cuvântul curent</span>
                <kbd className="btn-kbd">Alt+⌫</kbd>
              </button>
              <button
                type="button"
                className="popover-item danger"
                role="menuitem"
                onClick={() => {
                  if (!confirmClearAll) {
                    setConfirmClearAll(true);
                  } else {
                    onClearAll();
                    onCloseMenu();
                    setConfirmClearAll(false);
                  }
                }}
              >
                <span>
                  {confirmClearAll ? 'Confirmă golirea' : 'Tot careul'}
                </span>
                <kbd className="btn-kbd">⇧Alt+⌫</kbd>
              </button>
            </PopupMenu>
          )}
        </div>

      </div>

      {/* Second row: check + reveal actions */}
      <div className="controls-actions">

        {/* Check menu */}
        <div className="action-group" data-menu-root>
          <button
            type="button"
            className={`news-btn ${openMenu === 'check' ? 'active' : ''}`}
            aria-expanded={openMenu === 'check'}
            aria-haspopup="menu"
            onClick={() => onToggleMenu('check')}
          >
            <Check size={13} strokeWidth={2.3} />
            <span>Verifică</span>
            <span className="menu-dots" aria-hidden="true">
              ···
            </span>
            <kbd className="btn-kbd">Alt+V</kbd>
          </button>
          {openMenu === 'check' && (
            <PopupMenu ariaLabel="Meniu verificare" onDismiss={onDismissMenu}>
              <div className="popover-note">
                Doar literele greșite scad ~−{formatScore(checkUnitPenalty)} pct
              </div>
              <button
                type="button"
                className="popover-item"
                role="menuitem"
                onClick={() => {
                  onCheckChar();
                  onCloseMenu();
                }}
              >
                <span>Litera curentă</span>
                <kbd className="btn-kbd">Alt+L</kbd>
              </button>
              <button
                type="button"
                className="popover-item"
                role="menuitem"
                onClick={() => {
                  onCheckWord();
                  onCloseMenu();
                }}
              >
                <span>Cuvântul curent</span>
                <kbd className="btn-kbd">Alt+C</kbd>
              </button>
              <button
                type="button"
                className="popover-item"
                role="menuitem"
                onClick={() => {
                  onCheckAll();
                  onCloseMenu();
                }}
              >
                <span>Tot careul</span>
                <kbd className="btn-kbd">⇧Alt+V</kbd>
              </button>
            </PopupMenu>
          )}
        </div>

        {/* Reveal menu (letter or word) */}
        <div className="action-group" data-menu-root>
          <button
            type="button"
            className={`news-btn ${openMenu === 'reveal' ? 'active' : ''}`}
            aria-expanded={openMenu === 'reveal'}
            aria-haspopup="menu"
            onClick={() => onToggleMenu('reveal')}
          >
            <Eye size={13} strokeWidth={2.1} />
            <span>Dezvăluie</span>
            <span className="menu-dots" aria-hidden="true">
              ···
            </span>
            <kbd className="btn-kbd">Alt+D</kbd>
          </button>
          {openMenu === 'reveal' && (
            <PopupMenu ariaLabel="Meniu dezvăluire" onDismiss={onDismissMenu}>
              <div className="popover-note">
                ~−{formatScore(revealUnitPenalty)} pct pentru fiecare literă dezvăluită
              </div>
              <button
                type="button"
                className="popover-item"
                role="menuitem"
                onClick={() => {
                  onRevealChar();
                  onCloseMenu();
                }}
              >
                <span className="popover-item-label">
                  <span>Litera curentă</span>
                  <span className="popover-penalty">
                    {charRevealCost > 0
                      ? `−${formatScore(charRevealCost)} pct`
                      : '0 pct'}
                  </span>
                </span>
                <kbd className="btn-kbd">⇧Alt+L</kbd>
              </button>
              <button
                type="button"
                className="popover-item"
                role="menuitem"
                onClick={() => {
                  onRevealWord();
                  onCloseMenu();
                }}
              >
                <span className="popover-item-label">
                  <span>Cuvântul curent</span>
                  <span className="popover-penalty">
                    {wordRevealCost > 0
                      ? `−${formatScore(wordRevealCost)} pct (${activeWordRevealCount} lit.)`
                      : '0 pct'}
                  </span>
                </span>
                <kbd className="btn-kbd">⇧Alt+C</kbd>
              </button>
            </PopupMenu>
          )}
        </div>

      </div>

      {/* Third row: Romanian diacritics quick-insert */}
      <div className="diacritics-strip" aria-label="Diacritice românești">
        <span className="diacritics-prefix" aria-hidden="true">
          <kbd className="btn-kbd">Alt</kbd>+
        </span>
        {DIACRITIC_KEYS.map(({ ch, key }) => (
          <button
            key={ch}
            type="button"
            className="diacritic-key"
            title={`Inserează ${ch} (Alt+${key})`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onInsertDiacritic(ch)}
          >
            <span className="diacritic-char">{ch}</span>
            <span className="diacritic-hint" aria-hidden="true">
              {key}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
};
