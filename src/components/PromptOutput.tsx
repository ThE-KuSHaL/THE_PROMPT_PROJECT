import React, { useEffect, useRef, useState } from 'react';
import type { PipelineProgressEvent } from '../types';
import { MarkdownView } from '../utils/markdown';

interface PromptOutputProps {
  promptMarkdown: string;
  progress: PipelineProgressEvent | null;
  isRunning: boolean;
  activeVaultRunId: string | null;
  activeFolderPath: string | null;
  canRerun: boolean;
  onRerunWithSelectedModel: () => void;
  onOpenFolder: (folderPath: string) => void;
  onExportPrompt: (runId: string) => void;
}

export const PromptOutput: React.FC<PromptOutputProps> = ({
  promptMarkdown,
  progress,
  isRunning,
  activeVaultRunId,
  activeFolderPath,
  canRerun,
  onRerunWithSelectedModel,
  onOpenFolder,
  onExportPrompt
}) => {
  const [viewMode, setViewMode] = useState<'rendered' | 'raw'>('rendered');
  const [copied, setCopied] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [menuOpen]);

  const handleCopyPrompt = async () => {
    if (!promptMarkdown) return;
    try {
      await navigator.clipboard.writeText(promptMarkdown);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  };

  if (!promptMarkdown && !progress) {
    return null;
  }

  return (
    <section className="w-full max-w-4xl mx-auto rounded-xl border border-[#1F2937] bg-[#111722] overflow-hidden">
      {/* Calm Header Bar */}
      <div className="flex items-center justify-between gap-2 border-b border-[#1F2937] px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
            Agent Build Prompt
          </h2>
          {isRunning && (
            <span className="inline-flex items-center gap-1.5 rounded bg-sky-500/10 px-2 py-0.5 text-[11px] font-medium text-sky-300">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-sky-400" />
              Streaming
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="flex rounded-lg border border-[#1F2937] bg-[#0B0F14] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('rendered')}
              className={`rounded-md px-2.5 py-0.5 text-[11px] font-medium cursor-pointer ${
                viewMode === 'rendered' ? 'bg-[#1D2838] text-sky-300' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Preview
            </button>
            <button
              type="button"
              onClick={() => setViewMode('raw')}
              className={`rounded-md px-2.5 py-0.5 text-[11px] font-medium cursor-pointer ${
                viewMode === 'raw' ? 'bg-[#1D2838] text-sky-300' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Raw
            </button>
          </div>

          <button
            type="button"
            onClick={handleCopyPrompt}
            disabled={!promptMarkdown}
            className="rounded-lg bg-sky-500 px-3 py-1 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-40 transition-colors cursor-pointer"
          >
            {copied ? 'Copied!' : 'Copy Prompt'}
          </button>

          {(activeVaultRunId || activeFolderPath) && (
            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setMenuOpen((m) => !m)}
                aria-label="More prompt actions"
                className="rounded-lg border border-[#1F2937] bg-[#0B0F14] px-2 py-1 text-xs text-slate-300 hover:border-slate-600 hover:text-white cursor-pointer"
              >
                ⋯
              </button>

              {menuOpen && (
                <div className="absolute right-0 top-full z-30 mt-1.5 w-48 overflow-hidden rounded-lg border border-[#1F2937] bg-[#0E141D] py-1 shadow-xl text-xs">
                  {activeVaultRunId && (
                    <button
                      type="button"
                      disabled={!canRerun || isRunning}
                      onClick={() => {
                        setMenuOpen(false);
                        onRerunWithSelectedModel();
                      }}
                      className="block w-full px-3 py-2 text-left text-slate-200 hover:bg-[#192231] disabled:opacity-40 cursor-pointer"
                    >
                      Re-run with Active Model
                    </button>
                  )}
                  {activeVaultRunId && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onExportPrompt(activeVaultRunId);
                      }}
                      className="block w-full px-3 py-2 text-left text-slate-200 hover:bg-[#192231] cursor-pointer"
                    >
                      Save prompt.md...
                    </button>
                  )}
                  {activeFolderPath && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenFolder(activeFolderPath);
                      }}
                      className="block w-full px-3 py-2 text-left text-slate-200 hover:bg-[#192231] cursor-pointer"
                    >
                      Open Vault Folder
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Pipeline Status Strip */}
      {progress && (
        <div
          className={`border-b px-4 py-2 text-xs ${
            progress.stage === 'error'
              ? 'border-rose-500/30 bg-rose-950/30 text-rose-200'
              : progress.stage === 'cancelled'
                ? 'border-amber-500/30 bg-amber-950/20 text-amber-200'
                : progress.stage === 'complete'
                  ? 'border-[#1F2937] bg-[#0D131B] text-emerald-400/90'
                  : 'border-[#1F2937] bg-[#0D131B] text-sky-300'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium">{progress.message}</span>
            <span className="font-mono-code text-[10px] uppercase tracking-wider text-slate-400">
              {progress.stage}
            </span>
          </div>
        </div>
      )}

      {/* Markdown Body */}
      {promptMarkdown && (
        <div className="p-5">
          {viewMode === 'rendered' ? (
            <div className="max-w-none">
              <MarkdownView content={promptMarkdown} />
            </div>
          ) : (
            <pre className="whitespace-pre-wrap break-words rounded-lg border border-[#1F2937] bg-[#090D12] p-4 font-mono-code text-[12.5px] leading-relaxed text-slate-200">
              {promptMarkdown}
            </pre>
          )}
        </div>
      )}
    </section>
  );
};
