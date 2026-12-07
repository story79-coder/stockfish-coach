export type GameMode = 'vs-ai' | 'sandbox';
export type PlayerColor = 'w' | 'b';
export type PipMode = 'none' | 'document' | 'video' | 'floating-inpage';

export interface EvalScore {
  /** Centipawn score from White's perspective (+ = White better, - = Black better) */
  cp?: number;
  /** Mate in N moves from White's perspective (+ = White mates, - = Black mates) */
  mate?: number;
}

export interface EngineLine {
  multipv: number;
  depth: number;
  score: EvalScore;
  pvUci: string[];
  pvSan: string[];
  bestMoveUci: string;
  bestMoveSan: string;
  from: string;
  to: string;
  explanation: string;
}

export type MoveQuality =
  | 'best'
  | 'excellent'
  | 'good'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder';

export interface MoveFeedback {
  quality: MoveQuality;
  cpLoss: number;
  playedSan: string;
  bestMoveSan: string;
  summary: string;
}

export interface MoveRecord {
  san: string;
  uci: string;
  fenBefore: string;
  fenAfter: string;
  from: string;
  to: string;
  color: PlayerColor;
  moveNumber: number;
  feedback?: MoveFeedback;
  evalAfter?: EvalScore;
}

export interface PendingPromotion {
  from: string;
  to: string;
  color: PlayerColor;
}
