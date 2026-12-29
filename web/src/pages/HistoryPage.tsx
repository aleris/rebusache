import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Lock,
} from 'lucide-react';
import type { Difficulty } from '../types/puzzle';
import { loadManifest } from '../lib/api';
import { isDevPreviewEnabled } from '../lib/devParams';
import { computeMaxScore, DIFFICULTIES, DIFFICULTY_CONFIG } from '../lib/scoring';
import {
  formatRoDateCompact,
  formatRoDateLong,
  formatRoMonthYear,
  formatRoWeekendRange,
  getLocalIsoDate,
  parseIsoDate,
  RO_WEEKDAYS_SHORT,
} from '../lib/romanian';
import {
  EDITION_SERIES_START_FRIDAY,
  getActiveCycleFriday,
  getCycleAnchorFriday,
  getReleaseCutoffDate,
  getReleaseTooltipText,
  getScheduledDifficulty,
  getWeekendReleaseDates,
  isPuzzleReleased,
  resolveDisplayCycleFriday,
} from '../lib/schedule';
import { useNow } from '../lib/useNow';
import { computeHistorySummary, getAllSavedPuzzles } from '../lib/storage';
import { useSeo } from '../lib/seo';
import {
  CrosswordSealIcon,
  FleuronDivider,
} from '../components/NewspaperOrnaments';
import { PuzzleEditionCard } from '../components/PuzzleEditionCard';

const MIN_VIEW_YEAR = 2026;
const MIN_VIEW_MONTH = 11; // December (0-based)

function toIsoDate(year: number, monthIndex: number, day: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(
    day,
  ).padStart(2, '0')}`;
}

export const HistoryPage: React.FC = () => {
  const now = useNow();
  const todayIso = getLocalIsoDate(now);
  const releaseCutoff = getReleaseCutoffDate(now);
  const previewMode = isDevPreviewEnabled();

  const [searchParams] = useSearchParams();
  const requestedWeek = searchParams.get('week');
  const requestedWeekFriday = useMemo(() => {
    if (!requestedWeek || !parseIsoDate(requestedWeek)) return null;
    return getCycleAnchorFriday(requestedWeek);
  }, [requestedWeek]);

  const manifestState = useMemo(
    () => loadManifest(now, 'Nu s-a putut încărca arhiva.'),
    // Re-read when the 02:00 release gate advances (releaseCutoff changes).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [releaseCutoff],
  );
  const { manifest, error } = manifestState;
  const [savedMap] = useState(() => getAllSavedPuzzles());

  const initialCycle =
    requestedWeekFriday ?? resolveDisplayCycleFriday(manifest, now);
  const initialParsed = parseIsoDate(initialCycle);
  const [selectedFriday, setSelectedFriday] =
    useState<string>(initialCycle);
  const [viewYear, setViewYear] = useState<number>(
    () => initialParsed?.year ?? now.getFullYear(),
  );
  const [viewMonth, setViewMonth] = useState<number>(() =>
    initialParsed ? initialParsed.month - 1 : now.getMonth(),
  );

  useEffect(() => {
    if (!requestedWeekFriday) return;
    setSelectedFriday(requestedWeekFriday);
    const parsed = parseIsoDate(requestedWeekFriday);
    if (parsed) {
      setViewYear(parsed.year);
      setViewMonth(parsed.month - 1);
    }
  }, [requestedWeekFriday]);

  useSeo({
    title: 'Arhivă & istoric de final de săptămână',
    description:
      'Calendarul finalurilor de săptămână de rebus și progresul tău salvat local. Reia sau începe careurile publicate vineri, sâmbătă și duminică pe Rebusache.',
  });

  const summary = useMemo(() => computeHistorySummary(savedMap), [savedMap]);
  const activeCycleFriday = getActiveCycleFriday(now);

  const calendarCells = useMemo(() => {
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    // Monday-first offset: Sun (0) -> 6, Mon (1) -> 0, ...
    const startOffset = (firstOfMonth.getDay() + 6) % 7;
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: Array<{ iso: string | null; day: number | null }> = [];
    for (let i = 0; i < startOffset; i++) {
      cells.push({ iso: null, day: null });
    }
    for (let day = 1; day <= daysInMonth; day++) {
      cells.push({ iso: toIsoDate(viewYear, viewMonth, day), day });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const weekendCount = useMemo(
    () =>
      calendarCells.filter(
        (cell) =>
          cell.iso &&
          cell.iso >= EDITION_SERIES_START_FRIDAY &&
          getScheduledDifficulty(cell.iso) === 'easy',
      ).length,
    [calendarCells],
  );

  const canGoPreviousMonth =
    viewYear > MIN_VIEW_YEAR ||
    (viewYear === MIN_VIEW_YEAR && viewMonth > MIN_VIEW_MONTH);

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    if (next < new Date(MIN_VIEW_YEAR, MIN_VIEW_MONTH, 1)) return;
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const getSlotState = (date: string, difficulty: Difficulty) => {
    const info = manifest?.days[date]?.[difficulty];
    const released = previewMode || isPuzzleReleased(date, now);
    const available = Boolean(info) && released;
    const saved = savedMap[`${date}:${difficulty}`];
    const hasProgress = saved
      ? Object.values(saved.cells).some((c) => Boolean(c.value))
      : false;
    const isDone = saved?.status === 'completed';
    return {
      info,
      released,
      available,
      saved,
      isDone,
      inProgress: !isDone && hasProgress,
    };
  };

  const isCycleSelectable = (cycleFriday: string) => {
    if (cycleFriday === activeCycleFriday) return true;
    const dates = getWeekendReleaseDates(cycleFriday);
    return DIFFICULTIES.some(
      (diff) => getSlotState(dates[diff], diff).available,
    );
  };

  const selectedDates = useMemo(
    () => (selectedFriday ? getWeekendReleaseDates(selectedFriday) : null),
    [selectedFriday],
  );

  // Visible cells of the selected weekend form one contiguous range (Fri-Sun
  // never wraps in a Monday-first week row). Used to draw a single frame.
  const selectedFrame = useMemo(() => {
    if (!selectedFriday) return null;
    let first = -1;
    let last = -1;
    calendarCells.forEach((cell, idx) => {
      if (!cell.iso || cell.iso < EDITION_SERIES_START_FRIDAY) return;
      if (!getScheduledDifficulty(cell.iso)) return;
      if (getCycleAnchorFriday(cell.iso) !== selectedFriday) return;
      if (first === -1) first = idx;
      last = idx;
    });
    if (first === -1) return null;
    const row = Math.floor(first / 7);
    if (row !== Math.floor(last / 7)) return null;
    return {
      row: row + 1,
      colStart: (first % 7) + 1,
      colEnd: ((last % 7) + 1) + 1,
    };
  }, [calendarCells, selectedFriday]);

  const selectedPoints = useMemo(() => {
    if (!selectedDates) return { earned: 0, max: 0 };
    let earned = 0;
    let max = 0;
    for (const diff of DIFFICULTIES) {
      const date = selectedDates[diff];
      const info = manifest?.days[date]?.[diff];
      if (!info) continue;
      max += computeMaxScore(diff, info.letterCount);
      const saved = savedMap[`${date}:${diff}`];
      if ((previewMode || isPuzzleReleased(date, now)) && saved?.status === 'completed') {
        earned += saved.score;
      }
    }
    return { earned, max };
  }, [selectedDates, manifest, savedMap, now]);

  const selectedIsActive = selectedFriday === activeCycleFriday;
  const selectedHasToday = selectedDates
    ? Object.values(selectedDates).includes(todayIso)
    : false;

  return (
    <main className="broadsheet-shell puzzle-shell history-shell">
      <article className="broadsheet-paper history-sheet">
        <header className="puzzle-masthead">
          <div className="puzzle-masthead-left">
            <Link to="/" className="puzzle-brand-link" title="Pagina principală">
              <CrosswordSealIcon className="puzzle-brand-seal" />
              <span>Rebusache</span>
            </Link>
            <span className="puzzle-edition-meta">
              <CalendarDays size={13} />
              <span>Arhivă &amp; Istoric</span>
            </span>
          </div>
        </header>

        <section className="history-intro">
          <div className="news-section-kicker">
            Arhiva Finalurilor de Săptămână · Progresul Tău
          </div>
          <h1 className="history-headline">
            Calendarul rezolvărilor tale
          </h1>
          <p className="history-deck">
            Alege o săptămână pentru a vedea careurile publicate.
          </p>
        </section>

        {error ? (
          <div className="center-message">{error}</div>
        ) : (
          <>
            <section
              className="news-index-strip history-stats"
              aria-label="Statistici personale"
            >
              <div className="news-index-item">
                <span className="history-stat-value">
                  {summary.completedCount}
                </span>
                <span className="news-index-label">Careuri rezolvate</span>
              </div>
              <div className="news-index-item">
                <span className="history-stat-value">
                  {summary.inProgressCount}
                </span>
                <span className="news-index-label">În lucru</span>
              </div>
              <div className="news-index-item">
                <span className="history-stat-value">{summary.totalPoints}</span>
                <span className="news-index-label">Puncte acumulate</span>
              </div>
              <div className="news-index-item">
                <span className="history-stat-value">
                  {summary.activeWeekends}
                </span>
                <span className="news-index-label">
                  Săptămâni unde ai careuri finalizate
                </span>
              </div>
              <div className="news-index-item">
                <span className="history-stat-value history-stat-date">
                  {summary.firstSolvedDate
                    ? formatRoDateCompact(summary.firstSolvedDate)
                    : '—'}
                </span>
                <span className="news-index-label">Prima rezolvare</span>
              </div>
              <div className="news-index-item">
                <span className="history-stat-value">
                  {summary.longestStreak}
                </span>
                <span className="news-index-label">
                  Serie maximă (săptămâni)
                </span>
              </div>
              <div className="news-index-item">
                <span className="history-stat-value">
                  {summary.perfectWeekends}
                </span>
                <span className="news-index-label">
                  Săptămâni cu toate nivelurile
                </span>
              </div>
              <div className="news-index-item">
                <span
                  className="history-stat-value history-stat-breakdown"
                  title="Careuri rezolvate: ușor · mediu · greu"
                >
                  {summary.completedByDifficulty.easy} ·{' '}
                  {summary.completedByDifficulty.medium} ·{' '}
                  {summary.completedByDifficulty.hard}
                </span>
                <span className="news-index-label">
                  Ușor · Mediu · Greu
                </span>
              </div>
            </section>

            <FleuronDivider className="news-fleuron" />

            <div className="history-grid">
              <section className="calendar-card" aria-label="Calendarul finalurilor de săptămână">
                <div className="calendar-header">
                  <button
                    type="button"
                    className="news-btn news-btn-compact"
                    aria-label="Luna anterioară"
                    disabled={!canGoPreviousMonth}
                    onClick={() => shiftMonth(-1)}
                  >
                    <ChevronLeft size={15} />
                  </button>
                  <div className="calendar-title-group">
                    <h2 className="calendar-month">
                      {formatRoMonthYear(viewYear, viewMonth)}
                    </h2>
                    <span className="calendar-month-note">
                      {weekendCount}{' '}
                      {weekendCount === 1
                        ? 'final de săptămână'
                        : 'finaluri de săptămână'}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="news-btn news-btn-compact"
                    aria-label="Luna următoare"
                    onClick={() => shiftMonth(1)}
                  >
                    <ChevronRight size={15} />
                  </button>
                </div>

                <div className="calendar-weekdays">
                  {RO_WEEKDAYS_SHORT.map((wd) => (
                    <div key={wd} className="calendar-weekday">
                      {wd}
                    </div>
                  ))}
                </div>

                <div className="calendar-days">
                  {selectedFrame && (
                    <>
                      <div
                        className="calendar-selection-tint"
                        aria-hidden="true"
                        style={{
                          gridRow: selectedFrame.row,
                          gridColumn: `${selectedFrame.colStart} / ${selectedFrame.colEnd}`,
                        }}
                      />
                      <div
                        className="calendar-selection-frame"
                        aria-hidden="true"
                        style={{
                          gridRow: selectedFrame.row,
                          gridColumn: `${selectedFrame.colStart} / ${selectedFrame.colEnd}`,
                        }}
                      />
                    </>
                  )}
                  {calendarCells.map((cell, idx) => {
                    const gridStyle = {
                      gridRow: Math.floor(idx / 7) + 1,
                      gridColumn: (idx % 7) + 1,
                    };
                    if (!cell.iso || cell.day === null) {
                      return (
                        <div
                          key={`e-${idx}`}
                          className="calendar-day empty"
                          style={gridStyle}
                        />
                      );
                    }

                    const difficulty = getScheduledDifficulty(cell.iso);
                    const slot = difficulty
                      ? getSlotState(cell.iso, difficulty)
                      : null;
                    const isPreSeriesDay =
                      cell.iso < EDITION_SERIES_START_FRIDAY &&
                      !slot?.available;
                    if (!difficulty || !slot || isPreSeriesDay) {
                      return (
                        <div
                          key={cell.iso}
                          className="calendar-day inert"
                          aria-hidden="true"
                          style={gridStyle}
                        >
                          <span className="calendar-day-num">{cell.day}</span>
                        </div>
                      );
                    }

                    const cellCycleFriday = getCycleAnchorFriday(cell.iso);
                    const selectable = isCycleSelectable(cellCycleFriday);
                    const isSelected = cellCycleFriday === selectedFriday;
                    const isToday = cell.iso === todayIso;
                    const stateLabel = !slot.released
                      ? 'Nepublicat'
                      : slot.available && slot.isDone
                        ? 'Rezolvat'
                        : slot.available && slot.inProgress
                          ? 'În lucru'
                          : slot.available
                            ? 'Neînceput'
                            : 'Indisponibil';
                    const cellClasses = [
                      'calendar-day',
                      'playing',
                      slot.available ? 'available' : 'unavailable',
                      !slot.released ? 'locked' : '',
                      slot.available && slot.isDone ? 'done' : '',
                      slot.available && slot.inProgress ? 'progress' : '',
                      isSelected ? 'selected' : '',
                      isToday ? 'today' : '',
                    ]
                      .filter(Boolean)
                      .join(' ');

                    return (
                      <div
                        key={cell.iso}
                        className="calendar-day-cell"
                        style={gridStyle}
                      >
                        <button
                          type="button"
                          disabled={!selectable}
                          className={cellClasses}
                          aria-pressed={isSelected}
                          aria-label={`${formatRoDateLong(cell.iso)}, ${
                            DIFFICULTY_CONFIG[difficulty].label
                          }: ${stateLabel}`}
                          onClick={() => setSelectedFriday(cellCycleFriday)}
                        >
                          {isToday && (
                            <span className="calendar-today-tag">Azi</span>
                          )}
                          <span className="calendar-day-num">{cell.day}</span>
                          <span className="calendar-day-diff">
                            {DIFFICULTY_CONFIG[difficulty].shortLabel}
                          </span>
                          <span className="calendar-day-state">
                            {!slot.released && <Lock size={9} />}
                            {stateLabel}
                          </span>
                          {!slot.released && (
                            <span className="calendar-tooltip" role="tooltip">
                              <span className="calendar-tooltip-title">
                                Nepublicat
                              </span>
                              <span className="calendar-tooltip-text">
                                {getReleaseTooltipText(cell.iso, now)}
                              </span>
                            </span>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>

                <div className="calendar-legend">
                  <span className="legend-chip">
                    <span className="cal-pip done" /> Rezolvat
                  </span>
                  <span className="legend-chip">
                    <span className="cal-pip progress" /> În lucru
                  </span>
                  <span className="legend-chip">
                    <span className="cal-pip" /> Neînceput
                  </span>
                  <span className="legend-chip">
                    <Lock size={10} /> Nepublicat
                  </span>
                </div>
              </section>

              <section
                className={`day-detail-card ${
                  selectedHasToday || selectedIsActive ? 'is-today' : ''
                }`}
                aria-label="Săptămâna selectată"
              >
                <div className="day-detail-kicker">
                  Săptămâna selectată
                  {selectedIsActive && (
                    <span className="day-today-tag">Curentă</span>
                  )}
                </div>
                <h2 className="day-detail-title">
                  {selectedFriday
                    ? formatRoWeekendRange(selectedFriday)
                    : 'Selectează o săptămână'}
                </h2>
                {selectedDates && (
                  <div className="day-detail-points">
                    <span className="day-detail-points-label">
                      Punctajul săptămânii
                    </span>
                    <span className="day-detail-points-value">
                      {selectedPoints.earned} / {selectedPoints.max} pct
                    </span>
                  </div>
                )}

                {!selectedDates ? (
                  <div className="day-detail-empty">
                    Nu există rebusuri publicate pentru această săptămână.
                  </div>
                ) : (
                  <div className="day-puzzle-list">
                    {DIFFICULTIES.map((diff, index) => {
                      const date = selectedDates[diff];
                      return (
                        <PuzzleEditionCard
                          key={diff}
                          difficulty={diff}
                          index={index}
                          date={date}
                          info={manifest?.days[date]?.[diff]}
                          saved={savedMap[`${date}:${diff}`]}
                          now={now}
                          previewMode={previewMode}
                        />
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          </>
        )}

        <footer className="news-colophon">
          <span>REBUSACHE · GAZETĂ DE CAREURI REBUS</span>
          <span>ARHIVĂ SALVATĂ LOCAL · ROMÂNIA</span>
        </footer>
      </article>
    </main>
  );
};
