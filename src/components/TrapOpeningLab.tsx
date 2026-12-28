import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess, type PieceSymbol } from 'chess.js';
import {
  Activity,
  BookOpen,
  Bot,
  ChevronLeft,
  ChevronRight,
  Download,
  FlipVertical2,
  Lightbulb,
  Pause,
  Play,
  Printer,
  RotateCcw,
  Search,
  Sparkles,
  Target,
  Users,
} from 'lucide-react';
import { CHESS_TRAPS, type TrapDefinition } from '../data/traps';
import { formatEval, stockfishService } from '../engine/stockfishService';
import type { EngineLine, EvalScore, GameMode, MoveRecord, PlayerColor } from '../types/chess';
import { ChessBoard } from './ChessBoard';
import { EvalBar } from './EvalBar';

interface TrapOpeningLabProps {
  engineReady: boolean;
  onLaunchInTrainer: (
    fen: string,
    history: MoveRecord[],
    targetMode: GameMode,
    side: PlayerColor
  ) => void;
}

export const TrapOpeningLab: React.FC<TrapOpeningLabProps> = ({
  engineReady,
  onLaunchInTrainer,
}) => {
  const [subTab, setSubTab] = useState<'practice' | 'reference'>('practice');
  const [sideFilter, setSideFilter] = useState<'all' | 'white' | 'black'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTrapId, setSelectedTrapId] = useState<string>(CHESS_TRAPS[0].id);
  const [stepIndex, setStepIndex] = useState<number>(0);
  const [orientation, setOrientation] = useState<PlayerColor>('w');

  // Playback & Quiz states
  const [isAutoPlaying, setIsAutoPlaying] = useState(false);
  const [quizMode, setQuizMode] = useState(false);
  const [autoReplyOpponent, setAutoReplyOpponent] = useState(true);
  const [showQuizHintArrow, setShowQuizHintArrow] = useState(false);
  const [quizFeedback, setQuizFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  // Optional Stockfish Eval in Trap Mode
  const [showStockfishEval, setShowStockfishEval] = useState(true);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [engineLines, setEngineLines] = useState<EngineLine[]>([]);
  const [currentEval, setCurrentEval] = useState<EvalScore | undefined>({ cp: 20 });

  const autoTimerRef = useRef<number | null>(null);
  const replyTimerRef = useRef<number | null>(null);
  const analysisSeqRef = useRef(0);

  const currentTrap = useMemo(
    () => CHESS_TRAPS.find((t) => t.id === selectedTrapId) ?? CHESS_TRAPS[0],
    [selectedTrapId]
  );

  const filteredTraps = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return CHESS_TRAPS.filter((t) => {
      const matchSide = sideFilter === 'all' || t.side === sideFilter;
      const matchQuery =
        !q ||
        t.name.toLowerCase().includes(q) ||
        t.opening.toLowerCase().includes(q) ||
        t.summary.toLowerCase().includes(q);
      return matchSide && matchQuery;
    });
  }, [sideFilter, searchQuery]);

  // Replay trap moves from start up to stepIndex using chess.js
  const { currentFen, lastMove, moveRecords, isTrapComplete } = useMemo(() => {
    const g = new Chess();
    const records: MoveRecord[] = [];
    let last: { from: string; to: string } | null = null;

    const limit = Math.min(stepIndex, currentTrap.moves.length);
    for (let i = 0; i < limit; i++) {
      const tm = currentTrap.moves[i];
      const fenBefore = g.fen();
      const res = g.move({ from: tm.from, to: tm.to, promotion: tm.promo });
      if (!res) break;
      const fenAfter = g.fen();
      records.push({
        san: res.san,
        uci: `${res.from}${res.to}${res.promotion ?? ''}`,
        fenBefore,
        fenAfter,
        from: res.from,
        to: res.to,
        color: res.color,
        moveNumber: Math.floor(i / 2) + 1,
      });
      last = { from: res.from, to: res.to };
    }

    return {
      currentFen: g.fen(),
      lastMove: last,
      moveRecords: records,
      isTrapComplete: stepIndex >= currentTrap.moves.length,
    };
  }, [currentTrap, stepIndex]);

  const clearTimers = useCallback(() => {
    if (autoTimerRef.current !== null) {
      window.clearInterval(autoTimerRef.current);
      autoTimerRef.current = null;
    }
    if (replyTimerRef.current !== null) {
      window.clearTimeout(replyTimerRef.current);
      replyTimerRef.current = null;
    }
    setIsAutoPlaying(false);
  }, []);

  useEffect(() => {
    return () => clearTimers();
  }, [clearTimers]);

  // Auto-play interval
  useEffect(() => {
    if (!isAutoPlaying) return;
    autoTimerRef.current = window.setInterval(() => {
      setStepIndex((prev) => {
        if (prev >= currentTrap.moves.length) {
          setIsAutoPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 1100);
    return () => {
      if (autoTimerRef.current !== null) {
        window.clearInterval(autoTimerRef.current);
        autoTimerRef.current = null;
      }
    };
  }, [isAutoPlaying, currentTrap.moves.length]);

  // Stockfish live evaluation when toggled ON (and not in hidden Quiz mode unless hint requested)
  useEffect(() => {
    if (!engineReady || !showStockfishEval || subTab !== 'practice') {
      setIsAnalyzing(false);
      setEngineLines([]);
      return;
    }

    const seq = ++analysisSeqRef.current;
    const game = new Chess(currentFen);
    if (game.isGameOver()) {
      setIsAnalyzing(false);
      setEngineLines([]);
      setCurrentEval(
        game.isCheckmate()
          ? { mate: game.turn() === 'w' ? -1 : 1 }
          : { cp: 0 }
      );
      return;
    }

    setIsAnalyzing(true);
    const timer = window.setTimeout(() => {
      stockfishService
        .analyzePosition(currentFen, {
          depth: 12,
          multiPv: 2,
          onUpdate: (lines) => {
            if (analysisSeqRef.current !== seq) return;
            setEngineLines(lines);
            if (lines[0]) setCurrentEval(lines[0].score);
          },
        })
        .then((lines) => {
          if (analysisSeqRef.current !== seq) return;
          setEngineLines(lines);
          if (lines[0]) setCurrentEval(lines[0].score);
        })
        .finally(() => {
          if (analysisSeqRef.current === seq) {
            setIsAnalyzing(false);
          }
        });
    }, 120);

    return () => window.clearTimeout(timer);
  }, [engineReady, showStockfishEval, subTab, currentFen]);

  const handleSelectTrap = useCallback(
    (trap: TrapDefinition) => {
      clearTimers();
      setSelectedTrapId(trap.id);
      setStepIndex(0);
      setOrientation(trap.side === 'black' ? 'b' : 'w');
      setQuizFeedback(null);
      setShowQuizHintArrow(false);
      setSubTab('practice');
    },
    [clearTimers]
  );

  // In Quiz Mode with Auto-Reply Opponent, if the current turn belongs to the non-target side, play it automatically
  useEffect(() => {
    if (!quizMode || !autoReplyOpponent || stepIndex >= currentTrap.moves.length) {
      return;
    }
    const targetColor: PlayerColor = currentTrap.side === 'white' ? 'w' : 'b';
    const turnColor: PlayerColor = stepIndex % 2 === 0 ? 'w' : 'b';
    if (turnColor !== targetColor) {
      replyTimerRef.current = window.setTimeout(() => {
        setStepIndex((s) => Math.min(currentTrap.moves.length, s + 1));
        setShowQuizHintArrow(false);
      }, 480);
      return () => {
        if (replyTimerRef.current !== null) {
          window.clearTimeout(replyTimerRef.current);
          replyTimerRef.current = null;
        }
      };
    }
  }, [quizMode, autoReplyOpponent, stepIndex, currentTrap]);

  const handleQuizMove = useCallback(
    (from: string, to: string, promotion?: PieceSymbol) => {
      if (!quizMode || stepIndex >= currentTrap.moves.length) return;
      const expected = currentTrap.moves[stepIndex];
      const matchesPromo = !expected.promo || promotion === expected.promo;

      if (from === expected.from && to === expected.to && matchesPromo) {
        setQuizFeedback({
          ok: true,
          text: `Benar! ${expected.san} — ${expected.note}`,
        });
        setShowQuizHintArrow(false);
        setStepIndex((s) => s + 1);
      } else {
        setQuizFeedback({
          ok: false,
          text: `Belum tepat (${from}→${to}). Coba lagi atau klik Petunjuk / Next.`,
        });
      }
    },
    [quizMode, stepIndex, currentTrap.moves]
  );

  // Arrow overlay: in Quiz Mode show hint arrow only when user clicked Hint;
  // in normal study mode show Stockfish arrow or expected trap move arrow
  const displayedArrows = useMemo<EngineLine[]>(() => {
    if (quizMode) {
      if (showQuizHintArrow && stepIndex < currentTrap.moves.length) {
        const nextMv = currentTrap.moves[stepIndex];
        return [
          {
            multipv: 1,
            depth: 1,
            score: currentEval ?? { cp: 0 },
            pvUci: [`${nextMv.from}${nextMv.to}`],
            pvSan: [nextMv.san],
            bestMoveUci: `${nextMv.from}${nextMv.to}`,
            bestMoveSan: nextMv.san,
            from: nextMv.from,
            to: nextMv.to,
            explanation: nextMv.note,
          },
        ];
      }
      return [];
    }
    return showStockfishEval ? engineLines : [];
  }, [
    quizMode,
    showQuizHintArrow,
    stepIndex,
    currentTrap.moves,
    currentEval,
    showStockfishEval,
    engineLines,
  ]);

  const handleDownloadMarkdown = () => {
    let md = '# Chess Trap & Opening Cheat Sheet (20 Traps)\n\n';
    CHESS_TRAPS.forEach((t, i) => {
      md += `## ${i + 1}. ${t.name} (${t.side.toUpperCase()} — ${t.opening})\n`;
      md += `**Ide Utama:** ${t.summary}\n\n`;
      md += `**Urutan Notasi:** \`${t.moves.map((m) => m.san).join(' ')}\`\n\n`;
    });
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'chess_traps_20_cheatsheet.md';
    a.click();
    URL.revokeObjectURL(url);
  };

  const trapSideColor: PlayerColor = currentTrap.side === 'white' ? 'w' : 'b';

  return (
    <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-4 py-3 sm:py-4 flex flex-col gap-4">
      {/* Sub-navigation bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-slate-900/90 border border-slate-800 px-4 py-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-300">
            <BookOpen className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-white">
              Lab Trap &amp; Opening (20 Jebakan Pilihan)
            </h2>
            <p className="text-[11px] text-slate-400">
              10 White Traps &amp; 10 Black Traps • Latihan langkah, Tebak Langkah (Quiz), &amp; Uji vs Stockfish
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 rounded-xl bg-slate-950 p-1 border border-slate-800">
          <button
            onClick={() => setSubTab('practice')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
              subTab === 'practice'
                ? 'bg-emerald-600 text-white shadow'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Latihan Trap
          </button>
          <button
            onClick={() => setSubTab('reference')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
              subTab === 'reference'
                ? 'bg-emerald-600 text-white shadow'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Ringkasan &amp; Unduh (20)
          </button>
        </div>
      </div>

      {subTab === 'practice' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Sidebar: Trap Selector */}
          <aside className="lg:col-span-4 rounded-2xl bg-slate-900/90 border border-slate-800 p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">Pilih Sisi &amp; Trap</h3>
              <span className="text-[11px] font-mono text-slate-400">
                {filteredTraps.length} trap
              </span>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari trap / opening (Caro-Kann, Traxler...)"
                className="w-full pl-8 pr-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'all', label: 'Semua (20)' },
                  { id: 'white', label: 'Putih (10)' },
                  { id: 'black', label: 'Hitam (10)' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  onClick={() => setSideFilter(f.id)}
                  className={`py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    sideFilter === f.id
                      ? 'bg-emerald-600 text-white shadow'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="flex flex-col gap-2 max-h-[220px] lg:max-h-[480px] overflow-y-auto pr-1">
              {filteredTraps.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-6">
                  Tidak ada trap yang cocok dengan pencarian.
                </p>
              ) : (
                filteredTraps.map((t) => {
                  const active = t.id === currentTrap.id;
                  return (
                    <button
                      key={t.id}
                      onClick={() => handleSelectTrap(t)}
                      className={`w-full text-left p-3 rounded-xl border transition cursor-pointer ${
                        active
                          ? 'bg-emerald-900/30 border-emerald-500/60 shadow'
                          : 'bg-slate-950/70 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-white">{t.name}</span>
                        <span
                          className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded shrink-0 ${
                            t.side === 'white'
                              ? 'bg-slate-100 text-slate-900'
                              : 'bg-slate-800 text-slate-200 border border-slate-600'
                          }`}
                        >
                          {t.side === 'white' ? 'Putih' : 'Hitam'}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-1 flex items-center justify-between">
                        <span>{t.opening}</span>
                        <span className="font-mono text-[10px] text-slate-500">
                          {t.moves.length} ply
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* Right Area: Board, Quiz & Stockfish Analysis */}
          <section className="lg:col-span-8 rounded-2xl bg-slate-900/90 border border-slate-800 p-4 flex flex-col gap-4">
            {/* Trap Title & Mode Toggles */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-bold text-white">{currentTrap.name}</h3>
                  <span
                    className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                      currentTrap.side === 'white'
                        ? 'bg-slate-100 text-slate-900'
                        : 'bg-slate-800 text-slate-200 border border-slate-600'
                    }`}
                  >
                    Sisi {currentTrap.side === 'white' ? 'Putih' : 'Hitam'}
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  Opening: {currentTrap.opening}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-2 text-xs text-slate-200 bg-slate-800/90 border border-slate-700 px-3 py-1.5 rounded-xl cursor-pointer">
                  <input
                    type="checkbox"
                    checked={quizMode}
                    onChange={(e) => {
                      clearTimers();
                      setQuizMode(e.target.checked);
                      setQuizFeedback(null);
                      setShowQuizHintArrow(false);
                    }}
                    className="accent-emerald-500"
                  />
                  <Target className="w-3.5 h-3.5 text-emerald-400" />
                  Mode Tebak Langkah
                </label>
                {quizMode && (
                  <label className="flex items-center gap-1.5 text-[11px] text-slate-300 bg-slate-950 border border-slate-800 px-2.5 py-1.5 rounded-xl cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoReplyOpponent}
                      onChange={(e) => setAutoReplyOpponent(e.target.checked)}
                      className="accent-sky-500"
                    />
                    Auto-Balas Lawan
                  </label>
                )}
                <button
                  onClick={() => setShowStockfishEval((v) => !v)}
                  className={`flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer ${
                    showStockfishEval
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      : 'bg-slate-800 border-slate-700 text-slate-400'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Eval Stockfish
                </button>
                <button
                  onClick={() => setOrientation((o) => (o === 'w' ? 'b' : 'w'))}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                >
                  <FlipVertical2 className="w-3.5 h-3.5" />
                  Putar
                </button>
              </div>
            </div>

            {/* Board + Details Grid */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
              {/* Board + Eval */}
              <div className="md:col-span-7 flex items-stretch gap-2.5">
                {showStockfishEval && (
                  <EvalBar score={currentEval} orientation={orientation} />
                )}
                <div className="flex-1 max-w-[min(100%,400px,48dvh)] md:max-w-[min(100%,440px,58dvh)] mx-auto md:mx-0">
                  <ChessBoard
                    fen={currentFen}
                    orientation={orientation}
                    canInteract={quizMode && !isTrapComplete}
                    allowedColor="both"
                    lastMove={lastMove}
                    engineLines={displayedArrows}
                    showArrows={displayedArrows.length > 0}
                    onMove={handleQuizMove}
                  />
                </div>
              </div>

              {/* Right Info & Controls */}
              <div className="md:col-span-5 flex flex-col gap-3">
                {/* Status & Note */}
                <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3.5 flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">
                      Status / Penjelasan
                    </span>
                    {showStockfishEval && (
                      <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-800 text-emerald-300">
                        {isAnalyzing ? (
                          <span className="inline-flex items-center gap-1">
                            <Activity className="w-3 h-3 animate-spin" />
                            ...
                          </span>
                        ) : (
                          `Eval ${formatEval(currentEval)}`
                        )}
                      </span>
                    )}
                  </div>
                  <div className="text-sm font-bold text-emerald-400">
                    {stepIndex === 0
                      ? `Posisi Awal (0 / ${currentTrap.moves.length})`
                      : `Langkah ${stepIndex} / ${currentTrap.moves.length}: ${currentTrap.moves[stepIndex - 1].san}`}
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {stepIndex === 0
                      ? currentTrap.summary
                      : currentTrap.moves[stepIndex - 1].note}
                  </p>
                </div>

                {/* Quiz Feedback */}
                {quizMode && quizFeedback && (
                  <div
                    className={`rounded-xl p-3 text-xs font-medium border ${
                      quizFeedback.ok
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                        : 'bg-rose-500/15 border-rose-500/40 text-rose-200'
                    }`}
                  >
                    {quizFeedback.text}
                  </div>
                )}

                {quizMode && isTrapComplete && (
                  <div className="rounded-xl p-3 text-xs font-bold bg-emerald-600/20 border border-emerald-500/40 text-emerald-300">
                    Selesai! Seluruh langkah jebakan {currentTrap.name} berhasil ditebak.
                  </div>
                )}

                {/* Playback Controls */}
                <div className="flex flex-wrap gap-1.5">
                  <button
                    onClick={() => {
                      clearTimers();
                      setStepIndex(0);
                      setQuizFeedback(null);
                      setShowQuizHintArrow(false);
                    }}
                    className="flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reset
                  </button>
                  <button
                    onClick={() => {
                      clearTimers();
                      setStepIndex((s) => Math.max(0, s - 1));
                      setShowQuizHintArrow(false);
                    }}
                    disabled={stepIndex === 0}
                    className="flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    Prev
                  </button>
                  <button
                    onClick={() => {
                      clearTimers();
                      setStepIndex((s) => Math.min(currentTrap.moves.length, s + 1));
                      setShowQuizHintArrow(false);
                    }}
                    disabled={isTrapComplete}
                    className="flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white cursor-pointer"
                  >
                    Next
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => setIsAutoPlaying((a) => !a)}
                    disabled={isTrapComplete && !isAutoPlaying}
                    className="flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white cursor-pointer"
                  >
                    {isAutoPlaying ? (
                      <>
                        <Pause className="w-3.5 h-3.5" />
                        Stop
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5" />
                        Auto
                      </>
                    )}
                  </button>
                  {quizMode && !isTrapComplete && (
                    <button
                      onClick={() => setShowQuizHintArrow(true)}
                      className="flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-semibold bg-amber-600/25 hover:bg-amber-600/40 border border-amber-500/40 text-amber-200 cursor-pointer"
                    >
                      <Lightbulb className="w-3.5 h-3.5" />
                      Petunjuk
                    </button>
                  )}
                </div>

                {/* Move Notation Chips */}
                <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3 flex flex-col gap-2">
                  <span className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">
                    Urutan Notasi
                  </span>
                  <div className="flex flex-wrap gap-1.5 text-xs font-mono">
                    {currentTrap.moves.map((m, idx) => {
                      const played = idx < stepIndex;
                      const hidden = quizMode && !played;
                      return (
                        <button
                          key={`${currentTrap.id}-${idx}`}
                          onClick={() => {
                            clearTimers();
                            setStepIndex(idx + 1);
                            setShowQuizHintArrow(false);
                          }}
                          className={`px-2 py-0.5 rounded transition cursor-pointer ${
                            played
                              ? 'bg-emerald-700/60 text-emerald-100'
                              : 'bg-slate-800 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {Math.floor(idx / 2) + 1}
                          {idx % 2 === 0 ? '.' : '...'} {hidden ? '???' : m.san}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Continue in Stockfish Coach */}
                <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3 flex flex-col gap-2">
                  <span className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                    Uji Posisi Ini dengan Stockfish Coach
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      onClick={() => {
                        clearTimers();
                        onLaunchInTrainer(currentFen, moveRecords, 'vs-ai', trapSideColor);
                      }}
                      className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                    >
                      <Bot className="w-3.5 h-3.5" />
                      Lawan Stockfish
                    </button>
                    <button
                      onClick={() => {
                        clearTimers();
                        onLaunchInTrainer(currentFen, moveRecords, 'sandbox', trapSideColor);
                      }}
                      className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer"
                    >
                      <Users className="w-3.5 h-3.5" />
                      Analisis Sandbox
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </section>
        </div>
      ) : (
        /* TAB 2: Reference & Cheat Sheet */
        <section className="rounded-2xl bg-slate-900/90 border border-slate-800 p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-white">
                Ringkasan 20 Chess Traps &amp; Cheat Sheet
              </h3>
              <p className="text-xs text-slate-400">
                Siap diunduh sebagai Markdown (.md), dicetak ke PDF, atau langsung dilatih di papan.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={handleDownloadMarkdown}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Unduh Markdown (.md)
              </button>
              <button
                onClick={() => window.print()}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Cetak / PDF
              </button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950/90 border-b border-slate-800 text-slate-400 uppercase">
                <tr>
                  <th className="py-2.5 px-3">#</th>
                  <th className="py-2.5 px-3">Trap</th>
                  <th className="py-2.5 px-3">Sisi</th>
                  <th className="py-2.5 px-3">Opening</th>
                  <th className="py-2.5 px-3">Ide Utama</th>
                  <th className="py-2.5 px-3">Notasi</th>
                  <th className="py-2.5 px-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {CHESS_TRAPS.map((t, idx) => (
                  <tr key={t.id} className="hover:bg-slate-800/40">
                    <td className="py-2.5 px-3 text-slate-500 font-mono">{idx + 1}</td>
                    <td className="py-2.5 px-3 font-bold text-white whitespace-nowrap">
                      {t.name}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${
                          t.side === 'white'
                            ? 'bg-slate-100 text-slate-900'
                            : 'bg-slate-800 text-slate-200 border border-slate-600'
                        }`}
                      >
                        {t.side}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-300 whitespace-nowrap">
                      {t.opening}
                    </td>
                    <td className="py-2.5 px-3 text-slate-300 min-w-[220px]">
                      {t.summary}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-emerald-300 min-w-[240px]">
                      {t.moves.map((m) => m.san).join(' ')}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <button
                        onClick={() => handleSelectTrap(t)}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/40 border border-emerald-500/40 text-emerald-300 font-semibold cursor-pointer"
                      >
                        Latih
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </main>
  );
};
