import React from 'react';
import type { VaultRunSummary } from '../types';

interface HistorySidebarProps {
  open: boolean;
  runs: VaultRunSummary[];
  activeRunId: string | null;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onSelectRun: (runId: string) => void;
  onDeleteRun: (runId: string) => void;
}

function formatRunDate(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return iso;
  }
}

export const HistorySidebar: React.FC<HistorySidebarProps> = ({
  open,
  runs,
  activeRunId,
  searchQuery,
  onSearchChange,
  onSelectRun,
  onDeleteRun
}) => {
  if (!open) return null;

  return (
    <aside className="flex w-72 shrink-0 flex-col border-r border-[#1F2937] bg-[#0E141D]">
      <div className="border-b border-[#1F2937] p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Local SQLite Vault
          </span>
          <span className="font-mono-code text-[11px] text-slate-500">{runs.length} runs</span>
        </div>
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search domain, model, stack..."
          aria-label="Search Vault History"
          className="w-full rounded-md border border-[#1F2937] bg-[#0B0F14] px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
        />
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-[#1F2937]/60">
        {runs.length === 0 ? (
          <div className="p-4 text-center text-xs text-slate-500">
            {searchQuery ? 'No matching vault entries.' : 'No saved scans yet.'}
          </div>
        ) : (
          runs.map((run) => {
            const isActive = run.id === activeRunId;
            return (
              <div
                key={run.id}
                className={`group relative cursor-pointer p-3 transition-colors ${
                  isActive ? 'bg-[#16202E] border-l-2 border-l-sky-400' : 'hover:bg-[#121821]'
                }`}
                onClick={() => onSelectRun(run.id)}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-slate-100">{run.domain}</div>
                    <div className="mt-0.5 text-[10px] text-slate-500">
                      {formatRunDate(run.createdAt)} · {(run.durationMs / 1000).toFixed(1)}s
                    </div>
                  </div>
                  <button
                    type="button"
                    title="Delete run from vault"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteRun(run.id);
                    }}
                    className="rounded p-1 text-slate-600 opacity-0 group-hover:opacity-100 hover:bg-rose-500/15 hover:text-rose-400 transition-opacity"
                  >
                    <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <polyline points="3 6 5 6 21 6" />
                      <path d="M19 6l-1 14H6L5 6" />
                      <path d="M10 11v6M14 11v6" />
                    </svg>
                  </button>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-1">
                  <span className="rounded border border-[#1F2937] bg-[#0B0F14] px-1.5 py-0.5 font-mono-code text-[10px] text-slate-300">
                    {run.modelId}
                  </span>
                  <span className="rounded border border-[#1F2937] bg-[#0B0F14] px-1.5 py-0.5 text-[10px] text-slate-400">
                    {run.framework}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
};
