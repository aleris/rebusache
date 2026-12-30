import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import type { Difficulty } from '../types/puzzle';
import { DIFFICULTIES, DIFFICULTY_CONFIG, formatScore } from '../lib/scoring';
import {
  formatDuration,
  formatRoDateShort,
  formatRoWeekendRange,
} from '../lib/romanian';
import {
  formatRoNumber,
  type DifficultyStats,
  type ScoreTierBucket,
  type WeekdayActivity,
  type WeekendTrendEntry,
} from '../lib/stats';

export const DIFFICULTY_CHART_COLOR: Record<Difficulty, string> = {
  easy: '#1f6a42',
  medium: '#b5812a',
  hard: '#b84424',
};

const TIER_COLORS: Record<ScoreTierBucket['id'], string> = {
  perfect: '#185c37',
  excellent: '#4b7c54',
  solid: '#b5812a',
  assisted: '#b84424',
};

/* ---------- 1. Weekly Points & Edition Punchcard Chart ---------- */
export const WeeklyPointsChart: React.FC<{
  entries: WeekendTrendEntry[];
}> = ({ entries }) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (entries.length === 0) {
    return (
      <div className="stats-chart-empty">
        Nicio ediție disponibilă încă pentru graficul pe săptămâni.
      </div>
    );
  }

  const maxY = Math.max(
    50,
    ...entries.map((e) => Math.max(e.maxPoints, e.totalPoints)),
  );
  // Round top axis tick cleanly (50-pt steps up to 200, 100-pt steps above)
  const yStep = maxY <= 200 ? 50 : 100;
  const yCeiling = Math.ceil(maxY / yStep) * yStep;
  const activeEntry =
    hoveredIdx !== null
      ? entries[hoveredIdx]
      : entries[entries.length - 1];

  const chartH = 148;
  const padTop = 14;
  const padBottom = 8;
  const plotH = chartH - padTop - padBottom;

  return (
    <div className="stats-weekly-wrap">
      {activeEntry && (
        <div className="stats-chart-readout" aria-live="polite">
          <span className="stats-readout-edition">
            Ediția Nr. {activeEntry.editionNumber} ·{' '}
            {formatRoWeekendRange(activeEntry.cycleFriday)}
          </span>
          <span className="stats-readout-metrics">
            <strong>{formatRoNumber(activeEntry.totalPoints)}</strong>
            {activeEntry.maxPoints > 0 && (
              <> / {formatRoNumber(activeEntry.maxPoints)} pct</>
            )}{' '}
            · {activeEntry.completedCount}/{Math.max(activeEntry.availableCount, activeEntry.completedCount)} careuri
          </span>
        </div>
      )}

      <div className="stats-weekly-chart">
        <div className="stats-y-axis" aria-hidden="true">
          <span>{formatRoNumber(yCeiling)}</span>
          <span>{formatRoNumber(Math.round(yCeiling / 2))}</span>
          <span>0</span>
        </div>

        <div className="stats-weekly-plot-area">
          {/* Horizontal vintage reference rules */}
          <div className="stats-gridlines" aria-hidden="true">
            <span className="stats-gridline" style={{ top: `${padTop}px` }} />
            <span
              className="stats-gridline"
              style={{ top: `${padTop + plotH / 2}px` }}
            />
            <span
              className="stats-gridline is-base"
              style={{ top: `${padTop + plotH}px` }}
            />
          </div>

          <div
            className="stats-weekly-cols"
            style={{
              gridTemplateColumns: `repeat(${entries.length}, minmax(0, 1fr))`,
            }}
          >
            {entries.map((entry, idx) => {
              const isFocused = hoveredIdx === idx;
              const maxBarH =
                entry.maxPoints > 0
                  ? Math.max(4, (entry.maxPoints / yCeiling) * plotH)
                  : 0;
              const easyH = (entry.pointsByDifficulty.easy / yCeiling) * plotH;
              const medH = (entry.pointsByDifficulty.medium / yCeiling) * plotH;
              const hardH = (entry.pointsByDifficulty.hard / yCeiling) * plotH;

              return (
                <Link
                  key={entry.cycleFriday}
                  to={`/history?week=${entry.cycleFriday}`}
                  className={`stats-weekly-col${isFocused ? ' is-focused' : ''}`}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  onFocus={() => setHoveredIdx(idx)}
                  onBlur={() => setHoveredIdx(null)}
                  aria-label={`Ediția ${entry.editionNumber}, ${formatRoWeekendRange(
                    entry.cycleFriday,
                  )}: ${entry.totalPoints} din ${entry.maxPoints} puncte, ${
                    entry.completedCount
                  } careuri rezolvate`}
                >
                  <div
                    className="stats-bar-track"
                    style={{ height: `${chartH}px`, paddingTop: `${padTop}px`, paddingBottom: `${padBottom}px` }}
                  >
                    {maxBarH > 0 && (
                      <span
                        className="stats-bar-max-outline"
                        style={{ height: `${maxBarH}px` }}
                      />
                    )}
                    <span className="stats-bar-stack">
                      {hardH > 0 && (
                        <span
                          className="stats-bar-seg"
                          style={{
                            height: `${Math.max(2, hardH)}px`,
                            backgroundColor: DIFFICULTY_CHART_COLOR.hard,
                          }}
                        />
                      )}
                      {medH > 0 && (
                        <span
                          className="stats-bar-seg"
                          style={{
                            height: `${Math.max(2, medH)}px`,
                            backgroundColor: DIFFICULTY_CHART_COLOR.medium,
                          }}
                        />
                      )}
                      {easyH > 0 && (
                        <span
                          className="stats-bar-seg"
                          style={{
                            height: `${Math.max(2, easyH)}px`,
                            backgroundColor: DIFFICULTY_CHART_COLOR.easy,
                          }}
                        />
                      )}
                    </span>
                  </div>

                  {/* 3-pip weekend punchcard (V · S · D) */}
                  <span className="stats-week-pips" aria-hidden="true">
                    {DIFFICULTIES.map((diff) => {
                      const st = entry.statusByDifficulty[diff];
                      return (
                        <span
                          key={diff}
                          className={`stats-week-pip is-${st}`}
                          title={`${DIFFICULTY_CONFIG[diff].label}: ${
                            st === 'completed'
                              ? 'Rezolvat'
                              : st === 'in_progress'
                                ? 'În lucru'
                                : st === 'unstarted'
                                  ? 'Neînceput'
                                  : 'Nepublicat'
                          }`}
                        />
                      );
                    })}
                  </span>

                  <span className="stats-week-label">Nr. {entry.editionNumber}</span>
                  <span className="stats-week-date">
                    {formatRoDateShort(entry.cycleFriday)}
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      </div>

      <div className="stats-chart-legend">
        {DIFFICULTIES.map((diff) => (
          <span key={diff} className="stats-legend-item">
            <span
              className="stats-legend-swatch"
              style={{ backgroundColor: DIFFICULTY_CHART_COLOR[diff] }}
            />
            {DIFFICULTY_CONFIG[diff].label}
          </span>
        ))}
        <span className="stats-legend-item">
          <span className="stats-legend-swatch is-outline" />
          Maxim ediție
        </span>
      </div>
    </div>
  );
};

/* ---------- 2. Difficulty Donut + Progress Breakdown ---------- */
export const DifficultyDonutChart: React.FC<{
  byDifficulty: Record<Difficulty, DifficultyStats>;
  completedCount: number;
}> = ({ byDifficulty, completedCount }) => {
  const radius = 44;
  const strokeWidth = 15;
  const circumference = 2 * Math.PI * radius;

  let cumulativeOffset = 0;
  const segments = DIFFICULTIES.map((diff) => {
    const count = byDifficulty[diff].completed;
    const fraction = completedCount > 0 ? count / completedCount : 0;
    const dashLen = fraction * circumference;
    const offset = cumulativeOffset;
    cumulativeOffset += dashLen;
    return {
      diff,
      count,
      dashLen,
      offset,
      color: DIFFICULTY_CHART_COLOR[diff],
    };
  });

  return (
    <div className="stats-diff-panel">
      <div className="stats-donut-row">
        <div className="stats-donut-wrap">
          <svg
            viewBox="0 0 120 120"
            width="116"
            height="116"
            className="stats-donut-svg"
            role="img"
            aria-label={`Distribuție dificultăți: ${byDifficulty.easy.completed} ușor, ${byDifficulty.medium.completed} echilibrat, ${byDifficulty.hard.completed} greu`}
          >
            {/* Base parchment track */}
            <circle
              cx="60"
              cy="60"
              r={radius}
              fill="none"
              stroke="var(--paper-bg)"
              strokeWidth={strokeWidth}
            />
            <circle
              cx="60"
              cy="60"
              r={radius + strokeWidth / 2 + 1}
              fill="none"
              stroke="var(--rule)"
              strokeWidth="0.9"
            />
            <circle
              cx="60"
              cy="60"
              r={radius - strokeWidth / 2 - 1}
              fill="none"
              stroke="var(--rule)"
              strokeWidth="0.9"
            />

            {completedCount > 0 &&
              segments.map((seg) =>
                seg.dashLen > 0 ? (
                  <circle
                    key={seg.diff}
                    cx="60"
                    cy="60"
                    r={radius}
                    fill="none"
                    stroke={seg.color}
                    strokeWidth={strokeWidth}
                    strokeDasharray={`${seg.dashLen} ${circumference - seg.dashLen}`}
                    strokeDashoffset={-seg.offset}
                    transform="rotate(-90 60 60)"
                  />
                ) : null,
              )}

            <text
              x="60"
              y="57"
              textAnchor="middle"
              className="stats-donut-total"
            >
              {completedCount}
            </text>
            <text
              x="60"
              y="71"
              textAnchor="middle"
              className="stats-donut-caption"
            >
              {completedCount === 1 ? 'CAREU' : 'CAREURI'}
            </text>
          </svg>
        </div>

        <div className="stats-diff-bars">
          {DIFFICULTIES.map((diff) => {
            const d = byDifficulty[diff];
            const denom = Math.max(d.available, d.completed);
            const pct = denom > 0 ? Math.round((d.completed / denom) * 100) : 0;
            return (
              <div key={diff} className="stats-diff-row">
                <div className="stats-diff-row-head">
                  <span className="stats-diff-name">
                    <span
                      className="stats-legend-swatch"
                      style={{ backgroundColor: DIFFICULTY_CHART_COLOR[diff] }}
                    />
                    {DIFFICULTY_CONFIG[diff].label}
                  </span>
                  <span className="stats-diff-nums">
                    <strong>{d.completed}</strong>
                    {d.available > 0 && <> / {d.available}</>}
                    <span className="stats-diff-pct"> ({pct}%)</span>
                  </span>
                </div>

                <div
                  className="stats-progress-track"
                  role="progressbar"
                  aria-valuenow={pct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`Progres ${DIFFICULTY_CONFIG[diff].label}`}
                >
                  <div
                    className="stats-progress-fill"
                    style={{
                      width: `${pct}%`,
                      backgroundColor: DIFFICULTY_CHART_COLOR[diff],
                    }}
                  />
                </div>

                <div className="stats-diff-submeta">
                  <span>
                    Scor mediu:{' '}
                    <strong>
                      {d.avgScorePct !== null ? `${d.avgScorePct}%` : '—'}
                    </strong>
                  </span>
                  <span>
                    Timp mediu:{' '}
                    <strong>
                      {d.avgSeconds !== null ? formatDuration(d.avgSeconds) : '—'}
                    </strong>
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

/* ---------- 3. Score Quality Tiers & Penalty Split ---------- */
export const ScoreTiersChart: React.FC<{
  tiers: ScoreTierBucket[];
  completedCount: number;
  noRevealsCount: number;
  pureSolveCount: number;
  avgChecks: number | null;
  avgReveals: number | null;
  totalCheckPenalty: number;
  totalRevealPenalty: number;
}> = ({
  tiers,
  completedCount,
  noRevealsCount,
  pureSolveCount,
  avgChecks,
  avgReveals,
  totalCheckPenalty,
  totalRevealPenalty,
}) => {
  const totalPenalty = totalCheckPenalty + totalRevealPenalty;
  const checkShare =
    totalPenalty > 0 ? Math.round((totalCheckPenalty / totalPenalty) * 100) : 0;
  const revealShare = totalPenalty > 0 ? 100 - checkShare : 0;

  return (
    <div className="stats-quality-panel">
      {/* Stacked horizontal proportion bar */}
      <div
        className="stats-tier-strip"
        role="img"
        aria-label="Distribuția calității punctajelor"
      >
        {completedCount === 0 ? (
          <div className="stats-tier-empty-bar" />
        ) : (
          tiers.map((tier) =>
            tier.count > 0 ? (
              <div
                key={tier.id}
                className="stats-tier-segment"
                style={{
                  width: `${(tier.count / completedCount) * 100}%`,
                  backgroundColor: TIER_COLORS[tier.id],
                }}
                title={`${tier.label} (${tier.rangeLabel}): ${tier.count} (${tier.pct}%)`}
              />
            ) : null,
          )
        )}
      </div>

      {/* 4 tier cells */}
      <div className="stats-tier-list">
        {tiers.map((tier) => (
          <div key={tier.id} className="stats-tier-item">
            <span className="stats-tier-head">
              <span
                className="stats-legend-swatch"
                style={{ backgroundColor: TIER_COLORS[tier.id] }}
              />
              <span className="stats-tier-name">{tier.label}</span>
              <span className="stats-tier-range">{tier.rangeLabel}</span>
            </span>
            <span className="stats-tier-val">
              <strong>{tier.count}</strong>
              <span className="stats-tier-pct">
                {completedCount > 0 ? ` (${tier.pct}%)` : ''}
              </span>
            </span>
          </div>
        ))}
      </div>

      <div className="stats-subdivider" />

      {/* Assistance & Penalty Summary */}
      <div className="stats-assist-grid">
        <div className="stats-assist-cell">
          <span className="stats-assist-val">{pureSolveCount}</span>
          <span className="stats-assist-label">Fără niciun ajutor</span>
        </div>
        <div className="stats-assist-cell">
          <span className="stats-assist-val">{noRevealsCount}</span>
          <span className="stats-assist-label">Fără dezvăluiri</span>
        </div>
        <div className="stats-assist-cell">
          <span className="stats-assist-val">
            {avgChecks !== null ? avgChecks : '—'}
          </span>
          <span className="stats-assist-label">Verificări / careu</span>
        </div>
        <div className="stats-assist-cell">
          <span className="stats-assist-val">
            {avgReveals !== null ? avgReveals : '—'}
          </span>
          <span className="stats-assist-label">Dezvăluiri / careu</span>
        </div>
      </div>

      {totalPenalty > 0 && (
        <div className="stats-penalty-block">
          <div className="stats-penalty-head">
            <span>Penalizări totale: −{formatScore(totalPenalty)} pct</span>
            <span>
              Verificări {checkShare}% · Dezvăluiri {revealShare}%
            </span>
          </div>
          <div className="stats-penalty-bar">
            {totalCheckPenalty > 0 && (
              <div
                className="stats-penalty-seg is-check"
                style={{ width: `${checkShare}%` }}
                title={`Penalizări din verificări: −${formatScore(totalCheckPenalty)} pct`}
              />
            )}
            {totalRevealPenalty > 0 && (
              <div
                className="stats-penalty-seg is-reveal"
                style={{ width: `${revealShare}%` }}
                title={`Penalizări din dezvăluiri: −${formatScore(totalRevealPenalty)} pct`}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
};

/* ---------- 4. Activity by Day of Week Chart (Lu–Du) ---------- */
export const WeekdayRhythmChart: React.FC<{
  activity: WeekdayActivity[];
  favoriteWeekday: WeekdayActivity | null;
  completedCount: number;
}> = ({ activity, favoriteWeekday, completedCount }) => {
  const maxCount = Math.max(1, ...activity.map((a) => a.count));

  return (
    <div className="stats-rhythm-panel">
      <div className="stats-rhythm-summary">
        {favoriteWeekday ? (
          <>
            Ziua ta preferată de rebus:{' '}
            <strong>{favoriteWeekday.longLabel}</strong> (
            {favoriteWeekday.count}{' '}
            {favoriteWeekday.count === 1 ? 'rezolvare' : 'rezolvări'})
          </>
        ) : (
          'Distribuția rezolvărilor pe zilele săptămânii apare după primul careu finalizat.'
        )}
      </div>

      <div
        className="stats-rhythm-bars"
        role="img"
        aria-label={`Rezolvări pe zile: ${activity
          .map((a) => `${a.longLabel} ${a.count}`)
          .join(', ')}`}
      >
        {activity.map((day) => {
          const isPeak =
            completedCount > 0 &&
            day.count === maxCount &&
            day.count > 0;
          const isWeekendDay = day.dayIndex >= 4; // Vi, Sâ, Du
          const heightPct =
            completedCount > 0 && day.count > 0
              ? Math.max(10, Math.round((day.count / maxCount) * 100))
              : 0;

          return (
            <div
              key={day.shortLabel}
              className={`stats-rhythm-col${isPeak ? ' is-peak' : ''}${
                isWeekendDay ? ' is-weekend' : ''
              }`}
              title={`${day.longLabel}: ${day.count} ${
                day.count === 1 ? 'careu rezolvat' : 'careuri rezolvate'
              }`}
            >
              <span className="stats-rhythm-count">
                {day.count > 0 ? day.count : ''}
              </span>
              <div className="stats-rhythm-track">
                {heightPct > 0 ? (
                  <span
                    className="stats-rhythm-fill"
                    style={{ height: `${heightPct}%` }}
                  />
                ) : (
                  <span className="stats-rhythm-zero" />
                )}
              </div>
              <span className="stats-rhythm-day">{day.shortLabel}</span>
            </div>
          );
        })}
      </div>

      <div className="stats-chart-legend">
        <span className="stats-legend-item">
          <span className="stats-legend-swatch is-peak" />
          Ziua de vârf
        </span>
        <span className="stats-legend-item">
          <span className="stats-legend-swatch is-weekend" />
          Final de săptămână (V · S · D)
        </span>
      </div>
    </div>
  );
};

/* ---------- 5. Solving Speed Comparison by Difficulty ---------- */
export const SolvingSpeedChart: React.FC<{
  byDifficulty: Record<Difficulty, DifficultyStats>;
}> = ({ byDifficulty }) => {
  const maxSeconds = Math.max(
    60,
    ...DIFFICULTIES.map((d) =>
      Math.max(byDifficulty[d].avgSeconds ?? 0, byDifficulty[d].fastestSeconds ?? 0),
    ),
  );
  const hasAnyTime = DIFFICULTIES.some(
    (d) => byDifficulty[d].avgSeconds !== null,
  );

  return (
    <div className="stats-speed-panel">
      {!hasAnyTime ? (
        <div className="stats-chart-empty">
          Timpii de rezolvare (record &amp; medie) se calculează automat pe măsură ce finalizezi careuri.
        </div>
      ) : (
        <div className="stats-speed-rows">
          {DIFFICULTIES.map((diff) => {
            const d = byDifficulty[diff];
            const avgPct =
              d.avgSeconds !== null
                ? Math.max(6, Math.round((d.avgSeconds / maxSeconds) * 100))
                : 0;
            const fastPct =
              d.fastestSeconds !== null
                ? Math.max(4, Math.round((d.fastestSeconds / maxSeconds) * 100))
                : 0;

            return (
              <div key={diff} className="stats-speed-row">
                <div className="stats-speed-header">
                  <span className="stats-diff-name">
                    <span
                      className="stats-legend-swatch"
                      style={{ backgroundColor: DIFFICULTY_CHART_COLOR[diff] }}
                    />
                    {DIFFICULTY_CONFIG[diff].label}
                    <span className="stats-speed-grid-hint">
                      ({DIFFICULTY_CONFIG[diff].gridHint.split('·')[0].trim()})
                    </span>
                  </span>
                  <span className="stats-speed-values">
                    {d.avgSeconds !== null ? (
                      <>
                        Medie: <strong>{formatDuration(d.avgSeconds)}</strong>
                        {d.fastestSeconds !== null && (
                          <>
                            {' '}
                            · Record:{' '}
                            {d.fastestDate ? (
                              <Link
                                to={`/puzzle/${d.fastestDate}/${diff}`}
                                className="stats-inline-link"
                              >
                                {formatDuration(d.fastestSeconds)}
                              </Link>
                            ) : (
                              <strong>{formatDuration(d.fastestSeconds)}</strong>
                            )}
                          </>
                        )}
                      </>
                    ) : (
                      <span className="stats-muted-note">Niciun careu finalizat</span>
                    )}
                  </span>
                </div>

                <div className="stats-speed-tracks">
                  <div className="stats-speed-bar-bg">
                    {avgPct > 0 && (
                      <div
                        className="stats-speed-bar-avg"
                        style={{
                          width: `${avgPct}%`,
                          backgroundColor: DIFFICULTY_CHART_COLOR[diff],
                        }}
                      />
                    )}
                    {fastPct > 0 && (
                      <div
                        className="stats-speed-bar-best"
                        style={{ width: `${fastPct}%` }}
                        title={`Cel mai rapid: ${formatDuration(d.fastestSeconds!)}`}
                      />
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="stats-chart-legend">
        <span className="stats-legend-item">
          <span className="stats-legend-swatch is-speed-best" />
          Record personal (cel mai rapid)
        </span>
        <span className="stats-legend-item">
          <span className="stats-legend-swatch is-speed-avg" />
          Timp mediu de rezolvare
        </span>
      </div>
    </div>
  );
};

/* ---------- 6. Compact Mini Difficulty Sparkbars (for Landing Panel) ---------- */
export const MiniDifficultyBars: React.FC<{
  completedByDifficulty: Record<Difficulty, number>;
}> = ({ completedByDifficulty }) => {
  const maxVal = Math.max(
    1,
    completedByDifficulty.easy,
    completedByDifficulty.medium,
    completedByDifficulty.hard,
  );
  const total =
    completedByDifficulty.easy +
    completedByDifficulty.medium +
    completedByDifficulty.hard;

  const shortCodes: Record<Difficulty, string> = {
    easy: 'U',
    medium: 'E',
    hard: 'G',
  };

  return (
    <div
      className="mini-diff-bars"
      aria-label={`Distribuție: ${completedByDifficulty.easy} ușor, ${completedByDifficulty.medium} echilibrat, ${completedByDifficulty.hard} greu`}
    >
      {DIFFICULTIES.map((diff) => {
        const val = completedByDifficulty[diff];
        const heightPct =
          total > 0 && val > 0 ? Math.max(18, Math.round((val / maxVal) * 100)) : 12;
        return (
          <div
            key={diff}
            className="mini-diff-col"
            title={`${DIFFICULTY_CONFIG[diff].label}: ${val}`}
          >
            <div className="mini-diff-track">
              <span
                className={`mini-diff-fill${val === 0 ? ' is-empty' : ''}`}
                style={{
                  height: `${heightPct}%`,
                  backgroundColor:
                    val > 0 ? DIFFICULTY_CHART_COLOR[diff] : undefined,
                }}
              />
            </div>
            <span className="mini-diff-code">{shortCodes[diff]}</span>
          </div>
        );
      })}
    </div>
  );
};
