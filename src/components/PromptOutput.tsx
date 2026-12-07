import React, { useState } from 'react';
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

  const handleCopyPrompt = async () => {
    if (!promptMarkdown) return;
    try {
      await navigator.clipboard.writeText(promptMarkdown);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <section className="flex h-full flex-col overflow-hidden bg-[#0B0F14]">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F2937] bg-[#121821] px-3 py-2">
        <div className="flex items-center gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
            Prompt Output
          </h2>
          {isRunning && (
            <span className="inline-flex items-center gap-1.5 rounded border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[11px] font-medium text-sky-300">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-sky-400" />
              Streaming
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex rounded-md border border-[#1F2937] bg-[#0B0F14] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('rendered')}
              className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                viewMode === 'rendered' ? 'bg-[#1D2838] text-sky-300' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Preview
            </button>
            <button
              type="button"
              onClick={() => setViewMode('raw')}
              className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                viewMode === 'raw' ? 'bg-[#1D2838] text-sky-300' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Raw MD
            </button>
          </div>

          <button
            type="button"
            onClick={handleCopyPrompt}
            disabled={!promptMarkdown}
            className="rounded-md border border-[#1F2937] bg-[#0B0F14] px-2 py-1 text-[11px] font-medium text-slate-200 hover:border-slate-600 hover:text-white disabled:opacity-40 transition-colors"
          >
            {copied ? 'Copied!' : 'Copy Prompt'}
          </button>

          {activeFolderPath && (
            <button
              type="button"
              onClick={() => onOpenFolder(activeFolderPath)}
              className="rounded-md border border-[#1F2937] bg-[#0B0F14] px-2 py-1 text-[11px] font-medium text-slate-300 hover:border-slate-600 hover:text-white transition-colors"
              title="Open vault run folder in file explorer"
            >
              Export Folder
            </button>
          )}

          {activeVaultRunId && (
            <button
              type="button"
              onClick={() => onExportPrompt(activeVaultRunId)}
              className="rounded-md border border-[#1F2937] bg-[#0B0F14] px-2 py-1 text-[11px] font-medium text-slate-300 hover:border-slate-600 hover:text-white transition-colors"
              title="Save prompt.md to custom location"
            >
              Save .md
            </button>
          )}

          {activeVaultRunId && (
            <button
              type="button"
              disabled={!canRerun || isRunning}
              onClick={onRerunWithSelectedModel}
              className="rounded-md border border-sky-500/40 bg-sky-500/15 px-2 py-1 text-[11px] font-medium text-sky-300 hover:bg-sky-500/25 disabled:opacity-40 transition-colors"
              title="Reuse saved screenshot, tokens, and DOM skeleton with the currently selected model"
            >
              Re-run with Different Model
            </button>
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
                  ? 'border-emerald-500/20 bg-emerald-950/15 text-emerald-300'
                  : 'border-[#1F2937] bg-[#0E141D] text-sky-300'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium">{progress.message}</span>
            <span className="font-mono-code text-[10px] uppercase tracking-wider opacity-80">
              {progress.stage}
            </span>
          </div>
        </div>
      )}

      {/* Main Prompt Output */}
      <div className="flex-1 overflow-y-auto p-5">
        {promptMarkdown ? (
          viewMode === 'rendered' ? (
            <div className="max-w-none">
              <MarkdownView content={promptMarkdown} />
            </div>
          ) : (
            <pre className="whitespace-pre-wrap break-words rounded-lg border border-[#1F2937] bg-[#090D12] p-4 font-mono-code text-[12.5px] leading-relaxed text-slate-200">
              {promptMarkdown}
            </pre>
          )
        ) : (
          <div className="flex h-full items-center justify-center">
            <div className="max-w-sm text-center space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Ready to Forge
              </div>
              <p className="text-xs leading-relaxed text-slate-500">
                Select a local vision model above, choose your target frontend stack, and click{' '}
                <strong className="text-slate-300">Analyze</strong>. Tokens stream here live as your local
                LLM generates the specification, then VRAM is released immediately (`keep_alive: "0"`).
              </p>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
