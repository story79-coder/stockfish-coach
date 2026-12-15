import type { Color, PieceSymbol } from 'chess.js';
import type { PlayerColor } from '../types/chess';

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];

export type DetectedBoardMap = Record<string, { type: PieceSymbol; color: Color }>;

export interface BoardCropRect {
  xPx: number;
  yPx: number;
  wPx: number;
  hPx: number;
}

export interface DetectionResult {
  board: DetectedBoardMap;
  detectedCount: number;
  whiteCount: number;
  blackCount: number;
  summary: string;
}

/**
 * Finds the exact 8x8 chessboard bounding rectangle by maximizing periodic
 * checkerboard grid-line edge energy across 9 evenly spaced lines (0..8).
 */
export function autoDetectBoardCrop(canvas: HTMLCanvasElement): BoardCropRect {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d');
  const minDim = Math.min(w, h);
  const fallbackSize = Math.round(minDim * 0.92);
  const fallback: BoardCropRect = {
    xPx: Math.round((w - fallbackSize) / 2),
    yPx: Math.round((h - fallbackSize) / 2),
    wPx: fallbackSize,
    hPx: fallbackSize,
  };

  if (!ctx || w < 64 || h < 64) return fallback;

  const scale = Math.min(1, 320 / Math.max(w, h));
  const sw = Math.max(32, Math.round(w * scale));
  const sh = Math.max(32, Math.round(h * scale));

  const tmp = document.createElement('canvas');
  tmp.width = sw;
  tmp.height = sh;
  const tctx = tmp.getContext('2d');
  if (!tctx) return fallback;
  tctx.drawImage(canvas, 0, 0, sw, sh);
  const { data } = tctx.getImageData(0, 0, sw, sh);

  const lumAt = (x: number, y: number) => {
    const i = (y * sw + x) * 4;
    return 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  };

  const colEdge = new Float32Array(sw);
  const rowEdge = new Float32Array(sh);

  for (let y = 1; y < sh - 1; y++) {
    for (let x = 1; x < sw - 1; x++) {
      const l = lumAt(x, y);
      const dx = Math.abs(l - lumAt(x - 1, y));
      const dy = Math.abs(l - lumAt(x, y - 1));
      if (dx > 10) colEdge[x] += dx;
      if (dy > 10) rowEdge[y] += dy;
    }
  }

  // Smooth slightly (+/- 1px) so slightly tilted lines still align sharply
  const smooth = (arr: Float32Array) => {
    const out = new Float32Array(arr.length);
    for (let i = 1; i < arr.length - 1; i++) {
      out[i] = arr[i - 1] * 0.25 + arr[i] * 0.5 + arr[i + 1] * 0.25;
    }
    return out;
  };
  const sCol = smooth(colEdge);
  const sRow = smooth(rowEdge);

  const findBestAxisGrid = (energy: Float32Array, len: number, minCell: number, maxCell: number) => {
    let bestScore = -1;
    let bestOrigin = 0;
    let bestSpan = len;

    for (let span = minCell * 8; span <= Math.min(len, maxCell * 8); span += 2) {
      const cell = span / 8;
      for (let origin = 0; origin <= len - span; origin += 1) {
        let score = 0;
        // Weight the 7 inner checkerboard boundaries heavily (1..7)
        for (let k = 1; k <= 7; k++) {
          const idx = Math.round(origin + k * cell);
          if (idx >= 0 && idx < len) score += energy[idx];
        }
        // Also reward outer boundaries (0 and 8) gently
        const i0 = Math.round(origin);
        const i8 = Math.min(len - 1, Math.round(origin + span));
        score += 0.35 * ((energy[i0] ?? 0) + (energy[i8] ?? 0));

        // Penalize if midpoint between grid lines has higher energy than the grid lines
        let midPenalty = 0;
        for (let k = 0; k < 8; k++) {
          const midIdx = Math.round(origin + (k + 0.5) * cell);
          if (midIdx >= 0 && midIdx < len) midPenalty += energy[midIdx];
        }
        const net = score - 0.3 * midPenalty;
        if (net > bestScore) {
          bestScore = net;
          bestOrigin = origin;
          bestSpan = span;
        }
      }
    }
    return { origin: bestOrigin, span: bestSpan, score: bestScore };
  };

  const minS = Math.min(sw, sh);
  const minCell = Math.max(8, Math.floor((minS * 0.38) / 8));
  const maxCell = Math.floor(minS / 8);

  const gx = findBestAxisGrid(sCol, sw, minCell, maxCell);
  const gy = findBestAxisGrid(sRow, sh, minCell, maxCell);

  // Use average square size if x and y spans are within 12% of each other
  const avgSpan =
    Math.abs(gx.span - gy.span) / Math.max(1, Math.max(gx.span, gy.span)) <= 0.12
      ? Math.round((gx.span + gy.span) / 2)
      : Math.min(gx.span, gy.span);

  const xPx = Math.max(0, Math.round(gx.origin / scale));
  const yPx = Math.max(0, Math.round(gy.origin / scale));
  const wPx = Math.max(80, Math.min(w - xPx, Math.round((gx.span / scale) * 0.5 + (avgSpan / scale) * 0.5)));
  const hPx = Math.max(80, Math.min(h - yPx, Math.round((gy.span / scale) * 0.5 + (avgSpan / scale) * 0.5)));

  if (wPx >= minDim * 0.35 && hPx >= minDim * 0.35) {
    return { xPx, yPx, wPx, hPx };
  }

  return fallback;
}

interface OccupiedCellData {
  sq: string;
  rankNum: number;
  mask: Uint8Array; // 32x32 binary mask
  fgCount: number;
  centerLum: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

function classifyPieceShape(cell: OccupiedCellData): PieceSymbol {
  const N = 32;
  const { mask, fgCount, minX, maxX, minY, maxY, rankNum } = cell;
  const bw = Math.max(1, maxX - minX + 1);
  const bh = Math.max(1, maxY - minY + 1);
  const heightRatio = bh / 22;
  const widthRatio = bw / 22;
  const fillRatio = fgCount / (bw * bh);

  const bandWidthAndRuns = (yStartFrac: number, yEndFrac: number) => {
    const y0 = Math.min(N - 1, Math.max(0, minY + Math.floor(bh * yStartFrac)));
    const y1 = Math.min(N - 1, Math.max(y0, minY + Math.floor(bh * yEndFrac)));
    let maxSpan = 0;
    let maxRuns = 0;

    for (let y = y0; y <= y1; y++) {
      let rowFirst = -1;
      let rowLast = -1;
      let runs = 0;
      let prev = 0;
      for (let x = minX; x <= maxX; x++) {
        const v = mask[y * N + x];
        if (v) {
          if (rowFirst === -1) rowFirst = x;
          rowLast = x;
          if (!prev) runs++;
        }
        prev = v;
      }
      if (rowFirst !== -1) {
        maxSpan = Math.max(maxSpan, rowLast - rowFirst + 1);
      }
      maxRuns = Math.max(maxRuns, runs);
    }
    return { spanRatio: maxSpan / bw, maxRuns };
  };

  const top18 = bandWidthAndRuns(0.0, 0.22);
  const top38 = bandWidthAndRuns(0.14, 0.38);
  const mid = bandWidthAndRuns(0.4, 0.7);
  const base = bandWidthAndRuns(0.75, 1.0);

  const midX = (minX + maxX) / 2;
  let leftSum = 0;
  let rightSum = 0;
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (mask[y * N + x]) {
        if (x < midX) leftSum++;
        else if (x > midX) rightSum++;
      }
    }
  }
  const asymmetry = Math.abs(leftSum - rightSum) / Math.max(1, fgCount);

  // 1. Pawn: smaller silhouette, narrow round top, single peak
  if (
    rankNum !== 1 &&
    rankNum !== 8 &&
    bh <= 19 &&
    fgCount <= 220 &&
    top18.spanRatio <= 0.58 &&
    top18.maxRuns === 1 &&
    asymmetry < 0.2
  ) {
    return 'p';
  }

  // 2. Knight: strongly asymmetric silhouette
  if (asymmetry >= 0.14 && top38.maxRuns <= 2) {
    return 'n';
  }

  // 3. Rook: wide flat top & boxy fill
  if (top18.spanRatio >= 0.6 && mid.spanRatio >= 0.48 && fillRatio >= 0.55) {
    return 'r';
  }

  // 4. Queen: wide crown with multiple spikes
  if ((top18.maxRuns >= 2 || top38.maxRuns >= 3) && top38.spanRatio >= 0.66 && bh >= 18) {
    return 'q';
  }

  // 5. King: tall with narrower top cross and wide base
  if (heightRatio >= 0.82 && top18.spanRatio <= 0.5 && base.spanRatio >= 0.68) {
    return 'k';
  }

  // 6. Bishop: narrow pointed top
  if (top18.spanRatio <= 0.45 && widthRatio <= 0.85) {
    return 'b';
  }

  if (heightRatio >= 0.85) return top38.spanRatio >= 0.62 ? 'q' : 'k';
  if (fillRatio >= 0.6 && top18.spanRatio >= 0.52) return 'r';
  if (rankNum !== 1 && rankNum !== 8 && fgCount <= 200) return 'p';
  return 'b';
}

function medianOf(arr: number[]): number {
  if (arr.length === 0) return 128;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

export function detectBoardFromGrid(
  sourceCanvas: HTMLCanvasElement,
  crop: BoardCropRect,
  bottomColor: PlayerColor
): DetectionResult {
  const N = 32;
  const patchCanvas = document.createElement('canvas');
  patchCanvas.width = N * 8;
  patchCanvas.height = N * 8;
  const pctx = patchCanvas.getContext('2d');
  if (!pctx) {
    return {
      board: {},
      detectedCount: 0,
      whiteCount: 0,
      blackCount: 0,
      summary: 'Gagal membaca canvas gambar.',
    };
  }

  pctx.drawImage(
    sourceCanvas,
    crop.xPx,
    crop.yPx,
    crop.wPx,
    crop.hPx,
    0,
    0,
    N * 8,
    N * 8
  );

  const imgData = pctx.getImageData(0, 0, N * 8, N * 8).data;
  const stride = N * 8;

  // Pass 1: Estimate global Light-Square color (c0/c1) using median of each square
  const parity0R: number[] = [];
  const parity0G: number[] = [];
  const parity0B: number[] = [];
  const parity1R: number[] = [];
  const parity1G: number[] = [];
  const parity1B: number[] = [];

  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const ox = col * N;
      const oy = row * N;
      const rArr: number[] = [];
      const gArr: number[] = [];
      const bArr: number[] = [];
      for (let y = 4; y < N - 4; y += 2) {
        for (let x = 4; x < N - 4; x += 2) {
          const idx = ((oy + y) * stride + (ox + x)) * 4;
          rArr.push(imgData[idx]);
          gArr.push(imgData[idx + 1]);
          bArr.push(imgData[idx + 2]);
        }
      }
      const mr = medianOf(rArr);
      const mg = medianOf(gArr);
      const mb = medianOf(bArr);
      if ((row + col) % 2 === 0) {
        parity0R.push(mr);
        parity0G.push(mg);
        parity0B.push(mb);
      } else {
        parity1R.push(mr);
        parity1G.push(mg);
        parity1B.push(mb);
      }
    }
  }

  const c0 = { r: medianOf(parity0R), g: medianOf(parity0G), b: medianOf(parity0B) };
  const c1 = { r: medianOf(parity1R), g: medianOf(parity1G), b: medianOf(parity1B) };

  // Safe core window inside each 32x32 square (x = 5..26, y = 5..26 => 22x22 = 484 px)
  const CORE_MIN = 5;
  const CORE_MAX = 26;
  const bgTolerance = 26;

  const occupiedCells: OccupiedCellData[] = [];

  // Pass 2: Inspect central core, discarding pixels matching EITHER square color
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const file = bottomColor === 'w' ? FILES[col] : FILES[7 - col];
      const rank = bottomColor === 'w' ? RANKS[row] : RANKS[7 - row];
      const sq = `${file}${rank}`;
      const rankNum = parseInt(rank, 10);

      const ox = col * N;
      const oy = row * N;

      const mask = new Uint8Array(N * N);
      let fgCount = 0;
      let minX = N;
      let maxX = -1;
      let minY = N;
      let maxY = -1;

      for (let y = CORE_MIN; y <= CORE_MAX; y++) {
        for (let x = CORE_MIN; x <= CORE_MAX; x++) {
          const idx = ((oy + y) * stride + (ox + x)) * 4;
          const r = imgData[idx];
          const g = imgData[idx + 1];
          const b = imgData[idx + 2];

          const d0 = Math.hypot(r - c0.r, g - c0.g, b - c0.b);
          const d1 = Math.hypot(r - c1.r, g - c1.g, b - c1.b);

          if (d0 > bgTolerance && d1 > bgTolerance) {
            mask[y * N + x] = 1;
            fgCount++;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }

      const bh = maxY >= minY ? maxY - minY + 1 : 0;
      const bw = maxX >= minX ? maxX - minX + 1 : 0;
      if (fgCount < 45 || bh < 8 || bw < 6) {
        continue;
      }

      // Measure interior luminance inside the middle 50% of the piece's bounding box
      // WITHOUT filtering out c0/c1 so White pieces on Cream squares keep their bright white interior!
      const ix0 = minX + Math.floor(bw * 0.25);
      const ix1 = maxX - Math.floor(bw * 0.25);
      const iy0 = minY + Math.floor(bh * 0.25);
      const iy1 = maxY - Math.floor(bh * 0.2);
      const interiorLums: number[] = [];

      for (let y = iy0; y <= iy1; y++) {
        for (let x = ix0; x <= ix1; x++) {
          const idx = ((oy + y) * stride + (ox + x)) * 4;
          interiorLums.push(
            0.299 * imgData[idx] + 0.587 * imgData[idx + 1] + 0.114 * imgData[idx + 2]
          );
        }
      }
      interiorLums.sort((a, b) => a - b);
      // 70th percentile inside piece core separates White (~220+) from Black (~50-100) cleanly
      const centerLum =
        interiorLums[Math.floor(interiorLums.length * 0.7)] ?? 128;

      occupiedCells.push({
        sq,
        rankNum,
        mask,
        fgCount,
        centerLum,
        minX,
        maxX,
        minY,
        maxY,
      });
    }
  }

  if (occupiedCells.length === 0) {
    return {
      board: {},
      detectedCount: 0,
      whiteCount: 0,
      blackCount: 0,
      summary: 'Tidak ada bidak terdeteksi. Geser/resize kotak hijau agar pas 8×8 papan.',
    };
  }

  // Adaptive 2-means split on interior luminance (White vs Black pieces)
  const lums = occupiedCells.map((c) => c.centerLum).sort((a, b) => a - b);
  let lowC = lums[0];
  let highC = lums[lums.length - 1];
  let splitLum = 155;

  if (highC - lowC > 55) {
    for (let iter = 0; iter < 6; iter++) {
      const mid = (lowC + highC) / 2;
      const lows = lums.filter((v) => v < mid);
      const highs = lums.filter((v) => v >= mid);
      if (lows.length > 0) lowC = lows.reduce((a, b) => a + b, 0) / lows.length;
      if (highs.length > 0) highC = highs.reduce((a, b) => a + b, 0) / highs.length;
    }
    splitLum = (lowC + highC) / 2;
  }

  const board: DetectedBoardMap = {};
  let whiteCount = 0;
  let blackCount = 0;
  const whiteKings: { sq: string; score: number }[] = [];
  const blackKings: { sq: string; score: number }[] = [];

  for (const cell of occupiedCells) {
    const color: Color = cell.centerLum >= splitLum ? 'w' : 'b';
    const type = classifyPieceShape(cell);
    board[cell.sq] = { type, color };
    if (color === 'w') {
      whiteCount++;
      if (type === 'k') whiteKings.push({ sq: cell.sq, score: cell.fgCount });
    } else {
      blackCount++;
      if (type === 'k') blackKings.push({ sq: cell.sq, score: cell.fgCount });
    }
  }

  const fixExtraKings = (kings: { sq: string; score: number }[], color: Color) => {
    if (kings.length <= 1) return;
    kings.sort((a, b) => b.score - a.score);
    for (let i = 1; i < kings.length; i++) {
      board[kings[i].sq] = { type: 'q', color };
    }
  };
  fixExtraKings(whiteKings, 'w');
  fixExtraKings(blackKings, 'b');

  return {
    board,
    detectedCount: occupiedCells.length,
    whiteCount,
    blackCount,
    summary: `Terdeteksi ${occupiedCells.length} bidak (${whiteCount} Putih, ${blackCount} Hitam). Periksa & sesuaikan jika ada bidak yang perlu dikoreksi.`,
  };
}
