import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { SavedPuzzleState } from '../types/puzzle';
import { computeScoreBreakdown, formatScore } from '../lib/scoring';

interface ScorePillProps {
  savedState: SavedPuzzleState;
  letterCount?: number;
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
  letterCount,
  onRequestCloseMenus,
}) => {
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [focused, setFocused] = useState(false);

  const wrapRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const tooltipId = useId();

  const isOpen = hovered || pinned || focused;
  const breakdown = computeScoreBreakdown(savedState, letterCount);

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

  const displayScoreText = formatScore(breakdown.displayScore);
  const displayMaxText = formatScore(breakdown.displayMax);
  const totalMaxText = formatScore(breakdown.totalMax);
  const currentMaxText = formatScore(breakdown.currentMax);
  const earnedText = formatScore(breakdown.earned);
  const penaltyHeaderText = formatScore(
    breakdown.isCompleted ? breakdown.rawTotalPenalty : breakdown.totalPenalty,
  );
  const projectedFinalText = formatScore(breakdown.projectedFinalScore);

  const ariaLabel = breakdown.isCompleted
    ? breakdown.hasPenalty
      ? `Punctaj final: ${earnedText} din ${totalMaxText} puncte (penalizări: −${penaltyHeaderText} pct). Detalii punctaj`
      : `Punctaj final: ${earnedText} din ${totalMaxText} puncte, fără penalizări. Detalii punctaj`
    : breakdown.hasPenalty
      ? `Punctaj curent: ${earnedText} din ${currentMaxText} puncte disponibile (maxim inițial ${totalMaxText} pct, penalizări −${penaltyHeaderText} pct). Detalii punctaj`
      : `Punctaj curent: ${earnedText} din ${currentMaxText} puncte disponibile, fără penalizări. Detalii punctaj`;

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
        <span className="score-val">{displayScoreText}</span>
        <span className="score-max">/ {displayMaxText}</span>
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
                  <span className="score-pop-val">{earnedText} pct</span>
                </div>
                <div className="score-pop-row">
                  <span>Maxim inițial (total)</span>
                  <span className="score-pop-val">{totalMaxText} pct</span>
                </div>
                <div className="score-pop-row">
                  <span>Maxim actual</span>
                  <span
                    className={`score-pop-val${breakdown.hasPenalty ? ' score-pop-penalty' : ''}`}
                  >
                    {currentMaxText} pct
                  </span>
                </div>
              </>
            ) : (
              <>
                <div className="score-pop-row">
                  <span>Maxim inițial (total)</span>
                  <span className="score-pop-val">{totalMaxText} pct</span>
                </div>
                <div className="score-pop-row">
                  <span>Punctaj obținut</span>
                  <span className="score-pop-val score-pop-ok">
                    {earnedText} pct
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
                    −{penaltyHeaderText} pct
                  </span>
                </div>

                {breakdown.checkPenalty > 0 && (
                  <div className="score-pop-row">
                    <span className="score-pop-label-stack">
                      <span>Verificări greșite</span>
                      <span className="score-pop-sub">
                        {formatRoLetters(breakdown.checkWrongCount)} × ~−
                        {formatScore(breakdown.checkWrongUnitPenalty)} pct
                      </span>
                    </span>
                    <span className="score-pop-val score-pop-penalty">
                      −{formatScore(breakdown.checkPenalty)} pct
                    </span>
                  </div>
                )}

                {breakdown.revealPenalty > 0 && (
                  <div className="score-pop-row">
                    <span className="score-pop-label-stack">
                      <span>Litere dezvăluite</span>
                      <span className="score-pop-sub">
                        {formatRoLetters(breakdown.revealedCount)} × ~−
                        {formatScore(breakdown.revealUnitPenalty)} pct
                      </span>
                    </span>
                    <span className="score-pop-val score-pop-penalty">
                      −{formatScore(breakdown.revealPenalty)} pct
                    </span>
                  </div>
                )}

                {breakdown.isFlooredAtZero && (
                  <div className="score-pop-note">
                    Punctajul nu poate scădea sub 0 pct.
                  </div>
                )}

                {!breakdown.isCompleted ? (
                  <>
                    <div className="score-pop-divider" role="separator" />
                    <div className="score-pop-note">
                      {breakdown.projectedFinalScore > 0
                        ? breakdown.wasCappedBelowPerfect
                          ? `Primești ${projectedFinalText} pct la final (maxim ${projectedFinalText} pct cu penalizări).`
                          : breakdown.projectedFinalScore !== breakdown.currentMax
                            ? `Primești ${projectedFinalText} pct la final (rotunjit la întreg din ${currentMaxText} pct).`
                            : `Primești ${projectedFinalText} pct la rezolvarea completă.`
                        : 'Rezolvă careul pentru a-l marca finalizat (0 pct).'}
                    </div>
                  </>
                ) : (
                  breakdown.wasRoundedAtCompletion && (
                    <>
                      <div className="score-pop-divider" role="separator" />
                      <div className="score-pop-note">
                        {breakdown.wasCappedBelowPerfect
                          ? `Rotunjit la întreg: ${earnedText} pct (maxim ${earnedText} pct cu penalizări).`
                          : `Punctaj rotunjit la întreg din ${currentMaxText} pct → ${earnedText} pct.`}
                      </div>
                    </>
                  )
                )}
              </>
            ) : (
              <div className="score-pop-note">
                {breakdown.isCompleted
                  ? 'Rezolvat fără penalizări — punctaj maxim!'
                  : `Nicio penalizare până acum. Primești ${totalMaxText} pct la rezolvarea completă.`}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
