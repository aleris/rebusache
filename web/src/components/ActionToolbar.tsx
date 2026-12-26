import React, { useEffect, useRef, useState } from 'react';
import { Check, Eraser, Eye, Pencil } from 'lucide-react';
import type { Difficulty } from '../types/puzzle';
import { DIFFICULTY_CONFIG } from '../lib/scoring';
import { RO_DIACRITICS } from '../lib/romanian';

interface ActionToolbarProps {
  difficulty: Difficulty;
  draftMode: boolean;
  onCheckChar: () => void;
  onCheckWord: () => void;
  onCheckAll: () => void;
  onRevealWord: () => void;
  onToggleDraft: () => void;
  onClearWord: () => void;
  onClearAll: () => void;
  onInsertDiacritic: (ch: string) => void;
}

type OpenMenu = 'check' | 'clear' | null;

export const ActionToolbar: React.FC<ActionToolbarProps> = ({
  difficulty,
  draftMode,
  onCheckChar,
  onCheckWord,
  onCheckAll,
  onRevealWord,
  onToggleDraft,
  onClearWord,
  onClearAll,
  onInsertDiacritic,
}) => {
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const barRef = useRef<HTMLDivElement>(null);
  const penalties = DIFFICULTY_CONFIG[difficulty].penalties;

  useEffect(() => {
    if (!openMenu) {
      setConfirmClearAll(false);
      return;
    }
    const handleOutside = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [openMenu]);

  return (
    <div className="controls-bar" ref={barRef}>
      {/* Check menu */}
      <div className="action-group">
        <button
          type="button"
          className={`tool-btn ${openMenu === 'check' ? 'active' : ''}`}
          aria-expanded={openMenu === 'check'}
          onClick={() => setOpenMenu((m) => (m === 'check' ? null : 'check'))}
        >
          <Check size={14} strokeWidth={2.2} />
          <span>Verifică</span>
        </button>
        {openMenu === 'check' && (
          <div className="tool-popover" role="menu">
            <button
              type="button"
              className="popover-item"
              role="menuitem"
              onClick={() => {
                onCheckChar();
                setOpenMenu(null);
              }}
            >
              <span>Litera curentă</span>
              <span className="popover-penalty">-{penalties.checkChar} pct</span>
            </button>
            <button
              type="button"
              className="popover-item"
              role="menuitem"
              onClick={() => {
                onCheckWord();
                setOpenMenu(null);
              }}
            >
              <span>Cuvântul curent</span>
              <span className="popover-penalty">-{penalties.checkWord} pct</span>
            </button>
            <button
              type="button"
              className="popover-item"
              role="menuitem"
              onClick={() => {
                onCheckAll();
                setOpenMenu(null);
              }}
            >
              <span>Tot careul</span>
              <span className="popover-penalty">-{penalties.checkAll} pct</span>
            </button>
          </div>
        )}
      </div>

      {/* Reveal Word */}
      <button
        type="button"
        className="tool-btn"
        title={`Dezvăluie cuvântul curent (-${penalties.revealWord} pct)`}
        onClick={() => {
          setOpenMenu(null);
          onRevealWord();
        }}
      >
        <Eye size={14} strokeWidth={2} />
        <span>Dezvăluie (-{penalties.revealWord})</span>
      </button>

      {/* Draft toggle / mark */}
      <button
        type="button"
        className={`tool-btn ${draftMode ? 'active' : ''}`}
        aria-pressed={draftMode}
        title="Marchează litera curentă ca ciornă sau scrie în mod ciornă (tasta .)"
        onClick={() => {
          setOpenMenu(null);
          onToggleDraft();
        }}
      >
        <Pencil size={13} strokeWidth={2} />
        <span>Ciornă</span>
      </button>

      {/* Clear menu */}
      <div className="action-group">
        <button
          type="button"
          className={`tool-btn danger ${openMenu === 'clear' ? 'active' : ''}`}
          aria-expanded={openMenu === 'clear'}
          onClick={() => setOpenMenu((m) => (m === 'clear' ? null : 'clear'))}
        >
          <Eraser size={14} strokeWidth={2} />
          <span>Șterge</span>
        </button>
        {openMenu === 'clear' && (
          <div className="tool-popover" role="menu">
            <button
              type="button"
              className="popover-item"
              role="menuitem"
              onClick={() => {
                onClearWord();
                setOpenMenu(null);
              }}
            >
              <span>Cuvântul curent</span>
            </button>
            {!confirmClearAll ? (
              <button
                type="button"
                className="popover-item danger"
                role="menuitem"
                onClick={() => setConfirmClearAll(true)}
              >
                <span>Tot careul</span>
              </button>
            ) : (
              <button
                type="button"
                className="popover-item danger"
                role="menuitem"
                onClick={() => {
                  onClearAll();
                  setOpenMenu(null);
                  setConfirmClearAll(false);
                }}
              >
                <span>Confirmă ștergerea totală</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Romanian diacritics quick-insert */}
      <div className="diacritics-strip" aria-label="Diacritice românești">
        {RO_DIACRITICS.map((ch) => (
          <button
            key={ch}
            type="button"
            className="diacritic-key"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onInsertDiacritic(ch)}
          >
            {ch}
          </button>
        ))}
      </div>
    </div>
  );
};
