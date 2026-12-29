import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Lock } from 'lucide-react';
import type {
  Difficulty,
  ManifestPuzzleInfo,
  SavedPuzzleState,
} from '../types/puzzle';
import {
  computeMaxScore,
  computeScoreBreakdown,
  DIFFICULTY_CONFIG,
} from '../lib/scoring';
import { formatRoDateCompact, formatRoDateLong } from '../lib/romanian';
import {
  getCompactReleaseCountdown,
  getRelativeReleaseStatus,
  getRoWeekdayName,
  hasUnreleasedPuzzleInCycle,
  isPuzzleReleased,
} from '../lib/schedule';
import { DifficultyGridEmblem } from './NewspaperOrnaments';

const ROMAN_NUMERALS = ['I', 'II', 'III'] as const;

const DIFFICULTY_SUBTITLES: Record<Difficulty, string> = {
  easy: 'Încălzire la cafeaua de dimineață',
  medium: 'Ritmul clasic de gazetă',
  hard: 'Vocabular rar & definiții fine',
};

export interface PuzzleEditionCardProps {
  difficulty: Difficulty;
  index: number;
  date: string;
  info?: ManifestPuzzleInfo;
  saved?: SavedPuzzleState;
  manifestLoaded: boolean;
  now: Date;
  previewMode?: boolean;
}

export const PuzzleEditionCard: React.FC<PuzzleEditionCardProps> = ({
  difficulty,
  index,
  date,
  info,
  saved,
  manifestLoaded,
  now,
  previewMode = false,
}) => {
  const cfg = DIFFICULTY_CONFIG[difficulty];
  const released = isPuzzleReleased(date, now);
  const available = Boolean(info) && released;
  const canOpen = available || (Boolean(previewMode) && Boolean(info));
  const isUnavailable = manifestLoaded && released && !info;
  const filledCount = saved
    ? Object.values(saved.cells).filter((c) => Boolean(c.value)).length
    : 0;
  const isDone = canOpen && saved?.status === 'completed';
  const inProgress = canOpen && !isDone && filledCount > 0;
  const breakdown = canOpen && saved ? computeScoreBreakdown(saved) : null;
  const scoreDisplay = breakdown ? breakdown.earned : 0;
  const scoreMax = breakdown
    ? breakdown.displayMax
    : computeMaxScore(difficulty, info?.letterCount);
  const showScore = !isUnavailable;

  const weekdayRaw = getRoWeekdayName(date);
  const weekday = weekdayRaw
    ? `${weekdayRaw.charAt(0).toUpperCase()}${weekdayRaw.slice(1)}`
    : '';
  const dateLabel = weekday
    ? `${weekday}, ${formatRoDateCompact(date)}`
    : formatRoDateCompact(date);
  const dateTitle = weekday
    ? `${weekday}, ${formatRoDateLong(date)}`
    : formatRoDateLong(date);

  const countdown = !released ? getCompactReleaseCountdown(date, now) : null;
  const showOpenBadge =
    manifestLoaded && available && hasUnreleasedPuzzleInCycle(date, now);
  const gridSpec =
    info && (available || previewMode)
      ? `${info.width}×${info.height} · ${info.wordCount} cuv.`
      : null;
  const gridSpecFull =
    info && (available || previewMode)
      ? `Grilă ${info.width}×${info.height} · ${info.wordCount} cuvinte`
      : undefined;

  const cardClasses = [
    'news-edition-card',
    canOpen ? 'is-interactive' : '',
    !released ? 'is-locked' : '',
    isUnavailable ? 'is-unavailable' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const content = (
    <>
      <div className="news-edition-main">
        <div className="news-edition-emblem">
          <DifficultyGridEmblem difficulty={difficulty} />
        </div>

        <div className="news-edition-body">
          <div className="news-edition-head">
            <div className="news-edition-heading">
              <span className="news-edition-num">
                {ROMAN_NUMERALS[index] ?? index + 1}.
              </span>
              <span className="news-edition-title">{cfg.label}</span>
            </div>

            <div className="news-edition-action">
              {!manifestLoaded ? (
                <span className="news-edition-loading">Se încarcă…</span>
              ) : canOpen ? (
                <>
                  {isDone && <span className="news-stamp done">Rezolvat</span>}
                  {inProgress && (
                    <span className="news-stamp progress">În lucru</span>
                  )}
                  {!isDone && !inProgress && (
                    <span className="news-open-cta">
                      <span>Rezolvă</span>
                      <ArrowRight size={13} />
                    </span>
                  )}
                </>
              ) : !released && countdown ? (
                <span
                  className="news-locked-cta"
                  title={getRelativeReleaseStatus(date, now)}
                >
                  <Lock size={10} />
                  <span>{countdown}</span>
                </span>
              ) : (
                <span className="news-locked-cta unavailable">Indisponibil</span>
              )}
            </div>
          </div>

          <div className="news-edition-sub-row">
            <span className="news-edition-sub">
              {DIFFICULTY_SUBTITLES[difficulty]}
            </span>
            {gridSpec && (
              <span className="news-edition-grid" title={gridSpecFull}>
                {gridSpec}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="news-edition-footer">
        <div className="news-edition-meta-left">
          <span className="news-edition-date" title={dateTitle}>
            {dateLabel}
          </span>
          {showOpenBadge && (
            <span className="news-edition-status is-open">Deschis</span>
          )}
        </div>

        {showScore && (
          <span className={`news-edition-score${isDone ? ' is-done' : ''}`}>
            {scoreDisplay} / {scoreMax} pct
          </span>
        )}
      </div>
    </>
  );

  if (canOpen) {
    return (
      <Link to={`/puzzle/${date}/${difficulty}`} className={cardClasses}>
        {content}
      </Link>
    );
  }

  return (
    <div className={cardClasses} aria-disabled="true">
      {content}
    </div>
  );
};
