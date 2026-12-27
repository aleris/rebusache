import React, { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, CalendarDays } from 'lucide-react';
import type { Difficulty, PuzzleManifest } from '../types/puzzle';
import { fetchManifest, resolveTodayDate } from '../lib/api';
import { computeMaxScore, DIFFICULTIES, DIFFICULTY_CONFIG } from '../lib/scoring';
import { formatRoDateLong } from '../lib/romanian';
import {
  computeHistorySummary,
  getAllSavedPuzzles,
  loadPreferences,
  savePreferences,
} from '../lib/storage';
import {
  DifficultyGridEmblem,
  EditionStamp,
  FleuronDivider,
  MastheadCrest,
} from '../components/NewspaperOrnaments';
import vignetteImg from '../assets/newspaper-vignette.jpg';

interface LandingLocationState {
  skipAutoRedirect?: boolean;
}

const DIFFICULTY_SUBTITLES: Record<Difficulty, string> = {
  easy: 'Încălzire la cafeaua de dimineață',
  normal: 'Ritmul clasic de gazetă',
  hard: 'Vocabular rar & definiții fine',
};

function getEditionNumber(isoDate: string | null): string {
  if (!isoDate) return '—';
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return '1';
  const start = Date.UTC(y, 0, 1);
  const current = Date.UTC(y, m - 1, d);
  const dayOfYear = Math.floor((current - start) / 86_400_000) + 1;
  return String(Math.max(1, dayOfYear));
}

export const LandingPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [manifest, setManifest] = useState<PuzzleManifest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [prefs, setPrefs] = useState(() => loadPreferences());
  const [savedMap] = useState(() => getAllSavedPuzzles());

  const historyStats = useMemo(() => computeHistorySummary(savedMap), [savedMap]);

  useEffect(() => {
    let active = true;
    fetchManifest()
      .then((data) => {
        if (!active) return;
        setManifest(data);
        const state = location.state as LandingLocationState | null;
        if (prefs.autoOpenToday && !state?.skipAutoRedirect) {
          const today = resolveTodayDate(data);
          const dayEntry = data.days[today];
          const targetDiff: Difficulty = dayEntry?.[prefs.lastDifficulty]
            ? prefs.lastDifficulty
            : 'easy';
          navigate(`/puzzle/${today}/${targetDiff}`, { replace: true });
        }
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Eroare la încărcare.');
      });
    return () => {
      active = false;
    };
  }, [location.state, navigate, prefs.autoOpenToday, prefs.lastDifficulty]);

  const handleStart = (difficulty: Difficulty) => {
    if (!manifest) return;
    const today = resolveTodayDate(manifest);
    const nextPrefs = { ...prefs, lastDifficulty: difficulty };
    setPrefs(nextPrefs);
    savePreferences(nextPrefs);
    navigate(`/puzzle/${today}/${difficulty}`);
  };

  const handleToggleAutoOpen = (checked: boolean) => {
    const nextPrefs = { ...prefs, autoOpenToday: checked };
    setPrefs(nextPrefs);
    savePreferences(nextPrefs);
  };

  const todayDate = manifest ? resolveTodayDate(manifest) : null;
  const todayPuzzles = todayDate && manifest ? manifest.days[todayDate] : null;
  const editionNumber = getEditionNumber(todayDate);

  return (
    <main className="broadsheet-shell">
      <article className="broadsheet-paper">
        {/* ---------- Classic Broadsheet Masthead ---------- */}
        <header className="news-masthead">
          <div className="news-masthead-top">
            <div className="news-ear news-ear-left">
              <span className="news-ear-kicker">Gazetă de cuvinte</span>
              <p className="news-ear-copy">
                Ediție gratuită în limba română · Fără cont, fără reclame
              </p>
            </div>

            <div className="news-flag">
              <MastheadCrest className="news-crest" />
              <h1 className="news-title">Rebusache</h1>
              <p className="news-motto">
                „Cuvinte încrucișate culese proaspăt în fiecare dimineață”
              </p>
            </div>

            <Link to="/history" className="news-ear news-ear-right">
              <span className="news-ear-kicker">
                <CalendarDays size={12} />
                <span>Arhivă &amp; Istoric</span>
              </span>
              <p className="news-ear-copy">
                {historyStats.completedCount > 0 ? (
                  <>
                    <strong>{historyStats.completedCount}</strong>{' '}
                    {historyStats.completedCount === 1 ? 'careu rezolvat' : 'careuri rezolvate'} ·{' '}
                    <strong>{historyStats.totalPoints}</strong> pct
                  </>
                ) : (
                  'Deschide calendarul edițiilor zilnice →'
                )}
              </p>
            </Link>
          </div>

          <div className="news-dateline">
            <span>ANUL I · NR. {editionNumber}</span>
            <span className="news-dateline-date">
              {todayDate ? formatRoDateLong(todayDate) : 'Se tipărește ediția zilei...'}
            </span>
            <span>EDIȚIA DE DIMINEAȚĂ · 3 CAREURI</span>
          </div>
        </header>

        {/* ---------- Lead Story & Today's 3 Editions ---------- */}
        <section className="news-lead" aria-labelledby="edition-heading">
          <div className="news-lead-header">
            <div className="news-section-kicker">Ediția Zilei · Alege Careul</div>
            <h2 id="edition-heading" className="news-lead-headline">
              Trei careuri proaspete de dimineață, de la încălzire la maestru
            </h2>
            <p className="news-lead-deck">
              Alege dificultatea potrivită ritmului tău — fiecare grilă este completată cu
              diacritice românești, punctaj propriu și salvare automată pe dispozitiv.
            </p>
          </div>

          <div className="news-lead-grid">
            {/* Editorial Engraving Figure */}
            <figure className="news-figure">
              <div className="news-figure-frame">
                <img
                  src={vignetteImg}
                  alt="Ilustrație tip gravură de gazetă: ziar împăturit cu rebus, stilou, ochelari și o ceașcă aburindă de cafea"
                  className="news-figure-img"
                />
                <EditionStamp className="news-figure-stamp" />
              </div>
              <figcaption className="news-figcaption">
                <strong>Fig. 1</strong> — Ritualul de dimineață al rebusistului: un careu curat pe
                hârtie de gazetă, un stilou bine ascuțit și câteva minute de tihnă.
              </figcaption>
            </figure>

            {/* Printed Puzzle Edition Cards */}
            <div className="news-editions-col">
              {error ? (
                <div className="center-message">{error}</div>
              ) : (
                <div className="news-difficulty-stack">
                  {DIFFICULTIES.map((diff, index) => {
                    const cfg = DIFFICULTY_CONFIG[diff];
                    const info = todayPuzzles?.[diff];
                    const saved = todayDate ? savedMap[`${todayDate}:${diff}`] : undefined;
                    const filledCount = saved
                      ? Object.values(saved.cells).filter((c) => Boolean(c.value)).length
                      : 0;
                    const isDone = saved?.status === 'completed';
                    const inProgress = !isDone && filledCount > 0;

                    return (
                      <button
                        key={diff}
                        type="button"
                        className="news-edition-card"
                        disabled={!info}
                        onClick={() => handleStart(diff)}
                      >
                        <div className="news-edition-emblem">
                          <DifficultyGridEmblem difficulty={diff} />
                        </div>

                        <div className="news-edition-body">
                          <div className="news-edition-top">
                            <span className="news-edition-num">
                              {['I', 'II', 'III'][index]}.
                            </span>
                            <span className="news-edition-title">{cfg.label}</span>
                            <span className="news-edition-score">
                              max {computeMaxScore(diff, info?.letterCount)} pct
                            </span>
                          </div>
                          <div className="news-edition-sub">{DIFFICULTY_SUBTITLES[diff]}</div>
                          <div className="news-edition-meta">
                            {info
                              ? `Grilă ${info.width}×${info.height} · ${info.wordCount} cuvinte${
                                  info.letterCount ? ` · ${info.letterCount} litere` : ''
                                }`
                              : cfg.gridHint}
                          </div>
                        </div>

                        <div className="news-edition-action">
                          {isDone && saved && (
                            <span className="news-stamp done">
                              Rezolvat
                              <small>{saved.score} pct</small>
                            </span>
                          )}
                          {inProgress && saved && (
                            <span className="news-stamp progress">
                              În lucru
                              <small>{saved.score} pct</small>
                            </span>
                          )}
                          {!isDone && !inProgress && (
                            <span className="news-open-cta">
                              <span>Rezolvă</span>
                              <ArrowRight size={14} />
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Delivery / Subscription-Style Quick Option Box */}
              <div className="news-coupon-box">
                <label className="news-checkbox-row">
                  <input
                    type="checkbox"
                    checked={prefs.autoOpenToday}
                    onChange={(e) => handleToggleAutoOpen(e.target.checked)}
                  />
                  <span>
                    <strong>Livrare directă:</strong> deschide automat rebusul de azi la următoarea
                    vizită
                  </span>
                </label>

                <div className="news-coupon-links">
                  <Link to="/history" className="news-inline-link">
                    <CalendarDays size={14} />
                    <span>Istoric &amp; Calendar</span>
                  </Link>
                  <span className="news-coupon-note">Tastatură &amp; Mobil</span>
                </div>
              </div>
            </div>
          </div>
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
              De Redacția Rebusache · Ediție statică de colecție · Limba română cu diacritice
            </p>
          </header>

          <div className="news-two-columns">
            <div className="news-column">
              <p className="news-dropcap">
                <span className="news-lead-in">Rebusache</span> readuce plăcerea simplă a
                rebusului tipărit pe hârtie: fără ferestre inutile, fără cronometre agresive și
                fără conturi obligatorii. În fiecare zi apar trei careuri noi — <em>Ușor</em> pentru
                o încălzire rapidă, <em>Normal</em> pentru echilibrul clasic și <em>Greu</em> pentru
                iubitorii de vocabular bogat și definiții mai subtile.
              </p>
              <p>
                Limba română este tratată cu respectul cuvenit: toate cuvintele păstrează
                diacriticele autentice (<strong>Ă, Â, Î, Ș, Ț</strong>). Poți tasta cu o tastatură
                românească, poți folosi combinațiile rapide{' '}
                <kbd className="news-kbd">Alt+A/Q/I/S/T</kbd> sau bara de diacritice de sub grilă,
                iar dacă preferi viteza, literele simple sunt recunoscute la verificare și
                completate corect la final.
              </p>
            </div>

            <div className="news-column">
              <p>
                Grila se comportă asemenea unei mașini de scris: tastezi direct literele, cursorul
                avansează automat pe direcția cuvântului activ și sare peste căsuțele negre. Cu
                săgețile te muți sau schimbi direcția între <em>Orizontal</em> și <em>Vertical</em>,
                iar cu <kbd className="news-kbd">Spațiu</kbd> comuți instant sensul de scriere.
              </p>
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

          {/* Printed Editorial Index Strip */}
          <div className="news-index-strip">
            <div className="news-index-item">
              <span className="news-index-label">Punctaj pe literă</span>
              <span className="news-index-val">
                {DIFFICULTIES.map((d) => DIFFICULTY_CONFIG[d].pointsPerLetter).join(' · ')} pct / literă
              </span>
            </div>
            <div className="news-index-item">
              <span className="news-index-label">Control rapid</span>
              <span className="news-index-val">Săgeți · Spațiu · . Ciornă</span>
            </div>
            <div className="news-index-item">
              <span className="news-index-label">Arhivă locală</span>
              <span className="news-index-val">Salvare automată · Link direct</span>
            </div>
          </div>
        </section>

        {/* ---------- Broadsheet Colophon Footer ---------- */}
        <footer className="news-colophon">
          <span>REBUSACHE · GAZETĂ ZILNICĂ DE REBUS</span>
          <span>TIPĂRIT DIGITAL PE HÂRTIE RETRO · ROMÂNIA</span>
        </footer>
      </article>
    </main>
  );
};
