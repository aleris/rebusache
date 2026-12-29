import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { SavedPuzzleState } from '../types/puzzle';
import { computeScoreBreakdown, DIFFICULTY_CONFIG } from '../lib/scoring';

interface ScorePillProps {
  savedState: SavedPuzzleState;
  onRequestCloseMenus?: () => void;
}

function formatRoLetters(count: number): string {
  if (count === 1) return '1 literă';
  const mod100 = count % 100;
  if (count === 0 || (mod100 >= 1 && mod100 <= 19)) return `${count} litere`;
  return `${count} de litere`;
}

export const ScorePill: React.FC<ScorePillProps> = ({
  savedState,
  onRequestCloseMenus,
}) => {
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [focused, setFocused] = useState(false);

  const wrapRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const tooltipId = useId();

  const isOpen = hovered || pinned || focused;
  const breakdown = computeScoreBreakdown(savedState);
  const penalties = DIFFICULTY_CONFIG[savedState.difficulty].penalties;

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPinned(false);
        setHovered(false);
        setFocused(false);
      }
    };

    const handleMouseDown = (e: MouseEvent) => {
      if (!pinned) return;
      const target = e.target as Node | null;
      if (wrapRef.current && target && !wrapRef.current.contains(target)) {
        setPinned(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleMouseDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleMouseDown);
    };
  }, [isOpen, pinned]);

  useLayoutEffect(() => {
    if (!isOpen) return;
    const el = popoverRef.current;
    if (!el) return;

    const clamp = () => {
      el.style.transform = '';
      const rect = el.getBoundingClientRect();
      const margin = 8;
      let shiftX = 0;
      if (rect.left < margin) {
        shiftX = margin - rect.left;
      } else if (rect.right > window.innerWidth - margin) {
        shiftX = window.innerWidth - margin - rect.right;
      }
      if (shiftX !== 0) {
        el.style.transform = `translateX(${Math.round(shiftX)}px)`;
      }
    };

    clamp();
    window.addEventListener('resize', clamp);
    return () => window.removeEventListener('resize', clamp);
  }, [isOpen, breakdown.displayScore, breakdown.displayMax, breakdown.totalPenalty]);

  const handleClick = () => {
    if (pinned) {
      setPinned(false);
      setHovered(false);
      setFocused(false);
    } else {
      onRequestCloseMenus?.();
      setPinned(true);
    }
  };

  const handleFocus = (e: React.FocusEvent<HTMLButtonElement>) => {
    if (e.currentTarget.matches(':focus-visible')) {
      setFocused(true);
    }
  };

  const ariaLabel = breakdown.isCompleted
    ? breakdown.hasPenalty
      ? `Punctaj final: ${breakdown.earned} din ${breakdown.totalMax} puncte (penalizări: −${breakdown.totalPenalty} pct). Detalii punctaj`
      : `Punctaj final: ${breakdown.earned} din ${breakdown.totalMax} puncte, fără penalizări. Detalii punctaj`
    : breakdown.hasPenalty
      ? `Punctaj curent: ${breakdown.earned} din ${breakdown.currentMax} puncte disponibile (maxim inițial ${breakdown.totalMax} pct, penalizări −${breakdown.totalPenalty} pct). Detalii punctaj`
      : `Punctaj curent: ${breakdown.earned} din ${breakdown.currentMax} puncte disponibile, fără penalizări. Detalii punctaj`;

  const pillClasses = [
    'puzzle-score-pill',
    breakdown.isCompleted ? 'is-completed' : '',
    breakdown.hasPenalty ? 'has-penalty' : '',
    isOpen ? 'is-open' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      ref={wrapRef}
      className="score-pill-wrap"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <button
        type="button"
        className={pillClasses}
        aria-expanded={isOpen}
        aria-describedby={isOpen ? tooltipId : undefined}
        aria-label={ariaLabel}
        onClick={handleClick}
        onFocus={handleFocus}
        onBlur={() => setFocused(false)}
      >
        <span className="score-val">{breakdown.displayScore}</span>
        <span className="score-max">/ {breakdown.displayMax}</span>
        <span className="score-unit">pct</span>
      </button>

      {isOpen && (
        <div className="score-popover-bridge">
          <div
            id={tooltipId}
            ref={popoverRef}
            className="score-popover"
            role="tooltip"
          >
            <div className="score-pop-title">Detalii punctaj</div>

            {!breakdown.isCompleted ? (
              <>
                <div className="score-pop-row">
                  <span>Punctaj curent</span>
                  <span className="score-pop-val">{breakdown.earned} pct</span>
                </div>
                <div className="score-pop-row">
                  <span>Maxim inițial (total)</span>
                  <span className="score-pop-val">{breakdown.totalMax} pct</span>
                </div>
                <div className="score-pop-row">
                  <span>Maxim actual</span>
                  <span
                    className={`score-pop-val${breakdown.hasPenalty ? ' score-pop-penalty' : ''}`}
                  >
                    {breakdown.currentMax} pct
                  </span>
                </div>
              </>
            ) : (
              <>
                <div className="score-pop-row">
                  <span>Maxim inițial (total)</span>
                  <span className="score-pop-val">{breakdown.totalMax} pct</span>
                </div>
                <div className="score-pop-row">
                  <span>Punctaj obținut</span>
                  <span className="score-pop-val score-pop-ok">
                    {breakdown.earned} pct
                  </span>
                </div>
              </>
            )}

            <div className="score-pop-divider" role="separator" />

            {breakdown.hasPenalty ? (
              <>
                <div className="score-pop-row score-pop-row-strong">
                  <span>Penalizări</span>
                  <span className="score-pop-val score-pop-penalty">
                    −{breakdown.totalPenalty} pct
                  </span>
                </div>

                {breakdown.checkPenalty > 0 && (
                  <div className="score-pop-row">
                    <span className="score-pop-label-stack">
                      <span>Verificări greșite</span>
                      <span className="score-pop-sub">
                        {formatRoLetters(breakdown.checkWrongCount)} × −
                        {penalties.checkWrongPerLetter} pct
                      </span>
                    </span>
                    <span className="score-pop-val score-pop-penalty">
                      −{breakdown.checkPenalty} pct
                    </span>
                  </div>
                )}

                {breakdown.revealPenalty > 0 && (
                  <div className="score-pop-row">
                    <span className="score-pop-label-stack">
                      <span>Litere dezvăluite</span>
                      <span className="score-pop-sub">
                        {formatRoLetters(breakdown.revealedCount)} × −
                        {penalties.revealPerLetter} pct
                      </span>
                    </span>
                    <span className="score-pop-val score-pop-penalty">
                      −{breakdown.revealPenalty} pct
                    </span>
                  </div>
                )}

                {breakdown.isFlooredAtZero && (
                  <div className="score-pop-note">
                    Punctajul nu poate scădea sub 0 pct.
                  </div>
                )}

                {!breakdown.isCompleted && (
                  <>
                    <div className="score-pop-divider" role="separator" />
                    <div className="score-pop-note">
                      {breakdown.currentMax > 0
                        ? `Primești ${breakdown.currentMax} pct la rezolvarea completă.`
                        : 'Rezolvă careul pentru a-l marca finalizat (0 pct).'}
                    </div>
                  </>
                )}
              </>
            ) : (
              <div className="score-pop-note">
                {breakdown.isCompleted
                  ? 'Rezolvat fără penalizări — punctaj maxim!'
                  : `Nicio penalizare până acum. Primești ${breakdown.currentMax} pct la rezolvarea completă.`}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
