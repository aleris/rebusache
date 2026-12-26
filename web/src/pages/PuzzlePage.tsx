import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  HelpCircle,
  X,
} from 'lucide-react';
import type {
  Difficulty,
  Direction,
  PuzzleData,
  SavedCell,
  SavedPuzzleState,
} from '../types/puzzle';
import { fetchManifest, fetchPuzzle, resolveTodayDate } from '../lib/api';
import {
  buildGridModel,
  cellKey,
  evaluatePuzzleCompletion,
  findAdvanceCell,
  findEntryLandingCell,
  findNextOpenCell,
  findRetreatCell,
  getActiveWordKey,
  isCellLocked,
  type CellCoord,
  type GridModel,
  type IndexedWord,
} from '../lib/crossword';
import {
  charsMatch,
  formatDuration,
  formatRoDateShort,
} from '../lib/romanian';
import {
  DIFFICULTIES,
  DIFFICULTY_CONFIG,
  isDifficulty,
  subtractPenalty,
} from '../lib/scoring';
import {
  createInitialPuzzleState,
  loadPreferences,
  loadPuzzleState,
  savePreferences,
  savePuzzleState,
} from '../lib/storage';
import { CrosswordGrid } from '../components/CrosswordGrid';
import { CluesPanel } from '../components/CluesPanel';
import { ActionToolbar } from '../components/ActionToolbar';

interface ToastState {
  text: string;
  tone: 'info' | 'ok' | 'warn';
}

export const PuzzlePage: React.FC = () => {
  const params = useParams<{ date: string; difficulty: string }>();
  const dateParam = params.date ?? '';
  const difficulty: Difficulty = isDifficulty(params.difficulty)
    ? params.difficulty
    : 'easy';

  const [resolvedDate, setResolvedDate] = useState<string>(dateParam);
  const [puzzle, setPuzzle] = useState<PuzzleData | null>(null);
  const [savedState, setSavedState] = useState<SavedPuzzleState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  const [activeCell, setActiveCell] = useState<CellCoord>({ row: 0, col: 0 });
  const [direction, setDirection] = useState<Direction>('across');
  const [draftMode, setDraftMode] = useState<boolean>(false);
  const [focusTrigger, setFocusTrigger] = useState<number>(0);
  const [showHelp, setShowHelp] = useState<boolean>(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback(
    (text: string, tone: ToastState['tone'] = 'info') => {
      setToast({ text, tone });
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
      }, 2800);
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Load puzzle and saved progress whenever route changes
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setToast(null);

    const load = async () => {
      try {
        const manifest = await fetchManifest();
        const targetDate = dateParam || resolveTodayDate(manifest);
        const data = await fetchPuzzle(targetDate, difficulty);
        if (!active) return;

        const existing =
          loadPuzzleState(targetDate, difficulty) ??
          createInitialPuzzleState(targetDate, difficulty);

        const model = buildGridModel(data);
        const firstWord = model.acrossWords[0] ?? model.downWords[0];
        const initialCoord = firstWord
          ? findEntryLandingCell(firstWord, existing.cells)
          : { row: 0, col: 0 };

        setResolvedDate(targetDate);
        setPuzzle(data);
        setSavedState(existing);
        setActiveCell(initialCoord);
        setDirection(firstWord?.direction ?? 'across');
        setDraftMode(false);
        setFocusTrigger((n) => n + 1);
        setLoading(false);

        const prefs = loadPreferences();
        if (prefs.lastDifficulty !== difficulty) {
          savePreferences({ ...prefs, lastDifficulty: difficulty });
        }
      } catch (err: unknown) {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : 'Nu s-a putut încărca rebusul.',
        );
        setLoading(false);
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, [dateParam, difficulty]);

  const model: GridModel | null = useMemo(
    () => (puzzle ? buildGridModel(puzzle) : null),
    [puzzle],
  );

  // Elapsed timer (pauses when tab is hidden or puzzle is completed)
  useEffect(() => {
    if (!savedState || savedState.status === 'completed') return;
    const id = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      setSavedState((prev) => {
        if (!prev || prev.status === 'completed') return prev;
        const next = { ...prev, elapsedSeconds: prev.elapsedSeconds + 1 };
        savePuzzleState(next);
        return next;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [savedState?.status, resolvedDate, difficulty]);

  // Persist helper with automatic completion detection
  const updateState = useCallback(
    (
      updater: (prev: SavedPuzzleState) => SavedPuzzleState,
      checkForCompletion = true,
    ) => {
      setSavedState((prev) => {
        if (!prev || !model) return prev;
        let next = updater(prev);

        if (checkForCompletion && next.status !== 'completed') {
          const { allFilled, allCorrect } = evaluatePuzzleCompletion(
            model,
            next.cells,
          );
          if (allFilled && allCorrect) {
            const finalizedCells: Record<string, SavedCell> = { ...next.cells };
            for (let r = 0; r < model.height; r++) {
              for (let c = 0; c < model.width; c++) {
                const cell = model.cells[r][c];
                if (cell.isBlock) continue;
                const existing = finalizedCells[cell.key];
                finalizedCells[cell.key] = {
                  value: cell.answer,
                  status:
                    existing?.status === 'revealed' ? 'revealed' : 'correct',
                };
              }
            }
            next = {
              ...next,
              cells: finalizedCells,
              status: 'completed',
              completedAt: new Date().toISOString(),
            };
          } else if (allFilled && !allCorrect) {
            showToast(
              'Careul este complet, dar mai există litere incorecte.',
              'warn',
            );
          }
        }

        savePuzzleState(next);
        return next;
      });
    },
    [model, showToast],
  );

  const activeWordKey = useMemo(() => {
    if (!model) return undefined;
    return getActiveWordKey(model, activeCell, direction);
  }, [model, activeCell, direction]);

  const activeWord: IndexedWord | undefined =
    model && activeWordKey ? model.wordsByKey[activeWordKey] : undefined;

  // Keep direction aligned if cell only belongs to one direction
  useEffect(() => {
    if (activeWord && activeWord.direction !== direction) {
      setDirection(activeWord.direction);
    }
  }, [activeWord, direction]);

  const refocusGrid = useCallback(() => {
    setFocusTrigger((n) => n + 1);
  }, []);

  const handleSelectCell = useCallback(
    (coord: CellCoord) => {
      if (!model) return;
      const cell = model.cells[coord.row]?.[coord.col];
      if (!cell || cell.isBlock) return;

      if (activeCell.row === coord.row && activeCell.col === coord.col) {
        // Clicking the active cell toggles writing direction
        if (direction === 'across' && cell.downWordKey) {
          setDirection('down');
        } else if (direction === 'down' && cell.acrossWordKey) {
          setDirection('across');
        }
      } else {
        setActiveCell(coord);
        if (direction === 'across' && !cell.acrossWordKey && cell.downWordKey) {
          setDirection('down');
        } else if (
          direction === 'down' &&
          !cell.downWordKey &&
          cell.acrossWordKey
        ) {
          setDirection('across');
        }
      }
    },
    [activeCell, direction, model],
  );

  const handleToggleDirection = useCallback(() => {
    if (!model) return;
    const cell = model.cells[activeCell.row]?.[activeCell.col];
    if (!cell || cell.isBlock) return;
    if (direction === 'across' && cell.downWordKey) {
      setDirection('down');
    } else if (direction === 'down' && cell.acrossWordKey) {
      setDirection('across');
    }
  }, [activeCell, direction, model]);

  const handleArrow = useCallback(
    (key: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight') => {
      if (!model) return;
      const cell = model.cells[activeCell.row]?.[activeCell.col];
      if (!cell) return;

      const isHorizontalKey = key === 'ArrowLeft' || key === 'ArrowRight';
      const targetDir: Direction = isHorizontalKey ? 'across' : 'down';

      // Pressing an arrow perpendicular to current direction switches writing direction first
      if (targetDir !== direction) {
        const hasTargetWord =
          targetDir === 'across'
            ? Boolean(cell.acrossWordKey)
            : Boolean(cell.downWordKey);
        if (hasTargetWord) {
          setDirection(targetDir);
          return;
        }
      }

      const dRow = key === 'ArrowDown' ? 1 : key === 'ArrowUp' ? -1 : 0;
      const dCol = key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0;
      const next = findNextOpenCell(
        model,
        activeCell.row,
        activeCell.col,
        dRow,
        dCol,
      );
      if (next) {
        setActiveCell(next);
        const nextCell = model.cells[next.row][next.col];
        if (targetDir === 'across' && nextCell.acrossWordKey) {
          setDirection('across');
        } else if (targetDir === 'down' && nextCell.downWordKey) {
          setDirection('down');
        }
      }
    },
    [activeCell, direction, model],
  );

  const handleTypeLetter = useCallback(
    (letter: string) => {
      if (!model || !savedState) return;
      const key = cellKey(activeCell.row, activeCell.col);
      const existing = savedState.cells[key];

      if (!isCellLocked(existing)) {
        const nextCells: Record<string, SavedCell> = {
          ...savedState.cells,
          [key]: {
            value: letter,
            status: draftMode ? 'draft' : 'normal',
          },
        };
        updateState((prev) => ({ ...prev, cells: nextCells }));
        setActiveCell(
          findAdvanceCell(model, activeCell, direction, nextCells),
        );
      } else {
        // Locked (revealed/verified) cell: skip right over it smoothly
        setActiveCell(
          findAdvanceCell(model, activeCell, direction, savedState.cells),
        );
      }
    },
    [activeCell, direction, draftMode, model, savedState, updateState],
  );

  const handleBackspace = useCallback(() => {
    if (!model || !savedState) return;
    const key = cellKey(activeCell.row, activeCell.col);
    const current = savedState.cells[key];

    // Erase current cell (if editable & filled) and move to previous cell
    if (current?.value && !isCellLocked(current)) {
      updateState(
        (prev) => {
          const nextCells = { ...prev.cells };
          delete nextCells[key];
          return { ...prev, cells: nextCells };
        },
        false,
      );
      const prevCoord = findRetreatCell(model, activeCell, direction);
      if (prevCoord) setActiveCell(prevCoord);
      return;
    }

    // Current cell is empty or locked: step back and erase previous if editable
    const prevCoord = findRetreatCell(model, activeCell, direction);
    if (!prevCoord) return;
    setActiveCell(prevCoord);
    const prevKey = cellKey(prevCoord.row, prevCoord.col);
    const prevCell = savedState.cells[prevKey];
    if (prevCell?.value && !isCellLocked(prevCell)) {
      updateState(
        (prev) => {
          const nextCells = { ...prev.cells };
          delete nextCells[prevKey];
          return { ...prev, cells: nextCells };
        },
        false,
      );
    }
  }, [activeCell, direction, model, savedState, updateState]);

  const handleDelete = useCallback(() => {
    if (!model || !savedState) return;
    const key = cellKey(activeCell.row, activeCell.col);
    const current = savedState.cells[key];
    if (current?.value && !isCellLocked(current)) {
      updateState(
        (prev) => {
          const nextCells = { ...prev.cells };
          delete nextCells[key];
          return { ...prev, cells: nextCells };
        },
        false,
      );
    }
  }, [activeCell, model, savedState, updateState]);

  const handleSelectWord = useCallback(
    (word: IndexedWord) => {
      if (!savedState) return;
      setDirection(word.direction);
      setActiveCell(findEntryLandingCell(word, savedState.cells));
      refocusGrid();
    },
    [refocusGrid, savedState],
  );

  const handleStepWord = useCallback(
    (delta: 1 | -1) => {
      if (!model || !savedState || model.orderedWords.length === 0) return;
      const idx = activeWordKey
        ? model.orderedWords.findIndex((w) => w.key === activeWordKey)
        : 0;
      const nextIdx =
        (idx + delta + model.orderedWords.length) % model.orderedWords.length;
      const nextWord = model.orderedWords[nextIdx];
      setDirection(nextWord.direction);
      setActiveCell(findEntryLandingCell(nextWord, savedState.cells));
      refocusGrid();
    },
    [activeWordKey, model, refocusGrid, savedState],
  );

  const handleJumpWordEdge = useCallback(
    (edge: 'start' | 'end') => {
      if (!activeWord) return;
      const target =
        edge === 'start'
          ? activeWord.cells[0]
          : activeWord.cells[activeWord.cells.length - 1];
      setActiveCell(target);
    },
    [activeWord],
  );

  // ---------- Puzzle Actions ----------
  const handleToggleDraft = useCallback(() => {
    if (!savedState) return;
    const key = cellKey(activeCell.row, activeCell.col);
    const current = savedState.cells[key];

    if (current?.value && !isCellLocked(current)) {
      const nextStatus = current.status === 'draft' ? 'normal' : 'draft';
      setDraftMode(nextStatus === 'draft');
      updateState(
        (prev) => ({
          ...prev,
          cells: {
            ...prev.cells,
            [key]: { ...current, status: nextStatus },
          },
        }),
        false,
      );
    } else {
      setDraftMode((d) => !d);
    }
    refocusGrid();
  }, [activeCell, refocusGrid, savedState, updateState]);

  const handleCheckChar = useCallback(() => {
    if (!model || !savedState) return;
    const cell = model.cells[activeCell.row]?.[activeCell.col];
    if (!cell || cell.isBlock) return;
    const saved = savedState.cells[cell.key];

    if (!saved?.value) {
      showToast('Căsuța curentă este goală.');
      refocusGrid();
      return;
    }
    if (isCellLocked(saved)) {
      showToast('Litera este deja confirmată.', 'ok');
      refocusGrid();
      return;
    }

    const ok = charsMatch(saved.value, cell.answer);
    const penalty = DIFFICULTY_CONFIG[difficulty].penalties.checkChar;

    updateState((prev) => ({
      ...prev,
      score: subtractPenalty(prev.score, penalty),
      checksUsed: prev.checksUsed + 1,
      cells: {
        ...prev.cells,
        [cell.key]: {
          value: ok ? cell.answer : saved.value,
          status: ok ? 'correct' : 'wrong',
        },
      },
    }));

    showToast(
      ok ? `Literă corectă (-${penalty} pct)` : `Literă greșită (-${penalty} pct)`,
      ok ? 'ok' : 'warn',
    );
    refocusGrid();
  }, [activeCell, difficulty, model, refocusGrid, savedState, showToast, updateState]);

  const handleCheckWord = useCallback(() => {
    if (!model || !savedState || !activeWord) return;
    const checkable = activeWord.cells.filter((coord) => {
      const s = savedState.cells[cellKey(coord.row, coord.col)];
      return Boolean(s?.value) && !isCellLocked(s);
    });

    if (checkable.length === 0) {
      showToast('Nu există litere neverificate în cuvântul curent.');
      refocusGrid();
      return;
    }

    const penalty = DIFFICULTY_CONFIG[difficulty].penalties.checkWord;
    let wrongCount = 0;

    updateState((prev) => {
      const nextCells = { ...prev.cells };
      for (const coord of checkable) {
        const key = cellKey(coord.row, coord.col);
        const answer = model.cells[coord.row][coord.col].answer;
        const current = nextCells[key];
        if (!current?.value) continue;
        const ok = charsMatch(current.value, answer);
        if (!ok) wrongCount++;
        nextCells[key] = {
          value: ok ? answer : current.value,
          status: ok ? 'correct' : 'wrong',
        };
      }
      return {
        ...prev,
        score: subtractPenalty(prev.score, penalty),
        checksUsed: prev.checksUsed + 1,
        cells: nextCells,
      };
    });

    showToast(
      wrongCount === 0
        ? `Toate literele verificate sunt corecte (-${penalty} pct)`
        : `${wrongCount} ${wrongCount === 1 ? 'literă greșită' : 'litere greșite'} (-${penalty} pct)`,
      wrongCount === 0 ? 'ok' : 'warn',
    );
    refocusGrid();
  }, [activeWord, difficulty, model, refocusGrid, savedState, showToast, updateState]);

  const handleCheckAll = useCallback(() => {
    if (!model || !savedState) return;
    let checkableCount = 0;
    let wrongCount = 0;

    for (let r = 0; r < model.height; r++) {
      for (let c = 0; c < model.width; c++) {
        const cell = model.cells[r][c];
        if (cell.isBlock) continue;
        const s = savedState.cells[cell.key];
        if (s?.value && !isCellLocked(s)) {
          checkableCount++;
        }
      }
    }

    if (checkableCount === 0) {
      showToast('Nu există litere neverificate pe careu.');
      refocusGrid();
      return;
    }

    const penalty = DIFFICULTY_CONFIG[difficulty].penalties.checkAll;

    updateState((prev) => {
      const nextCells = { ...prev.cells };
      for (let r = 0; r < model.height; r++) {
        for (let c = 0; c < model.width; c++) {
          const cell = model.cells[r][c];
          if (cell.isBlock) continue;
          const current = nextCells[cell.key];
          if (!current?.value || isCellLocked(current)) continue;
          const ok = charsMatch(current.value, cell.answer);
          if (!ok) wrongCount++;
          nextCells[cell.key] = {
            value: ok ? cell.answer : current.value,
            status: ok ? 'correct' : 'wrong',
          };
        }
      }
      return {
        ...prev,
        score: subtractPenalty(prev.score, penalty),
        checksUsed: prev.checksUsed + 1,
        cells: nextCells,
      };
    });

    showToast(
      wrongCount === 0
        ? `Careul verificat: nicio greșeală (-${penalty} pct)`
        : `${wrongCount} ${wrongCount === 1 ? 'literă greșită' : 'litere greșite'} pe careu (-${penalty} pct)`,
      wrongCount === 0 ? 'ok' : 'warn',
    );
    refocusGrid();
  }, [difficulty, model, refocusGrid, savedState, showToast, updateState]);

  const handleRevealWord = useCallback(() => {
    if (!model || !savedState || !activeWord) return;

    const alreadyDone = activeWord.cells.every((coord) => {
      const s = savedState.cells[cellKey(coord.row, coord.col)];
      return isCellLocked(s);
    });

    if (alreadyDone) {
      showToast('Cuvântul este deja complet verificat sau dezvăluit.', 'ok');
      refocusGrid();
      return;
    }

    const alreadyCharged = savedState.revealedWords.includes(activeWord.key);
    const penalty = alreadyCharged
      ? 0
      : DIFFICULTY_CONFIG[difficulty].penalties.revealWord;

    updateState((prev) => {
      const nextCells = { ...prev.cells };
      for (const coord of activeWord.cells) {
        const key = cellKey(coord.row, coord.col);
        const answer = model.cells[coord.row][coord.col].answer;
        const existing = nextCells[key];
        nextCells[key] = {
          value: answer,
          status: existing?.status === 'correct' ? 'correct' : 'revealed',
        };
      }
      return {
        ...prev,
        score: subtractPenalty(prev.score, penalty),
        revealsUsed: alreadyCharged ? prev.revealsUsed : prev.revealsUsed + 1,
        revealedWords: alreadyCharged
          ? prev.revealedWords
          : [...prev.revealedWords, activeWord.key],
        cells: nextCells,
      };
    });

    showToast(
      penalty > 0
        ? `Cuvânt dezvăluit (-${penalty} pct)`
        : 'Cuvânt dezvăluit',
    );
    refocusGrid();
  }, [activeWord, difficulty, model, refocusGrid, savedState, showToast, updateState]);

  const handleClearWord = useCallback(() => {
    if (!activeWord || !savedState) return;
    updateState(
      (prev) => {
        const nextCells = { ...prev.cells };
        for (const coord of activeWord.cells) {
          const key = cellKey(coord.row, coord.col);
          if (!isCellLocked(nextCells[key])) {
            delete nextCells[key];
          }
        }
        return { ...prev, cells: nextCells };
      },
      false,
    );
    setActiveCell(activeWord.cells[0]);
    showToast('Cuvântul a fost șters.');
    refocusGrid();
  }, [activeWord, refocusGrid, savedState, showToast, updateState]);

  const handleClearAll = useCallback(() => {
    if (!model || !savedState) return;
    updateState(
      (prev) => {
        const nextCells: Record<string, SavedCell> = {};
        // Keep revealed cells so score penalties stay consistent
        for (const [key, cell] of Object.entries(prev.cells)) {
          if (cell.status === 'revealed') {
            nextCells[key] = cell;
          }
        }
        return {
          ...prev,
          cells: nextCells,
          status: 'in_progress',
          completedAt: undefined,
        };
      },
      false,
    );
    const firstWord = model.acrossWords[0] ?? model.downWords[0];
    if (firstWord) {
      setActiveCell(firstWord.cells[0]);
      setDirection(firstWord.direction);
    }
    showToast('Careul a fost golit.');
    refocusGrid();
  }, [model, refocusGrid, savedState, showToast, updateState]);

  const handleShortcutAction = useCallback(
    (
      action:
        | 'checkChar'
        | 'checkWord'
        | 'checkAll'
        | 'revealWord'
        | 'clearWord'
        | 'clearAll'
        | 'help',
    ) => {
      switch (action) {
        case 'checkChar':
          handleCheckChar();
          break;
        case 'checkWord':
          handleCheckWord();
          break;
        case 'checkAll':
          handleCheckAll();
          break;
        case 'revealWord':
          handleRevealWord();
          break;
        case 'clearWord':
          handleClearWord();
          break;
        case 'clearAll':
          handleClearAll();
          break;
        case 'help':
          setShowHelp((v) => !v);
          break;
      }
    },
    [
      handleCheckAll,
      handleCheckChar,
      handleCheckWord,
      handleClearAll,
      handleClearWord,
      handleRevealWord,
    ],
  );

  // Close help modal on Escape
  useEffect(() => {
    if (!showHelp) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowHelp(false);
        refocusGrid();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [refocusGrid, showHelp]);

  const nextDifficulty: Difficulty | null =
    difficulty === 'easy'
      ? 'normal'
      : difficulty === 'normal'
        ? 'hard'
        : null;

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
            <span className="brand-text">Rebusache</span>
          </Link>
          {resolvedDate && (
            <span className="date-chip">{formatRoDateShort(resolvedDate)}</span>
          )}
        </div>

        <nav className="topbar-center" aria-label="Nivel dificultate">
          <div className="diff-tabs">
            {DIFFICULTIES.map((diff) => (
              <Link
                key={diff}
                to={`/puzzle/${resolvedDate || '2026-12-26'}/${diff}`}
                className={`diff-tab ${diff === difficulty ? 'active' : ''}`}
              >
                {DIFFICULTY_CONFIG[diff].shortLabel}
              </Link>
            ))}
          </div>
        </nav>

        <div className="topbar-right">
          {savedState && (
            <div className="score-pill" title="Punctaj curent">
              <span>{savedState.score}</span>
              <span className="score-unit">pct</span>
            </div>
          )}
          <Link
            to="/history"
            className="icon-btn icon-only"
            title="Istoric & Calendar"
            aria-label="Istoric & Calendar"
          >
            <CalendarDays size={15} />
          </Link>
          <button
            type="button"
            className={`icon-btn icon-only ${showHelp ? 'active' : ''}`}
            title="Scurtături tastatură & legendă (?)"
            aria-label="Ajutor tastatură"
            onClick={() => setShowHelp((v) => !v)}
          >
            <HelpCircle size={15} />
          </button>
        </div>
      </header>

      {loading && <div className="center-message">Se încarcă rebusul...</div>}

      {!loading && error && (
        <div className="center-message">
          <div>{error}</div>
          <Link to="/" state={{ skipAutoRedirect: true }} className="icon-btn">
            Înapoi la pagina principală
          </Link>
        </div>
      )}

      {!loading && !error && model && savedState && (
        <main className="puzzle-layout">
          <section className="puzzle-stage" aria-label="Careu rebus">
            {/* Current word clue directly above the grid */}
            <div className="active-clue-bar" role="region" aria-live="polite">
              <button
                type="button"
                className="active-clue-nav"
                aria-label="Cuvântul anterior"
                onClick={() => handleStepWord(-1)}
              >
                <ChevronLeft size={16} />
              </button>

              <div className="active-clue-content">
                {activeWord && (
                  <>
                    <span className="active-clue-badge">
                      {activeWord.number}
                      {activeWord.direction === 'across' ? '→' : '↓'}
                    </span>
                    <span className="active-clue-text">{activeWord.clue}</span>
                  </>
                )}
              </div>

              <button
                type="button"
                className="active-clue-nav"
                aria-label="Cuvântul următor"
                onClick={() => handleStepWord(1)}
              >
                <ChevronRight size={16} />
              </button>
            </div>

            {savedState.status === 'completed' && (
              <div className="completion-banner">
                <div>
                  <div className="completion-title">
                    Careu rezolvat! {savedState.score} / {savedState.maxScore} pct
                  </div>
                  <div className="completion-meta">
                    Timp: {formatDuration(savedState.elapsedSeconds)} · Verificări:{' '}
                    {savedState.checksUsed} · Dezvăluiri: {savedState.revealsUsed}
                  </div>
                </div>
                <div className="completion-actions">
                  {nextDifficulty && (
                    <Link
                      to={`/puzzle/${resolvedDate}/${nextDifficulty}`}
                      className="icon-btn active"
                    >
                      Următorul: {DIFFICULTY_CONFIG[nextDifficulty].label}
                    </Link>
                  )}
                  <Link to="/history" className="icon-btn">
                    Istoric
                  </Link>
                </div>
              </div>
            )}

            {/* Centered crossword grid */}
            <CrosswordGrid
              model={model}
              savedCells={savedState.cells}
              activeCell={activeCell}
              direction={direction}
              activeWordKey={activeWordKey}
              focusTrigger={focusTrigger}
              onSelectCell={handleSelectCell}
              onTypeLetter={handleTypeLetter}
              onBackspace={handleBackspace}
              onDelete={handleDelete}
              onArrow={handleArrow}
              onToggleDirection={handleToggleDirection}
              onStepWord={handleStepWord}
              onJumpWordEdge={handleJumpWordEdge}
              onToggleDraft={handleToggleDraft}
              onShortcutAction={handleShortcutAction}
            />

            {/* Minimal action bar + Romanian diacritics */}
            <ActionToolbar
              difficulty={difficulty}
              draftMode={draftMode}
              onCheckChar={handleCheckChar}
              onCheckWord={handleCheckWord}
              onCheckAll={handleCheckAll}
              onRevealWord={handleRevealWord}
              onToggleDraft={handleToggleDraft}
              onClearWord={handleClearWord}
              onClearAll={handleClearAll}
              onInsertDiacritic={(ch) => {
                handleTypeLetter(ch);
                refocusGrid();
              }}
            />

            {toast && (
              <div
                className={`status-toast ${toast.tone}`}
                role="status"
                aria-live="polite"
              >
                {toast.text}
              </div>
            )}
          </section>

          <CluesPanel
            model={model}
            savedCells={savedState.cells}
            activeWordKey={activeWordKey}
            onSelectWord={handleSelectWord}
          />
        </main>
      )}

      {showHelp && (
        <div
          className="modal-backdrop"
          onClick={() => {
            setShowHelp(false);
            refocusGrid();
          }}
        >
          <div
            className="modal-card"
            role="dialog"
            aria-modal="true"
            aria-label="Scurtături și legendă"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h2>Tastatură &amp; Legendă</h2>
              <button
                type="button"
                className="icon-btn icon-only"
                aria-label="Închide"
                onClick={() => {
                  setShowHelp(false);
                  refocusGrid();
                }}
              >
                <X size={15} />
              </button>
            </div>

            <div className="shortcut-grid">
              <span className="kbd">← ↑ ↓ →</span>
              <span>Navighează (sare peste pătrate negre) și schimbă direcția</span>

              <span className="kbd">Spațiu</span>
              <span>Schimbă direcția (orizontal ↔ vertical)</span>

              <span className="kbd">Tab / Enter</span>
              <span>Trece la definiția următoare (Shift+Tab: anterioară)</span>

              <span className="kbd">Backspace</span>
              <span>Șterge litera curentă și revine la căsuța anterioară</span>

              <span className="kbd">Alt + A/Q/I/S/T</span>
              <span>Inserează diacritice: Ă, Â, Î, Ș, Ț</span>

              <span className="kbd">. / Alt+D</span>
              <span>Marchează litera ca ciornă / mod ciornă</span>

              <span className="kbd">Alt + C / W / E</span>
              <span>Verifică literă / cuvânt / tot careul</span>

              <span className="kbd">Alt + R</span>
              <span>Dezvăluie cuvântul curent</span>

              <span className="kbd">Alt + X</span>
              <span>Șterge cuvântul curent (Shift+Alt+X: tot)</span>
            </div>

            <div className="legend-row">
              <span className="legend-chip">
                <span className="legend-swatch draft" /> Ciornă
              </span>
              <span className="legend-chip">
                <span className="legend-swatch ok" /> Verificat corect
              </span>
              <span className="legend-chip">
                <span className="legend-swatch wrong" /> Greșit
              </span>
              <span className="legend-chip">
                <span className="legend-swatch revealed" /> Dezvăluit
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
