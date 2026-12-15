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

function medianOf(arr: number[]): number {
  if (arr.length === 0) return 128;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

/**
 * Finds the exact square 8x8 chessboard inside any screenshot or camera photo
 * by verifying checkerboard parity color consistency across 64 candidate square corners.
 * Immune to speech bubbles, headers, buttons, and text outside the board!
 */
export function autoDetectBoardCrop(canvas: HTMLCanvasElement): BoardCropRect {
  const w = canvas.width;
  const h = canvas.height;
  const minDim = Math.min(w, h);
  const fallbackSize = Math.round(minDim * 0.92);
  const fallback: BoardCropRect = {
    xPx: Math.round((w - fallbackSize) / 2),
    yPx: Math.round((h - fallbackSize) / 2),
    wPx: fallbackSize,
    hPx: fallbackSize,
  };

  const ctx = canvas.getContext('2d');
  if (!ctx || w < 64 || h < 64) return fallback;

  // Downsample so max side is 240px for instant multi-scale search
  const scale = Math.min(1, 240 / Math.max(w, h));
  const sw = Math.max(32, Math.round(w * scale));
  const sh = Math.max(32, Math.round(h * scale));

  const tmp = document.createElement('canvas');
  tmp.width = sw;
  tmp.height = sh;
  const tctx = tmp.getContext('2d');
  if (!tctx) return fallback;
  tctx.drawImage(canvas, 0, 0, sw, sh);
  const { data } = tctx.getImageData(0, 0, sw, sh);

  const minS = Math.min(sw, sh);

  const scoreCandidate = (x0: number, y0: number, size: number): number => {
    const cell = size / 8;
    const eR: number[] = [];
    const eG: number[] = [];
    const eB: number[] = [];
    const oR: number[] = [];
    const oG: number[] = [];
    const oB: number[] = [];

    // Sample BOTH top-left (0.16, 0.12) and top-right (0.84, 0.12) corners of each square
    // (the top corners stay uncovered even on back ranks with wide piece bases!)
    const offsets = [
      [0.16, 0.12],
      [0.84, 0.12],
    ];
    const gridSamples: { r: number; c: number; cr: number; cg: number; cb: number }[] = [];
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        for (const [oxFrac, oyFrac] of offsets) {
          const sx = Math.min(sw - 1, Math.max(0, Math.round(x0 + (c + oxFrac) * cell)));
          const sy = Math.min(sh - 1, Math.max(0, Math.round(y0 + (r + oyFrac) * cell)));
          const idx = (sy * sw + sx) * 4;
          const cr = data[idx];
          const cg = data[idx + 1];
          const cb = data[idx + 2];
          gridSamples.push({ r, c, cr, cg, cb });
          if ((r + c) % 2 === 0) {
            eR.push(cr);
            eG.push(cg);
            eB.push(cb);
          } else {
            oR.push(cr);
            oG.push(cg);
            oB.push(cb);
          }
        }
      }
    }

    const meR = medianOf(eR);
    const meG = medianOf(eG);
    const meB = medianOf(eB);
    const moR = medianOf(oR);
    const moG = medianOf(oG);
    const moB = medianOf(oB);

    const sep = Math.hypot(meR - moR, meG - moG, meB - moB);
    if (sep < 28) return 0;

    let consistent = 0;
    const rowOk = new Int32Array(8);
    const colOk = new Int32Array(8);

    for (const s of gridSamples) {
      const targetR = (s.r + s.c) % 2 === 0 ? meR : moR;
      const targetG = (s.r + s.c) % 2 === 0 ? meG : moG;
      const targetB = (s.r + s.c) % 2 === 0 ? meB : moB;
      if (Math.hypot(s.cr - targetR, s.cg - targetG, s.cb - targetB) < 28) {
        consistent++;
        rowOk[s.r]++;
        colOk[s.c]++;
      }
    }

    const consistencyRatio = consistent / 128;
    if (consistencyRatio < 0.6) return 0;

    // Outer rows (0 & 7) and outer cols (0 & 7) must have genuine alternating squares (>= 5/16 corners)
    if (rowOk[0] < 5 || rowOk[7] < 5 || colOk[0] < 5 || colOk[7] < 5) {
      return 0;
    }

    const minRowOk = Math.min(...Array.from(rowOk));
    const minColOk = Math.min(...Array.from(colOk));
    const edgeBonus = (minRowOk + minColOk) / 32;

    return (
      consistencyRatio *
      consistencyRatio *
      (0.5 + 0.5 * edgeBonus) *
      Math.min(sep, 140) *
      (0.6 + 0.4 * (size / minS))
    );
  };

  let bestScore = -1;
  let best = { x0: 0, y0: 0, size: minS };

  // Coarse search over square sizes (55% to 100% of shorter image side)
  const minSize = Math.max(48, Math.round(minS * 0.55));
  const sizeStep = Math.max(2, Math.round((minS - minSize) / 14));

  for (let size = minS; size >= minSize; size -= sizeStep) {
    const stepX = Math.max(2, Math.round((sw - size) / 10) || 2);
    const stepY = Math.max(2, Math.round((sh - size) / 36) || 2);

    for (let y0 = 0; y0 <= sh - size; y0 += stepY) {
      for (let x0 = 0; x0 <= sw - size; x0 += stepX) {
        const sc = scoreCandidate(x0, y0, size);
        if (sc > bestScore) {
          bestScore = sc;
          best = { x0, y0, size };
        }
      }
    }
  }

  if (bestScore <= 0) return fallback;

  // Fine local refinement (+/- 4px around best in downsampled coordinates)
  let refined = { ...best };
  for (let ds = -4; ds <= 4; ds++) {
    const s = Math.max(minSize, Math.min(minS, best.size + ds));
    for (let dy = -4; dy <= 4; dy++) {
      const y0 = Math.max(0, Math.min(sh - s, best.y0 + dy));
      for (let dx = -4; dx <= 4; dx++) {
        const x0 = Math.max(0, Math.min(sw - s, best.x0 + dx));
        const sc = scoreCandidate(x0, y0, s);
        if (sc > bestScore) {
          bestScore = sc;
          refined = { x0, y0, size: s };
        }
      }
    }
  }

  const coarseX = Math.max(0, Math.round(refined.x0 / scale));
  const coarseY = Math.max(0, Math.round(refined.y0 / scale));
  const coarseSize = Math.max(80, Math.min(w - coarseX, h - coarseY, Math.round(refined.size / scale)));

  // 1-pixel precision snap on full-res canvas around coarse bounds using the 7 inner checkerboard boundaries
  const pad = Math.max(16, Math.round(coarseSize * 0.06));
  const rx0 = Math.max(0, coarseX - pad);
  const ry0 = Math.max(0, coarseY - pad);
  const rw = Math.min(w - rx0, coarseSize + pad * 2);
  const rh = Math.min(h - ry0, coarseSize + pad * 2);

  if (rw >= 64 && rh >= 64) {
    const region = ctx.getImageData(rx0, ry0, rw, rh).data;
    const hLineEnergy = new Float32Array(rh);
    const vLineEnergy = new Float32Array(rw);

    const xSampleStart = Math.floor(rw * 0.08);
    const xSampleEnd = Math.floor(rw * 0.92);
    const ySampleStart = Math.floor(rh * 0.08);
    const ySampleEnd = Math.floor(rh * 0.92);

    for (let y = 2; y < rh - 2; y++) {
      let sum = 0;
      for (let x = xSampleStart; x < xSampleEnd; x += 3) {
        const iTop = ((y - 2) * rw + x) * 4;
        const iBot = ((y + 2) * rw + x) * 4;
        const d =
          Math.abs(region[iTop] - region[iBot]) +
          Math.abs(region[iTop + 1] - region[iBot + 1]) +
          Math.abs(region[iTop + 2] - region[iBot + 2]);
        if (d > 45) sum += d;
      }
      hLineEnergy[y] = sum;
    }

    for (let x = 2; x < rw - 2; x++) {
      let sum = 0;
      for (let y = ySampleStart; y < ySampleEnd; y += 3) {
        const iL = (y * rw + (x - 2)) * 4;
        const iR = (y * rw + (x + 2)) * 4;
        const d =
          Math.abs(region[iL] - region[iR]) +
          Math.abs(region[iL + 1] - region[iR + 1]) +
          Math.abs(region[iL + 2] - region[iR + 2]);
        if (d > 45) sum += d;
      }
      vLineEnergy[x] = sum;
    }

    const snapAxis = (energy: Float32Array, limit: number, initOrigin: number, initSpan: number) => {
      let bestVal = -1;
      let bestO = initOrigin;
      let bestS = initSpan;
      const minSp = Math.max(64, initSpan - pad);
      const maxSp = Math.min(limit, initSpan + pad);
      for (let sp = minSp; sp <= maxSp; sp += 2) {
        const cell = sp / 8;
        const oMin = Math.max(0, initOrigin - pad);
        const oMax = Math.min(limit - sp, initOrigin + pad);
        for (let o = oMin; o <= oMax; o++) {
          let sc = 0;
          for (let k = 1; k <= 7; k++) {
            const p = Math.round(o + k * cell);
            if (p >= 0 && p < limit) sc += energy[p];
          }
          if (sc > bestVal) {
            bestVal = sc;
            bestO = o;
            bestS = sp;
          }
        }
      }
      return { o: bestO, s: bestS };
    };

    const snappedY = snapAxis(hLineEnergy, rh, coarseY - ry0, coarseSize);
    const snappedX = snapAxis(vLineEnergy, rw, coarseX - rx0, coarseSize);

    return {
      xPx: rx0 + snappedX.o,
      yPx: ry0 + snappedY.o,
      wPx: snappedX.s,
      hPx: snappedY.s,
    };
  }

  return {
    xPx: coarseX,
    yPx: coarseY,
    wPx: coarseSize,
    hPx: coarseSize,
  };
}

interface OccupiedCellData {
  sq: string;
  row: number;
  col: number;
  rankNum: number;
  mask: Uint8Array; // 32x32 binary mask
  fgCount: number;
  centerLum: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/**
 * Classifies a 2D piece silhouette using solid-filled geometric signatures calibrated
 * for Staunton / Chess.com Neo 2D piece sets.
 */
function classifyPieceShape(
  cell: OccupiedCellData,
  isWhite: boolean,
  imgData: Uint8ClampedArray,
  stride: number,
  ox: number,
  oy: number
): { type: PieceSymbol; kingScore: number } {
  const N = 32;
  const { mask, minX, maxX, minY, maxY, rankNum } = cell;

  // Fill solid interior (horizontal scanline fill inside bounding outline)
  const solid = new Uint8Array(mask);
  for (let y = minY; y <= maxY; y++) {
    let rFirst = -1;
    let rLast = -1;
    for (let x = minX; x <= maxX; x++) {
      if (solid[y * N + x]) {
        if (rFirst === -1) rFirst = x;
        rLast = x;
      }
    }
    if (rFirst !== -1 && rLast > rFirst) {
      // Only skip top 24% gaps (so Queen crown spikes and King cross stay crisp!)
      const fracY = (y - minY) / Math.max(1, maxY - minY + 1);
      for (let x = rFirst; x <= rLast; x++) {
        if (!solid[y * N + x]) {
          if (fracY >= 0.24) {
            solid[y * N + x] = 1;
          } else if (isWhite) {
            const idx = ((oy + y) * stride + (ox + x)) * 4;
            const lum =
              0.299 * imgData[idx] + 0.587 * imgData[idx + 1] + 0.114 * imgData[idx + 2];
            if (lum > 185) solid[y * N + x] = 1;
          }
        }
      }
    }
  }

  let solidCount = 0;
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (solid[y * N + x]) solidCount++;
    }
  }

  const bw = Math.max(1, maxX - minX + 1);
  const bh = Math.max(1, maxY - minY + 1);
  const fillRatio = solidCount / (bw * bh);

  // Measure horizontal width & run count at specific vertical bands of the bounding box
  const bandMetrics = (y0Frac: number, y1Frac: number) => {
    const y0 = Math.min(N - 1, Math.max(minY, minY + Math.floor(bh * y0Frac)));
    const y1 = Math.min(maxY, Math.max(y0, minY + Math.floor(bh * y1Frac)));
    let maxSpan = 0;
    let avgSpan = 0;
    let maxRuns = 0;
    let rows = 0;

    for (let y = y0; y <= y1; y++) {
      let first = -1;
      let last = -1;
      let runs = 0;
      let prev = 0;
      for (let x = minX; x <= maxX; x++) {
        const v = solid[y * N + x];
        if (v) {
          if (first === -1) first = x;
          last = x;
          if (!prev) runs++;
        }
        prev = v;
      }
      if (first !== -1) {
        const sp = last - first + 1;
        maxSpan = Math.max(maxSpan, sp);
        avgSpan += sp;
      }
      maxRuns = Math.max(maxRuns, runs);
      rows++;
    }
    const r = Math.max(1, rows);
    return {
      maxSpanRatio: maxSpan / bw,
      avgSpanRatio: avgSpan / r / bw,
      maxRuns,
    };
  };

  const top15 = bandMetrics(0.0, 0.15);
  const top30 = bandMetrics(0.12, 0.30);
  const neck = bandMetrics(0.32, 0.48);
  const shoulder = bandMetrics(0.35, 0.62);

  // Pixel-by-pixel mirror XOR + row-center horizontal swing
  // Symmetric pieces (p,r,b,q,k) have ~0 center swing & low XOR; Knights have large swing & high XOR!
  const baseStart = minY + Math.floor(bh * 0.78);
  let baseCenterSum = 0;
  let baseCenterCount = 0;
  for (let y = baseStart; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (solid[y * N + x]) {
        baseCenterSum += x;
        baseCenterCount++;
      }
    }
  }
  const baseCenterX = baseCenterCount > 0 ? baseCenterSum / baseCenterCount : (minX + maxX) / 2;

  let xorMismatch = 0;
  let xorUnion = 0;
  let maxRowShift = 0;
  let shiftSum = 0;
  let shiftRows = 0;
  const bandStart = minY + Math.floor(bh * 0.16);
  const bandEnd = minY + Math.floor(bh * 0.75);

  for (let y = bandStart; y <= bandEnd; y++) {
    let rSum = 0;
    let rCnt = 0;
    for (let x = minX; x <= maxX; x++) {
      const a = solid[y * N + x];
      if (a) {
        rSum += x;
        rCnt++;
      }
      const mirrorX = Math.round(2 * baseCenterX - x);
      const b = mirrorX >= minX && mirrorX <= maxX ? solid[y * N + mirrorX] : 0;
      if (a || b) xorUnion++;
      if (a !== b) xorMismatch++;
    }
    if (rCnt >= 3) {
      const shift = Math.abs(rSum / rCnt - baseCenterX) / bw;
      maxRowShift = Math.max(maxRowShift, shift);
      shiftSum += shift;
      shiftRows++;
    }
  }
  const mirrorXor = xorMismatch / Math.max(1, xorUnion);
  const avgRowShift = shiftSum / Math.max(1, shiftRows);
  // Combined asymmetry score: ~0.05-0.14 for symmetric pieces, ~0.28-0.55 for Knights!
  const mirrorAsymmetry = mirrorXor * 0.6 + avgRowShift * 1.4 + maxRowShift * 0.4;

  const isBackRank = rankNum === 1 || rankNum === 8;

  // 1. Pawn: smaller bounding area, shorter & narrower than major pieces, symmetric
  let pawnScore = 0;
  if (!isBackRank) {
    if (bw <= 18) pawnScore += 2.4;
    else if (bw <= 20) pawnScore += 1.0;
    else pawnScore -= 2.5;

    if (bh <= 22) pawnScore += 2.0;
    else if (bh <= 24) pawnScore += 0.7;
    else pawnScore -= 2.0;

    if (solidCount <= 225) pawnScore += 2.0;
    else if (solidCount <= 255) pawnScore += 0.6;
    else pawnScore -= 2.0;

    if (top15.maxRuns === 1 && top15.maxSpanRatio <= 0.62) pawnScore += 1.4;
    if (neck.avgSpanRatio <= 0.56) pawnScore += 1.0;
    if (mirrorAsymmetry < 0.16) pawnScore += 0.8;
    else pawnScore -= 1.5;
  } else {
    pawnScore = -99;
  }

  // 2. Rook: wide flat crenellated top, straight column, high rectangular fill, symmetric
  let rookScore = 0;
  if (top15.maxSpanRatio >= 0.62) rookScore += 2.5;
  if (top30.avgSpanRatio >= 0.56) rookScore += 1.4;
  if (neck.avgSpanRatio >= 0.54 && neck.avgSpanRatio <= 0.82) rookScore += 1.5;
  if (fillRatio >= 0.62) rookScore += 1.5;
  if (mirrorAsymmetry < 0.15) rookScore += 0.8;
  else rookScore -= 2.5;
  if (bw >= 17 && bw <= 22) rookScore += 0.8;

  // 3. Knight: strong row-by-row mirror asymmetry (snout left, chin notch, curved mane)
  let knightScore = 0;
  if (mirrorAsymmetry >= 0.21) knightScore += 4.8;
  else if (mirrorAsymmetry >= 0.16) knightScore += 2.8;
  else knightScore -= 2.2;
  if (bh >= 20) knightScore += 1.2;
  if (bw >= 17) knightScore += 1.0;

  // 4. Queen: wide multi-pronged crown at very top, symmetric
  let queenScore = 0;
  if (top15.maxSpanRatio >= 0.62) queenScore += 2.0;
  else queenScore -= 2.0;
  if (top30.maxSpanRatio >= 0.80) queenScore += 2.2;
  if (top15.maxRuns >= 2 || top30.maxRuns >= 3) queenScore += 1.6;
  if (bw >= 21) queenScore += 1.4;
  else if (bw <= 18) queenScore -= 2.5;
  if (bh >= 22) queenScore += 1.0;
  if (mirrorAsymmetry >= 0.17) queenScore -= 2.8;

  // 5. King: tallest, narrow cross at top (<= 0.44), very wide rounded shoulders in mid, symmetric
  let kingScore = 0;
  if (bh >= 23) kingScore += 1.8;
  if (bw >= 21) kingScore += 1.4;
  else if (bw <= 18) kingScore -= 2.2;
  if (top15.maxSpanRatio <= 0.46) kingScore += 2.6;
  else kingScore -= 1.8;
  if (shoulder.maxSpanRatio >= 0.82) kingScore += 2.2;
  if (mirrorAsymmetry < 0.16) kingScore += 0.8;
  else kingScore -= 2.5;

  // 6. Bishop: tall, pointed narrow top (<= 0.42), medium-round belly, symmetric
  let bishopScore = 0;
  if (bh >= 22) bishopScore += 1.6;
  if (bw >= 18 && bw <= 23) bishopScore += 1.2;
  if (top15.maxSpanRatio <= 0.44) bishopScore += 2.6;
  else bishopScore -= 2.0;
  if (neck.avgSpanRatio >= 0.45 && neck.avgSpanRatio <= 0.72) bishopScore += 1.2;
  if (shoulder.maxSpanRatio < 0.83) bishopScore += 1.0;
  if (mirrorAsymmetry < 0.16) bishopScore += 0.8;
  else bishopScore -= 2.5;

  const candidates: { type: PieceSymbol; score: number }[] = [
    { type: 'p', score: pawnScore },
    { type: 'r', score: rookScore },
    { type: 'n', score: knightScore },
    { type: 'b', score: bishopScore },
    { type: 'q', score: queenScore },
    { type: 'k', score: kingScore },
  ];
  candidates.sort((a, b) => b.score - a.score);

  return { type: candidates[0].type, kingScore };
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

  // Pass 1: Global Light & Dark square colors from square corners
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
      // Top-right corner of square (avoids rank/file labels and centered pieces)
      const rArr: number[] = [];
      const gArr: number[] = [];
      const bArr: number[] = [];
      for (let y = 2; y <= 5; y++) {
        for (let x = N - 6; x <= N - 3; x++) {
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
  const bgTolerance = 25;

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

      const rawMask = new Uint8Array(N * N);
      for (let y = CORE_MIN; y <= CORE_MAX; y++) {
        for (let x = CORE_MIN; x <= CORE_MAX; x++) {
          // Skip tiny Chess.com rank numbers (top-left of col 0) and file letters (bottom-right of row 7)
          if (col === 0 && x <= 6 && y <= 8) continue;
          if (row === 7 && x >= 26 && y >= 25) continue;

          const idx = ((oy + y) * stride + (ox + x)) * 4;
          const r = imgData[idx];
          const g = imgData[idx + 1];
          const b = imgData[idx + 2];

          const d0 = Math.hypot(r - c0.r, g - c0.g, b - c0.b);
          const d1 = Math.hypot(r - c1.r, g - c1.g, b - c1.b);

          if (d0 > bgTolerance && d1 > bgTolerance) {
            rawMask[y * N + x] = 1;
          }
        }
      }

      // Keep only pixels connected (8-neighbor) to the central piece region [9..22, 9..23]
      // so any stray corner coordinate labels or border speckles are removed completely!
      const mask = new Uint8Array(N * N);
      const queue: number[] = [];
      for (let y = 9; y <= 23; y++) {
        for (let x = 9; x <= 22; x++) {
          const p = y * N + x;
          if (rawMask[p] && !mask[p]) {
            mask[p] = 1;
            queue.push(p);
          }
        }
      }
      let head = 0;
      while (head < queue.length) {
        const cur = queue[head++];
        const cy = Math.floor(cur / N);
        const cx = cur % N;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx >= CORE_MIN && nx <= CORE_MAX && ny >= CORE_MIN && ny <= CORE_MAX) {
              const np = ny * N + nx;
              if (rawMask[np] && !mask[np]) {
                mask[np] = 1;
                queue.push(np);
              }
            }
          }
        }
      }

      let fgCount = 0;
      let minX = N;
      let maxX = -1;
      let minY = N;
      let maxY = -1;
      for (let y = CORE_MIN; y <= CORE_MAX; y++) {
        for (let x = CORE_MIN; x <= CORE_MAX; x++) {
          if (mask[y * N + x]) {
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
      if (fgCount < 42 || bh < 9 || bw < 7) {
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
        col,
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
    const ox = cell.col * N;
    const oy = cell.row * N;

    const { type, kingScore } = classifyPieceShape(
      cell,
      isWhite,
      imgData,
      stride,
      ox,
      oy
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

  const fixExtraKings = (kings: { sq: string; score: number }[], color: Color) => {
    if (kings.length <= 1) return;
    kings.sort((a, b) => b.score - a.score);
    for (let i = 1; i < kings.length; i++) {
      board[kings[i].sq] = { type: 'q', color };
    }
  };
  fixExtraKings(whiteKings, 'w');
  fixExtraKings(blackKings, 'b');

  let orientationHint = '';
  if (whiteCount > 0 && blackCount > 0) {
    const avgW = whiteRowSum / whiteCount;
    const avgB = blackRowSum / blackCount;
    if (bottomColor === 'w' && avgW < avgB - 2) {
      orientationHint =
        ' (Tips: di foto Putih tampak di atas — setel "Di Foto, Sisi Bawah" ke Hitam).';
    } else if (bottomColor === 'b' && avgB < avgW - 2) {
      orientationHint =
        ' (Tips: di foto Hitam tampak di atas — setel "Di Foto, Sisi Bawah" ke Putih).';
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
