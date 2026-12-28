import React, {useEffect, useMemo, useState} from 'react'
import {Link, useNavigate} from 'react-router-dom'
import {ArrowRight, CalendarDays, Clock, Lock} from 'lucide-react'
import type {Difficulty, PuzzleManifest} from '../types/puzzle'
import {fetchManifest} from '../lib/api'
import {isDevPreviewEnabled} from '../lib/devParams'
import {computeMaxScore, DIFFICULTIES, DIFFICULTY_CONFIG} from '../lib/scoring'
import {formatRoDateLong, formatRoWeekendRange} from '../lib/romanian'
import {
  getIsoWeekNumber,
  getReleaseCutoffDate,
  getReleaseDateForDifficulty,
  getRoWeekdayName,
  getWeekendReleaseDates,
  isPuzzleReleased,
  RELEASE_TIME_LABEL,
  resolveDisplayCycleFriday,
} from '../lib/schedule'
import {useNow} from '../lib/useNow'
import {
  computeHistorySummary,
  getAllSavedPuzzles,
} from '../lib/storage'
import {useSeo} from '../lib/seo'
import {
  DifficultyGridEmblem,
  EditionStamp,
  FleuronDivider,
  MastheadCrest,
} from '../components/NewspaperOrnaments'
import vignetteImg from '../assets/newspaper-vignette.jpg'

const DIFFICULTY_SUBTITLES: Record<Difficulty, string> = {
  easy: 'Încălzire la cafeaua de dimineață',
  normal: 'Ritmul clasic de gazetă',
  hard: 'Vocabular rar & definiții fine',
}

export const LandingPage: React.FC = () => {
  const navigate = useNavigate()
  const [manifest, setManifest] = useState<PuzzleManifest | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [savedMap] = useState(() => getAllSavedPuzzles())
  const now = useNow()
  const previewMode = isDevPreviewEnabled()

  const historyStats = useMemo(() => computeHistorySummary(savedMap), [savedMap])

  useSeo()

  const firstPuzzleDate = useMemo(() => {
    const dates = Object.values(savedMap)
      .map((state) => state.date)
      .filter(Boolean)
      .sort()
    return dates[0] ?? null
  }, [savedMap])

  const releaseCutoff = getReleaseCutoffDate(now)

  useEffect(() => {
    let active = true
    fetchManifest(now)
      .then((data) => {
        if (!active) return
        setManifest(data)
      })
      .catch((err: unknown) => {
        if (!active) return
        setError(err instanceof Error ? err.message : 'Eroare la încărcare.')
      })
    return () => {
      active = false
    }
    // Re-fetch when the 02:00 release gate advances (releaseCutoff changes).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [releaseCutoff])

  const cycleFriday = resolveDisplayCycleFriday(manifest, now)
  const cycleDates = getWeekendReleaseDates(cycleFriday)
  const editionNumber = getIsoWeekNumber(cycleFriday)

  const handleStart = (difficulty: Difficulty) => {
    if (!manifest) return
    const date = getReleaseDateForDifficulty(cycleFriday, difficulty)
    const info = manifest.days[date]?.[difficulty]
    if (!info || (!previewMode && !isPuzzleReleased(date, now))) return
    navigate(`/puzzle/${date}/${difficulty}`)
  }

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
              <MastheadCrest className="news-crest"/>
              <h1 className="news-title">Rebusache</h1>
              <p className="news-motto">
                „Cuvinte încrucișate culese proaspăt în fiecare weekend”
              </p>
            </div>

            <Link to="/history" className="news-ear news-ear-right">
              <span className="news-ear-kicker">
                <CalendarDays size={12}/>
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
                  'Deschide calendarul edițiilor de weekend →'
                )}
              </p>
            </Link>
          </div>

          <div className="news-dateline">
            <span>ANUL I · NR. {editionNumber}</span>
            <span className="news-dateline-date">
              {formatRoWeekendRange(cycleFriday)}
            </span>
            <span>EDIȚIA DE WEEKEND · 3 CAREURI</span>
          </div>
        </header>

        {/* ---------- Lead Story & Weekend's 3 Editions ---------- */}
        <section className="news-lead" aria-labelledby="edition-heading">
          <div className="news-lead-header">
            <div className="news-section-kicker">Ediția Weekendului · Alege Careul</div>
            <h2 id="edition-heading" className="news-lead-headline">
              Trei careuri proaspete de weekend, deschise pe rând de vineri până duminică
            </h2>
            <p className="news-lead-deck">
              Ușor vineri, Normal sâmbătă și Greu duminică — fiecare se deschide la ora{' '}
              {RELEASE_TIME_LABEL}, cu diacritice românești, punctaj propriu și salvare
              automată pe dispozitiv.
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
                <EditionStamp className="news-figure-stamp"/>
              </div>
              <figcaption className="news-figcaption">
                Ritualul de weekend al rebusistului: un careu curat de gazetă și câteva minute de tihnă.
              </figcaption>
            </figure>

            {/* Printed Puzzle Edition Cards */}
            <div className="news-editions-col">
              <div className="news-schedule-note" role="note" aria-label="Programul de publicare">
                <div className="news-schedule-title">
                  <Clock size={13}/>
                  <span>Programul weekendului · fiecare careu se deschide la ora {RELEASE_TIME_LABEL}</span>
                </div>
                <div className="news-schedule-list">
                  {DIFFICULTIES.map((diff) => {
                    const date = cycleDates[diff]
                    const released =
                      previewMode || isPuzzleReleased(date, now)
                    const available = Boolean(manifest?.days[date]?.[diff]) && released
                    return (
                      <div
                        key={diff}
                        className={`news-schedule-item ${available ? 'is-open' : ''}`}
                      >
                        <span className="news-schedule-day">
                          {DIFFICULTY_CONFIG[diff].label}
                        </span>
                        <span className="news-schedule-when">
                          {getRoWeekdayName(date)}, {formatRoDateLong(date)}
                        </span>
                        <span className="news-schedule-status">
                          {!manifest
                            ? '...'
                            : available
                              ? 'Deschis'
                              : released
                                ? 'Indisponibil'
                                : `de la ${RELEASE_TIME_LABEL}`}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>

              {error ? (
                <div className="center-message">{error}</div>
              ) : (
                <div className="news-difficulty-stack">
                  {DIFFICULTIES.map((diff, index) => {
                    const cfg = DIFFICULTY_CONFIG[diff]
                    const releaseDate = cycleDates[diff]
                    const info = manifest?.days[releaseDate]?.[diff]
                    const released =
                      previewMode || isPuzzleReleased(releaseDate, now)
                    const available = Boolean(info) && released
                    const saved = savedMap[`${releaseDate}:${diff}`]
                    const filledCount = saved
                      ? Object.values(saved.cells).filter((c) => Boolean(c.value)).length
                      : 0
                    const isDone = saved?.status === 'completed'
                    const inProgress = !isDone && filledCount > 0
                    const weekday = getRoWeekdayName(releaseDate)

                    return (
                      <button
                        key={diff}
                        type="button"
                        className={`news-edition-card ${released ? '' : 'is-locked'}`}
                        disabled={!available}
                        onClick={() => handleStart(diff)}
                      >
                        <div className="news-edition-emblem">
                          <DifficultyGridEmblem difficulty={diff}/>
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
                            {available && info
                              ? `Grilă ${info.width}×${info.height} · ${info.wordCount} cuvinte${
                                info.letterCount ? ` · ${info.letterCount} litere` : ''
                              }`
                              : !manifest
                                ? 'Se încarcă ediția...'
                                : released
                                  ? `${weekday}, ${formatRoDateLong(releaseDate)} · indisponibil`
                                  : `Se deschide ${weekday}, ${formatRoDateLong(releaseDate)} la ${RELEASE_TIME_LABEL}`
                            }
                          </div>
                        </div>

                        <div className="news-edition-action">
                          {!released ? (
                            <span className="news-locked-cta">
                              <Lock size={11}/>
                              <span>{weekday} · {RELEASE_TIME_LABEL}</span>
                            </span>
                          ) : (
                            <>
                              {isDone && saved && (
                                <span className="news-stamp done">
                                  Rezolvat
                                  <small>{saved.score} pct</small>
                                </span>
                              )}
                              {inProgress && saved && (
                                <span className="news-stamp progress">
                                  În lucru
                                  <small>0 / {saved.score} pct</small>
                                </span>
                              )}
                              {!isDone && !inProgress && available && (
                                <span className="news-open-cta">
                                  <span>Rezolvă</span>
                                  <ArrowRight size={14}/>
                                </span>
                              )}
                              {!isDone && !inProgress && !available && (
                                <span className="news-locked-cta unavailable">
                                  Indisponibil
                                </span>
                              )}
                            </>
                          )}
                        </div>
                      </button>
                    )
                  })}
                </div>
              )}

              {/* Quick Links Box */}
              <div className="news-coupon-box">
                <div className="news-coupon-points">
                  <span className="news-coupon-points-label">
                    {firstPuzzleDate
                      ? `Punctajul tău din ${formatRoDateLong(firstPuzzleDate)} până azi`
                      : 'Punctajul tău'}
                  </span>
                  <span className="news-coupon-points-value">
                    {historyStats.totalPoints} pct
                  </span>
                </div>
                <div className="news-coupon-links">
                  <Link to="/history" className="news-inline-link">
                    <CalendarDays size={14}/>
                    <span>Istoric &amp; Calendar</span>
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>

        <FleuronDivider className="news-fleuron"/>

        {/* ---------- Two-Column Editorial Description ---------- */}
        <section className="news-editorial" aria-labelledby="about-heading">
          <header className="news-editorial-header">
            <div className="news-section-kicker">Rubrica Redacției · Despre Joc</div>
            <h2 id="about-heading" className="news-editorial-headline">
              Arta cuvintelor încrucișate, adusă la forma ei cea mai curată
            </h2>
            <p className="news-byline">
              De Adrian Toșcă · Ediție de weekend · Vocabular bogat
            </p>
          </header>

          <div className="news-two-columns">
            <div className="news-column">
              <p className="news-dropcap">
                <span className="news-lead-in">Rebusache</span> readuce plăcerea simplă a
                rebusului tipărit pe hârtie: fără ferestre inutile, fără cronometre agresive și
                fără conturi obligatorii. În fiecare weekend apar trei careuri noi —{' '}
                <em>Ușor</em> vineri, <em>Normal</em> sâmbătă și <em>Greu</em> duminică, fiecare
                deschis la ora {RELEASE_TIME_LABEL}.
              </p>
              <p>
                Nu ești niciodată blocat fiindcă poți folosi <em>Verifică</em> pentru a confirma ce litere
                sunt corecte și <em>Dezvăluie</em> pentru a descoperi litere sau cuvinte întregi.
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
          <span>REBUSACHE · GAZETĂ DE WEEKEND</span>
          <span>TIPĂRIT DIGITAL PE ECRAN RETRO · ROMÂNIA</span>
        </footer>
      </article>
    </main>
  )
}
