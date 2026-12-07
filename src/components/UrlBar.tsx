import React from 'react';
import type { GenerationMode, TargetFramework } from '../types';

interface UrlBarProps {
  url: string;
  onUrlChange: (value: string) => void;
  framework: TargetFramework;
  onFrameworkChange: (fw: TargetFramework) => void;
  mode: GenerationMode;
  onModeChange: (mode: GenerationMode) => void;
  isRunning: boolean;
  canAnalyze: boolean;
  sidebarOpen: boolean;
  historyCount: number;
  onToggleSidebar: () => void;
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
  mode,
  onModeChange,
  isRunning,
  canAnalyze,
  sidebarOpen,
  historyCount,
  onToggleSidebar,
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
      className="flex flex-wrap items-center gap-2 border-b border-[#1F2937] bg-[#0E141D] px-3 py-2.5"
    >
      <button
        type="button"
        onClick={onToggleSidebar}
        title={sidebarOpen ? 'Hide Vault History' : 'Show Vault History'}
        className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
          sidebarOpen
            ? 'border-sky-500/40 bg-sky-500/10 text-sky-300'
            : 'border-[#1F2937] bg-[#121821] text-slate-300 hover:border-slate-600 hover:text-white'
        }`}
      >
        <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="3" y="3" width="18" height="18" rx="2" />
          <line x1="9" y1="3" x2="9" y2="21" />
        </svg>
        <span>Vault</span>
        <span className="rounded bg-[#1A2230] px-1.5 py-0.2 font-mono-code text-[10px] text-slate-400">
          {historyCount}
        </span>
      </button>

      <div className="flex items-center gap-2 pr-1">
        <div className="flex h-6 w-6 items-center justify-center rounded bg-sky-500/15 border border-sky-500/30 text-sky-400">
          <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
          </svg>
        </div>
        <span className="hidden text-xs font-semibold tracking-wide text-slate-200 sm:inline">
          UI Prompt Forge
        </span>
      </div>

      <div className="relative flex-1 min-w-[240px]">
        <input
          type="text"
          value={url}
          onChange={(e) => onUrlChange(e.target.value)}
          disabled={isRunning}
          placeholder="https://linear.app or any public website URL..."
          aria-label="Target Website URL"
          className="w-full rounded-md border border-[#1F2937] bg-[#0B0F14] px-3 py-1.5 text-sm text-slate-100 placeholder-slate-500 font-mono-code focus:border-sky-500 focus:outline-none disabled:opacity-60"
        />
      </div>

      <select
        value={framework}
        onChange={(e) => onFrameworkChange(e.target.value as TargetFramework)}
        disabled={isRunning}
        aria-label="Target Framework"
        className="rounded-md border border-[#1F2937] bg-[#121821] px-2.5 py-1.5 text-xs font-medium text-slate-200 focus:border-sky-500 focus:outline-none disabled:opacity-60"
      >
        {FRAMEWORKS.map((fw) => (
          <option key={fw} value={fw}>
            {fw}
          </option>
        ))}
      </select>

      <div
        className="flex items-center rounded-md border border-[#1F2937] bg-[#0B0F14] p-0.5"
        role="group"
        aria-label="Generation Mode"
      >
        <button
          type="button"
          disabled={isRunning}
          onClick={() => onModeChange('single-pass')}
          title="Fast Single-Pass: sends screenshot + tokens + DOM in one pass"
          className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
            mode === 'single-pass'
              ? 'bg-[#1D2838] text-sky-300 shadow-sm'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Single-Pass
        </button>
        <button
          type="button"
          disabled={isRunning}
          onClick={() => onModeChange('two-pass')}
          title="Two-Pass Precision (for 4B models): extracts structured JSON UI spec first, then generates prompt"
          className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
            mode === 'two-pass'
              ? 'bg-[#1D2838] text-sky-300 shadow-sm'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Two-Pass
        </button>
      </div>

      {isRunning ? (
        <button
          type="button"
          onClick={onCancel}
          className="flex items-center gap-1.5 rounded-md border border-rose-500/40 bg-rose-500/15 px-3.5 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/25 transition-colors"
        >
          <span className="h-2 w-2 rounded-sm bg-rose-400" />
          Cancel
        </button>
      ) : (
        <button
          type="submit"
          disabled={!canAnalyze}
          className="flex items-center gap-1.5 rounded-md bg-sky-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-400 transition-colors"
        >
          <span>Analyze</span>
        </button>
      )}
    </form>
  );
};
