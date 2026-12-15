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
  suggestedBottomColor?: PlayerColor;
  summary: string;
}

interface PieceTemplate {
  type: PieceSymbol;
  mask24: Uint8Array; // 24x24 binary silhouette
  aspect: number; // bw / bh
  heightFrac: number; // bh / 45
  fillRatio: number;
}

let cachedTemplates: PieceTemplate[] | null = null;

function buildStauntonTemplates(): PieceTemplate[] {
  if (cachedTemplates) return cachedTemplates;

  const S = 45;
  const T = 24;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext('2d');
  if (!ctx) return [];

  const drawPiece = (type: PieceSymbol) => {
    ctx.clearRect(0, 0, S, S);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const fillAndStroke = (d: string) => {
      const p = new Path2D(d);
      ctx.fill(p);
      ctx.stroke(p);
    };

    switch (type) {
      case 'p': {
        fillAndStroke(
          'M 22.5,9 C 19.5,9 17.5,11.2 17.5,14 C 17.5,15.8 18.4,17.4 19.8,18.3 C 17.3,19.7 15.8,22.4 15.8,25.5 C 15.8,27.8 16.8,29.8 18.4,31.2 L 13,36.5 L 32,36.5 L 26.6,31.2 C 28.2,29.8 29.2,27.8 29.2,25.5 C 29.2,22.4 27.7,19.7 25.2,18.3 C 26.6,17.4 27.5,15.8 27.5,14 C 27.5,11.2 25.5,9 22.5,9 z'
        );
        ctx.fillRect(11, 36.5, 23, 3.5);
        break;
      }
      case 'r': {
        fillAndStroke('M 9,39 L 36,39 L 36,36 L 9,36 L 9,39 z');
        fillAndStroke('M 12,36 L 12,32 L 33,32 L 33,36 L 12,36 z');
        fillAndStroke(
          'M 11,14 L 11,9 L 15,9 L 15,11 L 20,11 L 20,9 L 25,9 L 25,11 L 30,11 L 30,9 L 34,9 L 34,14 L 31,17 L 31,29.5 L 32.5,32 L 12.5,32 L 14,29.5 L 14,17 Z'
        );
        break;
      }
      case 'n': {
        fillAndStroke(
          'M 22,10 C 32.5,11 38.5,18 38,39 L 15,39 C 15,30 25,32.5 23,18'
        );
        fillAndStroke(
          'M 24,18 C 24.38,20.91 18.45,25.37 16,27 C 13,29 13.18,31.34 11,31 C 9.958,30.06 12.41,27.96 11,28 C 10,28 11.19,29.23 10,30 C 9,30 5.997,31 6,26 C 6,24 12,14 12,14 C 12,14 13.89,12.1 14,10.5 C 13.27,9.506 13.5,8.5 13.5,7.5 C 14.5,6.5 16.5,10 16.5,10 L 18.5,10 C 18.5,10 19.28,8.008 21,7 C 22,7 22,10 22,10'
        );
        break;
      }
      case 'b': {
        fillAndStroke(
          'M 9,36 C 12.39,35.03 19.11,36.43 22.5,34 C 25.89,36.43 32.61,35.03 36,36 C 36,36 37.65,36.54 39,38 C 38.32,38.97 37.35,38.99 36,38.5 C 32.61,37.53 25.89,38.96 22.5,37.5 C 19.11,38.96 12.39,37.53 9,38.5 C 7.646,38.99 6.677,38.97 6,38 C 7.354,36.06 9,36 9,36 z'
        );
        fillAndStroke(
          'M 15,32 C 17.5,34.5 27.5,34.5 30,32 C 30.5,30.5 30,30 30,30 C 30,27.5 27.5,26 27.5,26 C 33,24.5 33.5,14.5 22.5,10.5 C 11.5,14.5 12,24.5 17.5,26 C 17.5,26 15,27.5 15,30 C 15,30 14.5,30.5 15,32 z'
        );
        ctx.beginPath();
        ctx.arc(22.5, 8, 2.5, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'q': {
        const balls = [
          [6, 12],
          [14, 9],
          [22.5, 8],
          [31, 9],
          [39, 12],
        ];
        for (const [cx, cy] of balls) {
          ctx.beginPath();
          ctx.arc(cx, cy, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
        fillAndStroke(
          'M 9,26 C 17.5,24.5 30,24.5 36,26 L 38.5,13.5 L 31,25 L 30.7,10.9 L 25.5,24.5 L 22.5,10 L 19.5,24.5 L 14.3,10.9 L 14,25 L 6.5,13.5 L 9,26 z'
        );
        fillAndStroke(
          'M 9,26 C 9,28 10.5,28 11.5,30 C 12.5,31.5 12.5,31 12,33.5 C 10.5,34.5 10.5,36 10.5,36 C 9,37.5 11,38.5 11,38.5 C 17.5,39.5 27.5,39.5 34,38.5 C 34,38.5 35.5,37.5 34,36 C 34,36 34.5,34.5 33,33.5 C 32.5,31 32.5,31.5 33.5,30 C 34.5,28 36,28 36,26 C 27.5,24.5 17.5,24.5 9,26 z'
        );
        break;
      }
      case 'k': {
        fillAndStroke('M 22.5,11.63 L 22.5,6');
        fillAndStroke('M 20,8 L 25,8');
        fillAndStroke(
          'M 22.5,25 C 22.5,25 27,17.5 25.5,14.5 C 25.5,14.5 24.5,12 22.5,12 C 20.5,12 19.5,14.5 19.5,14.5 C 18,17.5 22.5,25 22.5,25'
        );
        fillAndStroke(
          'M 11.5,37 C 17,40.5 27,40.5 32.5,37 L 32.5,30 C 32.5,30 41.5,25.5 38.5,19.5 C 34.5,13 25,16 22.5,23.5 L 22.5,27 L 22.5,23.5 C 19,16 9.5,13 6.5,19.5 C 3.5,25.5 11.5,29.5 11.5,29.5 L 11.5,37 z'
        );
        break;
      }
    }
  };

  const types: PieceSymbol[] = ['p', 'r', 'n', 'b', 'q', 'k'];
  const list: PieceTemplate[] = [];

  for (const type of types) {
    drawPiece(type);
    const data = ctx.getImageData(0, 0, S, S).data;
    let minX = S;
    let maxX = -1;
    let minY = S;
    let maxY = -1;
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        if (data[(y * S + x) * 4 + 3] > 90) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    const bw = Math.max(1, maxX - minX + 1);
    const bh = Math.max(1, maxY - minY + 1);
    const mask24 = new Uint8Array(T * T);
    let onCount = 0;

    for (let ty = 0; ty < T; ty++) {
      const sy = minY + Math.min(bh - 1, Math.floor((ty / T) * bh));
      for (let tx = 0; tx < T; tx++) {
        const sx = minX + Math.min(bw - 1, Math.floor((tx / T) * bw));
        const on = data[(sy * S + sx) * 4 + 3] > 90 ? 1 : 0;
        mask24[ty * T + tx] = on;
        onCount += on;
      }
    }

    list.push({
      type,
      mask24,
      aspect: bw / bh,
      heightFrac: bh / S,
      fillRatio: onCount / (T * T),
    });
  }

  cachedTemplates = list;
  return list;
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
        for (let k = 1; k <= 7; k++) {
          const idx = Math.round(origin + k * cell);
          if (idx >= 0 && idx < len) score += energy[idx];
        }
        const i0 = Math.round(origin);
        const i8 = Math.min(len - 1, Math.round(origin + span));
        score += 0.35 * ((energy[i0] ?? 0) + (energy[i8] ?? 0));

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
    return { origin: bestOrigin, span: bestSpan };
  };

  const minS = Math.min(sw, sh);
  const minCell = Math.max(8, Math.floor((minS * 0.38) / 8));
  const maxCell = Math.floor(minS / 8);

  const gx = findBestAxisGrid(sCol, sw, minCell, maxCell);
  const gy = findBestAxisGrid(sRow, sh, minCell, maxCell);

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
  row: number;
  rankNum: number;
  mask: Uint8Array; // 32x32 binary mask
  fgCount: number;
  centerLum: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

function classifyByTemplate(
  cell: OccupiedCellData,
  isWhite: boolean,
  imgData: Uint8ClampedArray,
  stride: number,
  ox: number,
  oy: number,
  templates: PieceTemplate[]
): { type: PieceSymbol; kingScore: number } {
  const N = 32;
  const T = 24;
  const { mask, minX, maxX, minY, maxY, rankNum } = cell;

  // For White pieces on light squares, interior bright pixels may have been excluded by bgTolerance.
  // Fill any bright pixels (lum > 165) inside each row's [rowMinX..rowMaxX] outline span!
  const solidMask = new Uint8Array(mask);
  if (isWhite) {
    for (let y = minY; y <= maxY; y++) {
      let rFirst = -1;
      let rLast = -1;
      for (let x = minX; x <= maxX; x++) {
        if (solidMask[y * N + x]) {
          if (rFirst === -1) rFirst = x;
          rLast = x;
        }
      }
      if (rFirst !== -1 && rLast > rFirst) {
        for (let x = rFirst; x <= rLast; x++) {
          if (!solidMask[y * N + x]) {
            const idx = ((oy + y) * stride + (ox + x)) * 4;
            const lum =
              0.299 * imgData[idx] + 0.587 * imgData[idx + 1] + 0.114 * imgData[idx + 2];
            if (lum > 160) {
              solidMask[y * N + x] = 1;
            }
          }
        }
      }
    }
  }

  const bw = Math.max(1, maxX - minX + 1);
  const bh = Math.max(1, maxY - minY + 1);
  const norm24 = new Uint8Array(T * T);
  let onCount = 0;

  for (let ty = 0; ty < T; ty++) {
    const sy = minY + Math.min(bh - 1, Math.floor((ty / T) * bh));
    for (let tx = 0; tx < T; tx++) {
      const sx = minX + Math.min(bw - 1, Math.floor((tx / T) * bw));
      const v = solidMask[sy * N + sx];
      norm24[ty * T + tx] = v;
      onCount += v;
    }
  }

  const cellAspect = bw / bh;
  const cellHeightFrac = bh / 26; // normalized relative to piece area inside 32x32 cell
  const cellFill = onCount / (T * T);

  const scoreTemplate = (tmpl: PieceTemplate, mirror: boolean): number => {
    let inter = 0;
    let union = 0;
    for (let ty = 0; ty < T; ty++) {
      for (let tx = 0; tx < T; tx++) {
        const a = norm24[ty * T + tx];
        const sx = mirror ? T - 1 - tx : tx;
        const b = tmpl.mask24[ty * T + sx];
        if (a && b) inter++;
        if (a || b) union++;
      }
    }
    const iou = union > 0 ? inter / union : 0;
    const aspectDiff = Math.abs(cellAspect - tmpl.aspect);
    const heightDiff = Math.abs(cellHeightFrac - tmpl.heightFrac);
    const fillDiff = Math.abs(cellFill - tmpl.fillRatio);

    let score = iou - 0.35 * aspectDiff - 0.45 * heightDiff - 0.2 * fillDiff;

    // Pawns cannot legally exist on rank 1 or 8
    if (tmpl.type === 'p' && (rankNum === 1 || rankNum === 8)) {
      score -= 1.0;
    }
    return score;
  };

  let bestType: PieceSymbol = 'p';
  let bestScore = -999;
  let kingScore = -999;

  for (const tmpl of templates) {
    let s = scoreTemplate(tmpl, false);
    if (tmpl.type === 'n') {
      s = Math.max(s, scoreTemplate(tmpl, true));
    }
    if (tmpl.type === 'k') {
      kingScore = s;
    }
    if (s > bestScore) {
      bestScore = s;
      bestType = tmpl.type;
    }
  }

  return { type: bestType, kingScore };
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
  const templates = buildStauntonTemplates();

  // Pass 1: Global Light & Dark square colors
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

  const CORE_MIN = 3;
  const CORE_MAX = 28;
  const bgTolerance = 26;

  const occupiedCells: OccupiedCellData[] = [];

  // Pass 2: Extract foreground masks inside safe core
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
      if (fgCount < 45 || bh < 9 || bw < 7) {
        continue;
      }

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
      const centerLum =
        interiorLums[Math.floor(interiorLums.length * 0.7)] ?? 128;

      occupiedCells.push({
        sq,
        row,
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
  let whiteRowSum = 0;
  let blackRowSum = 0;

  for (const cell of occupiedCells) {
    const isWhite = cell.centerLum >= splitLum;
    const color: Color = isWhite ? 'w' : 'b';
    const colIdx = FILES.indexOf(cell.sq[0]);
    const col = bottomColor === 'w' ? colIdx : 7 - colIdx;
    const ox = col * N;
    const oy = cell.row * N;

    const { type, kingScore } = classifyByTemplate(
      cell,
      isWhite,
      imgData,
      stride,
      ox,
      oy,
      templates
    );
    board[cell.sq] = { type, color };

    if (isWhite) {
      whiteCount++;
      whiteRowSum += cell.row;
      if (type === 'k') whiteKings.push({ sq: cell.sq, score: kingScore });
    } else {
      blackCount++;
      blackRowSum += cell.row;
      if (type === 'k') blackKings.push({ sq: cell.sq, score: kingScore });
    }
  }

  // Ensure exactly 1 King per side if any king candidate exists (pick highest kingScore)
  const fixExtraKings = (kings: { sq: string; score: number }[], color: Color) => {
    if (kings.length <= 1) return;
    kings.sort((a, b) => b.score - a.score);
    for (let i = 1; i < kings.length; i++) {
      board[kings[i].sq] = { type: 'q', color };
    }
  };
  fixExtraKings(whiteKings, 'w');
  fixExtraKings(blackKings, 'b');

  // Helpful orientation hint if user forgot to switch "Sisi Bawah"
  let orientationHint = '';
  if (whiteCount > 0 && blackCount > 0) {
    const avgW = whiteRowSum / whiteCount;
    const avgB = blackRowSum / blackCount;
    if (bottomColor === 'w' && avgW < avgB - 2) {
      orientationHint = ' (Tips: di foto Putih tampak di atas — pastikan "Di Foto, Sisi Bawah" diset ke Hitam jika Anda bermain Hitam).';
    } else if (bottomColor === 'b' && avgB < avgW - 2) {
      orientationHint = ' (Tips: di foto Hitam tampak di atas — pastikan "Di Foto, Sisi Bawah" diset ke Putih).';
    }
  }

  return {
    board,
    detectedCount: occupiedCells.length,
    whiteCount,
    blackCount,
    summary: `Terdeteksi ${occupiedCells.length} bidak (${whiteCount} Putih, ${blackCount} Hitam).${orientationHint} Periksa & sesuaikan jika ada bidak yang perlu dikoreksi.`,
  };
}
