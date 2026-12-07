import { Chess, type PieceSymbol } from 'chess.js';
import type { EngineLine, EvalScore, MoveFeedback, MoveQuality } from '../types/chess';

const PIECE_NAME_ID: Record<PieceSymbol, string> = {
  p: 'Pion',
  n: 'Kuda',
  b: 'Gajah',
  r: 'Benteng',
  q: 'Menteri',
  k: 'Raja',
};

const CENTER_SQUARES = new Set(['d4', 'd5', 'e4', 'e5']);
const EXTENDED_CENTER = new Set(['c3', 'c4', 'c5', 'c6', 'd3', 'd6', 'e3', 'e6', 'f3', 'f4', 'f5', 'f6']);

export function formatEval(score?: EvalScore): string {
  if (!score) return '0.0';
  if (score.mate !== undefined) {
    return score.mate > 0 ? `+M${score.mate}` : `-M${Math.abs(score.mate)}`;
  }
  const pawns = (score.cp ?? 0) / 100;
  const sign = pawns > 0.05 ? '+' : '';
  return `${sign}${pawns.toFixed(1)}`;
}

/** Converts EvalScore into a 0..100 percentage for White's bar height */
export function evalToWhitePercent(score?: EvalScore): number {
  if (!score) return 50;
  if (score.mate !== undefined) {
    return score.mate > 0 ? 100 : 0;
  }
  const cp = score.cp ?? 0;
  // Smooth sigmoid-like mapping used by chess analysis UIs
  const clamped = Math.max(-1500, Math.min(1500, cp));
  const winProb = 50 + 50 * (2 / (1 + Math.exp(-0.00368 * clamped)) - 1);
  return Math.max(4, Math.min(96, winProb));
}

export function accuracyToSkillLevel(accuracy: number): number {
  const clamped = Math.max(60, Math.min(90, accuracy));
  // Maps 60% -> Skill Level 2, 75% -> Skill Level 9, 90% -> Skill Level 16
  return Math.round(((clamped - 60) / 30) * 14 + 2);
}

export function skillLevelToAccuracy(skillLevel: number): number {
  const clamped = Math.max(0, Math.min(20, skillLevel));
  const mapped = Math.round(60 + ((clamped - 2) / 14) * 30);
  return Math.max(60, Math.min(90, mapped));
}

export function accuracyToDepth(accuracy: number): number {
  const clamped = Math.max(60, Math.min(90, accuracy));
  // Maps 60% -> depth 6, 75% -> depth 10, 90% -> depth 14
  return Math.round(((clamped - 60) / 30) * 8 + 6);
}

/**
 * Picks a human-like move from MultiPV candidates calibrated to target accuracy (60..90%).
 * Avoids throwing away forced mates or huge blunders when possible at higher accuracy.
 */
function pickMoveByAccuracy(
  lines: EngineLine[],
  accuracy: number,
  fallbackBestMove: string,
  turn: 'w' | 'b'
): string {
  if (lines.length <= 1) return fallbackBestMove || lines[0]?.bestMoveUci || '';

  const clamped = Math.max(60, Math.min(90, accuracy));
  // Normalize scores to the mover's perspective (higher = better for side to move)
  const moverEval = (line: EngineLine) => {
    const raw = evalToComparableCp(line.score);
    return turn === 'w' ? raw : -raw;
  };

  const bestEval = moverEval(lines[0]);
  // Probability of picking #1, #2, #3 based on accuracy 60..90
  const t = (clamped - 60) / 30; // 0 at 60%, 1 at 90%
  const pBest = 0.42 + t * 0.46; // 42% at 60% acc -> 88% at 90% acc
  const maxLoss = Math.round(220 - t * 155); // 220cp window at 60% -> 65cp at 90%

  const roll = Math.random();
  if (roll < pBest) {
    return lines[0].bestMoveUci;
  }

  const eligible = lines.filter((line, idx) => {
    if (idx === 0) return false;
    const loss = bestEval - moverEval(line);
    return loss <= maxLoss;
  });

  if (eligible.length === 0) {
    return lines[0].bestMoveUci;
  }

  const pickIdx = Math.min(eligible.length - 1, roll < pBest + 0.32 ? 0 : 1);
  return eligible[pickIdx].bestMoveUci;
}
/** Normalized numeric value in centipawns for comparing two evaluations */
export function evalToComparableCp(score?: EvalScore): number {
  if (!score) return 0;
  if (score.mate !== undefined) {
    return score.mate > 0 ? 10000 - score.mate * 10 : -10000 - score.mate * 10;
  }
  return score.cp ?? 0;
}

export function classifyMove(
  playedColor: 'w' | 'b',
  evalBefore: EvalScore | undefined,
  evalAfter: EvalScore | undefined,
  playedSan: string,
  bestMoveSan: string,
  playedUci: string,
  bestMoveUci: string
): MoveFeedback {
  if (playedUci === bestMoveUci) {
    return {
      quality: 'best',
      cpLoss: 0,
      playedSan,
      bestMoveSan,
      summary: `${playedSan} adalah langkah terbaik menurut Stockfish!`,
    };
  }

  const beforeCp = evalToComparableCp(evalBefore);
  const afterCp = evalToComparableCp(evalAfter);
  // From the mover's perspective, a drop in advantage is positive cpLoss
  const diff = playedColor === 'w' ? beforeCp - afterCp : afterCp - beforeCp;
  const cpLoss = Math.max(0, Math.round(diff));

  let quality: MoveQuality = 'good';
  let summary = '';

  if (cpLoss <= 20) {
    quality = 'excellent';
    summary = `${playedSan} sangat kuat (hampir setara ${bestMoveSan}).`;
  } else if (cpLoss <= 55) {
    quality = 'good';
    summary = `${playedSan} langkah solid. Alternatif utama: ${bestMoveSan}.`;
  } else if (cpLoss <= 120) {
    quality = 'inaccuracy';
    summary = `Kurang akurat (+${(cpLoss / 100).toFixed(1)} hilang). Lebih baik: ${bestMoveSan}.`;
  } else if (cpLoss <= 260) {
    quality = 'mistake';
    summary = `Kesalahan taktis/posisional (-${(cpLoss / 100).toFixed(1)}). Seharusnya: ${bestMoveSan}.`;
  } else {
    quality = 'blunder';
    summary = `Blunder! Kehilangan keuntungan signifikan. Langkah terbaik: ${bestMoveSan}.`;
  }

  return {
    quality,
    cpLoss,
    playedSan,
    bestMoveSan,
    summary,
  };
}

export function convertUciPvToSan(
  fen: string,
  pvUci: string[]
): { pvSan: string[]; firstSan: string; explanation: string } {
  const game = new Chess(fen);
  const pvSan: string[] = [];
  let firstMoveDetails: {
    san: string;
    piece: PieceSymbol;
    captured?: PieceSymbol;
    promotion?: PieceSymbol;
    isCastle: boolean;
    isCheck: boolean;
    isCheckmate: boolean;
    to: string;
    from: string;
  } | null = null;

  for (let i = 0; i < Math.min(pvUci.length, 6); i++) {
    const uci = pvUci[i];
    if (!uci || uci.length < 4) break;
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promotion = uci.length > 4 ? (uci[4] as PieceSymbol) : undefined;
    try {
      const move = game.move({ from, to, promotion });
      if (!move) break;
      pvSan.push(move.san);
      if (i === 0) {
        firstMoveDetails = {
          san: move.san,
          piece: move.piece,
          captured: move.captured,
          promotion: move.promotion,
          isCastle: move.isKingsideCastle() || move.isQueensideCastle(),
          isCheck: game.inCheck(),
          isCheckmate: game.isCheckmate(),
          to: move.to,
          from: move.from,
        };
      }
    } catch {
      break;
    }
  }

  let explanation = 'Mengembangkan posisi dan menjaga inisiatif.';
  if (firstMoveDetails) {
    const pieceName = PIECE_NAME_ID[firstMoveDetails.piece];
    if (firstMoveDetails.isCheckmate) {
      explanation = `Skakmat langsung dengan ${pieceName} ke ${firstMoveDetails.to}!`;
    } else if (firstMoveDetails.promotion) {
      explanation = `Promosi pion menjadi ${PIECE_NAME_ID[firstMoveDetails.promotion]} di ${firstMoveDetails.to}!`;
    } else if (firstMoveDetails.isCastle) {
      explanation = 'Rokade untuk mengamankan Raja dan mengaktifkan Benteng.';
    } else if (firstMoveDetails.isCheck && firstMoveDetails.captured) {
      explanation = `Skak sambil memakan ${PIECE_NAME_ID[firstMoveDetails.captured]} lawan di ${firstMoveDetails.to}.`;
    } else if (firstMoveDetails.isCheck) {
      explanation = `Memberi tekanan skak ke Raja lawan dengan ${pieceName}.`;
    } else if (firstMoveDetails.captured) {
      explanation = `Memakan ${PIECE_NAME_ID[firstMoveDetails.captured]} lawan di ${firstMoveDetails.to}.`;
    } else if (CENTER_SQUARES.has(firstMoveDetails.to)) {
      explanation = `Menempatkan ${pieceName} untuk menguasai pusat papan (${firstMoveDetails.to}).`;
    } else if (
      (firstMoveDetails.piece === 'n' || firstMoveDetails.piece === 'b') &&
      EXTENDED_CENTER.has(firstMoveDetails.to)
    ) {
      explanation = `Mengembangkan ${pieceName} ke petak aktif ${firstMoveDetails.to}.`;
    } else if (firstMoveDetails.piece === 'r') {
      explanation = `Menempatkan Benteng di jalur aktif ${firstMoveDetails.to}.`;
    } else if (firstMoveDetails.piece === 'q') {
      explanation = `Mengaktifkan Menteri ke ${firstMoveDetails.to} untuk menekan posisi lawan.`;
    } else {
      explanation = `Memindahkan ${pieceName} ke ${firstMoveDetails.to} untuk memperbaiki koordinasi bidak.`;
    }
  }

  return {
    pvSan,
    firstSan: firstMoveDetails?.san ?? pvUci[0] ?? '-',
    explanation,
  };
}

interface SearchJob {
  id: number;
  fen: string;
  type: 'analyze' | 'bestmove';
  depth: number;
  multiPv: number;
  skillLevel: number;
  moveTimeMs?: number;
  onUpdate?: (lines: EngineLine[]) => void;
  resolve: (result: { bestMove: string; lines: EngineLine[] }) => void;
  reject: (err: Error) => void;
}

class StockfishService {
  private worker: Worker | null = null;
  private initPromise: Promise<void> | null = null;
  private isReady = false;
  private currentJob: SearchJob | null = null;
  private pendingJob: SearchJob | null = null;
  private awaitingReadyOk = false;
  private jobCounter = 0;
  private linesMap = new Map<number, EngineLine>();

  public async init(): Promise<void> {
    if (this.isReady && this.worker) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = new Promise<void>((resolve, reject) => {
      try {
        const workerUrl = new URL(
          `${import.meta.env.BASE_URL}engine/stockfish-19-lite-single.js`,
          window.location.href
        );
        const worker = new Worker(workerUrl);
        this.worker = worker;

        let uciOkReceived = false;

        const onMessage = (e: MessageEvent<string>) => {
          const line = typeof e.data === 'string' ? e.data.trim() : '';
          if (!line) return;

          if (!uciOkReceived && line === 'uciok') {
            uciOkReceived = true;
            worker.postMessage('setoption name Hash value 32');
            worker.postMessage('isready');
            return;
          }

          if (!this.isReady && line === 'readyok') {
            this.isReady = true;
            worker.onmessage = this.handleEngineMessage;
            resolve();
            return;
          }
        };

        worker.onmessage = onMessage;
        worker.onerror = (err) => {
          this.initPromise = null;
          reject(new Error(`Gagal memuat Stockfish WASM: ${err.message}`));
        };

        worker.postMessage('uci');
      } catch (err) {
        this.initPromise = null;
        reject(err instanceof Error ? err : new Error('Worker init failed'));
      }
    });

    return this.initPromise;
  }

  private handleEngineMessage = (e: MessageEvent<string>) => {
    const line = typeof e.data === 'string' ? e.data.trim() : '';
    if (!line) return;

    if (this.awaitingReadyOk) {
      if (line === 'readyok') {
        this.awaitingReadyOk = false;
        this.startPendingJob();
      }
      return;
    }

    const job = this.currentJob;
    if (!job) return;

    if (line.startsWith('info ') && line.includes(' pv ')) {
      const parsed = this.parseInfoLine(line, job.fen);
      if (parsed) {
        this.linesMap.set(parsed.multipv, parsed);
        if (job.onUpdate) {
          const sorted = Array.from(this.linesMap.values()).sort(
            (a, b) => a.multipv - b.multipv
          );
          job.onUpdate(sorted);
        }
      }
      return;
    }

    if (line.startsWith('bestmove ')) {
      const parts = line.split(/\s+/);
      const bestMove = parts[1] || '';
      const sorted = Array.from(this.linesMap.values()).sort(
        (a, b) => a.multipv - b.multipv
      );
      this.currentJob = null;
      job.resolve({ bestMove, lines: sorted });

      if (this.pendingJob) {
        this.prepareAndStartPending();
      }
    }
  };

  private parseInfoLine(line: string, fen: string): EngineLine | null {
    // Ignore upperbound/lowerbound partial evaluations unless no exact exists
    if (line.includes(' upperbound') || line.includes(' lowerbound')) {
      return null;
    }

    const depthMatch = line.match(/\bdepth\s+(\d+)/);
    const multipvMatch = line.match(/\bmultipv\s+(\d+)/);
    const cpMatch = line.match(/\bscore\s+cp\s+(-?\d+)/);
    const mateMatch = line.match(/\bscore\s+mate\s+(-?\d+)/);
    const pvMatch = line.match(/\bpv\s+(.+)$/);

    if (!pvMatch || (!cpMatch && !mateMatch)) return null;

    const depth = depthMatch ? parseInt(depthMatch[1], 10) : 1;
    const multipv = multipvMatch ? parseInt(multipvMatch[1], 10) : 1;
    const pvUci = pvMatch[1].trim().split(/\s+/);
    if (!pvUci.length || !pvUci[0]) return null;

    // Normalize score to White's perspective
    const turn = fen.split(' ')[1] === 'b' ? 'b' : 'w';
    const multiplier = turn === 'w' ? 1 : -1;

    const score: EvalScore = {};
    if (mateMatch) {
      score.mate = parseInt(mateMatch[1], 10) * multiplier;
    } else if (cpMatch) {
      score.cp = parseInt(cpMatch[1], 10) * multiplier;
    }

    const { pvSan, firstSan, explanation } = convertUciPvToSan(fen, pvUci);
    const bestMoveUci = pvUci[0];

    return {
      multipv,
      depth,
      score,
      pvUci,
      pvSan,
      bestMoveUci,
      bestMoveSan: firstSan,
      from: bestMoveUci.slice(0, 2),
      to: bestMoveUci.slice(2, 4),
      explanation,
    };
  }

  private scheduleJob(job: SearchJob) {
    // Cancel any previously pending unstarted job cleanly
    if (this.pendingJob) {
      this.pendingJob.resolve({ bestMove: '', lines: [] });
      this.pendingJob = null;
    }

    this.pendingJob = job;

    if (this.currentJob) {
      if (!this.awaitingReadyOk) {
        this.awaitingReadyOk = true;
        this.currentJob.resolve({ bestMove: '', lines: [] });
        this.currentJob = null;
        this.worker?.postMessage('stop');
        this.worker?.postMessage('isready');
      }
      return;
    }

    if (!this.awaitingReadyOk) {
      this.prepareAndStartPending();
    }
  }

  private prepareAndStartPending() {
    if (!this.worker || !this.pendingJob) return;
    this.awaitingReadyOk = true;
    this.worker.postMessage('isready');
  }

  private startPendingJob() {
    if (!this.worker || !this.pendingJob) return;
    const job = this.pendingJob;
    this.pendingJob = null;
    this.currentJob = job;
    this.linesMap.clear();

    this.worker.postMessage(`setoption name MultiPV value ${job.multiPv}`);
    this.worker.postMessage(`setoption name Skill Level value ${job.skillLevel}`);
    this.worker.postMessage(`position fen ${job.fen}`);
    if (job.moveTimeMs && job.type === 'bestmove') {
      this.worker.postMessage(`go depth ${job.depth} movetime ${job.moveTimeMs}`);
    } else {
      this.worker.postMessage(`go depth ${job.depth}`);
    }
  }

  public async analyzePosition(
    fen: string,
    options: {
      depth?: number;
      multiPv?: number;
      skillLevel?: number;
      onUpdate?: (lines: EngineLine[]) => void;
    } = {}
  ): Promise<EngineLine[]> {
    await this.init();
    const game = new Chess(fen);
    if (game.isGameOver()) {
      return [];
    }

    return new Promise((resolve, reject) => {
      const id = ++this.jobCounter;
      this.scheduleJob({
        id,
        fen,
        type: 'analyze',
        depth: options.depth ?? 14,
        multiPv: options.multiPv ?? 3,
        skillLevel: options.skillLevel ?? 20,
        onUpdate: options.onUpdate,
        resolve: ({ lines }) => resolve(lines),
        reject,
      });
    });
  }

  public async getBestMove(
    fen: string,
    options: {
      skillLevel?: number;
      accuracy?: number;
      depth?: number;
      moveTimeMs?: number;
    } = {}
  ): Promise<string> {
    await this.init();
    const game = new Chess(fen);
    if (game.isGameOver()) {
      return '';
    }

    const turn = game.turn();
    const targetAcc = options.accuracy;

    return new Promise((resolve, reject) => {
      const id = ++this.jobCounter;
      this.scheduleJob({
        id,
        fen,
        type: 'bestmove',
        depth: options.depth ?? 12,
        multiPv: targetAcc !== undefined ? 3 : 1,
        skillLevel: options.skillLevel ?? 10,
        moveTimeMs: options.moveTimeMs ?? 900,
        resolve: ({ bestMove, lines }) => {
          if (targetAcc !== undefined && lines.length > 0) {
            resolve(pickMoveByAccuracy(lines, targetAcc, bestMove, turn));
          } else {
            resolve(bestMove);
          }
        },
        reject,
      });
    });
  }

  public stop() {
    if (this.pendingJob) {
      this.pendingJob.resolve({ bestMove: '', lines: [] });
      this.pendingJob = null;
    }
    if (this.currentJob) {
      this.currentJob.resolve({ bestMove: '', lines: [] });
      this.currentJob = null;
    }
    this.worker?.postMessage('stop');
  }
}

export const stockfishService = new StockfishService();
