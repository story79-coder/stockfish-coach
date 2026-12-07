import React from 'react';
import type { PieceSymbol } from 'chess.js';
import {
  Sparkles,
  RotateCcw,
  Undo2,
  FlipVertical2,
  X,
  Play,
  Eye,
  EyeOff,
} from 'lucide-react';
import type { EngineLine, EvalScore, GameMode, PlayerColor } from '../types/chess';
import { formatEval } from '../engine/stockfishService';
import { ChessBoard } from './ChessBoard';
import { EvalBar } from './EvalBar';

interface PipWindowContentProps {
  fen: string;
  turn: PlayerColor;
  orientation: PlayerColor;
  gameMode: GameMode;
  playerColor: PlayerColor;
  skillLevel: number;
  targetAccuracy: number;
  isAiThinking: boolean;
  isAnalyzing: boolean;
  canInteract: boolean;
  lastMove?: { from: string; to: string } | null;
  engineLines: EngineLine[];
  currentEval?: EvalScore;
  showArrows: boolean;
  autoRecommend: boolean;
  gameOverText?: string;
  isInPageFloating?: boolean;
  onMove: (from: string, to: string, promotion?: PieceSymbol) => void;
  onPlayBestMove: () => void;
  onRequestHint: () => void;
  onToggleAutoRecommend: () => void;
  onToggleArrows: () => void;
  onUndo: () => void;
  onReset: () => void;
  onFlip: () => void;
  onClosePip: () => void;
}

export const PipWindowContent: React.FC<PipWindowContentProps> = ({
  fen,
  turn,
  orientation,
  gameMode,
  playerColor,
  skillLevel,
  targetAccuracy,
  isAiThinking,
  isAnalyzing,
  canInteract,
  lastMove,
  engineLines,
  currentEval,
  showArrows,
  autoRecommend,
  gameOverText,
  isInPageFloating = false,
  onMove,
  onPlayBestMove,
  onRequestHint,
  onToggleAutoRecommend,
  onToggleArrows,
  onUndo,
  onReset,
  onFlip,
  onClosePip,
}) => {
  const bestLine = engineLines[0];

  return (
    <div className="flex flex-col h-full w-full bg-slate-950 text-slate-100 p-2.5 gap-2 select-none">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 pb-1 border-b border-slate-800">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="inline-block w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
          <span className="text-xs font-bold tracking-tight truncate">
            Stockfish Coach PiP
          </span>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700 shrink-0">
            {gameMode === 'sandbox'
              ? `Sandbox • Lv.${skillLevel} (${targetAccuracy}%)`
              : `vs AI Lv.${skillLevel} (${targetAccuracy}%)`}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={onFlip}
            title="Putar Papan"
            className="p-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
          >
            <FlipVertical2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onClosePip}
            title={isInPageFloating ? 'Tutup Mini Window' : 'Tutup PiP'}
            className="p-1 rounded-md bg-slate-800 hover:bg-rose-600/80 text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Recommendation Callout */}
      <div className="rounded-lg bg-slate-900/95 border border-emerald-500/30 px-2.5 py-2 flex flex-col gap-1">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <span
              className={`inline-block w-2.5 h-2.5 rounded-full border ${
                turn === 'w'
                  ? 'bg-white border-slate-400'
                  : 'bg-slate-900 border-slate-400'
              }`}
            />
            <span className="text-[11px] font-medium text-slate-300">
              {gameOverText
                ? gameOverText
                : isAiThinking
                  ? 'Stockfish berpikir...'
                  : `Giliran ${turn === 'w' ? 'Putih' : 'Hitam'}`}
            </span>
          </div>
          <span className="font-mono text-xs font-bold px-1.5 py-0.5 rounded bg-slate-800 text-emerald-300">
            {formatEval(currentEval)}
          </span>
        </div>

        {bestLine ? (
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-slate-400">Rekomendasi:</span>
                <span className="font-mono text-sm font-bold text-emerald-400">
                  {bestLine.bestMoveSan}
                </span>
                <span className="text-[10px] font-mono text-slate-400">
                  ({bestLine.from}→{bestLine.to})
                </span>
              </div>
              <p className="text-[11px] text-slate-300 truncate">
                {bestLine.explanation}
              </p>
            </div>
            {canInteract && (
              <button
                onClick={onPlayBestMove}
                title="Jalankan langkah rekomendasi"
                className="shrink-0 flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold cursor-pointer"
              >
                <Play className="w-3 h-3" />
                Jalankan
              </button>
            )}
          </div>
        ) : (
          <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
            <span>
              {isAnalyzing
                ? 'Menganalisis posisi terbaik...'
                : 'Klik Saran (Hint) untuk rekomendasi Stockfish.'}
            </span>
          </div>
        )}
      </div>

      {/* Board + Eval Bar */}
      <div className="flex items-stretch justify-center gap-2 flex-1 min-h-0">
        <EvalBar score={currentEval} orientation={orientation} compact />
        <div className="w-full max-w-[320px] aspect-square self-center">
          <ChessBoard
            fen={fen}
            orientation={orientation}
            canInteract={canInteract}
            allowedColor={gameMode === 'sandbox' ? 'both' : playerColor}
            lastMove={lastMove}
            engineLines={engineLines}
            showArrows={showArrows}
            onMove={onMove}
            compact
          />
        </div>
      </div>

      {/* Top 3 Candidates */}
      {engineLines.length > 0 && (
        <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
          {engineLines.slice(0, 3).map((line) => (
            <div
              key={line.multipv}
              className={`flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-mono shrink-0 ${
                line.multipv === 1
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-slate-900 border-slate-800 text-slate-300'
              }`}
            >
              <span className="text-slate-400">{line.multipv}.</span>
              <span className="font-bold">{line.bestMoveSan}</span>
              <span className="text-[10px] text-slate-400">
                {formatEval(line.score)}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Quick Actions */}
      <div className="grid grid-cols-5 gap-1.5 pt-1 border-t border-slate-800">
        <button
          onClick={onRequestHint}
          className="col-span-2 flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
        >
          <Sparkles className="w-3.5 h-3.5" />
          Saran
        </button>
        <button
          onClick={onToggleAutoRecommend}
          title="Auto Saran"
          className={`py-1.5 px-2 rounded-lg text-xs font-semibold border cursor-pointer ${
            autoRecommend
              ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-300'
              : 'bg-slate-900 border-slate-700 text-slate-400'
          }`}
        >
          Auto
        </button>
        <button
          onClick={onToggleArrows}
          title="Tampilkan Panah"
          className="flex items-center justify-center py-1.5 px-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 cursor-pointer"
        >
          {showArrows ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
        </button>
        <div className="flex gap-1">
          <button
            onClick={onUndo}
            title="Undo"
            className="flex-1 flex items-center justify-center py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onReset}
            title="Reset"
            className="flex-1 flex items-center justify-center py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
