import React from 'react';
import type { TargetFramework } from '../types';

interface UrlBarProps {
  url: string;
  onUrlChange: (value: string) => void;
  framework: TargetFramework;
  onFrameworkChange: (fw: TargetFramework) => void;
  isRunning: boolean;
  canAnalyze: boolean;
  centeredHero: boolean;
  onAnalyze: () => void;
  onCancel: () => void;
}

const FRAMEWORKS: TargetFramework[] = [
  'React + Tailwind',
  'Next.js + shadcn/ui',
  'HTML + CSS + Vanilla JS'
];

export function normalizeInputUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    return trimmed;
  }
  return `https://${trimmed}`;
}

export const UrlBar: React.FC<UrlBarProps> = ({
  url,
  onUrlChange,
  framework,
  onFrameworkChange,
  isRunning,
  canAnalyze,
  centeredHero,
  onAnalyze,
  onCancel
}) => {
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isRunning) return;
    const normalized = normalizeInputUrl(url);
    if (normalized !== url) {
      onUrlChange(normalized);
    }
    onAnalyze();
  };

  return (
    <form
      onSubmit={handleSubmit}
      className={`w-full transition-all duration-200 ${
        centeredHero ? 'max-w-2xl mx-auto' : 'max-w-4xl mx-auto'
      }`}
    >
      {centeredHero && (
        <div className="mb-5 text-center space-y-1.5">
          <h1 className="text-xl font-semibold tracking-tight text-slate-100">
            Reverse-engineer any site into an agent prompt
          </h1>
          <p className="text-xs text-slate-400">
            Scrolls the page, inspects colors &amp; animations, then runs locally on your GPU.
          </p>
        </div>
      )}

      <div className="flex items-center gap-2 rounded-xl border border-[#1F2937] bg-[#111722] p-1.5 shadow-lg focus-within:border-sky-500/60 transition-colors">
        <div className="pl-2.5 text-slate-500">
          <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="12" cy="12" r="10" />
            <line x1="2" y1="12" x2="22" y2="12" />
            <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
          </svg>
        </div>

        <input
          type="text"
          value={url}
          onChange={(e) => onUrlChange(e.target.value)}
          disabled={isRunning}
          placeholder="Paste public URL (e.g. https://linear.app)"
          aria-label="Target Website URL"
          className="flex-1 min-w-0 bg-transparent px-1.5 py-2 text-sm text-slate-100 placeholder-slate-500 font-mono-code focus:outline-none disabled:opacity-60"
        />

        <div className="relative">
          <select
            value={framework}
            onChange={(e) => onFrameworkChange(e.target.value as TargetFramework)}
            disabled={isRunning}
            aria-label="Target Framework"
            className="appearance-none rounded-lg border border-[#1F2937] bg-[#0B0F14] pl-2.5 pr-7 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-600 focus:border-sky-500 focus:outline-none disabled:opacity-60 cursor-pointer"
          >
            {FRAMEWORKS.map((fw) => (
              <option key={fw} value={fw}>
                {fw}
              </option>
            ))}
          </select>
          <svg
            className="pointer-events-none absolute right-2 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-400"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </div>

        {isRunning ? (
          <button
            type="button"
            onClick={onCancel}
            className="flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 px-4 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/25 transition-colors cursor-pointer"
          >
            <span className="h-2 w-2 rounded-xs bg-rose-400" />
            Cancel
          </button>
        ) : (
          <button
            type="submit"
            disabled={!canAnalyze}
            className="rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:cursor-not-allowed disabled:bg-[#192231] disabled:text-slate-400 transition-colors cursor-pointer"
          >
            Analyze
          </button>
        )}
      </div>

      {centeredHero && (
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-[11px] text-slate-500">
          <span>Try:</span>
          {['https://linear.app', 'https://vite.dev', 'https://news.ycombinator.com'].map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={() => onUrlChange(sample)}
              className="rounded-md border border-[#1F2937] bg-[#0E141D] px-2 py-0.5 font-mono-code text-[11px] text-slate-400 hover:border-slate-600 hover:text-slate-200 transition-colors cursor-pointer"
            >
              {sample.replace('https://', '')}
            </button>
          ))}
        </div>
      )}
    </form>
  );
};
