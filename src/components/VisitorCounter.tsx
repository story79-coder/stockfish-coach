import React, { useEffect, useState } from 'react';
import { Users } from 'lucide-react';

const COUNTER_NS = 'story79-coder-stockfish-coach';
const COUNTER_KEY = 'visits';
const SESSION_HIT_KEY = 'stockfish_coach_visit_counted_v1';
const SESSION_VALUE_KEY = 'stockfish_coach_visit_value_v1';

export const VisitorCounter: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const [count, setCount] = useState<number | null>(() => {
    try {
      const saved = sessionStorage.getItem(SESSION_VALUE_KEY);
      return saved ? Number(saved) : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    let active = true;

    const loadCounter = async () => {
      const isLocal =
        window.location.hostname === 'localhost' ||
        window.location.hostname === '127.0.0.1';
      const alreadyCounted = sessionStorage.getItem(SESSION_HIT_KEY) === '1';
      const action = !isLocal && !alreadyCounted ? 'hit' : 'get';

      try {
        const res = await fetch(
          `https://abacus.jasoncameron.dev/${action}/${COUNTER_NS}/${COUNTER_KEY}`
        );
        if (!res.ok) return;
        const data = (await res.json()) as { value?: number };
        if (typeof data.value === 'number' && active) {
          setCount(data.value);
          try {
            sessionStorage.setItem(SESSION_VALUE_KEY, String(data.value));
            if (action === 'hit') {
              sessionStorage.setItem(SESSION_HIT_KEY, '1');
            }
          } catch {
            // ignore
          }
        }
      } catch {
        // Ignore network/adblock failure gracefully
      }
    };

    loadCounter();
    return () => {
      active = false;
    };
  }, []);

  return (
    <div
      className={`inline-flex items-center gap-1.5 rounded-full border border-slate-800 bg-slate-900/90 text-slate-300 ${
        compact ? 'px-2.5 py-1 text-[11px]' : 'px-3 py-1.5 text-xs'
      }`}
      title="Total pengunjung website"
    >
      <Users className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
      <span>Pengunjung:</span>
      <span className="font-mono font-bold text-white">
        {count !== null ? count.toLocaleString('id-ID') : '—'}
      </span>
    </div>
  );
};
