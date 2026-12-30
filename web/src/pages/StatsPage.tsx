import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Award,
  BarChart3,
  CalendarDays,
  Clock,
  Flame,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { loadManifest } from '../lib/api';
import { isDevPreviewEnabled } from '../lib/devParams';
import { DIFFICULTIES, DIFFICULTY_CONFIG } from '../lib/scoring';
import {
  formatDuration,
  formatRoDateCompact,
  formatRoWeekendRange,
} from '../lib/romanian';
import { getReleaseCutoffDate } from '../lib/schedule';
import { useNow } from '../lib/useNow';
import { getAllSavedPuzzles } from '../lib/storage';
import {
  computeDetailedStats,
  formatCompactRoNumber,
  formatRoNumber,
  formatTotalDuration,
} from '../lib/stats';
import { useSeo } from '../lib/seo';
import {
  CrosswordSealIcon,
  FleuronDivider,
} from '../components/NewspaperOrnaments';
import {
  DifficultyDonutChart,
  ScoreTiersChart,
  SolvingSpeedChart,
  WeekdayRhythmChart,
  WeeklyPointsChart,
} from '../components/StatsCharts';

export const StatsPage: React.FC = () => {
  const now = useNow();
  const releaseCutoff = getReleaseCutoffDate(now);
  const previewMode = isDevPreviewEnabled();

  const manifestState = useMemo(
    () => loadManifest(now, 'Nu s-a putut încărca arhiva.'),
    // Re-read when the 02:00 release gate advances (releaseCutoff changes).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [releaseCutoff],
  );
  const { manifest, error } = manifestState;
  const [savedMap] = useState(() => getAllSavedPuzzles());

  useSeo({
    title: 'Statistici & Performanță',
    description:
      'Statistici detaliate, grafice de evoluție pe ediții, timpi de rezolvare, acuratețe și recorduri personale salvate local pe Rebusache.',
  });

  const stats = useMemo(
    () => computeDetailedStats(savedMap, manifest, now, previewMode),
    [savedMap, manifest, now, previewMode],
  );

  const perfectPct =
    stats.completedCount > 0
      ? Math.round((stats.perfectScoreCount / stats.completedCount) * 100)
      : 0;
  const noRevealsPct =
    stats.completedCount > 0
      ? Math.round((stats.noRevealsCount / stats.completedCount) * 100)
      : 0;

  return (
    <main className="broadsheet-shell puzzle-shell stats-shell">
      <article className="broadsheet-paper stats-sheet">
        <header className="puzzle-masthead">
          <div className="puzzle-masthead-left">
            <Link to="/" className="puzzle-brand-link" title="Pagina principală">
              <CrosswordSealIcon className="puzzle-brand-seal" />
              <span>Rebusache</span>
            </Link>
            <span className="puzzle-edition-meta">
              <BarChart3 size={13} />
              <span>Statistici &amp; Bilanț</span>
            </span>
          </div>
          <div className="puzzle-masthead-right">
            <Link to="/history" className="news-btn">
              <CalendarDays size={13} />
              <span>Arhivă &amp; Istoric</span>
            </Link>
            <Link to="/" className="news-btn">
              ← Pagina principală
            </Link>
          </div>
        </header>

        <section className="history-intro">
          <div className="news-section-kicker">
            Bilanț Personal · Date Salvate Local
          </div>
          <h1 className="history-headline">Statisticile tale de rebusist</h1>
          <p className="history-deck">
            {stats.firstSolvedDate ? (
              <>
                Evoluția completă a rezolvărilor tale — de la prima rezolvare din{' '}
                {formatRoDateCompact(stats.firstSolvedDate)} până în prezent.
              </>
            ) : (
              'Rezolvă careurile de final de săptămână pentru a-ți construi bilanțul, graficele de progres și recordurile.'
            )}
          </p>
        </section>

        {error ? (
          <div className="center-message">{error}</div>
        ) : (
          <>
            {stats.completedCount === 0 && (
              <div className="stats-empty-banner" role="note">
                <div className="stats-empty-banner-copy">
                  <div className="stats-empty-banner-title">
                    {stats.inProgressCount > 0
                      ? `Ai ${stats.inProgressCount} ${
                          stats.inProgressCount === 1
                            ? 'careu început'
                            : 'careuri începute'
                        } — finalizează primul careu pentru a activa graficele!`
                      : 'Încă nu ai niciun careu rezolvat pe acest dispozitiv.'}
                  </div>
                  <p className="stats-empty-banner-text">
                    Statisticile, graficele și recordurile se actualizează automat pe măsură ce
                    completezi careuri, fără cont și fără date trimise în afara browserului.
                  </p>
                </div>
                <div className="stats-empty-banner-actions">
                  <Link to="/" className="news-btn active">
                    <span>Începe un careu</span>
                    <ArrowRight size={13} />
                  </Link>
                  <Link to="/history" className="news-btn">
                    <CalendarDays size={13} />
                    <span>Deschide arhiva</span>
                  </Link>
                </div>
              </div>
            )}

            {/* 8-Metric Primary KPI Ledger */}
            <section
              className="news-index-strip stats-kpi-grid"
              aria-label="Indicatori principali"
            >
              <div className="news-index-item">
                <span className="history-stat-value is-accent">
                  {formatRoNumber(stats.completedCount)}
                </span>
                <span className="news-index-label">Careuri rezolvate</span>
                <span className="stats-kpi-sub">
                  {stats.availableCount > 0
                    ? `din ${stats.availableCount} publicate (${stats.archiveProgressPct}%)`
                    : `${stats.inProgressCount} în lucru`}
                </span>
              </div>

              <div className="news-index-item">
                <span
                  className="history-stat-value is-accent"
                  title={
                    stats.totalPoints >= 10_000
                      ? `${formatRoNumber(stats.totalPoints)} puncte`
                      : undefined
                  }
                >
                  {formatCompactRoNumber(stats.totalPoints)}
                </span>
                <span className="news-index-label">Puncte acumulate</span>
                <span className="stats-kpi-sub">
                  {stats.averageScorePct !== null
                    ? `randament mediu ${stats.averageScorePct}%`
                    : 'fără careuri finalizate'}
                </span>
              </div>

              <div className="news-index-item">
                <span className="history-stat-value">
                  {stats.currentStreak}
                </span>
                <span className="news-index-label">Serie curentă (săpt.)</span>
                <span className="stats-kpi-sub">
                  serie maximă: {stats.longestStreak} săpt.
                </span>
              </div>

              <div className="news-index-item">
                <span className="history-stat-value stats-stat-duration">
                  {formatTotalDuration(stats.totalElapsedSeconds)}
                </span>
                <span className="news-index-label">Timp total de joc</span>
                <span className="stats-kpi-sub">
                  {stats.averageElapsedSeconds !== null
                    ? `mediu ${formatDuration(stats.averageElapsedSeconds)} / careu`
                    : 'cronometrat automat'}
                </span>
              </div>

              <div className="news-index-item">
                <span className="history-stat-value">
                  {stats.perfectScoreCount}
                </span>
                <span className="news-index-label">Punctaj maxim (100%)</span>
                <span className="stats-kpi-sub">
                  {stats.completedCount > 0
                    ? `${perfectPct}% din careurile rezolvate`
                    : 'fără penalizări'}
                </span>
              </div>

              <div className="news-index-item">
                <span className="history-stat-value">
                  {stats.perfectWeekends}
                </span>
                <span className="news-index-label">Weekenduri complete</span>
                <span className="stats-kpi-sub">
                  din {stats.activeWeekends}{' '}
                  {stats.activeWeekends === 1
                    ? 'săptămână activă'
                    : 'săptămâni active'}
                </span>
              </div>

              <div className="news-index-item">
                <span className="history-stat-value">
                  {stats.noRevealsCount}
                </span>
                <span className="news-index-label">Fără dezvăluiri</span>
                <span className="stats-kpi-sub">
                  {stats.completedCount > 0
                    ? `${noRevealsPct}% · ${stats.pureSolveCount} fără verificări`
                    : 'rezolvate pe cont propriu'}
                </span>
              </div>

              <div className="news-index-item">
                <span
                  className="history-stat-value"
                  title={
                    stats.totalLettersFilled >= 10_000
                      ? `${formatRoNumber(stats.totalLettersFilled)} litere`
                      : undefined
                  }
                >
                  {formatCompactRoNumber(stats.totalLettersFilled)}
                </span>
                <span className="news-index-label">Litere completate</span>
                <span className="stats-kpi-sub">
                  {formatRoNumber(stats.totalDiacriticsFilled)} diacritice (ĂÂÎȘȚ)
                </span>
              </div>
            </section>

            <FleuronDivider className="news-fleuron" />

            {/* Row 1: Weekly Evolution & Difficulty Breakdown */}
            <div className="stats-grid stats-grid-lead">
              <section
                className="stats-card"
                aria-labelledby="stats-weekly-heading"
              >
                <header className="stats-card-header">
                  <div className="stats-card-kicker">
                    <TrendingUp size={12} />
                    <span>Ultimele ediții · Punctaj &amp; Constanță</span>
                  </div>
                  <h2 id="stats-weekly-heading" className="stats-card-title">
                    Evoluția pe săptămâni
                  </h2>
                </header>
                <div className="stats-card-body">
                  <WeeklyPointsChart entries={stats.weekendTrend} />
                </div>
              </section>

              <section
                className="stats-card"
                aria-labelledby="stats-difficulty-heading"
              >
                <header className="stats-card-header">
                  <div className="stats-card-kicker">
                    <BarChart3 size={12} />
                    <span>Ușor · Echilibrat · Greu</span>
                  </div>
                  <h2 id="stats-difficulty-heading" className="stats-card-title">
                    Distribuție &amp; progres pe niveluri
                  </h2>
                </header>
                <div className="stats-card-body">
                  <DifficultyDonutChart
                    byDifficulty={stats.byDifficulty}
                    completedCount={stats.completedCount}
                  />
                </div>
              </section>
            </div>

            {/* Row 2: Score Quality & Weekday Rhythm */}
            <div className="stats-grid stats-grid-even">
              <section
                className="stats-card"
                aria-labelledby="stats-quality-heading"
              >
                <header className="stats-card-header">
                  <div className="stats-card-kicker">
                    <Sparkles size={12} />
                    <span>Acuratețe &amp; Ajutoare</span>
                  </div>
                  <h2 id="stats-quality-heading" className="stats-card-title">
                    Calitatea punctajelor
                  </h2>
                </header>
                <div className="stats-card-body">
                  <ScoreTiersChart
                    tiers={stats.scoreTiers}
                    completedCount={stats.completedCount}
                    noRevealsCount={stats.noRevealsCount}
                    pureSolveCount={stats.pureSolveCount}
                    avgChecks={stats.avgChecksPerCompleted}
                    avgReveals={stats.avgRevealsPerCompleted}
                    totalCheckPenalty={stats.totalCheckPenalty}
                    totalRevealPenalty={stats.totalRevealPenalty}
                  />
                </div>
              </section>

              <section
                className="stats-card"
                aria-labelledby="stats-rhythm-heading"
              >
                <header className="stats-card-header">
                  <div className="stats-card-kicker">
                    <Flame size={12} />
                    <span>Obiceiuri de joc · Lu–Du</span>
                  </div>
                  <h2 id="stats-rhythm-heading" className="stats-card-title">
                    Ritmul rezolvărilor în săptămână
                  </h2>
                </header>
                <div className="stats-card-body">
                  <WeekdayRhythmChart
                    activity={stats.weekdayActivity}
                    favoriteWeekday={stats.favoriteWeekday}
                    completedCount={stats.completedCount}
                  />
                </div>
              </section>
            </div>

            {/* Row 3: Solving Speed & Personal Records Ledger */}
            <div className="stats-grid stats-grid-bottom">
              <section
                className="stats-card"
                aria-labelledby="stats-speed-heading"
              >
                <header className="stats-card-header">
                  <div className="stats-card-kicker">
                    <Clock size={12} />
                    <span>Viteza de rezolvare</span>
                  </div>
                  <h2 id="stats-speed-heading" className="stats-card-title">
                    Timpi medii &amp; recorduri pe dificultate
                  </h2>
                </header>
                <div className="stats-card-body">
                  <SolvingSpeedChart byDifficulty={stats.byDifficulty} />
                </div>
              </section>

              <section
                className="stats-card"
                aria-labelledby="stats-records-heading"
              >
                <header className="stats-card-header">
                  <div className="stats-card-kicker">
                    <Award size={12} />
                    <span>Almanahul recordurilor</span>
                  </div>
                  <h2 id="stats-records-heading" className="stats-card-title">
                    Repere &amp; recorduri personale
                  </h2>
                </header>
                <div className="stats-card-body">
                  <dl className="stats-records-list">
                    <div className="stats-record-row">
                      <dt className="stats-record-label">Cel mai bun weekend</dt>
                      <dd className="stats-record-value">
                        {stats.bestWeekend ? (
                          <Link
                            to={`/history?week=${stats.bestWeekend.cycleFriday}`}
                            className="stats-record-link"
                          >
                            <strong>
                              {formatRoNumber(stats.bestWeekend.points)} pct
                            </strong>
                            <span className="stats-record-sub">
                              Ediția Nr. {stats.bestWeekend.editionNumber} ·{' '}
                              {formatRoWeekendRange(stats.bestWeekend.cycleFriday)}
                            </span>
                          </Link>
                        ) : (
                          <span className="stats-muted-note">—</span>
                        )}
                      </dd>
                    </div>

                    {DIFFICULTIES.map((diff) => {
                      const d = stats.byDifficulty[diff];
                      return (
                        <div key={diff} className="stats-record-row">
                          <dt className="stats-record-label">
                            Cel mai rapid · {DIFFICULTY_CONFIG[diff].label}
                          </dt>
                          <dd className="stats-record-value">
                            {d.fastestSeconds !== null && d.fastestDate ? (
                              <Link
                                to={`/puzzle/${d.fastestDate}/${diff}`}
                                className="stats-record-link"
                              >
                                <strong>{formatDuration(d.fastestSeconds)}</strong>
                                <span className="stats-record-sub">
                                  {formatRoDateCompact(d.fastestDate)}
                                </span>
                              </Link>
                            ) : (
                              <span className="stats-muted-note">—</span>
                            )}
                          </dd>
                        </div>
                      );
                    })}

                    <div className="stats-record-row">
                      <dt className="stats-record-label">Prima / Ultima rezolvare</dt>
                      <dd className="stats-record-value">
                        {stats.firstSolvedDate ? (
                          <span className="stats-record-plain">
                            <strong>{formatRoDateCompact(stats.firstSolvedDate)}</strong>
                            {stats.lastSolvedDate &&
                              stats.lastSolvedDate !== stats.firstSolvedDate && (
                                <span className="stats-record-sub">
                                  ultima: {formatRoDateCompact(stats.lastSolvedDate)}
                                </span>
                              )}
                          </span>
                        ) : (
                          <span className="stats-muted-note">—</span>
                        )}
                      </dd>
                    </div>

                    <div className="stats-record-row">
                      <dt className="stats-record-label">Careuri în lucru</dt>
                      <dd className="stats-record-value">
                        {stats.inProgressCount > 0 ? (
                          <Link to="/history" className="stats-record-link">
                            <strong>{stats.inProgressCount}</strong>
                            <span className="stats-record-sub">
                              Deschide în arhivă ☞
                            </span>
                          </Link>
                        ) : (
                          <span className="stats-muted-note">0</span>
                        )}
                      </dd>
                    </div>
                  </dl>
                </div>
              </section>
            </div>
          </>
        )}

        <footer className="news-colophon">
          <span>REBUSACHE · GAZETĂ DE CAREURI REBUS</span>
          <span>STATISTICI CALCULATE LOCAL · FĂRĂ CONT</span>
        </footer>
      </article>
    </main>
  );
};
