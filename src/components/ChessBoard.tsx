import React, { useMemo, useState } from 'react';
import { Chess, type PieceSymbol, type Square } from 'chess.js';
import type { EngineLine, PendingPromotion, PlayerColor } from '../types/chess';
import { ChessPieceSvg } from './ChessPieces';

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];

interface ChessBoardProps {
  fen: string;
  orientation: PlayerColor;
  canInteract: boolean;
  allowedColor?: PlayerColor | 'both';
  lastMove?: { from: string; to: string } | null;
  engineLines: EngineLine[];
  showArrows: boolean;
  onMove: (from: string, to: string, promotion?: PieceSymbol) => void;
  compact?: boolean;
}

function squareToCoords(square: string, orientation: PlayerColor): { x: number; y: number } {
  const fileIdx = FILES.indexOf(square[0]);
  const rankIdx = RANKS.indexOf(square[1]);
  const col = orientation === 'w' ? fileIdx : 7 - fileIdx;
  const row = orientation === 'w' ? rankIdx : 7 - rankIdx;
  return { x: col * 100 + 50, y: row * 100 + 50 };
}

export const ChessBoard: React.FC<ChessBoardProps> = ({
  fen,
  orientation,
  canInteract,
  allowedColor = 'both',
  lastMove,
  engineLines,
  showArrows,
  onMove,
  compact = false,
}) => {
  const [selectedSquare, setSelectedSquare] = useState<string | null>(null);
  const [draggedFrom, setDraggedFrom] = useState<string | null>(null);
  const [pendingPromo, setPendingPromo] = useState<PendingPromotion | null>(null);

  const game = useMemo(() => new Chess(fen), [fen]);
  const turn = game.turn();
  const isCheck = game.inCheck();

  const boardSquares = useMemo(() => {
    const files = orientation === 'w' ? FILES : [...FILES].reverse();
    const ranks = orientation === 'w' ? RANKS : [...RANKS].reverse();
    const squares: { sq: Square; isLight: boolean; rankLabel?: string; fileLabel?: string }[] = [];

    ranks.forEach((rank, rIdx) => {
      files.forEach((file, fIdx) => {
        const sq = `${file}${rank}` as Square;
        const fileIndexOrig = FILES.indexOf(file);
        const rankIndexOrig = RANKS.indexOf(rank);
        const isLight = (fileIndexOrig + rankIndexOrig) % 2 === 0;
        squares.push({
          sq,
          isLight,
          rankLabel: fIdx === 0 ? rank : undefined,
          fileLabel: rIdx === 7 ? file : undefined,
        });
      });
    });

    return squares;
  }, [orientation]);

  const legalTargets = useMemo(() => {
    const map = new Map<string, { isCapture: boolean; isPromo: boolean }>();
    if (!selectedSquare) return map;
    const moves = game.moves({ square: selectedSquare as Square, verbose: true });
    for (const m of moves) {
      map.set(m.to, {
        isCapture: Boolean(m.captured) || m.flags.includes('e'),
        isPromo: Boolean(m.promotion),
      });
    }
    return map;
  }, [game, selectedSquare]);

  const canMovePiece = (sq: Square): boolean => {
    if (!canInteract) return false;
    const piece = game.get(sq);
    if (!piece) return false;
    if (piece.color !== turn) return false;
    if (allowedColor !== 'both' && piece.color !== allowedColor) return false;
    return true;
  };

  const attemptMove = (from: string, to: string) => {
    const moves = game.moves({ square: from as Square, verbose: true });
    const matching = moves.filter((m) => m.to === to);
    if (matching.length === 0) return false;

    if (matching.some((m) => m.promotion)) {
      setPendingPromo({ from, to, color: turn });
      setSelectedSquare(null);
      return true;
    }

    onMove(from, to);
    setSelectedSquare(null);
    return true;
  };

  const handleSquareClick = (sq: Square) => {
    if (!canInteract || pendingPromo) return;

    if (selectedSquare) {
      if (selectedSquare === sq) {
        setSelectedSquare(null);
        return;
      }
      if (legalTargets.has(sq)) {
        attemptMove(selectedSquare, sq);
        return;
      }
    }

    if (canMovePiece(sq)) {
      setSelectedSquare(sq);
    } else {
      setSelectedSquare(null);
    }
  };

  const handleDragStart = (e: React.DragEvent, sq: Square) => {
    if (!canMovePiece(sq)) {
      e.preventDefault();
      return;
    }
    setDraggedFrom(sq);
    setSelectedSquare(sq);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', sq);
  };

  const handleDrop = (e: React.DragEvent, targetSq: Square) => {
    e.preventDefault();
    const fromSq = draggedFrom || e.dataTransfer.getData('text/plain');
    setDraggedFrom(null);
    if (!fromSq || fromSq === targetSq) return;
    attemptMove(fromSq, targetSq);
  };

  const arrowsToRender = useMemo(() => {
    if (!showArrows || engineLines.length === 0) return [];
    // Show primary arrow always, secondary if distinct
    return engineLines.slice(0, 3);
  }, [showArrows, engineLines]);

  return (
    <div className="relative w-full aspect-square select-none rounded-xl overflow-hidden shadow-2xl ring-1 ring-slate-700/80">
      {/* 8x8 Grid */}
      <div className="grid grid-cols-8 grid-rows-8 w-full h-full">
        {boardSquares.map(({ sq, isLight, rankLabel, fileLabel }) => {
          const piece = game.get(sq);
          const isSelected = selectedSquare === sq;
          const isLastFrom = lastMove?.from === sq;
          const isLastTo = lastMove?.to === sq;
          const isKingInCheck =
            isCheck && piece?.type === 'k' && piece.color === turn;
          const targetInfo = legalTargets.get(sq);

          const baseColor = isLight ? 'bg-[#e8dcc4]' : 'bg-[#7d945d]';
          const highlightOverlay = isSelected
            ? 'bg-amber-400/55'
            : isLastFrom || isLastTo
              ? 'bg-yellow-300/40'
              : '';

          return (
            <div
              key={sq}
              onClick={() => handleSquareClick(sq)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => handleDrop(e, sq)}
              className={`relative flex items-center justify-center touch-manipulation ${baseColor} ${
                canInteract ? 'cursor-pointer' : 'cursor-default'
              }`}
            >
              {/* Last move / Selection overlay */}
              {highlightOverlay && (
                <div className={`absolute inset-0 ${highlightOverlay} pointer-events-none`} />
              )}

              {/* Check glow */}
              {isKingInCheck && (
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    background:
                      'radial-gradient(circle, rgba(239,68,68,0.85) 0%, rgba(220,38,38,0.45) 55%, transparent 80%)',
                  }}
                />
              )}

              {/* Coordinates */}
              {rankLabel && (
                <span
                  className={`absolute top-0.5 left-1 font-mono font-bold pointer-events-none leading-none ${
                    compact ? 'text-[8px]' : 'text-[10px]'
                  } ${isLight ? 'text-[#5b6f42]' : 'text-[#e8dcc4]'}`}
                >
                  {rankLabel}
                </span>
              )}
              {fileLabel && (
                <span
                  className={`absolute bottom-0.5 right-1 font-mono font-bold pointer-events-none leading-none ${
                    compact ? 'text-[8px]' : 'text-[10px]'
                  } ${isLight ? 'text-[#5b6f42]' : 'text-[#e8dcc4]'}`}
                >
                  {fileLabel}
                </span>
              )}

              {/* Piece */}
              {piece && (
                <div
                  draggable={canMovePiece(sq)}
                  onDragStart={(e) => handleDragStart(e, sq)}
                  onDragEnd={() => setDraggedFrom(null)}
                  className={`relative z-10 w-[86%] h-[86%] transition-transform duration-100 ${
                    canMovePiece(sq) ? 'hover:scale-105 active:scale-95 cursor-grab active:cursor-grabbing' : ''
                  }`}
                >
                  <ChessPieceSvg type={piece.type} color={piece.color} />
                </div>
              )}

              {/* Legal move hints */}
              {targetInfo && !targetInfo.isCapture && (
                <div className="absolute z-20 w-[28%] h-[28%] rounded-full bg-slate-900/35 pointer-events-none" />
              )}
              {targetInfo && targetInfo.isCapture && (
                <div className="absolute z-20 inset-[6%] rounded-full border-[4px] border-slate-900/35 pointer-events-none" />
              )}
            </div>
          );
        })}
      </div>

      {/* SVG Arrows Overlay for Stockfish Recommendations */}
      {arrowsToRender.length > 0 && (
        <svg
          viewBox="0 0 800 800"
          className="absolute inset-0 w-full h-full pointer-events-none z-20"
        >
          <defs>
            <marker
              id="arrow-best"
              markerWidth="4"
              markerHeight="4"
              refX="2.5"
              refY="2"
              orient="auto"
            >
              <polygon points="0 0, 4 2, 0 4" fill="#10b981" />
            </marker>
            <marker
              id="arrow-alt"
              markerWidth="4"
              markerHeight="4"
              refX="2.5"
              refY="2"
              orient="auto"
            >
              <polygon points="0 0, 4 2, 0 4" fill="#38bdf8" />
            </marker>
            <marker
              id="arrow-third"
              markerWidth="4"
              markerHeight="4"
              refX="2.5"
              refY="2"
              orient="auto"
            >
              <polygon points="0 0, 4 2, 0 4" fill="#f59e0b" />
            </marker>
          </defs>

          {[...arrowsToRender].reverse().map((line) => {
            if (!line.from || !line.to) return null;
            const start = squareToCoords(line.from, orientation);
            const end = squareToCoords(line.to, orientation);
            const dx = end.x - start.x;
            const dy = end.y - start.y;
            const len = Math.hypot(dx, dy);
            if (len === 0) return null;

            // Trim end slightly so arrowhead sits cleanly inside target square
            const shorten = 22;
            const ex = end.x - (dx / len) * shorten;
            const ey = end.y - (dy / len) * shorten;

            const isPrimary = line.multipv === 1;
            const isSecond = line.multipv === 2;
            const color = isPrimary
              ? 'rgba(16, 185, 129, 0.88)'
              : isSecond
                ? 'rgba(56, 189, 248, 0.55)'
                : 'rgba(245, 158, 11, 0.45)';
            const markerId = isPrimary
              ? 'url(#arrow-best)'
              : isSecond
                ? 'url(#arrow-alt)'
                : 'url(#arrow-third)';

            return (
              <line
                key={`${line.multipv}-${line.bestMoveUci}`}
                x1={start.x}
                y1={start.y}
                x2={ex}
                y2={ey}
                stroke={color}
                strokeWidth={isPrimary ? 16 : 11}
                strokeLinecap="round"
                markerEnd={markerId}
              />
            );
          })}
        </svg>
      )}

      {/* Promotion Picker Modal */}
      {pendingPromo && (
        <div className="absolute inset-0 z-30 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center">
          <div className="bg-slate-900 border border-slate-700 rounded-xl p-3 shadow-2xl flex flex-col items-center gap-2">
            <span className="text-xs font-semibold text-slate-300">
              Pilih Promosi Bidak
            </span>
            <div className="flex gap-2">
              {(['q', 'r', 'b', 'n'] as PieceSymbol[]).map((p) => (
                <button
                  key={p}
                  onClick={() => {
                    onMove(pendingPromo.from, pendingPromo.to, p);
                    setPendingPromo(null);
                  }}
                  className="w-12 h-12 rounded-lg bg-slate-800 hover:bg-emerald-600/30 border border-slate-600 hover:border-emerald-400 p-1.5 transition cursor-pointer"
                >
                  <ChessPieceSvg type={p} color={pendingPromo.color} />
                </button>
              ))}
            </div>
            <button
              onClick={() => setPendingPromo(null)}
              className="text-[11px] text-slate-400 hover:text-slate-200 cursor-pointer"
            >
              Batal
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
