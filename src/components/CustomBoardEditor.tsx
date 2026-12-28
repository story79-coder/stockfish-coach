import React, { useMemo, useState } from 'react';
import { Chess, validateFen, type Color, type PieceSymbol, type Square } from 'chess.js';
import {
  AlertCircle,
  Bot,
  Camera,
  CheckCircle2,
  Crown,
  Eraser,
  FlipVertical2,
  Hand,
  RotateCcw,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import type { PlayerColor } from '../types/chess';
import { CameraBoardScannerModal } from './CameraBoardScannerModal';
import { ChessPieceSvg } from './ChessPieces';

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];

type BoardMap = Record<string, { type: PieceSymbol; color: Color }>;
type ToolSelection =
  | { kind: 'move' }
  | { kind: 'erase' }
  | { kind: 'piece'; type: PieceSymbol; color: Color };

const WHITE_PIECES: PieceSymbol[] = ['k', 'q', 'r', 'b', 'n', 'p'];
const BLACK_PIECES: PieceSymbol[] = ['k', 'q', 'r', 'b', 'n', 'p'];

const PIECE_LABEL_ID: Record<PieceSymbol, string> = {
  k: 'Raja',
  q: 'Menteri',
  r: 'Benteng',
  b: 'Gajah',
  n: 'Kuda',
  p: 'Pion',
};

function fenToBoardMap(fen: string): BoardMap {
  const map: BoardMap = {};
  try {
    const g = new Chess(fen);
    for (const rank of RANKS) {
      for (const file of FILES) {
        const sq = `${file}${rank}` as Square;
        const p = g.get(sq);
        if (p) {
          map[sq] = { type: p.type, color: p.color };
        }
      }
    }
  } catch {
    // Fallback empty
  }
  return map;
}

function boardMapToFen(
  board: BoardMap,
  turn: PlayerColor,
  castling: { wk: boolean; wq: boolean; bk: boolean; bq: boolean }
): string {
  const rows: string[] = [];
  for (const rank of RANKS) {
    let row = '';
    let empty = 0;
    for (const file of FILES) {
      const sq = `${file}${rank}`;
      const p = board[sq];
      if (!p) {
        empty += 1;
      } else {
        if (empty > 0) {
          row += String(empty);
          empty = 0;
        }
        row += p.color === 'w' ? p.type.toUpperCase() : p.type.toLowerCase();
      }
    }
    if (empty > 0) row += String(empty);
    rows.push(row);
  }

  let castleStr = '';
  if (castling.wk && board['e1']?.type === 'k' && board['e1']?.color === 'w' && board['h1']?.type === 'r' && board['h1']?.color === 'w') {
    castleStr += 'K';
  }
  if (castling.wq && board['e1']?.type === 'k' && board['e1']?.color === 'w' && board['a1']?.type === 'r' && board['a1']?.color === 'w') {
    castleStr += 'Q';
  }
  if (castling.bk && board['e8']?.type === 'k' && board['e8']?.color === 'b' && board['h8']?.type === 'r' && board['h8']?.color === 'b') {
    castleStr += 'k';
  }
  if (castling.bq && board['e8']?.type === 'k' && board['e8']?.color === 'b' && board['a8']?.type === 'r' && board['a8']?.color === 'b') {
    castleStr += 'q';
  }
  if (!castleStr) castleStr = '-';

  return `${rows.join('/')} ${turn} ${castleStr} - 0 1`;
}

function validateCustomBoard(
  board: BoardMap,
  fen: string,
  turn: PlayerColor
): { valid: boolean; message: string } {
  let wKings = 0;
  let bKings = 0;
  let wKingSq: Square | null = null;
  let bKingSq: Square | null = null;
  let invalidPawn = false;

  for (const [sq, p] of Object.entries(board)) {
    if (p.type === 'k') {
      if (p.color === 'w') {
        wKings += 1;
        wKingSq = sq as Square;
      } else {
        bKings += 1;
        bKingSq = sq as Square;
      }
    }
    if (p.type === 'p' && (sq[1] === '1' || sq[1] === '8')) {
      invalidPawn = true;
    }
  }

  if (wKings !== 1 || bKings !== 1) {
    return {
      valid: false,
      message: `Harus ada tepat 1 Raja Putih (${wKings}/1) dan 1 Raja Hitam (${bKings}/1).`,
    };
  }
  if (invalidPawn) {
    return {
      valid: false,
      message: 'Pion tidak boleh ditempatkan di baris 1 atau baris 8.',
    };
  }

  const check = validateFen(fen);
  if (!check.ok) {
    return {
      valid: false,
      message: check.error || 'Susunan posisi tidak valid.',
    };
  }

  try {
    const g = new Chess(fen);
    const enemyKingSq = turn === 'w' ? bKingSq : wKingSq;
    if (enemyKingSq && g.isAttacked(enemyKingSq, turn)) {
      return {
        valid: false,
        message: `Raja ${turn === 'w' ? 'Hitam' : 'Putih'} sedang dalam skak padahal bukan gilirannya.`,
      };
    }
  } catch {
    return {
      valid: false,
      message: 'Posisi catur tidak dapat dimuat oleh engine.',
    };
  }

  return {
    valid: true,
    message: 'Skenario valid dan siap dimainkan / dianalisis Stockfish.',
  };
}

export interface InitialScanData {
  board: BoardMap;
  turn: PlayerColor;
  bottomColor: PlayerColor;
  referenceDataUrl: string;
  summary: string;
}

interface CustomBoardEditorProps {
  initialFen: string;
  initialOrientation: PlayerColor;
  initialScan?: InitialScanData | null;
  onStartScenario: (fen: string, targetMode: 'vs-ai' | 'sandbox', aiSideChoice: PlayerColor) => void;
  onCancel: () => void;
}

export const CustomBoardEditor: React.FC<CustomBoardEditorProps> = ({
  initialFen,
  initialOrientation,
  initialScan = null,
  onStartScenario,
  onCancel,
}) => {
  const [board, setBoard] = useState<BoardMap>(() =>
    initialScan ? initialScan.board : fenToBoardMap(initialFen)
  );
  const [turn, setTurn] = useState<PlayerColor>(() =>
    initialScan ? initialScan.turn : initialFen.split(' ')[1] === 'b' ? 'b' : 'w'
  );
  const [aiPlayerSide, setAiPlayerSide] = useState<PlayerColor>(() =>
    initialScan ? initialScan.turn : initialFen.split(' ')[1] === 'b' ? 'b' : 'w'
  );
  const [orientation, setOrientation] = useState<PlayerColor>(
    initialScan ? initialScan.bottomColor : initialOrientation
  );
  const [showScanner, setShowScanner] = useState(false);
  const [scanReference, setScanReference] = useState<{
    url: string;
    summary: string;
  } | null>(
    initialScan
      ? { url: initialScan.referenceDataUrl, summary: initialScan.summary }
      : null
  );
  const [tool, setTool] = useState<ToolSelection>({
    kind: 'piece',
    type: 'p',
    color: 'w',
  });
  const [selectedMoveSquare, setSelectedMoveSquare] = useState<string | null>(null);
  const [castling, setCastling] = useState({
    wk: true,
    wq: true,
    bk: true,
    bq: true,
  });

  const fen = useMemo(
    () => boardMapToFen(board, turn, castling),
    [board, turn, castling]
  );

  const validation = useMemo(
    () => validateCustomBoard(board, fen, turn),
    [board, fen, turn]
  );

  const boardSquares = useMemo(() => {
    const files = orientation === 'w' ? FILES : [...FILES].reverse();
    const ranks = orientation === 'w' ? RANKS : [...RANKS].reverse();
    const list: { sq: Square; isLight: boolean; rankLabel?: string; fileLabel?: string }[] = [];
    ranks.forEach((rank, rIdx) => {
      files.forEach((file, fIdx) => {
        const sq = `${file}${rank}` as Square;
        const origF = FILES.indexOf(file);
        const origR = RANKS.indexOf(rank);
        const isLight = (origF + origR) % 2 === 0;
        list.push({
          sq,
          isLight,
          rankLabel: fIdx === 0 ? rank : undefined,
          fileLabel: rIdx === 7 ? file : undefined,
        });
      });
    });
    return list;
  }, [orientation]);

  const placePiece = (sq: string, type: PieceSymbol, color: Color) => {
    setBoard((prev) => {
      const next = { ...prev };
      // Keep only 1 king of each color automatically for smoother UX
      if (type === 'k') {
        for (const [kSq, piece] of Object.entries(next)) {
          if (piece.type === 'k' && piece.color === color && kSq !== sq) {
            delete next[kSq];
          }
        }
      }
      next[sq] = { type, color };
      return next;
    });
  };

  const handleSquareClick = (sq: Square) => {
    if (tool.kind === 'erase') {
      setBoard((prev) => {
        if (!prev[sq]) return prev;
        const next = { ...prev };
        delete next[sq];
        return next;
      });
      return;
    }

    if (tool.kind === 'move') {
      if (selectedMoveSquare) {
        if (selectedMoveSquare === sq) {
          setSelectedMoveSquare(null);
          return;
        }
        setBoard((prev) => {
          const moving = prev[selectedMoveSquare];
          if (!moving) return prev;
          const next = { ...prev };
          delete next[selectedMoveSquare];
          next[sq] = moving;
          return next;
        });
        setSelectedMoveSquare(null);
      } else if (board[sq]) {
        setSelectedMoveSquare(sq);
      }
      return;
    }

    if (tool.kind === 'piece') {
      const existing = board[sq];
      if (existing && existing.type === tool.type && existing.color === tool.color) {
        // Toggle off if clicking the same piece again
        setBoard((prev) => {
          const next = { ...prev };
          delete next[sq];
          return next;
        });
      } else {
        placePiece(sq, tool.type, tool.color);
      }
    }
  };

  const handleSquareRightClick = (e: React.MouseEvent, sq: Square) => {
    e.preventDefault();
    setBoard((prev) => {
      if (!prev[sq]) return prev;
      const next = { ...prev };
      delete next[sq];
      return next;
    });
  };

  const handleDropOnSquare = (e: React.DragEvent, targetSq: Square) => {
    e.preventDefault();
    const payload = e.dataTransfer.getData('text/plain');
    if (!payload) return;

    if (payload.startsWith('palette:')) {
      const [, color, type] = payload.split(':') as [string, Color, PieceSymbol];
      placePiece(targetSq, type, color);
      return;
    }

    if (payload.startsWith('board:')) {
      const fromSq = payload.slice(6);
      if (fromSq === targetSq) return;
      setBoard((prev) => {
        const moving = prev[fromSq];
        if (!moving) return prev;
        const next = { ...prev };
        delete next[fromSq];
        next[targetSq] = moving;
        return next;
      });
      setSelectedMoveSquare(null);
    }
  };

  const handleTurnSelect = (nextTurn: PlayerColor) => {
    setTurn(nextTurn);
    setAiPlayerSide(nextTurn);
  };

  return (
    <main className="flex-1 max-w-7xl w-full mx-auto px-2.5 sm:px-4 py-2 sm:py-3.5 grid grid-cols-1 sm:grid-cols-12 gap-3 sm:gap-4 lg:gap-6 items-start">
      {/* Left/Center: Interactive Editor Board */}
      <section className="sm:col-span-7 flex flex-col gap-2 sm:sticky sm:top-3 lg:top-20">
        <div className="flex flex-wrap items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-900/90 border border-slate-800">
          <div>
            <h2 className="text-xs sm:text-sm font-bold text-white flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-400" />
              Editor Posisi Custom
            </h2>
            <p className="text-[11px] text-slate-400 hidden md:block">
              Pilih bidak di palet lalu tap/seret ke papan (tap bidak sama untuk hapus).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <button
              onClick={() => setShowScanner(true)}
              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-[11px] sm:text-xs font-semibold text-white cursor-pointer touch-manipulation"
              title="Buka kamera atau upload screenshot untuk meniru posisi catur"
            >
              <Camera className="w-3.5 h-3.5" />
              Scan
            </button>
            <button
              onClick={() => {
                setBoard({});
                setSelectedMoveSquare(null);
              }}
              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-600/20 hover:bg-rose-600/35 border border-rose-500/40 text-[11px] sm:text-xs font-semibold text-rose-200 cursor-pointer touch-manipulation"
              title="Kosongkan seluruh 64 petak papan catur"
            >
              <Trash2 className="w-3.5 h-3.5 text-rose-400" />
              Kosongkan
            </button>
            <button
              onClick={() => setOrientation((o) => (o === 'w' ? 'b' : 'w'))}
              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] sm:text-xs text-slate-200 cursor-pointer touch-manipulation"
            >
              <FlipVertical2 className="w-3.5 h-3.5" />
              Putar
            </button>
            <button
              onClick={onCancel}
              className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] sm:text-xs text-slate-300 cursor-pointer touch-manipulation"
            >
              Kembali
            </button>
          </div>
        </div>

        {scanReference && (
          <div className="rounded-xl bg-slate-900/90 border border-emerald-500/35 p-2.5 flex items-center gap-3">
            <img
              src={scanReference.url}
              alt="Foto scan referensi"
              className="w-16 h-16 rounded-lg object-cover border border-slate-700 shrink-0"
            />
            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold text-emerald-300">
                Hasil Scan Foto / Screenshot
              </p>
              <p className="text-[11px] text-slate-300 leading-snug">
                {scanReference.summary}
              </p>
            </div>
            <button
              onClick={() => setScanReference(null)}
              className="text-[11px] text-slate-400 hover:text-slate-200 cursor-pointer shrink-0"
            >
              Tutup
            </button>
          </div>
        )}

        {/* 8x8 Editor Grid */}
        <div className="w-full max-w-[min(100%,330px,40dvh)] sm:max-w-[min(100%,410px,56dvh)] md:max-w-[min(100%,460px,58dvh)] lg:max-w-[min(100%,540px,64dvh)] mx-auto sm:mx-0">
          <div className="relative w-full aspect-square select-none rounded-xl overflow-hidden shadow-2xl ring-2 ring-amber-500/40">
            <div className="grid grid-cols-8 grid-rows-8 w-full h-full">
              {boardSquares.map(({ sq, isLight, rankLabel, fileLabel }) => {
                const piece = board[sq];
                const isSelected = selectedMoveSquare === sq;
                const baseColor = isLight ? 'bg-[#e8dcc4]' : 'bg-[#7d945d]';

                return (
                  <div
                    key={sq}
                    onClick={() => handleSquareClick(sq)}
                    onContextMenu={(e) => handleSquareRightClick(e, sq)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => handleDropOnSquare(e, sq)}
                    className={`relative flex items-center justify-center cursor-pointer touch-manipulation ${baseColor}`}
                  >
                    {isSelected && (
                      <div className="absolute inset-0 bg-amber-400/60 pointer-events-none" />
                    )}

                    {rankLabel && (
                      <span
                        className={`absolute top-0.5 left-1 font-mono font-bold text-[10px] pointer-events-none leading-none ${
                          isLight ? 'text-[#5b6f42]' : 'text-[#e8dcc4]'
                        }`}
                      >
                        {rankLabel}
                      </span>
                    )}
                    {fileLabel && (
                      <span
                        className={`absolute bottom-0.5 right-1 font-mono font-bold text-[10px] pointer-events-none leading-none ${
                          isLight ? 'text-[#5b6f42]' : 'text-[#e8dcc4]'
                        }`}
                      >
                        {fileLabel}
                      </span>
                    )}

                    {piece && (
                      <div
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', `board:${sq}`);
                        }}
                        className="relative z-10 w-[86%] h-[86%] hover:scale-105 transition-transform cursor-grab active:cursor-grabbing"
                      >
                        <ChessPieceSvg type={piece.type} color={piece.color} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Right Column: Piece Palette, Turn Selector & Launch Actions */}
      <aside className="sm:col-span-5 flex flex-col gap-2.5">
        {/* Piece Palette Card */}
        <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-2.5 sm:p-3 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-1.5">
            <div>
              <h3 className="text-xs font-bold text-white">Palet Bidak &amp; Alat</h3>
              <p className="text-[10px] text-emerald-300 font-medium">
                {tool.kind === 'move'
                  ? 'Tap: Geser Bidak'
                  : tool.kind === 'erase'
                    ? 'Tap: Hapus Bidak'
                    : `Tap: ${PIECE_LABEL_ID[tool.type]} ${tool.color === 'w' ? 'Putih' : 'Hitam'}`}
              </p>
            </div>
            <div className="flex items-center gap-1">
              <button
                onClick={() => {
                  setTool({ kind: 'move' });
                  setSelectedMoveSquare(null);
                }}
                className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer touch-manipulation ${
                  tool.kind === 'move'
                    ? 'bg-sky-500/20 border-sky-500/50 text-sky-300'
                    : 'bg-slate-800 border-slate-700 text-slate-300'
                }`}
              >
                <Hand className="w-3 h-3" />
                Geser
              </button>
              <button
                onClick={() => {
                  setTool({ kind: 'erase' });
                  setSelectedMoveSquare(null);
                }}
                className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer touch-manipulation ${
                  tool.kind === 'erase'
                    ? 'bg-rose-500/20 border-rose-500/50 text-rose-300'
                    : 'bg-slate-800 border-slate-700 text-slate-300'
                }`}
              >
                <Eraser className="w-3 h-3" />
                Hapus
              </button>
            </div>
          </div>

          {/* White Pieces */}
          <div className="flex flex-col gap-1">
            <span className="text-[10px] font-semibold text-slate-400">
              Bidak Putih
            </span>
            <div className="grid grid-cols-6 gap-1">
              {WHITE_PIECES.map((type) => {
                const active =
                  tool.kind === 'piece' && tool.color === 'w' && tool.type === type;
                return (
                  <button
                    key={`w-${type}`}
                    draggable
                    onDragStart={(e) => {
                      setTool({ kind: 'piece', type, color: 'w' });
                      e.dataTransfer.effectAllowed = 'copy';
                      e.dataTransfer.setData('text/plain', `palette:w:${type}`);
                    }}
                    onClick={() => {
                      setTool({ kind: 'piece', type, color: 'w' });
                      setSelectedMoveSquare(null);
                    }}
                    title={`${PIECE_LABEL_ID[type]} Putih`}
                    className={`h-9 sm:h-10 rounded-lg p-1 border transition cursor-pointer touch-manipulation flex items-center justify-center ${
                      active
                        ? 'bg-emerald-500/25 border-emerald-400 ring-1 ring-emerald-400/50'
                        : 'bg-slate-800/80 border-slate-700 hover:border-slate-500'
                    }`}
                  >
                    <div className="w-7 h-7 sm:w-8 sm:h-8">
                      <ChessPieceSvg type={type} color="w" />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Black Pieces */}
          <div className="flex flex-col gap-1">
            <span className="text-[10px] font-semibold text-slate-400">
              Bidak Hitam
            </span>
            <div className="grid grid-cols-6 gap-1">
              {BLACK_PIECES.map((type) => {
                const active =
                  tool.kind === 'piece' && tool.color === 'b' && tool.type === type;
                return (
                  <button
                    key={`b-${type}`}
                    draggable
                    onDragStart={(e) => {
                      setTool({ kind: 'piece', type, color: 'b' });
                      e.dataTransfer.effectAllowed = 'copy';
                      e.dataTransfer.setData('text/plain', `palette:b:${type}`);
                    }}
                    onClick={() => {
                      setTool({ kind: 'piece', type, color: 'b' });
                      setSelectedMoveSquare(null);
                    }}
                    title={`${PIECE_LABEL_ID[type]} Hitam`}
                    className={`h-9 sm:h-10 rounded-lg p-1 border transition cursor-pointer touch-manipulation flex items-center justify-center ${
                      active
                        ? 'bg-emerald-500/25 border-emerald-400 ring-1 ring-emerald-400/50'
                        : 'bg-slate-800/80 border-slate-700 hover:border-slate-500'
                    }`}
                  >
                    <div className="w-7 h-7 sm:w-8 sm:h-8">
                      <ChessPieceSvg type={type} color="b" />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Quick Board Setup Helpers */}
          <div className="grid grid-cols-3 gap-1 pt-1 border-t border-slate-800">
            <button
              onClick={() =>
                setBoard({
                  e1: { type: 'k', color: 'w' },
                  e8: { type: 'k', color: 'b' },
                })
              }
              className="flex items-center justify-center gap-1 py-1 px-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-[10px] sm:text-[11px] text-slate-200 cursor-pointer touch-manipulation"
            >
              <Crown className="w-3 h-3 text-amber-400 shrink-0" />
              2 Raja
            </button>
            <button
              onClick={() => setBoard({})}
              className="flex items-center justify-center gap-1 py-1 px-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-[10px] sm:text-[11px] text-slate-200 cursor-pointer touch-manipulation"
            >
              <Trash2 className="w-3 h-3 text-rose-400 shrink-0" />
              Kosongkan
            </button>
            <button
              onClick={() =>
                setBoard(
                  fenToBoardMap('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')
                )
              }
              className="flex items-center justify-center gap-1 py-1 px-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-[10px] sm:text-[11px] text-slate-200 cursor-pointer touch-manipulation"
            >
              <RotateCcw className="w-3 h-3 shrink-0" />
              Awal
            </button>
          </div>
        </div>

        {/* Turn & Castling Card */}
        <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-2.5 sm:p-3 flex flex-col gap-2">
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-bold text-white">
              Siapa yang Jalan Duluan?
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => handleTurnSelect('w')}
                className={`flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-bold border transition cursor-pointer ${
                  turn === 'w'
                    ? 'bg-slate-100 text-slate-900 border-white shadow'
                    : 'bg-slate-950/70 text-slate-400 border-slate-800 hover:text-slate-200'
                }`}
              >
                <span className="w-3 h-3 rounded-full bg-white border border-slate-400" />
                Putih Jalan
              </button>
              <button
                onClick={() => handleTurnSelect('b')}
                className={`flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-bold border transition cursor-pointer ${
                  turn === 'b'
                    ? 'bg-slate-700 text-white border-slate-500 shadow'
                    : 'bg-slate-950/70 text-slate-400 border-slate-800 hover:text-slate-200'
                }`}
              >
                <span className="w-3 h-3 rounded-full bg-slate-950 border border-slate-400" />
                Hitam Jalan
              </button>
            </div>
          </div>

          {/* Castling Rights */}
          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] font-semibold text-slate-400">
              Hak Rokade (Opsional)
            </span>
            <div className="grid grid-cols-2 gap-1.5 text-[11px] text-slate-300">
              <label className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-950/70 border border-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={castling.wk}
                  onChange={(e) => setCastling((c) => ({ ...c, wk: e.target.checked }))}
                  className="accent-emerald-500"
                />
                Putih O-O (Kanan)
              </label>
              <label className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-950/70 border border-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={castling.wq}
                  onChange={(e) => setCastling((c) => ({ ...c, wq: e.target.checked }))}
                  className="accent-emerald-500"
                />
                Putih O-O-O (Kiri)
              </label>
              <label className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-950/70 border border-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={castling.bk}
                  onChange={(e) => setCastling((c) => ({ ...c, bk: e.target.checked }))}
                  className="accent-emerald-500"
                />
                Hitam o-o (Kanan)
              </label>
              <label className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-950/70 border border-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={castling.bq}
                  onChange={(e) => setCastling((c) => ({ ...c, bq: e.target.checked }))}
                  className="accent-emerald-500"
                />
                Hitam o-o-o (Kiri)
              </label>
            </div>
          </div>

          {/* Player Side for vs AI */}
          <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800 text-xs">
            <span className="text-slate-300">Jika main vs Stockfish, Anda pegang:</span>
            <div className="flex rounded-lg bg-slate-950 p-0.5 border border-slate-800">
              <button
                onClick={() => setAiPlayerSide('w')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                  aiPlayerSide === 'w' ? 'bg-slate-100 text-slate-900' : 'text-slate-400'
                }`}
              >
                Putih
              </button>
              <button
                onClick={() => setAiPlayerSide('b')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                  aiPlayerSide === 'b' ? 'bg-slate-700 text-white' : 'text-slate-400'
                }`}
              >
                Hitam
              </button>
            </div>
          </div>
        </div>

        {/* Validation & Launch Card */}
        <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-2.5 sm:p-3 flex flex-col gap-2">
          <div
            className={`rounded-xl border px-3 py-2 flex items-start gap-2 text-xs ${
              validation.valid
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-rose-500/15 border-rose-500/40 text-rose-300'
            }`}
          >
            {validation.valid ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span>{validation.message}</span>
          </div>

          <div className="text-[10px] font-mono text-slate-400 bg-slate-950/80 border border-slate-800 rounded-lg px-2.5 py-1.5 break-all">
            FEN: {fen}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              disabled={!validation.valid}
              onClick={() => onStartScenario(fen, 'vs-ai', aiPlayerSide)}
              className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-bold shadow cursor-pointer"
            >
              <Bot className="w-4 h-4" />
              Main vs Stockfish
            </button>
            <button
              disabled={!validation.valid}
              onClick={() => onStartScenario(fen, 'sandbox', turn)}
              className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-bold shadow cursor-pointer"
            >
              <Users className="w-4 h-4" />
              Analisis di Sandbox
            </button>
          </div>
        </div>
      </aside>

      {showScanner && (
        <CameraBoardScannerModal
          onApplyDetectedBoard={(detected, nextTurn, bottomCol, refUrl, summary) => {
            setBoard(detected);
            setTurn(nextTurn);
            setAiPlayerSide(nextTurn);
            setOrientation(bottomCol);
            setScanReference({ url: refUrl, summary });
            setShowScanner(false);
          }}
          onClose={() => setShowScanner(false)}
        />
      )}
    </main>
  );
};
