import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Chess, type PieceSymbol } from 'chess.js';
import {
  Activity,
  BookOpen,
  Bot,
  Camera,
  Check,
  Copy,
  Eye,
  EyeOff,
  FlipVertical2,
  FolderInput,
  Lightbulb,
  Lock,
  PictureInPicture2,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Swords,
  Undo2,
  Users,
} from 'lucide-react';
import type {
  EngineLine,
  EvalScore,
  GameMode,
  MoveFeedback,
  MoveQuality,
  MoveRecord,
  PipMode,
  PlayerColor,
} from './types/chess';
import {
  accuracyToDepth,
  accuracyToSkillLevel,
  classifyMove,
  formatEval,
  skillLevelToAccuracy,
  stockfishService,
} from './engine/stockfishService';
import { AuthGate } from './components/AuthGate';
import { CameraBoardScannerModal } from './components/CameraBoardScannerModal';
import { ChessBoard } from './components/ChessBoard';
import { CustomBoardEditor, type InitialScanData } from './components/CustomBoardEditor';
import { EvalBar } from './components/EvalBar';
import { PipWindowContent } from './components/PipWindowContent';
import { TrapOpeningLab } from './components/TrapOpeningLab';
import { VisitorCounter } from './components/VisitorCounter';
import { renderBoardToCanvas } from './utils/canvasPipRenderer';

const STARTING_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const QUALITY_BADGE: Record<
  MoveQuality,
  { label: string; classes: string }
> = {
  best: {
    label: 'Terbaik',
    classes: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
  },
  excellent: {
    label: 'Sangat Bagus',
    classes: 'bg-teal-500/20 text-teal-300 border-teal-500/40',
  },
  good: {
    label: 'Bagus',
    classes: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
  },
  inaccuracy: {
    label: 'Kurang Akurat',
    classes: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  },
  mistake: {
    label: 'Kesalahan',
    classes: 'bg-orange-500/20 text-orange-300 border-orange-500/40',
  },
  blunder: {
    label: 'Blunder',
    classes: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
  },
};

function computeMaterial(fen: string): { whiteAdv: number } {
  const values: Record<string, number> = {
    p: 1,
    n: 3,
    b: 3,
    r: 5,
    q: 9,
  };
  const boardPart = fen.split(' ')[0];
  let wScore = 0;
  let bScore = 0;
  for (const ch of boardPart) {
    const lower = ch.toLowerCase();
    const val = values[lower];
    if (!val) continue;
    if (ch === ch.toUpperCase()) wScore += val;
    else bScore += val;
  }
  return { whiteAdv: wScore - bScore };
}

function ChessCoachApp({ onLock }: { onLock: () => void }) {
  const [fen, setFen] = useState<string>(STARTING_FEN);
  const [gameMode, setGameMode] = useState<GameMode>('vs-ai');
  const [isCustomMode, setIsCustomMode] = useState(false);
  const [isTrapMode, setIsTrapMode] = useState(false);
  const [showHeaderScanner, setShowHeaderScanner] = useState(false);
  const [pendingScanData, setPendingScanData] = useState<InitialScanData | null>(null);
  const [playerColor, setPlayerColor] = useState<PlayerColor>('w');
  const [orientation, setOrientation] = useState<PlayerColor>('w');
  const [moves, setMoves] = useState<MoveRecord[]>([]);
  const [lastMove, setLastMove] = useState<{ from: string; to: string } | null>(
    null
  );

  // Stockfish engine state
  const [engineReady, setEngineReady] = useState(false);
  const [engineError, setEngineError] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isAiThinking, setIsAiThinking] = useState(false);
  const [engineLines, setEngineLines] = useState<EngineLine[]>([]);
  const [currentEval, setCurrentEval] = useState<EvalScore | undefined>({ cp: 20 });
  const [lastFeedback, setLastFeedback] = useState<MoveFeedback | null>(null);

  // Coach & Settings
  const [autoRecommend, setAutoRecommend] = useState(true);
  const [showArrows, setShowArrows] = useState(true);
  const [targetAccuracy, setTargetAccuracy] = useState(75); // 60 - 90 %
  const [skillLevel, setSkillLevel] = useState(() => accuracyToSkillLevel(75)); // 0 - 20
  const [applyLevelToCoach, setApplyLevelToCoach] = useState(true);
  const [analysisDepth, setAnalysisDepth] = useState(14); // 8 - 18

  const handleAccuracyChange = useCallback((acc: number) => {
    const clamped = Math.max(60, Math.min(90, acc));
    setTargetAccuracy(clamped);
    setSkillLevel(accuracyToSkillLevel(clamped));
  }, []);

  const handleSkillLevelChange = useCallback((lvl: number) => {
    const clamped = Math.max(0, Math.min(20, lvl));
    setSkillLevel(clamped);
    setTargetAccuracy(skillLevelToAccuracy(clamped));
  }, []);

  // FEN import/export & UI state
  const [fenInput, setFenInput] = useState('');
  const [showFenPanel, setShowFenPanel] = useState(false);
  const [copiedType, setCopiedType] = useState<'fen' | 'pgn' | null>(null);
  const [pipError, setPipError] = useState<string | null>(null);

  // PiP states
  const [pipMode, setPipMode] = useState<PipMode>('none');
  const [pipWindow, setPipWindow] = useState<Window | null>(null);
  const [floatingPos, setFloatingPos] = useState<{ x: number; y: number }>(() => ({
    x: typeof window !== 'undefined' ? Math.max(16, window.innerWidth - 396) : 24,
    y: typeof window !== 'undefined' ? Math.max(88, window.innerHeight - 590) : 110,
  }));
  const dragOffsetRef = useRef<{ dx: number; dy: number } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamStartedRef = useRef(false);

  // Refs to avoid stale async callbacks
  const sessionIdRef = useRef(0);
  const fenRef = useRef(fen);
  useEffect(() => {
    fenRef.current = fen;
  }, [fen]);
  const preMoveBestRef = useRef<{
    fen: string;
    evalScore?: EvalScore;
    bestMoveUci?: string;
    bestMoveSan?: string;
  } | null>(null);

  const game = useMemo(() => new Chess(fen), [fen]);
  const turn = game.turn();
  const isGameOver = game.isGameOver();
  const material = useMemo(() => computeMaterial(fen), [fen]);

  const gameOverText = useMemo(() => {
    if (!isGameOver) return undefined;
    if (game.isCheckmate()) {
      return `Skakmat! ${turn === 'w' ? 'Hitam' : 'Putih'} Menang`;
    }
    if (game.isStalemate()) return 'Remis (Stalemate)';
    if (game.isThreefoldRepetition()) return 'Remis (Pengulangan 3x)';
    if (game.isInsufficientMaterial()) return 'Remis (Materi Tidak Cukup)';
    return 'Permainan Selesai (Remis)';
  }, [game, isGameOver, turn]);

  const canUserInteract = useMemo(() => {
    if (isGameOver) return false;
    if (gameMode === 'sandbox') return true;
    return turn === playerColor && !isAiThinking;
  }, [isGameOver, gameMode, turn, playerColor, isAiThinking]);

  const supportsDocPip =
    typeof window !== 'undefined' && 'documentPictureInPicture' in window;

  // Initialize Stockfish WASM worker
  useEffect(() => {
    let active = true;
    stockfishService
      .init()
      .then(() => {
        if (active) setEngineReady(true);
      })
      .catch((err) => {
        if (active) {
          setEngineError(err instanceof Error ? err.message : 'Gagal memuat Stockfish');
        }
      });
    return () => {
      active = false;
      stockfishService.stop();
    };
  }, []);

  const runAnalysis = useCallback(
    async (targetFen: string, sessId: number) => {
      const checkGame = new Chess(targetFen);
      if (checkGame.isGameOver()) {
        setIsAnalyzing(false);
        setEngineLines([]);
        return;
      }

      setIsAnalyzing(true);
      const effectiveDepth = applyLevelToCoach
        ? Math.min(analysisDepth, accuracyToDepth(targetAccuracy))
        : analysisDepth;
      const effectiveSkill = applyLevelToCoach ? skillLevel : 20;

      try {
        const lines = await stockfishService.analyzePosition(targetFen, {
          depth: effectiveDepth,
          multiPv: 3,
          skillLevel: effectiveSkill,
          onUpdate: (liveLines) => {
            if (sessionIdRef.current !== sessId || fenRef.current !== targetFen) {
              return;
            }
            setEngineLines(liveLines);
            if (liveLines[0]) {
              setCurrentEval(liveLines[0].score);
              preMoveBestRef.current = {
                fen: targetFen,
                evalScore: liveLines[0].score,
                bestMoveUci: liveLines[0].bestMoveUci,
                bestMoveSan: liveLines[0].bestMoveSan,
              };
            }
          },
        });

        if (sessionIdRef.current !== sessId || fenRef.current !== targetFen) {
          return;
        }
        setEngineLines(lines);
        if (lines[0]) {
          setCurrentEval(lines[0].score);
          preMoveBestRef.current = {
            fen: targetFen,
            evalScore: lines[0].score,
            bestMoveUci: lines[0].bestMoveUci,
            bestMoveSan: lines[0].bestMoveSan,
          };

          // Update last move's feedback if it was waiting for evalAfter
          setMoves((prev) => {
            if (prev.length === 0) return prev;
            const last = prev[prev.length - 1];
            if (last.feedback || last.fenAfter !== targetFen) return prev;
            // Only evaluate if we had preMoveBest for last.fenBefore
            return prev;
          });
        }
      } finally {
        if (sessionIdRef.current === sessId) {
          setIsAnalyzing(false);
        }
      }
    },
    [analysisDepth, applyLevelToCoach, skillLevel, targetAccuracy]
  );

  // Trigger AI move or Coach analysis whenever FEN / Mode / Settings change
  useEffect(() => {
    if (!engineReady || isCustomMode || isTrapMode) return;
    const sessId = sessionIdRef.current;

    if (isGameOver) {
      setIsAnalyzing(false);
      setIsAiThinking(false);
      setEngineLines([]);
      return;
    }

    if (gameMode === 'vs-ai' && turn !== playerColor) {
      // AI's turn
      setIsAiThinking(true);
      setIsAnalyzing(false);
      setEngineLines([]);

      const timer = window.setTimeout(async () => {
        try {
          const aiMoveUci = await stockfishService.getBestMove(fen, {
            skillLevel,
            accuracy: targetAccuracy,
            depth: Math.min(15, Math.max(6, accuracyToDepth(targetAccuracy))),
            moveTimeMs: 750,
          });

          if (sessionIdRef.current !== sessId || fenRef.current !== fen || !aiMoveUci) {
            return;
          }

          const nextGame = new Chess(fen);
          const from = aiMoveUci.slice(0, 2);
          const to = aiMoveUci.slice(2, 4);
          const promotion =
            aiMoveUci.length > 4 ? (aiMoveUci[4] as PieceSymbol) : undefined;
          const result = nextGame.move({ from, to, promotion });
          if (result) {
            const newFen = nextGame.fen();
            setMoves((prev) => [
              ...prev,
              {
                san: result.san,
                uci: aiMoveUci,
                fenBefore: fen,
                fenAfter: newFen,
                from: result.from,
                to: result.to,
                color: result.color,
                moveNumber: Math.floor(prev.length / 2) + 1,
              },
            ]);
            setLastMove({ from: result.from, to: result.to });
            setFen(newFen);
          }
        } finally {
          if (sessionIdRef.current === sessId) {
            setIsAiThinking(false);
          }
        }
      }, 220);

      return () => window.clearTimeout(timer);
    }

    // User's turn or Sandbox mode -> run recommendation if Auto-Recommend is on
    if (autoRecommend) {
      const timer = window.setTimeout(() => {
        runAnalysis(fen, sessId);
      }, 80);
      return () => window.clearTimeout(timer);
    } else {
      setEngineLines([]);
    }
  }, [
    engineReady,
    isCustomMode,
    isTrapMode,
    fen,
    gameMode,
    playerColor,
    turn,
    isGameOver,
    skillLevel,
    targetAccuracy,
    autoRecommend,
    runAnalysis,
  ]);

  // Execute a user move (from board or "Jalankan Rekomendasi")
  const handleUserMove = useCallback(
    (from: string, to: string, promotion?: PieceSymbol) => {
      const nextGame = new Chess(fenRef.current);
      const playedColor = nextGame.turn();
      const fenBefore = fenRef.current;

      try {
        const result = nextGame.move({ from, to, promotion });
        if (!result) return;

        const uci = `${result.from}${result.to}${result.promotion ?? ''}`;
        const newFen = nextGame.fen();

        // Check if we had pre-move analysis to classify user's move quality
        const pre = preMoveBestRef.current;
        let feedback: MoveFeedback | undefined;
        if (pre && pre.fen === fenBefore && pre.bestMoveUci && pre.bestMoveSan) {
          // Immediate best-move badge if user matched Stockfish's #1 move;
          // for non-best moves, we compute exact cpLoss once next analysis updates,
          // or approximate immediately if they played one of MultiPV lines
          if (uci === pre.bestMoveUci) {
            feedback = classifyMove(
              playedColor,
              pre.evalScore,
              pre.evalScore,
              result.san,
              pre.bestMoveSan,
              uci,
              pre.bestMoveUci
            );
          } else {
            const matchedAlt = engineLines.find((l) => l.bestMoveUci === uci);
            if (matchedAlt) {
              feedback = classifyMove(
                playedColor,
                pre.evalScore,
                matchedAlt.score,
                result.san,
                pre.bestMoveSan,
                uci,
                pre.bestMoveUci
              );
            } else {
              feedback = {
                quality: 'good',
                cpLoss: 0,
                playedSan: result.san,
                bestMoveSan: pre.bestMoveSan,
                summary: `Memainkan ${result.san}. Rekomendasi sebelumnya: ${pre.bestMoveSan}.`,
              };
            }
          }
          setLastFeedback(feedback);
        } else {
          setLastFeedback(null);
        }

        sessionIdRef.current += 1;
        setMoves((prev) => [
          ...prev,
          {
            san: result.san,
            uci,
            fenBefore,
            fenAfter: newFen,
            from: result.from,
            to: result.to,
            color: result.color,
            moveNumber: Math.floor(prev.length / 2) + 1,
            feedback,
          },
        ]);
        setLastMove({ from: result.from, to: result.to });
        setEngineLines([]);
        setFen(newFen);
      } catch {
        // Ignore illegal move
      }
    },
    [engineLines]
  );

  const handlePlayBestMove = useCallback(() => {
    const best = engineLines[0];
    if (!best || !canUserInteract) return;
    const promo =
      best.bestMoveUci.length > 4
        ? (best.bestMoveUci[4] as PieceSymbol)
        : undefined;
    handleUserMove(best.from, best.to, promo);
  }, [engineLines, canUserInteract, handleUserMove]);

  const handleRequestHint = useCallback(() => {
    if (!engineReady || isGameOver || isAiThinking) return;
    runAnalysis(fenRef.current, sessionIdRef.current);
  }, [engineReady, isGameOver, isAiThinking, runAnalysis]);

  const handleUndo = useCallback(() => {
    if (moves.length === 0) return;
    stockfishService.stop();
    sessionIdRef.current += 1;
    setIsAiThinking(false);
    setIsAnalyzing(false);

    // In vs-ai mode, undo back to the user's previous turn
    let stepsBack = 1;
    if (gameMode === 'vs-ai') {
      const last = moves[moves.length - 1];
      if (last.color !== playerColor && moves.length >= 2) {
        stepsBack = 2;
      }
    }

    const nextMoves = moves.slice(0, moves.length - stepsBack);
    const targetFen =
      nextMoves.length > 0 ? nextMoves[nextMoves.length - 1].fenAfter : STARTING_FEN;
    const prevLast =
      nextMoves.length > 0
        ? {
            from: nextMoves[nextMoves.length - 1].from,
            to: nextMoves[nextMoves.length - 1].to,
          }
        : null;

    setMoves(nextMoves);
    setLastMove(prevLast);
    setLastFeedback(null);
    setEngineLines([]);
    setFen(targetFen);
  }, [moves, gameMode, playerColor]);

  const handleSwitchMode = useCallback((newMode: GameMode) => {
    stockfishService.stop();
    sessionIdRef.current += 1;
    setIsAiThinking(false);
    setIsAnalyzing(false);
    setEngineLines([]);
    setIsCustomMode(false);
    setIsTrapMode(false);
    setPendingScanData(null);
    setGameMode(newMode);
  }, []);

  const handleOpenCustomEditor = useCallback(() => {
    stockfishService.stop();
    sessionIdRef.current += 1;
    setIsAiThinking(false);
    setIsAnalyzing(false);
    setEngineLines([]);
    setPendingScanData(null);
    setIsTrapMode(false);
    setIsCustomMode(true);
  }, []);

  const handleOpenTrapLab = useCallback(() => {
    stockfishService.stop();
    sessionIdRef.current += 1;
    setIsAiThinking(false);
    setIsAnalyzing(false);
    setEngineLines([]);
    setPendingScanData(null);
    setIsCustomMode(false);
    setIsTrapMode(true);
  }, []);

  const handleLaunchFromTrapLab = useCallback(
    (
      trapFen: string,
      trapMoves: MoveRecord[],
      targetMode: GameMode,
      side: PlayerColor
    ) => {
      stockfishService.stop();
      sessionIdRef.current += 1;
      setIsAiThinking(false);
      setIsAnalyzing(false);
      setMoves(trapMoves);
      const last = trapMoves.length > 0 ? trapMoves[trapMoves.length - 1] : null;
      setLastMove(last ? { from: last.from, to: last.to } : null);
      setEngineLines([]);
      setLastFeedback(null);
      preMoveBestRef.current = null;
      setGameMode(targetMode);
      setPlayerColor(side);
      setOrientation(side);
      setIsCustomMode(false);
      setIsTrapMode(false);
      setPendingScanData(null);
      setFen(trapFen);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    []
  );

  const handleStartCustomScenario = useCallback(
    (customFen: string, targetMode: GameMode, sideChoice: PlayerColor) => {
      stockfishService.stop();
      sessionIdRef.current += 1;
      setIsAiThinking(false);
      setIsAnalyzing(false);
      setMoves([]);
      setLastMove(null);
      setEngineLines([]);
      setLastFeedback(null);
      preMoveBestRef.current = null;
      setGameMode(targetMode);
      setPlayerColor(sideChoice);
      setOrientation(sideChoice);
      setIsCustomMode(false);
      setIsTrapMode(false);
      setPendingScanData(null);
      setFen(customFen);
    },
    []
  );

  const handleSwitchSide = useCallback(
    (side: PlayerColor) => {
      setPlayerColor(side);
      setOrientation(side);
      if (moves.length === 0) {
        stockfishService.stop();
        sessionIdRef.current += 1;
        setIsAiThinking(false);
        setIsAnalyzing(false);
        setEngineLines([]);
      }
    },
    [moves.length]
  );
  const handleReset = useCallback(
    (newPlayerColor?: PlayerColor, newMode?: GameMode) => {
      stockfishService.stop();
      sessionIdRef.current += 1;
      setIsAiThinking(false);
      setIsAnalyzing(false);
      setMoves([]);
      setLastMove(null);
      setEngineLines([]);
      setCurrentEval({ cp: 20 });
      setLastFeedback(null);
      preMoveBestRef.current = null;
      if (newPlayerColor) {
        setPlayerColor(newPlayerColor);
        setOrientation(newPlayerColor);
      }
      if (newMode) {
        setGameMode(newMode);
      }
      setFen(STARTING_FEN);
    },
    []
  );

  const handleLoadFen = () => {
    const trimmed = fenInput.trim();
    if (!trimmed) return;
    try {
      const test = new Chess(trimmed);
      stockfishService.stop();
      sessionIdRef.current += 1;
      setIsAiThinking(false);
      setIsAnalyzing(false);
      setMoves([]);
      setLastMove(null);
      setEngineLines([]);
      setLastFeedback(null);
      setFen(test.fen());
      setShowFenPanel(false);
      setFenInput('');
    } catch {
      alert('Format FEN tidak valid. Pastikan string FEN lengkap dan benar.');
    }
  };

  const handleCopy = (type: 'fen' | 'pgn') => {
    const text =
      type === 'fen'
        ? fen
        : moves
            .map((m, idx) =>
              idx % 2 === 0 ? `${Math.floor(idx / 2) + 1}. ${m.san}` : m.san
            )
            .join(' ');
    navigator.clipboard.writeText(text);
    setCopiedType(type);
    setTimeout(() => setCopiedType(null), 1800);
  };

  // Keep Video PiP Canvas updated (also keep stream alive while preview card is open)
  useEffect(() => {
    if (pipMode !== 'video' || !canvasRef.current) return;
    const draw = () => {
      if (!canvasRef.current) return;
      renderBoardToCanvas(canvasRef.current, {
        fen,
        orientation,
        lastMove,
        engineLines,
        currentEval,
        isAnalyzing,
        gameOverText,
      });
    };
    draw();
    const interval = window.setInterval(draw, 450);
    return () => window.clearInterval(interval);
  }, [
    pipMode,
    fen,
    orientation,
    lastMove,
    engineLines,
    currentEval,
    isAnalyzing,
    gameOverText,
  ]);

  const closeAllPip = useCallback(async () => {
    if (pipWindow && !pipWindow.closed) {
      pipWindow.close();
    }
    setPipWindow(null);
    const video = videoRef.current;
    if (video?.webkitPresentationMode === 'picture-in-picture' && video.webkitSetPresentationMode) {
      try {
        video.webkitSetPresentationMode('inline');
      } catch {
        // ignore
      }
    }
    if (document.pictureInPictureElement) {
      try {
        await document.exitPictureInPicture();
      } catch {
        // ignore
      }
    }
    setPipMode('none');
  }, [pipWindow]);

  const openDocumentPip = useCallback(async () => {
    setPipError(null);
    if (!window.documentPictureInPicture) {
      return false;
    }

    try {
      await closeAllPip();
      const win = await window.documentPictureInPicture.requestWindow({
        width: 400,
        height: 615,
      });
      if (!win) {
        return false;
      }

      // Copy stylesheets (Tailwind + custom styles) into the PiP window
      Array.from(document.styleSheets).forEach((sheet) => {
        try {
          if (sheet.href) {
            const link = win.document.createElement('link');
            link.rel = 'stylesheet';
            link.href = sheet.href;
            win.document.head.appendChild(link);
          } else if (sheet.cssRules) {
            const style = win.document.createElement('style');
            style.textContent = Array.from(sheet.cssRules)
              .map((r) => r.cssText)
              .join('\n');
            win.document.head.appendChild(style);
          }
        } catch {
          // Cross-origin stylesheet fallback
        }
      });

      win.document.title = 'Stockfish Coach • PiP';
      win.document.documentElement.className = 'dark';
      win.document.body.className = 'bg-slate-950 text-slate-100 m-0 p-0 h-screen overflow-hidden';

      win.addEventListener('pagehide', () => {
        setPipWindow(null);
        setPipMode('none');
      });

      setPipWindow(win);
      setPipMode('document');
      return true;
    } catch (err) {
      setPipError(
        err instanceof Error
          ? `Document PiP diblokir/gagal: ${err.message}`
          : 'Gagal membuka Document PiP.'
      );
      return false;
    }
  }, [closeAllPip]);

  const openVideoPip = useCallback(async () => {
    setPipError(null);
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas || !video) {
      setPipMode('floating-inpage');
      return;
    }

    const supportsStdPip = Boolean(
      document.pictureInPictureEnabled && typeof video.requestPictureInPicture === 'function'
    );
    const supportsWebkitPip = Boolean(
      video.webkitSupportsPresentationMode?.('picture-in-picture') &&
        typeof video.webkitSetPresentationMode === 'function'
    );

    if (!supportsStdPip && !supportsWebkitPip) {
      setPipError(
        'Browser ini tidak mendukung OS Video PiP. Dialihkan ke Mini Tab sentuh di dalam halaman.'
      );
      setPipMode('floating-inpage');
      return;
    }

    try {
      if (pipWindow && !pipWindow.closed) {
        pipWindow.close();
        setPipWindow(null);
      }

      renderBoardToCanvas(canvas, {
        fen,
        orientation,
        lastMove,
        engineLines,
        currentEval,
        isAnalyzing,
        gameOverText,
      });

      if (!streamStartedRef.current) {
        const stream = canvas.captureStream(12);
        video.srcObject = stream;
        streamStartedRef.current = true;
      }

      setPipMode('video');
      await video.play();

      // Wait briefly for metadata if stream just started (important for iOS Safari)
      if (video.readyState < 1) {
        await new Promise<void>((resolve) => {
          const done = () => resolve();
          video.addEventListener('loadedmetadata', done, { once: true });
          window.setTimeout(done, 450);
        });
      }

      if (supportsWebkitPip && video.webkitSetPresentationMode) {
        video.webkitSetPresentationMode('picture-in-picture');
      } else if (supportsStdPip) {
        await video.requestPictureInPicture();
      }
    } catch (err) {
      setPipError(
        err instanceof Error
          ? `PiP otomatis ditahan browser (${err.message}). Ketuk ikon PiP di pemutar Video PiP di bawah, atau gunakan Mini Tab.`
          : 'PiP otomatis ditahan browser. Ketuk ikon PiP di pemutar Video PiP di bawah, atau gunakan Mini Tab.'
      );
    }
  }, [
    pipWindow,
    fen,
    orientation,
    lastMove,
    engineLines,
    currentEval,
    isAnalyzing,
    gameOverText,
  ]);

  const handleToggleSmartPip = async () => {
    if (pipMode !== 'none') {
      await closeAllPip();
      return;
    }
    if (supportsDocPip) {
      const ok = await openDocumentPip();
      if (ok) return;
    }
    await openVideoPip();
  };

  // Listen to video PiP exit events (standard + Safari webkit)
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const onLeave = () => {
      setPipMode((curr) => (curr === 'video' ? 'none' : curr));
    };
    const onWebkitModeChange = () => {
      if (video.webkitPresentationMode === 'inline') {
        setPipMode((curr) => (curr === 'video' ? 'none' : curr));
      }
    };
    video.addEventListener('leavepictureinpicture', onLeave);
    video.addEventListener('webkitpresentationmodechanged', onWebkitModeChange);
    return () => {
      video.removeEventListener('leavepictureinpicture', onLeave);
      video.removeEventListener('webkitpresentationmodechanged', onWebkitModeChange);
    };
  }, []);

  // Pointer drag (mouse + touch) & resize clamping for in-page floating mini window
  useEffect(() => {
    const getMaxX = () => Math.max(8, window.innerWidth - Math.min(365, window.innerWidth - 16) - 8);
    const getMaxY = () => Math.max(8, window.innerHeight - 240);

    const onMove = (e: PointerEvent) => {
      if (!dragOffsetRef.current) return;
      setFloatingPos({
        x: Math.max(8, Math.min(getMaxX(), e.clientX - dragOffsetRef.current.dx)),
        y: Math.max(8, Math.min(getMaxY(), e.clientY - dragOffsetRef.current.dy)),
      });
    };
    const onUp = () => {
      dragOffsetRef.current = null;
    };
    const onResize = () => {
      setFloatingPos((pos) => ({
        x: Math.max(8, Math.min(getMaxX(), pos.x)),
        y: Math.max(8, Math.min(getMaxY(), pos.y)),
      }));
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  const bestLine = engineLines[0];

  // Move pairs for PGN table
  const movePairs = useMemo(() => {
    const pairs: { number: number; white?: MoveRecord; black?: MoveRecord }[] = [];
    for (let i = 0; i < moves.length; i += 2) {
      pairs.push({
        number: Math.floor(i / 2) + 1,
        white: moves[i],
        black: moves[i + 1],
      });
    }
    return pairs;
  }, [moves]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Canvas + Video for Video PiP (visible compact control card when active for iOS Safari compatibility) */}
      <canvas
        ref={canvasRef}
        width={420}
        height={500}
        className="hidden"
      />
      <div
        className={
          pipMode === 'video'
            ? 'fixed bottom-4 right-4 z-40 w-56 rounded-2xl bg-slate-900/95 border border-indigo-500/40 p-2 shadow-2xl flex flex-col gap-1.5'
            : 'fixed w-px h-px opacity-0 pointer-events-none overflow-hidden'
        }
      >
        {pipMode === 'video' && (
          <div className="flex items-center justify-between text-[11px] text-slate-300 px-1">
            <span className="font-semibold truncate">Stream Video PiP</span>
            <button
              onClick={closeAllPip}
              className="text-rose-400 hover:text-rose-300 font-semibold cursor-pointer"
            >
              Tutup
            </button>
          </div>
        )}
        <video
          ref={videoRef}
          muted
          playsInline
          controls={pipMode === 'video'}
          className={pipMode === 'video' ? 'w-full rounded-xl bg-slate-950' : 'w-px h-px'}
        />
        {pipMode === 'video' && (
          <p className="text-[10px] text-slate-400 leading-snug px-1">
            Di iPhone/iOS, Video PiP hanya menampilkan papan &amp; saran (tidak bisa klik bidak langsung di atas aplikasi lain).
          </p>
        )}
      </div>

      {/* Top Navigation Bar */}
      <header className="lg:sticky lg:top-0 z-30 border-b border-slate-800/90 bg-slate-950/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-3 sm:px-4 py-2 sm:py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-700 flex items-center justify-center shadow-lg shadow-emerald-900/30">
              <Swords className="w-4 h-4 sm:w-5 sm:h-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm sm:text-base font-bold tracking-tight text-white">
                  Stockfish Coach
                </h1>
                <span
                  className={`text-[10px] font-medium px-2 py-0.5 rounded-full border ${
                    engineError
                      ? 'bg-rose-500/15 text-rose-300 border-rose-500/40'
                      : engineReady
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                        : 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                  }`}
                >
                  {engineError
                    ? 'Engine Error'
                    : engineReady
                      ? 'Stockfish 19 WASM Aktif'
                      : 'Memuat Stockfish...'}
                </span>
                <VisitorCounter compact />
              </div>
              <p className="text-[11px] text-slate-400 hidden lg:block">
                Latihan catur interaktif + rekomendasi langkah real-time & Floating PiP
              </p>
            </div>
          </div>

          {/* Mode + Side + PiP Controls */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Mode Toggle */}
            <div className="flex items-center flex-wrap rounded-xl bg-slate-900 p-1 border border-slate-800">
              <button
                onClick={() => handleSwitchMode('vs-ai')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  !isCustomMode && !isTrapMode && gameMode === 'vs-ai'
                    ? 'bg-emerald-600 text-white shadow'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Bot className="w-3.5 h-3.5" />
                Lawan Stockfish
              </button>
              <button
                onClick={() => handleSwitchMode('sandbox')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  !isCustomMode && !isTrapMode && gameMode === 'sandbox'
                    ? 'bg-emerald-600 text-white shadow'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                Sandbox (2 Sisi)
              </button>
              <button
                onClick={handleOpenTrapLab}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  isTrapMode
                    ? 'bg-sky-600 text-white shadow'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5" />
                Trap & Opening
              </button>
              <button
                onClick={handleOpenCustomEditor}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  isCustomMode
                    ? 'bg-amber-600 text-white shadow'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                Custom
              </button>
            </div>

            {/* Side Selector */}
            <div className="flex items-center rounded-xl bg-slate-900 p-1 border border-slate-800">
              <button
                onClick={() => handleSwitchSide('w')}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  playerColor === 'w'
                    ? 'bg-slate-100 text-slate-900 shadow'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <span className="w-2.5 h-2.5 rounded-full bg-white border border-slate-400" />
                Putih
              </button>
              <button
                onClick={() => handleSwitchSide('b')}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  playerColor === 'b'
                    ? 'bg-slate-700 text-white shadow ring-1 ring-slate-500'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <span className="w-2.5 h-2.5 rounded-full bg-slate-950 border border-slate-400" />
                Hitam
              </button>
            </div>

            {/* Primary PiP Button */}
            <button
              onClick={handleToggleSmartPip}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition shadow-lg cursor-pointer ${
                pipMode !== 'none'
                  ? 'bg-rose-600 hover:bg-rose-500 text-white shadow-rose-900/30'
                  : 'bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white shadow-indigo-900/30'
              }`}
              title="Buka jendela melayang Always-on-Top di depan aplikasi lain seperti YouTube PiP"
            >
              <PictureInPicture2 className="w-4 h-4" />
              {pipMode !== 'none'
                ? 'Tutup Floating PiP'
                : supportsDocPip
                  ? 'Floating PiP (Always on Top)'
                  : 'Buka Video PiP'}
            </button>

            {/* Alternate PiP buttons */}
            {supportsDocPip && pipMode === 'none' && (
              <button
                onClick={openVideoPip}
                title="Mode Video PiP (mirip YouTube player, kompatibel lintas aplikasi)"
                className="px-2.5 py-2 rounded-xl text-xs font-medium bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 cursor-pointer"
              >
                Video PiP
              </button>
            )}
            {pipMode === 'none' && (
              <button
                onClick={() => setPipMode('floating-inpage')}
                title="Mini Window melayang di dalam tab browser"
                className="px-2.5 py-2 rounded-xl text-xs font-medium bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 cursor-pointer"
              >
                Mini Tab
              </button>
            )}
            <button
              onClick={() => setShowHeaderScanner(true)}
              title="Scan posisi catur dari kamera atau screenshot Chess.com"
              className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-semibold bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/40 text-emerald-300 cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" />
              Scan Kamera
            </button>
            <button
              onClick={() => {
                closeAllPip();
                onLock();
              }}
              title="Kunci aplikasi / Logout"
              className="flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-medium bg-slate-900 hover:bg-rose-600/20 border border-slate-700 hover:border-rose-500/40 text-slate-300 hover:text-rose-300 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              Kunci
            </button>
          </div>
        </div>
      </header>

      {/* PiP Info / Warning Banner */}
      {pipError && (
        <div className="max-w-7xl mx-auto w-full px-4 pt-3">
          <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-4 py-2 text-xs text-amber-200 flex items-center justify-between">
            <span>{pipError}</span>
            <button
              onClick={() => setPipError(null)}
              className="text-amber-300 hover:underline cursor-pointer ml-4"
            >
              Tutup
            </button>
          </div>
        </div>
      )}

      {/* Main Content, Trap & Opening Lab, or Custom Board Editor */}
      {isTrapMode ? (
        <TrapOpeningLab
          engineReady={engineReady}
          onLaunchInTrainer={handleLaunchFromTrapLab}
        />
      ) : isCustomMode ? (
        <CustomBoardEditor
          key={pendingScanData ? pendingScanData.referenceDataUrl.slice(0, 64) : 'editor'}
          initialFen={fen}
          initialOrientation={orientation}
          initialScan={pendingScanData}
          onStartScenario={handleStartCustomScenario}
          onCancel={() => {
            setIsCustomMode(false);
            setPendingScanData(null);
          }}
        />
      ) : (
        <main className="flex-1 max-w-7xl w-full mx-auto px-2.5 sm:px-4 py-2.5 sm:py-3.5 grid grid-cols-1 sm:grid-cols-12 gap-3 sm:gap-4 lg:gap-6 items-start">
        {/* Left/Center: Board Area */}
        <section className="sm:col-span-7 flex flex-col gap-2 sm:sticky sm:top-3 lg:top-20">
          {/* Top Player Banner */}
          <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-900/80 border border-slate-800">
            <div className="flex items-center gap-2.5">
              <div
                className={`w-7 h-7 rounded-lg flex items-center justify-center border ${
                  orientation === 'w'
                    ? 'bg-slate-800 border-slate-600 text-slate-200'
                    : 'bg-slate-100 border-slate-300 text-slate-900'
                }`}
              >
                {gameMode === 'vs-ai' && orientation === playerColor ? (
                  <Bot className="w-4 h-4" />
                ) : (
                  <Users className="w-4 h-4" />
                )}
              </div>
              <div>
                <div className="text-xs font-bold text-slate-200 flex items-center gap-2">
                  <span>
                    {orientation === 'w' ? 'Hitam' : 'Putih'}
                    {gameMode === 'vs-ai' &&
                      (orientation === playerColor
                        ? ` (Stockfish Lv.${skillLevel} • ${targetAccuracy}%)`
                        : ' (Anda)')}
                  </span>
                  {turn !== orientation && !isGameOver && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                      {isAiThinking ? 'Berpikir...' : 'Giliran Jalan'}
                    </span>
                  )}
                </div>
                {((orientation === 'w' && material.whiteAdv < 0) ||
                  (orientation === 'b' && material.whiteAdv > 0)) && (
                  <span className="text-[11px] text-emerald-400 font-mono">
                    +{Math.abs(material.whiteAdv)} materi
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setOrientation((o) => (o === 'w' ? 'b' : 'w'))}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
                title="Putar Papan"
              >
                <FlipVertical2 className="w-3.5 h-3.5" />
                Putar
              </button>
              <button
                onClick={handleUndo}
                disabled={moves.length === 0}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs text-slate-200 cursor-pointer"
              >
                <Undo2 className="w-3.5 h-3.5" />
                Undo
              </button>
              <button
                onClick={() => handleReset()}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Baru
              </button>
            </div>
          </div>

          {/* Eval Bar + Chessboard */}
          <div className="flex items-stretch gap-2 sm:gap-3">
            <EvalBar score={currentEval} orientation={orientation} />
            <div className="flex-1 max-w-[min(100%,350px,42dvh)] sm:max-w-[min(100%,420px,56dvh)] md:max-w-[min(100%,480px,60dvh)] lg:max-w-[min(100%,560px,66dvh)] mx-auto sm:mx-0">
              <ChessBoard
                fen={fen}
                orientation={orientation}
                canInteract={canUserInteract}
                allowedColor={gameMode === 'sandbox' ? 'both' : playerColor}
                lastMove={lastMove}
                engineLines={engineLines}
                showArrows={showArrows}
                onMove={handleUserMove}
              />
            </div>
          </div>

          {/* Bottom Player Banner */}
          <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-900/80 border border-slate-800">
            <div className="flex items-center gap-2.5">
              <div
                className={`w-7 h-7 rounded-lg flex items-center justify-center border ${
                  orientation === 'w'
                    ? 'bg-slate-100 border-slate-300 text-slate-900'
                    : 'bg-slate-800 border-slate-600 text-slate-200'
                }`}
              >
                {gameMode === 'vs-ai' && orientation !== playerColor ? (
                  <Bot className="w-4 h-4" />
                ) : (
                  <Users className="w-4 h-4" />
                )}
              </div>
              <div>
                <div className="text-xs font-bold text-slate-200 flex items-center gap-2">
                  <span>
                    {orientation === 'w' ? 'Putih' : 'Hitam'}
                    {gameMode === 'vs-ai' &&
                      (orientation === playerColor
                        ? ' (Anda)'
                        : ` (Stockfish Lv.${skillLevel} • ${targetAccuracy}%)`)}
                  </span>
                  {turn === orientation && !isGameOver && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                      {isAiThinking ? 'Berpikir...' : 'Giliran Jalan'}
                    </span>
                  )}
                </div>
                {((orientation === 'w' && material.whiteAdv > 0) ||
                  (orientation === 'b' && material.whiteAdv < 0)) && (
                  <span className="text-[11px] text-emerald-400 font-mono">
                    +{Math.abs(material.whiteAdv)} materi
                  </span>
                )}
              </div>
            </div>

            {gameOverText && (
              <span className="text-xs font-bold px-3 py-1 rounded-lg bg-amber-500/20 text-amber-300 border border-amber-500/40">
                {gameOverText}
              </span>
            )}
          </div>
        </section>

        {/* Right Column: Coach Analysis, Settings, Move List */}
        <aside className="sm:col-span-5 flex flex-col gap-3 sm:gap-4">
          {/* Coach Recommendation Hero Card */}
          <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-4 shadow-xl flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-400" />
                <h2 className="text-sm font-bold text-white">
                  Rekomendasi Langkah Stockfish
                </h2>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setShowArrows((s) => !s)}
                  className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium border cursor-pointer ${
                    showArrows
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : 'bg-slate-800 border-slate-700 text-slate-400'
                  }`}
                >
                  {showArrows ? (
                    <Eye className="w-3 h-3" />
                  ) : (
                    <EyeOff className="w-3 h-3" />
                  )}
                  Panah
                </button>
                <button
                  onClick={() => setAutoRecommend((a) => !a)}
                  className={`px-2 py-1 rounded-lg text-[11px] font-medium border cursor-pointer ${
                    autoRecommend
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : 'bg-slate-800 border-slate-700 text-slate-400'
                  }`}
                >
                  Auto: {autoRecommend ? 'ON' : 'OFF'}
                </button>
              </div>
            </div>

            {/* Best Move Box */}
            {gameOverText ? (
              <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-3 text-center">
                <p className="text-sm font-bold text-amber-300">{gameOverText}</p>
                <button
                  onClick={() => handleReset()}
                  className="mt-2 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
                >
                  Main Lagi
                </button>
              </div>
            ) : bestLine ? (
              <div className="rounded-xl bg-gradient-to-br from-emerald-950/70 to-slate-950 border border-emerald-500/35 p-3.5 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="text-[11px] uppercase tracking-wider text-emerald-400/90 font-semibold">
                      Langkah Terbaik ({turn === 'w' ? 'Putih' : 'Hitam'})
                    </span>
                    <div className="flex items-baseline gap-2 mt-0.5">
                      <span className="font-mono text-2xl font-extrabold text-white">
                        {bestLine.bestMoveSan}
                      </span>
                      <span className="font-mono text-xs text-emerald-300">
                        {bestLine.from} → {bestLine.to}
                      </span>
                      <span className="font-mono text-xs px-2 py-0.5 rounded bg-slate-900 border border-slate-700 text-emerald-300">
                        Eval {formatEval(bestLine.score)}
                      </span>
                    </div>
                  </div>

                  {canUserInteract && (
                    <button
                      onClick={handlePlayBestMove}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow cursor-pointer shrink-0"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Jalankan
                    </button>
                  )}
                </div>

                <p className="text-xs text-slate-200 leading-relaxed">
                  {bestLine.explanation}
                </p>

                <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1 border-t border-emerald-500/20">
                  <span className="font-mono truncate">
                    Lanjutan: {bestLine.pvSan.slice(0, 5).join(' ')}
                  </span>
                  <span className="shrink-0 ml-2">Depth {bestLine.depth}</span>
                </div>
              </div>
            ) : (
              <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-xs text-slate-300">
                  <Activity
                    className={`w-4 h-4 ${
                      isAnalyzing || isAiThinking
                        ? 'text-emerald-400 animate-spin'
                        : 'text-slate-400'
                    }`}
                  />
                  <span>
                    {isAiThinking
                      ? 'Stockfish sedang menyiapkan langkah balasan...'
                      : isAnalyzing
                        ? 'Stockfish menganalisis posisi...'
                        : 'Klik "Minta Saran" untuk melihat langkah terbaik.'}
                  </span>
                </div>
                {!autoRecommend && canUserInteract && (
                  <button
                    onClick={handleRequestHint}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer shrink-0"
                  >
                    <Lightbulb className="w-3.5 h-3.5" />
                    Minta Saran
                  </button>
                )}
              </div>
            )}

            {/* User Last Move Feedback */}
            {lastFeedback && (
              <div
                className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 text-xs ${
                  QUALITY_BADGE[lastFeedback.quality].classes
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-bold px-1.5 py-0.5 rounded bg-black/25 shrink-0">
                    {QUALITY_BADGE[lastFeedback.quality].label}
                  </span>
                  <span className="truncate">{lastFeedback.summary}</span>
                </div>
              </div>
            )}

            {/* Top 3 Variations (MultiPV) */}
            {engineLines.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                  Top 3 Variasi Stockfish
                </span>
                {engineLines.slice(0, 3).map((line) => (
                  <div
                    key={line.multipv}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-950/70 border border-slate-800/80 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-5 h-5 rounded-md flex items-center justify-center font-mono text-[11px] font-bold shrink-0 ${
                          line.multipv === 1
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : line.multipv === 2
                              ? 'bg-sky-500/20 text-sky-300'
                              : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        {line.multipv}
                      </span>
                      <span className="font-mono font-bold text-slate-100 shrink-0">
                        {line.bestMoveSan}
                      </span>
                      <span className="font-mono text-[11px] text-slate-400 truncate">
                        {line.pvSan.slice(1, 5).join(' ')}
                      </span>
                    </div>
                    <span className="font-mono font-semibold text-slate-300 shrink-0">
                      {formatEval(line.score)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Engine Settings */}
          <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-4 flex flex-col gap-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-slate-400" />
                <h2 className="text-sm font-bold text-white">Pengaturan Engine</h2>
              </div>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-800 text-emerald-300 border border-slate-700">
                {gameMode === 'sandbox' ? 'Sandbox' : 'vs AI'} • Lv.{skillLevel} ({targetAccuracy}%)
              </span>
            </div>

            {/* Target Accuracy Slider (60% - 90%) */}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300">Target Akurasi Stockfish</span>
                <span className="font-mono font-bold text-emerald-400">
                  {targetAccuracy}%
                </span>
              </div>
              <input
                type="range"
                min={60}
                max={90}
                step={1}
                value={targetAccuracy}
                onChange={(e) => handleAccuracyChange(Number(e.target.value))}
                className="accent-emerald-500 cursor-pointer"
              />
              <div className="flex items-center justify-between gap-1.5">
                {[60, 70, 80, 90].map((preset) => (
                  <button
                    key={preset}
                    onClick={() => handleAccuracyChange(preset)}
                    className={`flex-1 py-1 rounded-md text-[11px] font-mono font-semibold border transition cursor-pointer ${
                      targetAccuracy === preset
                        ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
                        : 'bg-slate-950/70 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {preset}%
                  </button>
                ))}
              </div>
            </div>

            {/* Stockfish Level Slider (0 - 20) — active in both vs-AI and Sandbox */}
            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-xs">
                <span className="text-slate-300">
                  {gameMode === 'sandbox'
                    ? 'Level Stockfish (Mode Sandbox)'
                    : 'Level Lawan (Stockfish)'}
                </span>
                <span className="font-mono font-bold text-teal-400">
                  Level {skillLevel}/20
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={20}
                value={skillLevel}
                onChange={(e) => handleSkillLevelChange(Number(e.target.value))}
                className="accent-teal-500 cursor-pointer"
              />
              <div className="flex justify-between text-[10px] text-slate-500">
                <span>Pemula (Lv.0–4)</span>
                <span>Menengah (Lv.5–13)</span>
                <span>Master (Lv.14–20)</span>
              </div>
            </div>

            {/* Toggle: Apply Accuracy/Level to Coach Suggestions */}
            <label className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-slate-950/70 border border-slate-800 cursor-pointer">
              <div className="flex flex-col">
                <span className="text-xs font-medium text-slate-200">
                  Terapkan Akurasi & Level ke Saran Coach
                </span>
                <span className="text-[10px] text-slate-400">
                  {applyLevelToCoach
                    ? `Rekomendasi disesuaikan ke ${targetAccuracy}% (Lv.${skillLevel})`
                    : 'Rekomendasi memakai kekuatan penuh (Lv.20)'}
                </span>
              </div>
              <input
                type="checkbox"
                checked={applyLevelToCoach}
                onChange={(e) => setApplyLevelToCoach(e.target.checked)}
                className="w-4 h-4 accent-emerald-500 cursor-pointer shrink-0"
              />
            </label>

            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-xs">
                <span className="text-slate-300">Batas Kedalaman Analisis (Depth)</span>
                <span className="font-mono font-bold text-sky-400">
                  Depth {analysisDepth}
                </span>
              </div>
              <input
                type="range"
                min={8}
                max={18}
                value={analysisDepth}
                onChange={(e) => setAnalysisDepth(Number(e.target.value))}
                className="accent-sky-500 cursor-pointer"
              />
            </div>
          </div>

          {/* Move History + FEN/PGN Tools */}
          <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-white">
                Riwayat Langkah ({moves.length})
              </h2>
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => handleCopy('fen')}
                  className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-300 cursor-pointer"
                >
                  {copiedType === 'fen' ? (
                    <Check className="w-3 h-3 text-emerald-400" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  FEN
                </button>
                <button
                  onClick={() => handleCopy('pgn')}
                  className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-300 cursor-pointer"
                >
                  {copiedType === 'pgn' ? (
                    <Check className="w-3 h-3 text-emerald-400" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  PGN
                </button>
                <button
                  onClick={() => setShowFenPanel((s) => !s)}
                  className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-300 cursor-pointer"
                >
                  <FolderInput className="w-3 h-3" />
                  Muat FEN
                </button>
              </div>
            </div>

            {showFenPanel && (
              <div className="flex gap-2">
                <input
                  type="text"
                  value={fenInput}
                  onChange={(e) => setFenInput(e.target.value)}
                  placeholder="Tempel string FEN di sini..."
                  className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs font-mono text-slate-200 focus:outline-none focus:border-emerald-500"
                />
                <button
                  onClick={handleLoadFen}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white cursor-pointer"
                >
                  Terapkan
                </button>
              </div>
            )}

            <div className="max-h-48 overflow-y-auto rounded-xl bg-slate-950/70 border border-slate-800/80 p-2">
              {movePairs.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-4">
                  Belum ada langkah. Geser atau klik bidak di papan untuk memulai.
                </p>
              ) : (
                <div className="grid grid-cols-[32px_1fr_1fr] gap-y-1 text-xs font-mono">
                  {movePairs.map((pair) => (
                    <React.Fragment key={pair.number}>
                      <span className="text-slate-500 py-0.5 pl-1">
                        {pair.number}.
                      </span>
                      <span className="text-slate-200 py-0.5 px-1.5 rounded hover:bg-slate-800/70">
                        {pair.white?.san}
                      </span>
                      <span className="text-slate-300 py-0.5 px-1.5 rounded hover:bg-slate-800/70">
                        {pair.black?.san ?? ''}
                      </span>
                    </React.Fragment>
                  ))}
                </div>
              )}
            </div>
          </div>
        </aside>
      </main>
      )}

      {/* Document Picture-in-Picture Portal (Always-on-top interactive window across apps) */}
      {pipMode === 'document' &&
        pipWindow &&
        !pipWindow.closed &&
        createPortal(
          <PipWindowContent
            fen={fen}
            turn={turn}
            orientation={orientation}
            gameMode={gameMode}
            playerColor={playerColor}
            skillLevel={skillLevel}
            targetAccuracy={targetAccuracy}
            isAiThinking={isAiThinking}
            isAnalyzing={isAnalyzing}
            canInteract={canUserInteract}
            lastMove={lastMove}
            engineLines={engineLines}
            currentEval={currentEval}
            showArrows={showArrows}
            autoRecommend={autoRecommend}
            gameOverText={gameOverText}
            onMove={handleUserMove}
            onPlayBestMove={handlePlayBestMove}
            onRequestHint={handleRequestHint}
            onToggleAutoRecommend={() => setAutoRecommend((a) => !a)}
            onToggleArrows={() => setShowArrows((s) => !s)}
            onUndo={handleUndo}
            onReset={() => handleReset()}
            onFlip={() => setOrientation((o) => (o === 'w' ? 'b' : 'w'))}
            onClosePip={closeAllPip}
          />,
          pipWindow.document.body
        )}

      {/* Fallback Draggable In-Page Floating Mini Window */}
      {pipMode === 'floating-inpage' && (
        <div
          style={{ left: floatingPos.x, top: floatingPos.y }}
          className="fixed z-50 w-[min(365px,calc(100vw-16px))] h-[min(550px,85dvh)] rounded-2xl overflow-hidden shadow-2xl ring-2 ring-emerald-500/40 bg-slate-950 flex flex-col"
        >
          <div
            onPointerDown={(e) => {
              dragOffsetRef.current = {
                dx: e.clientX - floatingPos.x,
                dy: e.clientY - floatingPos.y,
              };
            }}
            className="h-7 bg-slate-900 border-b border-slate-800 flex items-center justify-center cursor-move touch-none text-[11px] text-slate-300"
          >
            ⋮⋮ Seret untuk geser mini window ⋮⋮
          </div>
          <div className="flex-1 min-h-0">
            <PipWindowContent
              fen={fen}
              turn={turn}
              orientation={orientation}
              gameMode={gameMode}
              playerColor={playerColor}
              skillLevel={skillLevel}
              targetAccuracy={targetAccuracy}
              isAiThinking={isAiThinking}
              isAnalyzing={isAnalyzing}
              canInteract={canUserInteract}
              lastMove={lastMove}
              engineLines={engineLines}
              currentEval={currentEval}
              showArrows={showArrows}
              autoRecommend={autoRecommend}
              gameOverText={gameOverText}
              isInPageFloating
              onMove={handleUserMove}
              onPlayBestMove={handlePlayBestMove}
              onRequestHint={handleRequestHint}
              onToggleAutoRecommend={() => setAutoRecommend((a) => !a)}
              onToggleArrows={() => setShowArrows((s) => !s)}
              onUndo={handleUndo}
              onReset={() => handleReset()}
              onFlip={() => setOrientation((o) => (o === 'w' ? 'b' : 'w'))}
              onClosePip={() => setPipMode('none')}
            />
          </div>
        </div>
      )}
      {showHeaderScanner && (
        <CameraBoardScannerModal
          onApplyDetectedBoard={(detected, nextTurn, bottomCol, refUrl, summary) => {
            stockfishService.stop();
            sessionIdRef.current += 1;
            setIsAiThinking(false);
            setIsAnalyzing(false);
            setEngineLines([]);
            setPendingScanData({
              board: detected,
              turn: nextTurn,
              bottomColor: bottomCol,
              referenceDataUrl: refUrl,
              summary,
            });
            setShowHeaderScanner(false);
            setIsTrapMode(false);
            setIsCustomMode(true);
          }}
          onClose={() => setShowHeaderScanner(false)}
        />
      )}
    </div>
  );
}

export function App() {
  return <AuthGate>{({ onLock }) => <ChessCoachApp onLock={onLock} />}</AuthGate>;
}

export default App;
