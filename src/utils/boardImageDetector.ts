import type { Color, PieceSymbol } from 'chess.js';
import type { PlayerColor } from '../types/chess';

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];

export type DetectedBoardMap = Record<string, { type: PieceSymbol; color: Color }>;

export interface BoardCropBox {
  /** Normalized 0..1 coordinates relative to image width/height */
  x: number;
  y: number;
  /** Width in normalized image-width units (height is calculated to stay square in pixel space) */
  sizePxRatio: number;
}

export interface DetectionResult {
  board: DetectedBoardMap;
  detectedCount: number;
  whiteCount: number;
  blackCount: number;
  summary: string;
}

/**
 * Estimates the square bounding box of an 8x8 chessboard in pixel space
 * by scanning for strong periodic 8-square edge transitions.
 */
export function autoDetectBoardCrop(canvas: HTMLCanvasElement): {
  xPx: number;
  yPx: number;
  sizePx: number;
} {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d');
  const minDim = Math.min(w, h);
  const fallbackSize = Math.round(minDim * 0.78);
  const fallback = {
    xPx: Math.round((w - fallbackSize) / 2),
    yPx: Math.round((h - fallbackSize) / 2),
    sizePx: fallbackSize,
  };

  if (!ctx || w < 64 || h < 64) return fallback;

  // Downsample to max 320px wide for fast gradient analysis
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

  // Horizontal & vertical edge profiles
  const colEdge = new Float32Array(sw);
  const rowEdge = new Float32Array(sh);

  for (let y = 1; y < sh - 1; y++) {
    for (let x = 1; x < sw - 1; x++) {
      const l = lumAt(x, y);
      const dx = Math.abs(l - lumAt(x - 1, y));
      const dy = Math.abs(l - lumAt(x, y - 1));
      if (dx > 12) colEdge[x] += dx;
      if (dy > 12) rowEdge[y] += dy;
    }
  }

  // Look for bounding span where grid lines / square contrast concentrate
  const findSpan = (arr: Float32Array, len: number) => {
    let maxVal = 0;
    for (let i = 0; i < len; i++) {
      if (arr[i] > maxVal) maxVal = arr[i];
    }
    const thresh = maxVal * 0.22;
    let start = 0;
    let end = len - 1;
    while (start < len && arr[start] < thresh) start++;
    while (end > start && arr[end] < thresh) end--;
    return { start, end, span: end - start };
  };

  const xSpan = findSpan(colEdge, sw);
  const ySpan = findSpan(rowEdge, sh);

  // If detected area looks roughly square and substantial, use it
  const minS = Math.min(sw, sh) * 0.35;
  if (xSpan.span >= minS && ySpan.span >= minS) {
    const rawSize = Math.min(xSpan.span, ySpan.span);
    const sizePx = Math.max(80, Math.min(minDim, Math.round(rawSize / scale)));
    const cx = (xSpan.start + xSpan.end) / 2 / scale;
    const cy = (ySpan.start + ySpan.end) / 2 / scale;
    const xPx = Math.max(0, Math.min(w - sizePx, Math.round(cx - sizePx / 2)));
    const yPx = Math.max(0, Math.min(h - sizePx, Math.round(cy - sizePx / 2)));
    return { xPx, yPx, sizePx };
  }

  return fallback;
}

interface OccupiedCellData {
  sq: string;
  rankNum: number;
  mask: Uint8Array; // 32x32 binary mask
  fgCount: number;
  fgLum: number;
  bgLum: number;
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
  const heightRatio = bh / N;
  const widthRatio = bw / N;
  const fillRatio = fgCount / (bw * bh);

  // Width profile across bands of bounding box
  const bandWidthAndRuns = (yStartFrac: number, yEndFrac: number) => {
    const y0 = Math.min(N - 1, Math.max(0, minY + Math.floor(bh * yStartFrac)));
    const y1 = Math.min(N - 1, Math.max(y0, minY + Math.floor(bh * yEndFrac)));
    let maxSpan = 0;
    let maxRuns = 0;
    let totalOn = 0;

    for (let y = y0; y <= y1; y++) {
      let rowFirst = -1;
      let rowLast = -1;
      let runs = 0;
      let prev = 0;
      for (let x = minX; x <= maxX; x++) {
        const v = mask[y * N + x];
        if (v) {
          totalOn++;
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
    return { spanRatio: maxSpan / bw, maxRuns, totalOn };
  };

  const top15 = bandWidthAndRuns(0.0, 0.18);
  const top30 = bandWidthAndRuns(0.12, 0.34);
  const mid = bandWidthAndRuns(0.4, 0.7);
  const base = bandWidthAndRuns(0.75, 1.0);

  // Horizontal asymmetry (Knights are strongly asymmetric)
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

  // 1. Pawn: noticeably shorter & smaller area, narrow top, symmetric
  if (
    rankNum !== 1 &&
    rankNum !== 8 &&
    heightRatio <= 0.72 &&
    fgCount < 270 &&
    asymmetry < 0.22
  ) {
    return 'p';
  }

  // 2. Knight: pronounced asymmetry (snout facing left)
  if (asymmetry >= 0.16 && top30.maxRuns <= 2) {
    return 'n';
  }

  // 3. Rook: wide flat top (crenellations) & sturdy rectangular column
  if (
    top15.spanRatio >= 0.62 &&
    mid.spanRatio >= 0.48 &&
    fillRatio >= 0.56
  ) {
    return 'r';
  }

  // 4. Queen: wide crown with multiple spikes (runs >= 2 in upper 25%)
  if (
    (top15.maxRuns >= 2 || top30.maxRuns >= 3) &&
    top30.spanRatio >= 0.64 &&
    heightRatio >= 0.68
  ) {
    return 'q';
  }

  // 5. King: tall silhouette with narrow cross tip at very top and wider shoulders below
  if (heightRatio >= 0.78 && top15.spanRatio <= 0.45 && base.spanRatio >= 0.72) {
    return 'k';
  }

  // 6. Bishop: pointed narrow top, medium-tall rounded body
  if (top15.spanRatio <= 0.42 && widthRatio <= 0.74) {
    return 'b';
  }

  // Fallback by height & fill
  if (heightRatio >= 0.78) return top30.spanRatio >= 0.65 ? 'q' : 'k';
  if (fillRatio >= 0.62 && top15.spanRatio >= 0.52) return 'r';
  if (rankNum !== 1 && rankNum !== 8 && fgCount < 310) return 'p';
  return 'b';
}

export function detectBoardFromGrid(
  sourceCanvas: HTMLCanvasElement,
  crop: { xPx: number; yPx: number; sizePx: number },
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

  // Draw cropped square region into crisp 256x256 working grid (32x32 per square)
  pctx.drawImage(
    sourceCanvas,
    crop.xPx,
    crop.yPx,
    crop.sizePx,
    crop.sizePx,
    0,
    0,
    N * 8,
    N * 8
  );

  const imgData = pctx.getImageData(0, 0, N * 8, N * 8).data;
  const stride = N * 8;

  const occupiedCells: OccupiedCellData[] = [];

  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const file = bottomColor === 'w' ? FILES[col] : FILES[7 - col];
      const rank = bottomColor === 'w' ? RANKS[row] : RANKS[7 - row];
      const sq = `${file}${rank}`;
      const rankNum = parseInt(rank, 10);

      const ox = col * N;
      const oy = row * N;

      // Sample 4 corner patches (skipping outer 2px border) to get background color
      const bgR: number[] = [];
      const bgG: number[] = [];
      const bgB: number[] = [];
      const corners = [
        [2, 5, 2, 5],
        [N - 6, N - 3, 2, 5],
        [2, 5, N - 6, N - 3],
        [N - 6, N - 3, N - 6, N - 3],
      ];
      for (const [x0, x1, y0, y1] of corners) {
        for (let y = y0; y <= y1; y++) {
          for (let x = x0; x <= x1; x++) {
            const idx = ((oy + y) * stride + (ox + x)) * 4;
            bgR.push(imgData[idx]);
            bgG.push(imgData[idx + 1]);
            bgB.push(imgData[idx + 2]);
          }
        }
      }

      const median = (arr: number[]) => {
        const sorted = [...arr].sort((a, b) => a - b);
        return sorted[Math.floor(sorted.length / 2)] ?? 128;
      };
      const mR = median(bgR);
      const mG = median(bgG);
      const mB = median(bgB);
      const bgLum = 0.299 * mR + 0.587 * mG + 0.114 * mB;

      // Measure corner noise
      let spread = 0;
      for (let i = 0; i < bgR.length; i++) {
        spread += Math.hypot(bgR[i] - mR, bgG[i] - mG, bgB[i] - mB);
      }
      const avgSpread = spread / Math.max(1, bgR.length);
      const fgThreshold = Math.max(28, Math.min(62, avgSpread * 2.4 + 26));

      // Extract foreground mask inside central region (margin 3px to avoid grid borders)
      const mask = new Uint8Array(N * N);
      let fgCount = 0;
      let minX = N;
      let maxX = -1;
      let minY = N;
      let maxY = -1;
      const fgLums: number[] = [];

      for (let y = 3; y < N - 3; y++) {
        for (let x = 3; x < N - 3; x++) {
          const idx = ((oy + y) * stride + (ox + x)) * 4;
          const r = imgData[idx];
          const g = imgData[idx + 1];
          const b = imgData[idx + 2];
          const dist = Math.hypot(r - mR, g - mG, b - mB);
          if (dist > fgThreshold) {
            mask[y * N + x] = 1;
            fgCount++;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
            fgLums.push(0.299 * r + 0.587 * g + 0.114 * b);
          }
        }
      }

      const bh = maxY >= minY ? maxY - minY + 1 : 0;
      const bw = maxX >= minX ? maxX - minX + 1 : 0;
      // Ignore empty squares or tiny noise specks
      if (fgCount < 42 || bh < 9 || bw < 7) {
        continue;
      }

      // Compute median luminance of interior pixels (using upper 75% percentile of fg lums for bright interiors vs dark interiors)
      fgLums.sort((a, b) => a - b);
      // Sample 65th percentile so thin dark outlines on white pieces don't pull luminance down
      const repLum = fgLums[Math.floor(fgLums.length * 0.62)] ?? 128;

      occupiedCells.push({
        sq,
        rankNum,
        mask,
        fgCount,
        fgLum: repLum,
        bgLum,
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
      summary: 'Tidak ada bidak terdeteksi. Geser kotak grid agar pas menutupi 8×8 papan.',
    };
  }

  // Adaptive 2-cluster luminance split for White vs Black pieces
  const lums = occupiedCells.map((c) => c.fgLum).sort((a, b) => a - b);
  let lowCentroid = lums[0];
  let highCentroid = lums[lums.length - 1];
  let splitThreshold = 135;

  if (highCentroid - lowCentroid > 45) {
    for (let iter = 0; iter < 6; iter++) {
      const mid = (lowCentroid + highCentroid) / 2;
      const lowGroup = lums.filter((v) => v < mid);
      const highGroup = lums.filter((v) => v >= mid);
      if (lowGroup.length > 0) {
        lowCentroid = lowGroup.reduce((a, b) => a + b, 0) / lowGroup.length;
      }
      if (highGroup.length > 0) {
        highCentroid = highGroup.reduce((a, b) => a + b, 0) / highGroup.length;
      }
    }
    splitThreshold = (lowCentroid + highCentroid) / 2;
  }

  const board: DetectedBoardMap = {};
  let whiteCount = 0;
  let blackCount = 0;
  const whiteKings: { sq: string; score: number }[] = [];
  const blackKings: { sq: string; score: number }[] = [];

  for (const cell of occupiedCells) {
    const color: Color = cell.fgLum >= splitThreshold ? 'w' : 'b';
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

  // Ensure at most 1 King per side (demote extra falsely classified kings to Queen)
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
