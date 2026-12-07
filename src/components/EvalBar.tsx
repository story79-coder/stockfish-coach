import React from 'react';
import type { EvalScore, PlayerColor } from '../types/chess';
import { evalToWhitePercent, formatEval } from '../engine/stockfishService';

interface EvalBarProps {
  score?: EvalScore;
  orientation: PlayerColor;
  compact?: boolean;
}

export const EvalBar: React.FC<EvalBarProps> = ({ score, orientation, compact = false }) => {
  const whitePct = evalToWhitePercent(score);
  const label = formatEval(score);
  const whiteAdvantage = score?.mate !== undefined ? score.mate > 0 : (score?.cp ?? 0) >= 0;

  return (
    <div
      className={`relative flex flex-col self-stretch overflow-hidden rounded-lg border border-slate-700/80 bg-slate-900 select-none shrink-0 ${
        compact ? 'w-7 min-h-[200px]' : 'w-8 min-h-[320px]'
      }`}
      title={`Evaluasi Stockfish: ${label}`}
    >
      {orientation === 'w' ? (
        <>
          {/* Black bar on top */}
          <div
            className="w-full bg-slate-800 transition-all duration-500 ease-out"
            style={{ flexGrow: Math.max(0.01, 100 - whitePct), flexBasis: 0 }}
          />
          {/* White bar on bottom */}
          <div
            className="w-full bg-slate-100 transition-all duration-500 ease-out"
            style={{ flexGrow: Math.max(0.01, whitePct), flexBasis: 0 }}
          />
        </>
      ) : (
        <>
          {/* White bar on top when flipped */}
          <div
            className="w-full bg-slate-100 transition-all duration-500 ease-out"
            style={{ flexGrow: Math.max(0.01, whitePct), flexBasis: 0 }}
          />
          {/* Black bar on bottom */}
          <div
            className="w-full bg-slate-800 transition-all duration-500 ease-out"
            style={{ flexGrow: Math.max(0.01, 100 - whitePct), flexBasis: 0 }}
          />
        </>
      )}

      {/* Score text */}
      <span
        className={`absolute left-0 right-0 text-center font-mono font-bold tracking-tighter leading-none pointer-events-none px-0.5 ${
          compact
            ? label.length >= 5
              ? 'text-[8px]'
              : 'text-[9px]'
            : label.length >= 5
              ? 'text-[9px]'
              : 'text-[10px]'
        } ${
          whiteAdvantage
            ? orientation === 'w'
              ? 'bottom-1.5 text-slate-900'
              : 'top-1.5 text-slate-900'
            : orientation === 'w'
              ? 'top-1.5 text-slate-100'
              : 'bottom-1.5 text-slate-100'
        }`}
      >
        {label}
      </span>
    </div>
  );
};
