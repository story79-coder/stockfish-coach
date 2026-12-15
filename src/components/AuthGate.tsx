import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, Lock, ShieldCheck, Swords } from 'lucide-react';
import { VisitorCounter } from './VisitorCounter';

// SHA-256 of "<username>:<password>" — plaintext credentials are never stored in source
const EXPECTED_CREDENTIAL_HASH =
  'c6b45ce468cd844905ea4ff7f7df272d92dd9138a542069dc86e6cafe0d95671';
const STORAGE_AUTH_KEY = 'stockfish_coach_auth_token_v1';

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

interface AuthGateProps {
  children: (props: { onLock: () => void }) => React.ReactNode;
}

export const AuthGate: React.FC<AuthGateProps> = ({ children }) => {
  const [unlocked, setUnlocked] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_AUTH_KEY) === EXPECTED_CREDENTIAL_HASH;
    } catch {
      return false;
    }
  });
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    try {
      if (localStorage.getItem(STORAGE_AUTH_KEY) === EXPECTED_CREDENTIAL_HASH) {
        setUnlocked(true);
      }
    } catch {
      // ignore storage failure
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setChecking(true);
    try {
      const candidateHash = await sha256Hex(`${username.trim()}:${password}`);
      if (candidateHash === EXPECTED_CREDENTIAL_HASH) {
        try {
          localStorage.setItem(STORAGE_AUTH_KEY, EXPECTED_CREDENTIAL_HASH);
        } catch {
          // ignore
        }
        setUnlocked(true);
        setPassword('');
      } else {
        setError('Username atau password salah. Silakan periksa kembali.');
      }
    } catch {
      setError('Gagal memverifikasi kredensial di browser ini.');
    } finally {
      setChecking(false);
    }
  };

  const handleLock = () => {
    try {
      localStorage.removeItem(STORAGE_AUTH_KEY);
    } catch {
      // ignore
    }
    setUnlocked(false);
    setUsername('');
    setPassword('');
  };

  if (unlocked) {
    return <>{children({ onLock: handleLock })}</>;
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-slate-900/95 border border-slate-800 p-6 shadow-2xl flex flex-col gap-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-700 flex items-center justify-center shadow-lg shadow-emerald-900/30">
              <Swords className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-base font-bold text-white">Stockfish Coach</h1>
              <p className="text-xs text-slate-400">Akses Privat Terkunci</p>
            </div>
          </div>
          <div className="w-9 h-9 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center text-emerald-400">
            <Lock className="w-4 h-4" />
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="auth-username"
              className="text-xs font-semibold text-slate-300"
            >
              Username
            </label>
            <input
              id="auth-username"
              type="text"
              autoComplete="username"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Masukkan username..."
              className="w-full px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="auth-password"
              className="text-xs font-semibold text-slate-300"
            >
              Password
            </label>
            <div className="relative">
              <input
                id="auth-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Masukkan password..."
                className="w-full px-3 py-2.5 pr-10 rounded-xl bg-slate-950 border border-slate-700 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
              />
              <button
                type="button"
                onClick={() => setShowPassword((s) => !s)}
                aria-label={showPassword ? 'Sembunyikan password' : 'Lihat password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          {error && (
            <div className="rounded-xl bg-rose-500/15 border border-rose-500/40 px-3 py-2 text-xs text-rose-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={checking}
            className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-bold shadow-lg shadow-emerald-950/50 flex items-center justify-center gap-2 cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4" />
            {checking ? 'Memverifikasi...' : 'Masuk ke Aplikasi'}
          </button>
        </form>

        <div className="pt-3 border-t border-slate-800 flex items-center justify-between gap-2">
          <span className="text-[11px] text-slate-500">
            Stockfish 19 WASM • Floating PiP
          </span>
          <VisitorCounter compact />
        </div>
      </div>
    </div>
  );
};
