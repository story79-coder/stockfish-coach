import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import type { EngineLine, EvalScore, PlayerColor } from '../types/chess';
import { evalToWhitePercent, formatEval } from '../engine/stockfishService';

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];

const PIECE_UNICODE: Record<Color, Record<PieceSymbol, string>> = {
  w: { k: '♔', q: '♕', r: '♖', b: '♗', n: '♘', p: '♙' },
  b: { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' },
};

export interface CanvasPipState {
  fen: string;
  orientation: PlayerColor;
  lastMove?: { from: string; to: string } | null;
  engineLines: EngineLine[];
  currentEval?: EvalScore;
  isAnalyzing: boolean;
  gameOverText?: string;
}

export function renderBoardToCanvas(
  canvas: HTMLCanvasElement,
  state: CanvasPipState
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const W = canvas.width;
  const H = canvas.height;
  const game = new Chess(state.fen);
  const turn = game.turn();

  // Background
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, W, H);

  // Header strip (recommendation banner)
  const headerH = 74;
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, W, headerH);

  const topLine = state.engineLines[0];
  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(
    state.gameOverText
      ? state.gameOverText
      : `Giliran: ${turn === 'w' ? 'Putih' : 'Hitam'}  •  Eval: ${formatEval(state.currentEval)}`,
    14,
    24
  );

  ctx.fillStyle = topLine ? '#34d399' : '#cbd5e1';
  ctx.font = 'bold 20px system-ui, sans-serif';
  const recText = state.isAnalyzing
    ? 'Stockfish menganalisis...'
    : topLine
      ? `Saran: ${topLine.bestMoveSan} (${topLine.from}→${topLine.to})`
      : 'Siap latihan';
  ctx.fillText(recText, 14, 54);

  // Eval bar on left
  const barX = 12;
  const barY = headerH + 12;
  const barW = 16;
  const boardSize = Math.min(W - barW - 36, H - headerH - 24);
  const boardX = barX + barW + 10;
  const boardY = barY;
  const sqSize = boardSize / 8;

  const whitePct = evalToWhitePercent(state.currentEval) / 100;
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(barX, barY, barW, boardSize);
  if (state.orientation === 'w') {
    const whiteH = boardSize * whitePct;
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(barX, barY + (boardSize - whiteH), barW, whiteH);
  } else {
    const whiteH = boardSize * whitePct;
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(barX, barY, barW, whiteH);
  }
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 1;
  ctx.strokeRect(barX, barY, barW, boardSize);

  // Draw 8x8 board
  const files = state.orientation === 'w' ? FILES : [...FILES].reverse();
  const ranks = state.orientation === 'w' ? RANKS : [...RANKS].reverse();

  ranks.forEach((rank, rIdx) => {
    files.forEach((file, fIdx) => {
      const sq = `${file}${rank}` as Square;
      const origF = FILES.indexOf(file);
      const origR = RANKS.indexOf(rank);
      const isLight = (origF + origR) % 2 === 0;
      const x = boardX + fIdx * sqSize;
      const y = boardY + rIdx * sqSize;

      ctx.fillStyle = isLight ? '#e8dcc4' : '#7d945d';
      ctx.fillRect(x, y, sqSize, sqSize);

      if (state.lastMove && (state.lastMove.from === sq || state.lastMove.to === sq)) {
        ctx.fillStyle = 'rgba(250, 204, 21, 0.42)';
        ctx.fillRect(x, y, sqSize, sqSize);
      }

      const piece = game.get(sq);
      if (piece) {
        ctx.font = `${Math.floor(sqSize * 0.78)}px "Segoe UI Symbol", "Apple Symbols", serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        // Subtle shadow/outline for readability
        ctx.fillStyle = piece.color === 'w' ? '#0f172a' : '#f8fafc';
        ctx.fillText(PIECE_UNICODE[piece.color][piece.type], x + sqSize / 2 + 1, y + sqSize / 2 + 2);
        ctx.fillStyle = piece.color === 'w' ? '#ffffff' : '#0f172a';
        ctx.fillText(PIECE_UNICODE[piece.color][piece.type], x + sqSize / 2, y + sqSize / 2 + 1);
      }
    });
  });

  // Draw best move arrow
  if (topLine && topLine.from && topLine.to) {
    const f1 = files.indexOf(topLine.from[0]);
    const r1 = ranks.indexOf(topLine.from[1]);
    const f2 = files.indexOf(topLine.to[0]);
    const r2 = ranks.indexOf(topLine.to[1]);

    if (f1 >= 0 && r1 >= 0 && f2 >= 0 && r2 >= 0) {
      const x1 = boardX + f1 * sqSize + sqSize / 2;
      const y1 = boardY + r1 * sqSize + sqSize / 2;
      const x2 = boardX + f2 * sqSize + sqSize / 2;
      const y2 = boardY + r2 * sqSize + sqSize / 2;
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const headLen = 16;

      ctx.strokeStyle = 'rgba(16, 185, 129, 0.9)';
      ctx.fillStyle = 'rgba(16, 185, 129, 0.9)';
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2 - Math.cos(angle) * 10, y2 - Math.sin(angle) * 10);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(
        x2 - headLen * Math.cos(angle - Math.PI / 6),
        y2 - headLen * Math.sin(angle - Math.PI / 6)
      );
      ctx.lineTo(
        x2 - headLen * Math.cos(angle + Math.PI / 6),
        y2 - headLen * Math.sin(angle + Math.PI / 6)
      );
      ctx.closePath();
      ctx.fill();
    }
  }
}
