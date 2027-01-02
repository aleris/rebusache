import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  BarChart3,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Compass,
  HelpCircle,
  Home,
  Lock,
  X,
} from 'lucide-react';
import type {
  Difficulty,
  Direction,
  PuzzleData,
  SavedCell,
  SavedPuzzleState,
} from '../types/puzzle';
import { fetchPuzzle, getManifestSync } from '../lib/api';
import { isDevClueRevealEnabled, isDevPreviewEnabled } from '../lib/devParams';
import {
  getActiveCycleFriday,
  getCycleAnchorFriday,
  getReleaseDateForDifficulty,
  getReleaseTooltipText,
  getRoWeekdayName,
  isPuzzleReleased,
  resolveDisplayCycleFriday,
} from '../lib/schedule';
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
  formatRoDateLong,
  formatRoDateShort,
} from '../lib/romanian';
import {
  computeCheckWrongPenalty,
  computeDisplayCurrentMax,
  computeFinalScore,
  computeMaxScore,
  computeRevealPenalty,
  computeScoreBreakdown,
  DIFFICULTIES,
  DIFFICULTY_CONFIG,
  formatScore,
  getCheckWrongUnitPenalty,
  getRevealUnitPenalty,
  isDifficulty,
  SCORING_VERSION,
} from '../lib/scoring';
import {
  createInitialPuzzleState,
  getAllSavedPuzzles,
  loadPuzzleState,
  savePuzzleState,
} from '../lib/storage';
import { useSeo } from '../lib/seo';
import { CrosswordGrid } from '../components/CrosswordGrid';
import { CluesPanel } from '../components/CluesPanel';
import { ActionToolbar, type PuzzleMenuId } from '../components/ActionToolbar';
import { PopupMenu } from '../components/PopupMenu';
import { ScorePill } from '../components/ScorePill';
import { CrosswordSealIcon } from '../components/NewspaperOrnaments';

interface ToastState {
  text: string;
  tone: 'info' | 'ok' | 'warn';
}

type HoverTarget =
  | { source: 'grid'; cell: CellCoord }
  | { source: 'clue'; wordKey: string }
  | null;

const MAX_UNDO_STEPS = 100;

interface UndoSnapshot {
  cells: Record<string, SavedCell>;
  score: number;
  checksUsed: number;
  revealsUsed: number;
  checkWrongCount?: number;
  checkPenalty?: number;
  revealPenalty?: number;
  revealedWords: string[];
  status: SavedPuzzleState['status'];
  completedAt?: string;
  activeCell: CellCoord;
  direction: Direction;
  draftMode: boolean;
}

interface UndoEntry {
  snapshot: UndoSnapshot;
  key: string;
}

function createUndoSnapshot(
  state: SavedPuzzleState,
  activeCell: CellCoord,
  direction: Direction,
  draftMode: boolean,
): UndoSnapshot {
  return {
    cells: state.cells,
    score: state.score,
    checksUsed: state.checksUsed,
    revealsUsed: state.revealsUsed,
    checkWrongCount: state.checkWrongCount,
    checkPenalty: state.checkPenalty,
    revealPenalty: state.revealPenalty,
    revealedWords: state.revealedWords,
    status: state.status,
    completedAt: state.completedAt,
    activeCell,
    direction,
    draftMode,
  };
}

function restoreUndoSnapshot(
  prev: SavedPuzzleState,
  snapshot: UndoSnapshot,
): SavedPuzzleState {
  return {
    ...prev,
    cells: snapshot.cells,
    score: snapshot.score,
    checksUsed: snapshot.checksUsed,
    revealsUsed: snapshot.revealsUsed,
    checkWrongCount: snapshot.checkWrongCount,
    checkPenalty: snapshot.checkPenalty,
    revealPenalty: snapshot.revealPenalty,
    revealedWords: snapshot.revealedWords,
    status: snapshot.status,
    completedAt: snapshot.completedAt,
  };
}

export const PuzzlePage: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const params = useParams<{ date: string; difficulty: string }>();
  const dateParam = params.date ?? '';
  const difficulty: Difficulty = isDifficulty(params.difficulty)
    ? params.difficulty
    : 'easy';
  const showDevAnswers =
    import.meta.env.DEV && isDevClueRevealEnabled(location.search);
  const previewMode = isDevPreviewEnabled(location.search);

  const [resolvedDate, setResolvedDate] = useState<string>(dateParam);
  const [puzzle, setPuzzle] = useState<PuzzleData | null>(null);
  const [savedState, setSavedState] = useState<SavedPuzzleState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  const [activeCell, setActiveCell] = useState<CellCoord>({ row: 0, col: 0 });
  const [direction, setDirection] = useState<Direction>('across');
  const [draftMode, setDraftMode] = useState<boolean>(false);
  const [hoverTarget, setHoverTarget] = useState<HoverTarget>(null);
  const [hoverSuppressed, setHoverSuppressed] = useState<boolean>(false);
  const [focusTrigger, setFocusTrigger] = useState<number>(0);
  const [openMenu, setOpenMenu] = useState<PuzzleMenuId>(null);
  const [showHelp, setShowHelp] = useState<boolean>(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const difficultyLabel = DIFFICULTY_CONFIG[difficulty].label;
  const seoDateLabel = resolvedDate ? formatRoDateLong(resolvedDate) : null;
  useSeo({
    title: seoDateLabel
      ? `Rebus ${difficultyLabel.toLowerCase()} · ${seoDateLabel}`
      : `Rebus ${difficultyLabel.toLowerCase()}`,
    description: seoDateLabel
      ? `Rezolvă rebusul din ${seoDateLabel}, nivel ${difficultyLabel.toLowerCase()}, în limba română: indicii, diacritice, punctaj și salvare automată.`
      : `Rezolvă rebusul de final de săptămână în limba română, nivel ${difficultyLabel.toLowerCase()}: indicii, diacritice, punctaj și salvare automată.`,
  });

  const toastTimerRef = useRef<number | null>(null);
  const activeClueTextRef = useRef<HTMLDivElement>(null);
  const undoStackRef = useRef<UndoEntry[]>([]);
  const redoStackRef = useRef<UndoEntry[]>([]);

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

  const cycleFriday = useMemo(
    () =>
      resolvedDate
        ? getCycleAnchorFriday(resolvedDate)
        : getActiveCycleFriday(),
    [resolvedDate],
  );

  const jumpToDifficulty = useCallback(
    (targetDifficulty: Difficulty) => {
      const targetDate = getReleaseDateForDifficulty(
        cycleFriday,
        targetDifficulty,
      );
      if (!previewMode && !isPuzzleReleased(targetDate)) {
        showToast(
          `Careul ${DIFFICULTY_CONFIG[targetDifficulty].label} se deschide ${getRoWeekdayName(
            targetDate,
          )}.`,
          'info',
        );
        return;
      }
      navigate(`/puzzle/${targetDate}/${targetDifficulty}`);
    },
    [cycleFriday, navigate, previewMode, showToast],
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
    undoStackRef.current = [];
    redoStackRef.current = [];
    setLoading(true);
    setError(null);
    setToast(null);
    setOpenMenu(null);
    setHoverTarget(null);
    setHoverSuppressed(false);

    const load = async () => {
      try {
        const manifest = getManifestSync();
        const targetDate =
          dateParam ||
          getReleaseDateForDifficulty(
            resolveDisplayCycleFriday(manifest),
            difficulty,
          );
        const data = await fetchPuzzle(targetDate, difficulty);
        if (!active) return;

        const model = buildGridModel(data);
        const expectedMaxScore = computeMaxScore(
          difficulty,
          model.playableCellCount,
        );

        let existing =
          loadPuzzleState(targetDate, difficulty, model.playableCellCount) ??
          createInitialPuzzleState(
            targetDate,
            difficulty,
            model.playableCellCount,
          );

        // Ensure untouched saves match the current fixed max score and exact letter count
        if (
          existing.status === 'in_progress' &&
          existing.checksUsed === 0 &&
          existing.revealsUsed === 0 &&
          (existing.maxScore !== expectedMaxScore ||
            existing.letterCount !== model.playableCellCount ||
            existing.scoringVersion !== SCORING_VERSION)
        ) {
          existing = {
            ...existing,
            score: expectedMaxScore,
            maxScore: expectedMaxScore,
            letterCount: model.playableCellCount,
            scoringVersion: SCORING_VERSION,
            checkWrongCount: 0,
            checkPenalty: 0,
            revealPenalty: 0,
          };
          savePuzzleState(existing);
        }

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
        const prevSnapshot = createUndoSnapshot(
          prev,
          activeCell,
          direction,
          draftMode,
        );
        const prevKey = JSON.stringify(prevSnapshot);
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
            const finalScore = computeFinalScore(
              next.difficulty,
              model.playableCellCount,
              next.revealsUsed,
              next.checkWrongCount ?? 0,
            );
            next = {
              ...next,
              score: finalScore,
              letterCount: model.playableCellCount,
              scoringVersion: SCORING_VERSION,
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

        const nextKey = JSON.stringify(
          createUndoSnapshot(next, activeCell, direction, draftMode),
        );
        if (nextKey !== prevKey) {
          const stack = undoStackRef.current;
          // React StrictMode runs updaters twice; do not duplicate the same entry.
          if (stack[stack.length - 1]?.key !== prevKey) {
            stack.push({ snapshot: prevSnapshot, key: prevKey });
            if (stack.length > MAX_UNDO_STEPS) {
              stack.shift();
            }
          }
          redoStackRef.current = [];
        }

        savePuzzleState(next);
        return next;
      });
    },
    [activeCell, direction, draftMode, model, showToast],
  );

  const activeWordKey = useMemo(() => {
    if (!model) return undefined;
    return getActiveWordKey(model, activeCell, direction);
  }, [model, activeCell, direction]);

  const activeWord: IndexedWord | undefined =
    model && activeWordKey ? model.wordsByKey[activeWordKey] : undefined;

  const activeHoverTarget = hoverSuppressed ? null : hoverTarget;

  const hoveredWordKeys = useMemo(() => {
    const keys = new Set<string>();
    if (!model || !activeHoverTarget) return keys;
    if (activeHoverTarget.source === 'clue') {
      if (model.wordsByKey[activeHoverTarget.wordKey]) {
        keys.add(activeHoverTarget.wordKey);
      }
    } else {
      const cell =
        model.cells[activeHoverTarget.cell.row]?.[activeHoverTarget.cell.col];
      if (cell && !cell.isBlock) {
        if (cell.acrossWordKey) keys.add(cell.acrossWordKey);
        if (cell.downWordKey) keys.add(cell.downWordKey);
      }
    }
    return keys;
  }, [activeHoverTarget, model]);

  const hoveredCell =
    activeHoverTarget?.source === 'grid' ? activeHoverTarget.cell : null;

  const handleHoverCell = useCallback((coord: CellCoord | null) => {
    setHoverTarget((prev) => {
      if (!coord) {
        return prev?.source === 'grid' ? null : prev;
      }
      if (
        prev?.source === 'grid' &&
        prev.cell.row === coord.row &&
        prev.cell.col === coord.col
      ) {
        return prev;
      }
      return { source: 'grid', cell: coord };
    });
  }, []);

  const handleHoverWord = useCallback((wordKey: string | null) => {
    setHoverTarget((prev) => {
      if (!wordKey) {
        return prev?.source === 'clue' ? null : prev;
      }
      if (prev?.source === 'clue' && prev.wordKey === wordKey) {
        return prev;
      }
      return { source: 'clue', wordKey };
    });
  }, []);

  // Keep direction aligned if cell only belongs to one direction
  useEffect(() => {
    if (activeWord && activeWord.direction !== direction) {
      setDirection(activeWord.direction);
    }
  }, [activeWord, direction]);

  // Reset active clue scroll position when switching words
  useEffect(() => {
    if (activeClueTextRef.current) {
      activeClueTextRef.current.scrollTop = 0;
    }
  }, [activeWordKey]);

  const refocusGrid = useCallback(() => {
    setFocusTrigger((n) => n + 1);
  }, []);

  // Close open menu when clicking outside any [data-menu-root]
  useEffect(() => {
    if (!openMenu) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('[data-menu-root]')) {
        setOpenMenu(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [openMenu]);

  const handleToggleMenu = useCallback(
    (menu: Exclude<PuzzleMenuId, null>) => {
      if (openMenu === menu) {
        setOpenMenu(null);
        refocusGrid();
      } else {
        setOpenMenu(menu);
      }
    },
    [openMenu, refocusGrid],
  );

  const handleCloseMenu = useCallback(() => {
    setOpenMenu(null);
  }, []);

  const handleDismissMenu = useCallback(() => {
    setOpenMenu(null);
    refocusGrid();
  }, [refocusGrid]);

  const handleSelectCell = useCallback(
    (coord: CellCoord) => {
      if (!model) return;
      const cell = model.cells[coord.row]?.[coord.col];
      if (!cell || cell.isBlock) return;
      setOpenMenu(null);

      if (activeCell.row === coord.row && activeCell.col === coord.col) {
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
      }
    },
    [activeCell, model],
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
      setOpenMenu(null);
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

  // ---------- Puzzle Actions (Letter-Based Scoring) ----------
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
    if (saved.status === 'wrong') {
      showToast('Litera este deja marcată ca greșită.', 'warn');
      refocusGrid();
      return;
    }

    const ok = charsMatch(saved.value, cell.answer);
    const letterCount = model.playableCellCount;
    const penalty = ok ? 0 : computeCheckWrongPenalty(difficulty, 1, letterCount);

    updateState((prev) => {
      const base = computeScoreBreakdown(prev, letterCount);
      const nextCheckWrong = base.checkWrongCount + (ok ? 0 : 1);
      return {
        ...prev,
        letterCount,
        scoringVersion: SCORING_VERSION,
        score: computeDisplayCurrentMax(
          difficulty,
          letterCount,
          base.revealedCount,
          nextCheckWrong,
        ),
        checksUsed: prev.checksUsed + 1,
        checkWrongCount: nextCheckWrong,
        checkPenalty: computeCheckWrongPenalty(
          difficulty,
          nextCheckWrong,
          letterCount,
        ),
        revealPenalty: base.revealPenalty,
        cells: {
          ...prev.cells,
          [cell.key]: {
            value: ok ? cell.answer : saved.value,
            status: ok ? 'correct' : 'wrong',
          },
        },
      };
    });

    showToast(
      ok ? 'Literă corectă!' : `Literă greșită (−${formatScore(penalty)} pct)`,
      ok ? 'ok' : 'warn',
    );
    refocusGrid();
  }, [activeCell, difficulty, model, refocusGrid, savedState, showToast, updateState]);

  const handleCheckWord = useCallback(() => {
    if (!model || !savedState || !activeWord) return;
    const checkable = activeWord.cells.filter((coord) => {
      const s = savedState.cells[cellKey(coord.row, coord.col)];
      return Boolean(s?.value) && !isCellLocked(s) && s?.status !== 'wrong';
    });

    if (checkable.length === 0) {
      showToast('Nu există litere neverificate în cuvântul curent.');
      refocusGrid();
      return;
    }

    let wrongCount = 0;
    for (const coord of checkable) {
      const key = cellKey(coord.row, coord.col);
      const answer = model.cells[coord.row][coord.col].answer;
      const current = savedState.cells[key];
      if (current?.value && !charsMatch(current.value, answer)) {
        wrongCount++;
      }
    }

    const letterCount = model.playableCellCount;
    const penalty = computeCheckWrongPenalty(difficulty, wrongCount, letterCount);

    updateState((prev) => {
      const base = computeScoreBreakdown(prev, letterCount);
      const nextCheckWrong = base.checkWrongCount + wrongCount;
      const nextCells = { ...prev.cells };
      for (const coord of checkable) {
        const key = cellKey(coord.row, coord.col);
        const answer = model.cells[coord.row][coord.col].answer;
        const current = nextCells[key];
        if (!current?.value) continue;
        const ok = charsMatch(current.value, answer);
        nextCells[key] = {
          value: ok ? answer : current.value,
          status: ok ? 'correct' : 'wrong',
        };
      }
      return {
        ...prev,
        letterCount,
        scoringVersion: SCORING_VERSION,
        score: computeDisplayCurrentMax(
          difficulty,
          letterCount,
          base.revealedCount,
          nextCheckWrong,
        ),
        checksUsed: prev.checksUsed + 1,
        checkWrongCount: nextCheckWrong,
        checkPenalty: computeCheckWrongPenalty(
          difficulty,
          nextCheckWrong,
          letterCount,
        ),
        revealPenalty: base.revealPenalty,
        cells: nextCells,
      };
    });

    showToast(
      wrongCount === 0
        ? 'Toate literele verificate sunt corecte!'
        : `${wrongCount} ${wrongCount === 1 ? 'literă greșită' : 'litere greșite'} (−${formatScore(penalty)} pct)`,
      wrongCount === 0 ? 'ok' : 'warn',
    );
    refocusGrid();
  }, [activeWord, difficulty, model, refocusGrid, savedState, showToast, updateState]);

  const handleCheckAll = useCallback(() => {
    if (!model || !savedState) return;
    const checkable: CellCoord[] = [];
    let wrongCount = 0;

    for (let r = 0; r < model.height; r++) {
      for (let c = 0; c < model.width; c++) {
        const cell = model.cells[r][c];
        if (cell.isBlock) continue;
        const s = savedState.cells[cell.key];
        if (s?.value && !isCellLocked(s) && s.status !== 'wrong') {
          checkable.push({ row: r, col: c });
          if (!charsMatch(s.value, cell.answer)) {
            wrongCount++;
          }
        }
      }
    }

    if (checkable.length === 0) {
      showToast('Nu există litere neverificate pe careu.');
      refocusGrid();
      return;
    }

    const letterCount = model.playableCellCount;
    const penalty = computeCheckWrongPenalty(difficulty, wrongCount, letterCount);

    updateState((prev) => {
      const base = computeScoreBreakdown(prev, letterCount);
      const nextCheckWrong = base.checkWrongCount + wrongCount;
      const nextCells = { ...prev.cells };
      for (const coord of checkable) {
        const cell = model.cells[coord.row][coord.col];
        const current = nextCells[cell.key];
        if (!current?.value || isCellLocked(current)) continue;
        const ok = charsMatch(current.value, cell.answer);
        nextCells[cell.key] = {
          value: ok ? cell.answer : current.value,
          status: ok ? 'correct' : 'wrong',
        };
      }
      return {
        ...prev,
        letterCount,
        scoringVersion: SCORING_VERSION,
        score: computeDisplayCurrentMax(
          difficulty,
          letterCount,
          base.revealedCount,
          nextCheckWrong,
        ),
        checksUsed: prev.checksUsed + 1,
        checkWrongCount: nextCheckWrong,
        checkPenalty: computeCheckWrongPenalty(
          difficulty,
          nextCheckWrong,
          letterCount,
        ),
        revealPenalty: base.revealPenalty,
        cells: nextCells,
      };
    });

    showToast(
      wrongCount === 0
        ? 'Careul verificat: nicio greșeală!'
        : `${wrongCount} ${wrongCount === 1 ? 'literă greșită' : 'litere greșite'} pe careu (−${formatScore(penalty)} pct)`,
      wrongCount === 0 ? 'ok' : 'warn',
    );
    refocusGrid();
  }, [difficulty, model, refocusGrid, savedState, showToast, updateState]);

  const handleRevealChar = useCallback(() => {
    if (!model || !savedState) return;
    const cell = model.cells[activeCell.row]?.[activeCell.col];
    if (!cell || cell.isBlock) return;
    const existing = savedState.cells[cell.key];

    if (isCellLocked(existing)) {
      showToast('Litera este deja confirmată sau dezvăluită.', 'ok');
      refocusGrid();
      return;
    }

    const letterCount = model.playableCellCount;
    const penalty = computeRevealPenalty(difficulty, 1, letterCount);

    updateState((prev) => {
      const base = computeScoreBreakdown(prev, letterCount);
      const nextReveals = base.revealedCount + 1;
      return {
        ...prev,
        letterCount,
        scoringVersion: SCORING_VERSION,
        score: computeDisplayCurrentMax(
          difficulty,
          letterCount,
          nextReveals,
          base.checkWrongCount,
        ),
        revealsUsed: nextReveals,
        checkWrongCount: base.checkWrongCount,
        checkPenalty: base.checkPenalty,
        revealPenalty: computeRevealPenalty(difficulty, nextReveals, letterCount),
        cells: {
          ...prev.cells,
          [cell.key]: {
            value: cell.answer,
            status: 'revealed',
          },
        },
      };
    });

    showToast(`Literă dezvăluită (−${formatScore(penalty)} pct)`);
    refocusGrid();
  }, [activeCell, difficulty, model, refocusGrid, savedState, showToast, updateState]);

  const handleRevealWord = useCallback(() => {
    if (!model || !savedState || !activeWord) return;

    const toReveal = activeWord.cells.filter((coord) => {
      const s = savedState.cells[cellKey(coord.row, coord.col)];
      return !isCellLocked(s);
    });

    if (toReveal.length === 0) {
      showToast('Cuvântul este deja complet verificat sau dezvăluit.', 'ok');
      refocusGrid();
      return;
    }

    const letterCount = model.playableCellCount;
    const penalty = computeRevealPenalty(difficulty, toReveal.length, letterCount);

    updateState((prev) => {
      const base = computeScoreBreakdown(prev, letterCount);
      const nextReveals = base.revealedCount + toReveal.length;
      const nextCells = { ...prev.cells };
      for (const coord of toReveal) {
        const key = cellKey(coord.row, coord.col);
        const answer = model.cells[coord.row][coord.col].answer;
        nextCells[key] = {
          value: answer,
          status: 'revealed',
        };
      }
      const hasWord = prev.revealedWords.includes(activeWord.key);
      return {
        ...prev,
        letterCount,
        scoringVersion: SCORING_VERSION,
        score: computeDisplayCurrentMax(
          difficulty,
          letterCount,
          nextReveals,
          base.checkWrongCount,
        ),
        revealsUsed: nextReveals,
        checkWrongCount: base.checkWrongCount,
        checkPenalty: base.checkPenalty,
        revealPenalty: computeRevealPenalty(difficulty, nextReveals, letterCount),
        revealedWords: hasWord
          ? prev.revealedWords
          : [...prev.revealedWords, activeWord.key],
        cells: nextCells,
      };
    });

    showToast(
      `Cuvânt dezvăluit: ${toReveal.length} ${
        toReveal.length === 1 ? 'literă' : 'litere'
      } (−${formatScore(penalty)} pct)`,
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

  const restoreHistoryEntry = useCallback(
    (entry: UndoEntry, targetStack: UndoEntry[]) => {
      const { snapshot } = entry;
      setSavedState((prev) => {
        if (!prev) return prev;
        const currentSnapshot = createUndoSnapshot(
          prev,
          activeCell,
          direction,
          draftMode,
        );
        const currentKey = JSON.stringify(currentSnapshot);
        // React StrictMode runs updaters twice; do not duplicate the same entry.
        if (targetStack[targetStack.length - 1]?.key !== currentKey) {
          targetStack.push({ snapshot: currentSnapshot, key: currentKey });
          if (targetStack.length > MAX_UNDO_STEPS) {
            targetStack.shift();
          }
        }
        const next = restoreUndoSnapshot(prev, snapshot);
        savePuzzleState(next);
        return next;
      });
      setActiveCell(snapshot.activeCell);
      setDirection(snapshot.direction);
      setDraftMode(snapshot.draftMode);
      setOpenMenu(null);
      refocusGrid();
    },
    [activeCell, direction, draftMode, refocusGrid],
  );

  const handleUndo = useCallback(() => {
    const entry = undoStackRef.current.pop();
    if (!entry) return;
    restoreHistoryEntry(entry, redoStackRef.current);
  }, [restoreHistoryEntry]);

  const handleRedo = useCallback(() => {
    const entry = redoStackRef.current.pop();
    if (!entry) return;
    restoreHistoryEntry(entry, undoStackRef.current);
  }, [restoreHistoryEntry]);

  // Hide hover highlights while typing or navigating from the keyboard,
  // and restore them as soon as the mouse moves again.
  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      setHoverSuppressed(false);
    };
    window.addEventListener('pointermove', onPointerMove);
    return () => window.removeEventListener('pointermove', onPointerMove);
  }, []);

  // Global keyboard shortcuts for menus, actions, and navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) {
        setHoverSuppressed(true);
        setHoverTarget(null);
      }

      if (e.key === 'Escape') {
        if (showHelp) {
          setShowHelp(false);
          refocusGrid();
          return;
        }
        if (openMenu) {
          setOpenMenu(null);
          refocusGrid();
          return;
        }
      }

      if (
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        e.shiftKey &&
        e.key.toLowerCase() === 'z'
      ) {
        e.preventDefault();
        handleRedo();
        return;
      }

      if (
        e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.shiftKey &&
        e.key.toLowerCase() === 'y'
      ) {
        e.preventDefault();
        handleRedo();
        return;
      }

      if (
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        !e.shiftKey &&
        e.key.toLowerCase() === 'z'
      ) {
        e.preventDefault();
        handleUndo();
        return;
      }

      if (!e.altKey && !e.ctrlKey && !e.metaKey && e.key === '?') {
        e.preventDefault();
        setOpenMenu(null);
        setShowHelp((v) => !v);
        return;
      }

      if (
        !e.defaultPrevented &&
        !e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !openMenu &&
        !showHelp &&
        e.key === '.'
      ) {
        e.preventDefault();
        handleToggleDraft();
        return;
      }

      if (!e.altKey || e.ctrlKey || e.metaKey) return;

      const code = e.code;

      // Navigare (Alt+N)
      if (code === 'KeyN' && !e.shiftKey) {
        e.preventDefault();
        setShowHelp(false);
        handleToggleMenu('nav');
        return;
      }
      // Verifică (Alt+V = meniu, Shift+Alt+V = tot careul)
      if (code === 'KeyV') {
        e.preventDefault();
        setShowHelp(false);
        if (e.shiftKey) {
          setOpenMenu(null);
          handleCheckAll();
        } else {
          handleToggleMenu('check');
        }
        return;
      }
      // Dezvăluie (Alt+D = meniu)
      if (code === 'KeyD' && !e.shiftKey) {
        e.preventDefault();
        setShowHelp(false);
        handleToggleMenu('reveal');
        return;
      }
      // Golește (Alt+G = meniu)
      if (code === 'KeyG' && !e.shiftKey) {
        e.preventDefault();
        setShowHelp(false);
        handleToggleMenu('clear');
        return;
      }
      // Golește cuvânt (Alt+⌫) / tot careul (Shift+Alt+⌫)
      if (code === 'Backspace') {
        e.preventDefault();
        setOpenMenu(null);
        if (e.shiftKey) {
          handleClearAll();
        } else {
          handleClearWord();
        }
        return;
      }
      // Litera curentă: Alt+L = Verifică, Shift+Alt+L = Dezvăluie
      if (code === 'KeyL') {
        e.preventDefault();
        setOpenMenu(null);
        if (e.shiftKey) {
          handleRevealChar();
        } else {
          handleCheckChar();
        }
        return;
      }
      // Cuvântul curent: Alt+C = Verifică, Shift+Alt+C = Dezvăluie
      if (code === 'KeyC') {
        e.preventDefault();
        setOpenMenu(null);
        if (e.shiftKey) {
          handleRevealWord();
        } else {
          handleCheckWord();
        }
        return;
      }
      // Dificultăți (Alt+1/2/3)
      if (code === 'Digit1' && !e.shiftKey) {
        e.preventDefault();
        setOpenMenu(null);
        jumpToDifficulty('easy');
        return;
      }
      if (code === 'Digit2' && !e.shiftKey) {
        e.preventDefault();
        setOpenMenu(null);
        jumpToDifficulty('medium');
        return;
      }
      if (code === 'Digit3' && !e.shiftKey) {
        e.preventDefault();
        setOpenMenu(null);
        jumpToDifficulty('hard');
        return;
      }
      // Ediții & Istoric (Alt+E)
      if (code === 'KeyE' && !e.shiftKey) {
        e.preventDefault();
        setOpenMenu(null);
        navigate('/history');
        return;
      }
      // Pagina principală (Alt+P)
      if (code === 'KeyP' && !e.shiftKey) {
        e.preventDefault();
        setOpenMenu(null);
        navigate('/');
        return;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleCheckAll,
    handleCheckChar,
    handleCheckWord,
    handleClearAll,
    handleClearWord,
    handleRedo,
    handleRevealChar,
    handleRevealWord,
    handleToggleDraft,
    handleToggleMenu,
    handleUndo,
    jumpToDifficulty,
    navigate,
    openMenu,
    refocusGrid,
    showHelp,
  ]);

  const canRevealChar = useMemo(() => {
    if (!model || !savedState) return false;
    const cell = model.cells[activeCell.row]?.[activeCell.col];
    if (!cell || cell.isBlock) return false;
    return !isCellLocked(savedState.cells[cell.key]);
  }, [activeCell, model, savedState]);

  const activeWordRevealCount = useMemo(() => {
    if (!activeWord || !savedState) return 0;
    return activeWord.cells.filter((coord) => {
      const s = savedState.cells[cellKey(coord.row, coord.col)];
      return !isCellLocked(s);
    }).length;
  }, [activeWord, savedState]);

  // Snapshot saved statuses for the Navigare menu when open
  const savedAll = useMemo(
    () => (openMenu === 'nav' ? getAllSavedPuzzles() : {}),
    [openMenu],
  );

  const nextDifficulty: Difficulty | null =
    difficulty === 'easy'
      ? 'medium'
      : difficulty === 'medium'
        ? 'hard'
        : null;
  const nextPuzzleDate = nextDifficulty
    ? getReleaseDateForDifficulty(cycleFriday, nextDifficulty)
    : null;
  const nextPuzzleReleased =
    nextPuzzleDate !== null &&
    (previewMode || isPuzzleReleased(nextPuzzleDate));
  const nextReleaseNote =
    nextPuzzleDate && !nextPuzzleReleased
      ? getReleaseTooltipText(nextPuzzleDate).replace(/^./, (c) =>
          c.toLowerCase(),
        )
      : null;

  const checkUnitPenalty = getCheckWrongUnitPenalty(
    difficulty,
    model?.playableCellCount,
  );
  const revealUnitPenalty = getRevealUnitPenalty(
    difficulty,
    model?.playableCellCount,
  );

  return (
    <div className="broadsheet-shell puzzle-shell puzzle-page-shell">
      <div className="broadsheet-paper puzzle-sheet">
        <header className="puzzle-masthead">
          <div className="puzzle-masthead-left">
            <Link
              to="/"
              className="puzzle-brand-link"
              title="Pagina principală (Alt+P)"
            >
              <CrosswordSealIcon className="puzzle-brand-seal" />
              <span>Rebusache</span>
            </Link>
            <span className="puzzle-edition-meta">
              {resolvedDate && <span>{formatRoDateShort(resolvedDate)}</span>}
              <span className="meta-dot" aria-hidden="true">
                ·
              </span>
              <span className="puzzle-edition-diff">
                {DIFFICULTY_CONFIG[difficulty].label}
              </span>
            </span>
          </div>

          <div className="puzzle-masthead-right">
            {savedState && (
              <ScorePill
                savedState={savedState}
                letterCount={model?.playableCellCount}
                onRequestCloseMenus={handleCloseMenu}
              />
            )}

            {/* Navigation popup menu (difficulties + history + landing page) */}
            <div className="action-group" data-menu-root>
              <button
                type="button"
                className={`news-btn ${openMenu === 'nav' ? 'active' : ''}`}
                title="Navigare"
                aria-label="Navigare"
                aria-expanded={openMenu === 'nav'}
                aria-haspopup="menu"
                onClick={() => handleToggleMenu('nav')}
              >
                <Compass size={13} strokeWidth={2.1} />
                <span className="nav-btn-label">Navigare</span>
                <span className="menu-dots" aria-hidden="true">
                  ···
                </span>
                <kbd className="btn-kbd">Alt+N</kbd>
              </button>

              {openMenu === 'nav' && (
                <PopupMenu
                  className="tool-popover-down nav-popover"
                  ariaLabel="Meniu navigare"
                  onDismiss={handleDismissMenu}
                >
                  <div className="popover-section-title">Ediția de final de săptămână</div>
                  {DIFFICULTIES.map((diff, idx) => {
                    const isCurrent = diff === difficulty;
                    const targetDate = getReleaseDateForDifficulty(
                      cycleFriday,
                      diff,
                    );
                    const released =
                      previewMode || isPuzzleReleased(targetDate);
                    const st = savedAll[`${targetDate}:${diff}`];
                    const hasProgress = st
                      ? Object.values(st.cells).some((c) => Boolean(c.value))
                      : false;
                    const statusLabel =
                      st?.status === 'completed'
                        ? 'Rezolvat'
                        : hasProgress
                          ? 'În lucru'
                          : null;

                    if (!released) {
                      return (
                        <div
                          key={diff}
                          role="menuitem"
                          aria-disabled="true"
                          className="popover-item is-locked"
                        >
                          <span className="popover-item-main">
                            <span className="popover-icon" aria-hidden="true">
                              <Lock size={13} />
                            </span>
                            <span className="popover-text">
                              {DIFFICULTY_CONFIG[diff].label}
                            </span>
                            <span className="popover-status">
                              {getRoWeekdayName(targetDate)}
                            </span>
                          </span>
                          <kbd className="btn-kbd">Alt+{idx + 1}</kbd>
                        </div>
                      );
                    }

                    return (
                      <Link
                        key={diff}
                        to={`/puzzle/${targetDate}/${diff}`}
                        role="menuitem"
                        className={`popover-item ${isCurrent ? 'current' : ''}`}
                        onClick={() => {
                          setOpenMenu(null);
                          if (isCurrent) refocusGrid();
                        }}
                      >
                        <span className="popover-item-main">
                          <span className="popover-icon" aria-hidden="true">
                            {isCurrent ? <Check size={14} strokeWidth={2.5} /> : null}
                          </span>
                          <span className="popover-text">{DIFFICULTY_CONFIG[diff].label}</span>
                          {statusLabel && (
                            <span
                              className={`popover-status ${
                                st?.status === 'completed' ? 'done' : 'progress'
                              }`}
                            >
                              {statusLabel}
                            </span>
                          )}
                        </span>
                        <kbd className="btn-kbd">Alt+{idx + 1}</kbd>
                      </Link>
                    );
                  })}

                  <div className="popover-divider" role="separator" />

                  <Link
                    to="/history"
                    role="menuitem"
                    className="popover-item"
                    onClick={() => setOpenMenu(null)}
                  >
                    <span className="popover-item-main">
                      <span className="popover-icon" aria-hidden="true">
                        <CalendarDays size={14} strokeWidth={2} />
                      </span>
                      <span className="popover-text">Ediții &amp; Istoric</span>
                    </span>
                    <kbd className="btn-kbd">Alt+E</kbd>
                  </Link>

                  <Link
                    to="/stats"
                    role="menuitem"
                    className="popover-item"
                    onClick={() => setOpenMenu(null)}
                  >
                    <span className="popover-item-main">
                      <span className="popover-icon" aria-hidden="true">
                        <BarChart3 size={14} strokeWidth={2} />
                      </span>
                      <span className="popover-text">Statistici</span>
                    </span>
                  </Link>

                  <Link
                    to="/"
                    role="menuitem"
                    className="popover-item"
                    onClick={() => setOpenMenu(null)}
                  >
                    <span className="popover-item-main">
                      <span className="popover-icon" aria-hidden="true">
                        <Home size={14} strokeWidth={2} />
                      </span>
                      <span className="popover-text">Pagina principală</span>
                    </span>
                    <kbd className="btn-kbd">Alt+P</kbd>
                  </Link>
                </PopupMenu>
              )}
            </div>

            <button
              type="button"
              className={`news-btn ${showHelp ? 'active' : ''}`}
              title="Scurtături tastatură & legendă (?)"
              aria-label="Ajutor tastatură"
              onClick={() => {
                setOpenMenu(null);
                setShowHelp((v) => !v);
              }}
            >
              <HelpCircle size={13} strokeWidth={2.1} />
              <kbd className="btn-kbd">?</kbd>
            </button>
          </div>
        </header>

        {loading && <div className="center-message">Se încarcă rebusul...</div>}

        {!loading && error && (
          <div className="center-message">
            <div>{error}</div>
            <Link to="/" className="news-btn">
              Înapoi la pagina principală
            </Link>
          </div>
        )}

        {!loading && !error && model && savedState && (
          <main className="puzzle-layout">
            <section className="puzzle-stage" aria-label="Careu rebus">
              {/* Current word clue directly above the grid */}
              <div
                className="active-clue-bar"
                role="region"
                aria-label="Definiția curentă"
                aria-live="polite"
              >
                <div className="active-clue-header">
                  <div className="active-clue-meta">
                    {activeWord && (
                      <>
                        <span className="active-clue-badge">
                          <span>{activeWord.number}</span>
                          <span className="active-clue-arrow" aria-hidden="true">
                            {activeWord.direction === 'across' ? '→' : '↓'}
                          </span>
                        </span>
                        <span className="active-clue-dir">
                          {activeWord.direction === 'across'
                            ? 'Orizontal'
                            : 'Vertical'}
                        </span>
                      </>
                    )}
                  </div>

                  <div className="active-clue-nav">
                    <button
                      type="button"
                      className="news-btn news-btn-compact"
                      title="Definiția anterioară (Shift+Tab)"
                      aria-label="Cuvântul anterior"
                      onClick={() => handleStepWord(-1)}
                    >
                      <ChevronLeft size={14} />
                      <kbd className="btn-kbd btn-kbd-hide-sm">⇧Tab</kbd>
                    </button>

                    <button
                      type="button"
                      className="news-btn news-btn-compact"
                      title="Definiția următoare (Tab)"
                      aria-label="Cuvântul următor"
                      onClick={() => handleStepWord(1)}
                    >
                      <kbd className="btn-kbd btn-kbd-hide-sm">Tab</kbd>
                      <ChevronRight size={14} />
                    </button>
                  </div>
                </div>

                <div
                  ref={activeClueTextRef}
                  className="active-clue-text"
                  title={
                    import.meta.env.DEV && showDevAnswers && activeWord
                      ? `${activeWord.clue} (${activeWord.answer})`
                      : activeWord?.clue
                  }
                >
                  {activeWord?.clue}
                  {import.meta.env.DEV && showDevAnswers && activeWord && (
                    <>
                      {' '}
                      <span className="clue-dev-answer">{activeWord.answer}</span>
                    </>
                  )}
                </div>
              </div>

              {savedState.status === 'completed' && (
                <div className="completion-banner">
                  <div>
                    <div className="completion-title">
                      Careu rezolvat! {savedState.score} / {savedState.maxScore} pct
                    </div>
                    <div className="completion-meta">
                      Timp: {formatDuration(savedState.elapsedSeconds)} · Verificări:{' '}
                      {savedState.checksUsed} · Litere dezvăluite: {savedState.revealsUsed}
                    </div>
                  </div>
                  <div className="completion-actions">
                    {nextDifficulty && nextPuzzleDate &&
                      (nextPuzzleReleased ? (
                        <Link
                          to={`/puzzle/${nextPuzzleDate}/${nextDifficulty}`}
                          className="news-btn active"
                        >
                          Următorul: {DIFFICULTY_CONFIG[nextDifficulty].label}
                        </Link>
                      ) : (
                        <span className="completion-meta">
                          Următorul: {DIFFICULTY_CONFIG[nextDifficulty].label} ·{' '}
                          {nextReleaseNote}
                        </span>
                      ))}
                    <Link to="/stats" className="news-btn">
                      Statistici
                    </Link>
                    <Link to="/history" className="news-btn">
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
                hoveredWordKeys={hoveredWordKeys}
                hoveredCell={hoveredCell}
                focusTrigger={focusTrigger}
                onSelectCell={handleSelectCell}
                onHoverCell={handleHoverCell}
                onTypeLetter={handleTypeLetter}
                onBackspace={handleBackspace}
                onDelete={handleDelete}
                onArrow={handleArrow}
                onToggleDirection={handleToggleDirection}
                onStepWord={handleStepWord}
                onJumpWordEdge={handleJumpWordEdge}
                onToggleDraft={handleToggleDraft}
              />

              {/* Newspaper press action bar + Romanian diacritics */}
              <ActionToolbar
                difficulty={difficulty}
                direction={direction}
                letterCount={model.playableCellCount}
                draftMode={draftMode}
                openMenu={openMenu}
                canRevealChar={canRevealChar}
                activeWordRevealCount={activeWordRevealCount}
                onToggleMenu={handleToggleMenu}
                onCloseMenu={handleCloseMenu}
                onDismissMenu={handleDismissMenu}
                onCheckChar={handleCheckChar}
                onCheckWord={handleCheckWord}
                onCheckAll={handleCheckAll}
                onRevealChar={handleRevealChar}
                onRevealWord={handleRevealWord}
                onToggleDraft={handleToggleDraft}
                onToggleDirection={() => {
                  handleToggleDirection();
                  refocusGrid();
                }}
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
              hoveredWordKeys={hoveredWordKeys}
              showAnswerWords={showDevAnswers}
              onSelectWord={handleSelectWord}
              onHoverWord={handleHoverWord}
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
                <h2>
                  <span className="touch-hide">Tastatură &amp; </span>Legendă
                </h2>
                <button
                  type="button"
                  className="news-btn news-btn-compact"
                  aria-label="Închide"
                  onClick={() => {
                    setShowHelp(false);
                    refocusGrid();
                  }}
                >
                  <X size={14} />
                  <kbd className="btn-kbd">Esc</kbd>
                </button>
              </div>

              <div className="shortcut-grid">
                <span className="kbd">← ↑ ↓ →</span>
                <span>Navighează între căsuțe (sare peste pătrate)</span>

                <span className="kbd">Spațiu</span>
                <span>Schimbă direcția (orizontal ↔ vertical)</span>

                <span className="kbd">Tab / ⇧Tab</span>
                <span>Definiția următoare / anterioară</span>

                <span className="kbd">Backspace</span>
                <span>Șterge litera curentă și revine la căsuța anterioară</span>

                <span className="kbd">Ctrl+Z / ⌘Z</span>
                <span>Anulează ultima modificare</span>

                <span className="kbd">Ctrl+⇧Z / ⌘⇧Z · Ctrl+Y</span>
                <span>Reface ultima modificare anulată</span>

                <span className="kbd">Alt+A/Q/I/S/T</span>
                <span>Inserează diacritice: Ă, Â, Î, Ș, Ț</span>

                <span className="kbd">.</span>
                <span>Marchează litera ca ciornă / mod ciornă</span>

                <span className="kbd">Alt+V · L / C / ⇧V</span>
                <span>
                  Meniu Verifică · literă / cuvânt / tot careul (~−
                  {formatScore(checkUnitPenalty)} pct / greșeală)
                </span>

                <span className="kbd">Alt+D · ⇧L / ⇧C</span>
                <span>
                  Meniu Dezvăluie · literă / cuvânt (~−
                  {formatScore(revealUnitPenalty)} pct / literă)
                </span>

                <span className="kbd">Alt+G · ⌫ / ⇧⌫</span>
                <span>Meniu Golește · cuvânt / tot careul</span>

                <span className="kbd">Alt+N · 1/2/3 · E / P</span>
                <span>Meniu Navigare · dificultăți · Ediții &amp; Istoric / Pagina principală</span>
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
    </div>
  );
};
