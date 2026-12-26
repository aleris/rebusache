import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { PuzzleManifest } from '../types/puzzle';
import { fetchManifest, resolveTodayDate } from '../lib/api';
import { computeMaxScore, DIFFICULTIES, DIFFICULTY_CONFIG } from '../lib/scoring';
import {
  formatRoDateLong,
  formatRoMonthYear,
  parseIsoDate,
  RO_WEEKDAYS_SHORT,
} from '../lib/romanian';
import { computeHistorySummary, getAllSavedPuzzles } from '../lib/storage';

function toIsoDate(year: number, monthIndex: number, day: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(
    day,
  ).padStart(2, '0')}`;
}

export const HistoryPage: React.FC = () => {
  const [manifest, setManifest] = useState<PuzzleManifest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savedMap] = useState(() => getAllSavedPuzzles());
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [viewYear, setViewYear] = useState<number>(2026);
  const [viewMonth, setViewMonth] = useState<number>(11); // 0-indexed

  useEffect(() => {
    let active = true;
    fetchManifest()
      .then((data) => {
        if (!active) return;
        setManifest(data);
        const latest = resolveTodayDate(data);
        setSelectedDate(latest);
        const parsed = parseIsoDate(latest);
        if (parsed) {
          setViewYear(parsed.year);
          setViewMonth(parsed.month - 1);
        }
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : 'Nu s-a putut încărca arhiva.',
        );
      });
    return () => {
      active = false;
    };
  }, []);

  const summary = useMemo(() => computeHistorySummary(savedMap), [savedMap]);

  const calendarCells = useMemo(() => {
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    // Monday-first offset: Sun (0) -> 6, Mon (1) -> 0, ...
    const startOffset = (firstOfMonth.getDay() + 6) % 7;
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

    const slots: Array<{ iso: string | null; day: number | null }> = [];
    for (let i = 0; i < startOffset; i++) {
      slots.push({ iso: null, day: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      slots.push({ iso: toIsoDate(viewYear, viewMonth, d), day: d });
    }
    return slots;
  }, [viewYear, viewMonth]);

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const todayDate = manifest ? resolveTodayDate(manifest) : null;
  const selectedDayInfo =
    manifest && selectedDate ? manifest.days[selectedDate] : undefined;

  return (
    <div className="puzzle-page">
      <header className="topbar">
        <div className="topbar-left">
          <Link
            to="/"
            state={{ skipAutoRedirect: true }}
            className="brand-link"
            title="Acasă"
          >
            <span className="brand-mark" aria-hidden="true">
              <span />
              <span className="blk" />
              <span className="blk" />
              <span />
            </span>
            <span>Rebusache</span>
          </Link>
        </div>

        <div className="topbar-right">
          {todayDate && (
            <Link to={`/puzzle/${todayDate}/easy`} className="icon-btn active">
              Rebusul de azi
            </Link>
          )}
        </div>
      </header>

      {error ? (
        <div className="center-message">{error}</div>
      ) : (
        <main className="history-container">
          <section className="stats-strip" aria-label="Statistici personale">
            <div className="stat-card">
              <div className="stat-value">{summary.completedCount}</div>
              <div className="stat-label">Rezolvate</div>
            </div>
            <div className="stat-card">
              <div className="stat-value">{summary.inProgressCount}</div>
              <div className="stat-label">În lucru</div>
            </div>
            <div className="stat-card">
              <div className="stat-value">{summary.totalPoints}</div>
              <div className="stat-label">Puncte acumulate</div>
            </div>
            <div className="stat-card">
              <div className="stat-value">{summary.activeDays}</div>
              <div className="stat-label">Zile rezolvate</div>
            </div>
          </section>

          <section className="history-grid">
            <div className="calendar-card">
              <div className="calendar-header">
                <button
                  type="button"
                  className="icon-btn icon-only"
                  aria-label="Luna anterioară"
                  onClick={() => shiftMonth(-1)}
                >
                  <ChevronLeft size={16} />
                </button>
                <div className="calendar-month">
                  {formatRoMonthYear(viewYear, viewMonth)}
                </div>
                <button
                  type="button"
                  className="icon-btn icon-only"
                  aria-label="Luna următoare"
                  onClick={() => shiftMonth(1)}
                >
                  <ChevronRight size={16} />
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
                {calendarCells.map((slot, idx) => {
                  if (!slot.iso || slot.day === null) {
                    return <div key={`e-${idx}`} className="calendar-day empty" />;
                  }

                  const dayManifest = manifest?.days[slot.iso];
                  const isAvailable = Boolean(dayManifest);
                  const isSelected = slot.iso === selectedDate;

                  return (
                    <button
                      key={slot.iso}
                      type="button"
                      disabled={!isAvailable}
                      className={`calendar-day ${
                        isAvailable ? 'available' : 'unavailable'
                      } ${isSelected ? 'selected' : ''}`}
                      onClick={() => setSelectedDate(slot.iso!)}
                    >
                      <span className="calendar-day-num">{slot.day}</span>
                      {isAvailable && (
                        <span className="calendar-pips" aria-hidden="true">
                          {DIFFICULTIES.map((diff) => {
                            if (!dayManifest?.[diff]) return null;
                            const saved = savedMap[`${slot.iso}:${diff}`];
                            const hasLetters = saved
                              ? Object.values(saved.cells).some((c) =>
                                  Boolean(c.value),
                                )
                              : false;
                            const pipClass =
                              saved?.status === 'completed'
                                ? 'done'
                                : hasLetters
                                  ? 'progress'
                                  : '';
                            return (
                              <span key={diff} className={`cal-pip ${pipClass}`} />
                            );
                          })}
                        </span>
                      )}
                    </button>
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
                  <span className="cal-pip" /> Nerezolvat
                </span>
              </div>
            </div>

            <div className="day-detail-card">
              <h2 className="day-detail-title">
                {selectedDate
                  ? formatRoDateLong(selectedDate)
                  : 'Selectează o zi'}
              </h2>

              {!selectedDayInfo ? (
                <div className="difficulty-btn-meta">
                  Nu există rebusuri publicate pentru această dată.
                </div>
              ) : (
                <div className="day-puzzle-list">
                  {DIFFICULTIES.map((diff) => {
                    const info = selectedDayInfo[diff];
                    if (!info) return null;
                    const cfg = DIFFICULTY_CONFIG[diff];
                    const saved = savedMap[`${selectedDate}:${diff}`];
                    const filledCount = saved
                      ? Object.values(saved.cells).filter((c) =>
                          Boolean(c.value),
                        ).length
                      : 0;
                    const isDone = saved?.status === 'completed';
                    const inProgress = !isDone && filledCount > 0;

                    return (
                      <Link
                        key={diff}
                        to={`/puzzle/${selectedDate}/${diff}`}
                        className="day-puzzle-link"
                      >
                        <div className="difficulty-btn-main">
                          <span className="difficulty-btn-title">
                            {cfg.label}
                          </span>
                          <span className="difficulty-btn-meta">
                            {info.width}×{info.height} · {info.wordCount} cuvinte
                          </span>
                        </div>

                        <div className="difficulty-btn-right">
                          {isDone && saved && (
                            <span className="status-tag done">
                              {saved.score} / {saved.maxScore} pct
                            </span>
                          )}
                          {inProgress && saved && (
                            <span className="status-tag progress">
                              În lucru · {saved.score} pct
                            </span>
                          )}
                          {!isDone && !inProgress && (
                            <span className="status-tag">
                              Joacă · {computeMaxScore(diff, info.letterCount)} pct
                            </span>
                          )}
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        </main>
      )}
    </div>
  );
};
