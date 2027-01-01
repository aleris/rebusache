import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BarChart3, CalendarDays, Clock } from 'lucide-react';
import { loadManifest } from '../lib/api';
import { isDevPreviewEnabled } from '../lib/devParams';
import { DIFFICULTIES, DIFFICULTY_CONFIG } from '../lib/scoring';
import { formatRoDateLong, formatRoWeekendRange } from '../lib/romanian';
import {
  getActiveCycleFriday,
  getEditionNumber,
  getNextPuzzleRelease,
  getPreviousCycleFriday,
  getReleaseCutoffDate,
  getWeekCycleFriday,
  getWeekendReleaseDates,
  hasCycleEntries,
  isPuzzleReleasePeriod,
  resolveDisplayCycleFriday,
} from '../lib/schedule';
import { useNow } from '../lib/useNow';
import { getAllSavedPuzzles } from '../lib/storage';
import {
  computeDetailedStats,
  formatCompactRoNumber,
  formatRoNumber,
} from '../lib/stats';
import { useSeo } from '../lib/seo';
import {
  EditionStamp,
  EngravingArchiveLedger,
  EngravingFountainPen,
  EngravingMorningCrossword,
  EngravingTypewriter,
  FleuronDivider,
  MastheadCrest,
} from '../components/NewspaperOrnaments';
import { PuzzleEditionCard } from '../components/PuzzleEditionCard';
import { MiniDifficultyBars } from '../components/StatsCharts';

export const LandingPage: React.FC = () => {
  const [savedMap] = useState(() => getAllSavedPuzzles());
  const now = useNow();
  const previewMode = isDevPreviewEnabled();

  useSeo();

  const releaseCutoff = getReleaseCutoffDate(now);
  const manifestState = useMemo(
    () => loadManifest(now),
    // Re-read when the 02:00 release gate advances (releaseCutoff changes).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [releaseCutoff],
  );
  const { manifest, error } = manifestState;

  const historyStats = useMemo(
    () => computeDetailedStats(savedMap, manifest, now, previewMode),
    [savedMap, manifest, now, previewMode],
  );

  const weekCycleFriday = getWeekCycleFriday(now);
  const activeCycleFriday = getActiveCycleFriday(now);
  const previousCycleFriday = resolveDisplayCycleFriday(manifest, now);
  const beforeFridayRelease = weekCycleFriday !== activeCycleFriday;

  const previousCycleCompleted = useMemo(() => {
    if (!manifest) return false;
    const dates = getWeekendReleaseDates(previousCycleFriday);
    const availableDifficulties = DIFFICULTIES.filter((difficulty) =>
      Boolean(manifest.days[dates[difficulty]]?.[difficulty]),
    );
    if (availableDifficulties.length === 0) return true;
    return availableDifficulties.every((difficulty) => {
      const date = dates[difficulty];
      return savedMap[`${date}:${difficulty}`]?.status === 'completed';
    });
  }, [manifest, previousCycleFriday, savedMap]);

  const showPreviousCycle = beforeFridayRelease && !previousCycleCompleted;
  const cycleFriday = showPreviousCycle ? previousCycleFriday : weekCycleFriday;
  const cycleDates = getWeekendReleaseDates(cycleFriday);
  const editionNumber = getEditionNumber(cycleFriday);
  const nextPuzzle = getNextPuzzleRelease(now);
  const showNextPuzzleNote = !isPuzzleReleasePeriod(now) && nextPuzzle !== null;

  const previousEditionFriday = useMemo(() => {
    if (!manifest) return activeCycleFriday;
    const candidate = getPreviousCycleFriday(cycleFriday);
    if (hasCycleEntries(manifest, candidate)) return candidate;
    const fallback = resolveDisplayCycleFriday(manifest, now);
    return hasCycleEntries(manifest, fallback) ? fallback : candidate;
  }, [activeCycleFriday, cycleFriday, manifest, now]);

  return (
    <main className="broadsheet-shell">
      <article className="broadsheet-paper">
        {/* ---------- Classic Broadsheet Masthead ---------- */}
        <header className="news-masthead">
          <div className="news-masthead-top">
            <div className="news-ear news-ear-left">
              <div className="news-ear-banner">Gazetă de cuvinte</div>
              <div className="news-ear-inner">
                <p className="news-ear-copy">
                  Ediție de final de săptămână în limba română · Fără cont, fără reclame
                </p>
                <span className="news-ear-price">Preț: Gratuit</span>
              </div>
            </div>

            <div className="news-flag">
              <MastheadCrest className="news-crest" />
              <h1 className="news-title">Rebusache</h1>
              <p className="news-motto">
                „Cuvinte încrucișate culese proaspăt în fiecare final de săptămână”
              </p>
            </div>

            <Link to="/history" className="news-ear news-ear-right">
              <div className="news-ear-banner">
                <CalendarDays size={13} />
                <span>Arhivă &amp; Istoric</span>
              </div>
              <div className="news-ear-inner">
                <p className="news-ear-copy">
                  {historyStats.completedCount > 0 ? (
                    <>
                      <strong>{historyStats.completedCount}</strong>{' '}
                      {historyStats.completedCount === 1
                        ? 'careu rezolvat'
                        : 'careuri rezolvate'}{' '}
                      ·{' '}
                      <strong
                        title={
                          historyStats.totalPoints >= 10_000
                            ? `${formatRoNumber(historyStats.totalPoints)} pct`
                            : undefined
                        }
                      >
                        {formatCompactRoNumber(historyStats.totalPoints)}
                      </strong>{' '}
                      pct
                    </>
                  ) : (
                    'Deschide almanahul edițiilor de final de săptămână'
                  )}
                </p>
                <span className="news-ear-price">Deschide arhiva ☞</span>
              </div>
            </Link>
          </div>

          <div className="news-dateline">
            <span className="news-dateline-cell">ANUL I · NR. {editionNumber}</span>
            <span className="news-dateline-cell news-dateline-date">
              {formatRoWeekendRange(cycleFriday)}
            </span>
            <span className="news-dateline-cell">EDIȚIA DE FINAL DE SĂPTĂMÂNĂ</span>
            <span className="news-dateline-cell news-dateline-badge">
              3 CAREURI · RO
            </span>
          </div>
        </header>

        {/* ---------- Lead Story & Weekend's 3 Editions ---------- */}
        <section className="news-lead" aria-labelledby="edition-heading">
          <div className="news-lead-header">
            <div className="news-section-kicker">
              Ediția de Final de Săptămână · Alege Careul
            </div>
            <h2 id="edition-heading" className="news-lead-headline">
              Trei careuri proaspete în fiecare săptămână
            </h2>
            <p className="news-lead-deck">
              Deschise pe rând: vineri unul ușor de încălzire, sâmbătă unul echilibrat de gazetă, iar duminică marea provocare.
            </p>
          </div>

          <div className="news-lead-grid">
            {/* Left Column: Engraved Illustration + Inverted Dark-Ink Vintage Callout */}
            <div className="news-lead-left">
              <figure className="news-figure">
                <div className="news-figure-frame">
                  <EngravingMorningCrossword className="news-figure-img" />
                  <EditionStamp className="news-figure-stamp" />
                </div>
                <figcaption className="news-figcaption">
                  <strong>Fig. I.</strong>
                  Ritualul de final de săptămână al rebusistului: un careu curat de gazetă, stiloul pregătit și câteva minute de tihnă.
                </figcaption>
              </figure>

              <aside className="news-ink-callout" aria-label="Notă editorială">
                <div className="news-ink-callout-kicker">
                  ★ Ediție tipărită digital · 100% Română ★
                </div>
                <h3 className="news-ink-callout-title">
                  Fără cont. Fără cronometre grăbite. Doar cuvinte alese.
                </h3>
                <p className="news-ink-callout-text">
                  Fiecare careu păstrează diacriticele autentice, îți salvează automat progresul pe dispozitiv și poate fi verificat oricând literă cu literă.
                </p>
                <div className="news-ink-callout-strip">
                  <span>Vineri · Ușor</span>
                  <span>★</span>
                  <span>Sâmbătă · Echilibrat</span>
                  <span>★</span>
                  <span>Duminică · Greu</span>
                </div>
              </aside>
            </div>

            {/* Right Column: Vintage Coupon Edition Cards */}
            <div className="news-editions-col">
              <div className="news-column-ribbon">
                <span>Careurile ediției</span>
                <span className="news-column-ribbon-sub">V · S · D</span>
              </div>

              {showPreviousCycle && (
                <div className="news-previous-note" role="note">
                  <CalendarDays size={14} />
                  <span>
                    Careuri rămase din weekendul trecut ·{' '}
                    {formatRoWeekendRange(cycleFriday)}
                  </span>
                </div>
              )}

              {error ? (
                <div className="center-message">{error}</div>
              ) : (
                <div className="news-difficulty-stack">
                  {DIFFICULTIES.map((diff, index) => {
                    const releaseDate = cycleDates[diff];
                    return (
                      <PuzzleEditionCard
                        key={diff}
                        difficulty={diff}
                        index={index}
                        date={releaseDate}
                        info={manifest?.days[releaseDate]?.[diff]}
                        saved={savedMap[`${releaseDate}:${diff}`]}
                        now={now}
                        previewMode={previewMode}
                      />
                    );
                  })}

                  {showNextPuzzleNote && nextPuzzle && (
                    <div
                      className="news-schedule-note"
                      role="note"
                      aria-label="Următorul careu"
                    >
                      <div className="news-schedule-title">
                        <Clock size={14} />
                        <span>Anunț al redacției · Următorul careu</span>
                      </div>
                      <p className="news-schedule-next">
                        Următorul careu{' '}
                        {nextPuzzle.daysUntil === 0
                          ? `apare astăzi, ${formatRoDateLong(nextPuzzle.date)}.`
                          : nextPuzzle.daysUntil === 1
                            ? `apare mâine, ${formatRoDateLong(nextPuzzle.date)}.`
                            : `apare în ${nextPuzzle.daysUntil} zile, pe ${formatRoDateLong(nextPuzzle.date)}.`}
                        <br />
                        Între timp poți rezolva alte careuri din edițiile anterioare.
                      </p>
                      <Link
                        to={`/history?week=${previousEditionFriday}`}
                        className="news-schedule-previous-link"
                      >
                        <CalendarDays size={13} />
                        <span>Vezi edițiile anterioare</span>
                        <ArrowRight size={13} />
                      </Link>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Compact Statistics & Progress Panel */}
          <Link
            to="/stats"
            className="news-stats-panel"
            aria-label="Deschide pagina de statistici personale"
          >
            <div className="news-stats-panel-lead">
              <div className="news-stats-panel-kicker">
                <BarChart3 size={13} />
                <span>Bilanțul Tău · Statistici &amp; Grafice</span>
              </div>
              {historyStats.completedCount > 0 ? (
                <p className="news-stats-panel-copy">
                  Evoluția ta pe ediții, timpi medii, acuratețe și recorduri salvate local.
                </p>
              ) : (
                <p className="news-stats-panel-copy">
                  {historyStats.inProgressCount > 0
                    ? `Ai ${historyStats.inProgressCount} ${
                        historyStats.inProgressCount === 1
                          ? 'careu în lucru'
                          : 'careuri în lucru'
                      }. Finalizează-l pentru a-ți vedea graficele și recordurile.`
                    : 'Urmărește-ți progresul, timpii de rezolvare, acuratețea și seriile de weekend.'}
                </p>
              )}
            </div>

            <div className="news-stats-panel-metrics">
              <div className="news-stats-mini-kpi">
                <span className="news-stats-mini-val is-accent">
                  {formatRoNumber(historyStats.completedCount)}
                </span>
                <span className="news-stats-mini-label">Rezolvate</span>
              </div>
              <div className="news-stats-mini-kpi">
                <span
                  className="news-stats-mini-val"
                  title={
                    historyStats.totalPoints >= 10_000
                      ? `${formatRoNumber(historyStats.totalPoints)} puncte`
                      : undefined
                  }
                >
                  {formatCompactRoNumber(historyStats.totalPoints)}
                </span>
                <span className="news-stats-mini-label">Puncte</span>
              </div>
              <div className="news-stats-mini-kpi">
                <span className="news-stats-mini-val">
                  {historyStats.averageScorePct !== null
                    ? `${historyStats.averageScorePct}%`
                    : '—'}
                </span>
                <span className="news-stats-mini-label">Randament</span>
              </div>
              <div className="news-stats-mini-kpi">
                <span className="news-stats-mini-val">
                  {historyStats.longestStreak}
                </span>
                <span className="news-stats-mini-label">Serie max.</span>
              </div>
              <MiniDifficultyBars
                completedByDifficulty={{
                  easy: historyStats.byDifficulty.easy.completed,
                  medium: historyStats.byDifficulty.medium.completed,
                  hard: historyStats.byDifficulty.hard.completed,
                }}
              />
            </div>

            <div className="news-stats-panel-cta">
              <span className="news-open-cta">
                <span>Vezi statistici</span>
                <ArrowRight size={13} />
              </span>
            </div>
          </Link>
        </section>

        <FleuronDivider className="news-fleuron" />

        {/* ---------- Two-Column Editorial Description ---------- */}
        <section className="news-editorial" aria-labelledby="about-heading">
          <header className="news-editorial-header">
            <div className="news-section-kicker">Rubrica Redacției · Despre Joc</div>
            <h2 id="about-heading" className="news-editorial-headline">
              Arta cuvintelor încrucișate, adusă la forma ei cea mai curată
            </h2>
            <p className="news-byline">
              De Adrian Toșcă · Ediție de final de săptămână · Vocabular bogat din limba română
            </p>
          </header>

          <div className="news-two-columns">
            <div className="news-column">
              <p className="news-dropcap">
                <span className="news-lead-in">Rebusache</span> readuce plăcerea simplă a
                rebusului tipărit pe hârtie: fără ferestre inutile, fără cronometre agresive și
                fără conturi obligatorii. În fiecare final de săptămână apar trei careuri noi —{' '}
                <em>ușor</em> vineri, <em>echilibrat</em> sâmbătă și <em>greu</em> duminică.
              </p>
              <p>
                Nu ești niciodată blocat fiindcă poți folosi <em>Verifică</em> pentru a confirma ce
                litere sunt corecte și <em>Dezvăluie</em> pentru a descoperi litere sau cuvinte
                întregi.
              </p>
              <p>
                Limba română este tratată cu respectul cuvenit: toate cuvintele păstrează
                diacriticele autentice (<strong>Ă, Â, Î, Ș, Ț</strong>).{' '}
                <span className="touch-hide">
                  Poți tasta cu o tastatură românească sau poți folosi combinațiile rapide{' '}
                  <kbd className="news-kbd">Alt+A/Q/I/S/T</kbd>.{' '}
                </span>
                Bara de diacritice de sub grilă rămâne mereu la îndemână, iar dacă preferi
                viteza, literele simple sunt recunoscute la verificare și completate corect la
                final.
              </p>
            </div>

            <div className="news-column">
              <p>
                Grila se comportă asemenea unei mașini de scris: tastezi direct literele, cursorul
                avansează automat pe direcția cuvântului activ și sare peste căsuțele negre.
                <span className="touch-hide">
                  {' '}Cu săgețile te muți doar între căsuțe, păstrând direcția curentă, iar cu{' '}
                  <kbd className="news-kbd">Spațiu</kbd> comuți instant sensul de scriere între{' '}
                  <em>Orizontal</em> și <em>Vertical</em>.
                </span>
              </p>

              <blockquote className="news-pullquote">
                <span className="news-pullquote-mark">„</span>
                Mod Ciornă ca de creion, verificare inteligentă și progres salvat automat pe
                dispozitiv.
                <span className="news-pullquote-mark">”</span>
              </blockquote>

              <p>
                Pentru literele incerte poți activa modul <strong>Ciornă</strong> (scris înclinat,
                ca de creion). Când te blochezi, ai la îndemână <em>Verifică</em> (pierzi puncte
                doar pentru literele greșite) și <em>Dezvăluie</em> (literă sau cuvânt, proporțional
                cu numărul de litere dezvăluite). Progresul rămâne păstrat local în{' '}
                <Link to="/history" className="news-text-link">
                  Istoric &amp; Calendar
                </Link>
                , iar fiecare careu are propriul link direct pentru a fi reluat sau trimis mai
                departe.
              </p>
            </div>
          </div>

          {/* Bottom 3-Panel Illustrated Retro Showcase / Classifieds Strip */}
          <div className="news-retro-strip" aria-label="Repere ale gazetei">
            <div className="news-retro-strip-inner">
              <div className="news-retro-panel">
                <h3 className="news-retro-panel-title">Diacritice Autentice</h3>
                <EngravingTypewriter className="news-retro-engraving" />
                <span className="news-retro-badge is-accent">Ă · Â · Î · Ș · Ț</span>
                <p className="news-retro-desc">
                  Bară dedicată de diacritice sub grilă
                  <span className="touch-hide">
                    , tastatură românească și scurtături rapide Alt+A/Q/I/S/T
                  </span>
                  .
                </p>
              </div>

              <div className="news-retro-panel">
                <h3 className="news-retro-panel-title">Punctaj &amp; Control</h3>
                <EngravingFountainPen className="news-retro-engraving" />
                <span className="news-retro-badge">
                  {DIFFICULTIES.map((d) => DIFFICULTY_CONFIG[d].maxScore).join(' · ')} pct
                </span>
                <p className="news-retro-desc">
                  Verificare și dezvăluire direct din butoanele de sub grilă
                  <span className="touch-hide">
                    , plus navigare cursivă cu Săgeți, Spațiu pentru direcție și tasta punct
                    pentru mod Ciornă
                  </span>
                  .
                </p>
              </div>

              <Link to="/history" className="news-retro-panel is-link">
                <h3 className="news-retro-panel-title">Arhivă de Weekend</h3>
                <EngravingArchiveLedger className="news-retro-engraving" />
                <span className="news-retro-badge is-accent">Salvat local ☞</span>
                <p className="news-retro-desc">
                  Toate edițiile anterioare într-un calendar complet, cu progres păstrat și link direct.
                </p>
              </Link>
            </div>
          </div>
        </section>

        {/* ---------- Broadsheet Colophon Footer ---------- */}
        <footer className="news-colophon">
          <span>REBUSACHE · GAZETĂ DE CAREURI REBUS</span>
          <span>TIPĂRIT DIGITAL PE HÂRTIE RETRO · ROMÂNIA</span>
        </footer>
      </article>
    </main>
  );
};
