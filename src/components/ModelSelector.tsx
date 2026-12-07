import React, { useEffect, useRef, useState } from 'react';
import type {
  DiscoveredModel,
  DiscoveredRuntime,
  GenerationMode,
  HardwareTelemetry,
  LocalGgufModel,
  PreFlightMemoryEstimate
} from '../types';

interface ModelSelectorProps {
  runtimes: DiscoveredRuntime[];
  models: DiscoveredModel[];
  localGgufModels: LocalGgufModel[];
  selectedModelUid: string;
  onSelectModel: (uid: string) => void;
  onConnectLocalGguf: (filePath: string) => void;
  connectingLocalPath: string | null;
  ollamaInstalled: boolean;
  startingOllama: boolean;
  onStartOllama: () => void;
  onRefreshModels: () => void;
  telemetry: HardwareTelemetry | null;
  memoryEstimate: PreFlightMemoryEstimate | null;
  mode: GenerationMode;
  onModeChange: (mode: GenerationMode) => void;
  numCtx: number;
  onNumCtxChange: (ctx: number) => void;
  overrideGuard: boolean;
  onOverrideGuardChange: (override: boolean) => void;
  onOpenModels: () => void;
}

function formatGb(mb: number | null): string {
  if (mb === null) return 'N/A';
  return `${(mb / 1024).toFixed(1)} GB`;
}

export const ModelSelector: React.FC<ModelSelectorProps> = ({
  runtimes,
  models,
  localGgufModels,
  selectedModelUid,
  onSelectModel,
  onConnectLocalGguf,
  connectingLocalPath,
  ollamaInstalled,
  startingOllama,
  onStartOllama,
  onRefreshModels,
  telemetry,
  memoryEstimate,
  mode,
  onModeChange,
  numCtx,
  onNumCtxChange,
  overrideGuard,
  onOverrideGuardChange,
  onOpenModels
}) => {
  const [open, setOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const selectedModel = models.find((m) => m.uid === selectedModelUid) || null;
  const ollamaRuntime = runtimes.find((r) => r.kind === 'ollama');
  const ollamaOfflineButInstalled = ollamaInstalled && ollamaRuntime?.status !== 'online';

  // Merge connected models and offline local GGUFs into one flat, deduplicated, zero-clutter list
  const disconnectedGgufs = localGgufModels.filter(
    (g) => !models.some((m) => m.name.toLowerCase() === g.name.toLowerCase())
  );

  // Status dot color
  const dotClass = connectingLocalPath
    ? 'bg-sky-400 animate-pulse'
    : !selectedModel
      ? 'bg-amber-400'
      : memoryEstimate?.status === 'red' && !overrideGuard
        ? 'bg-rose-400'
        : memoryEstimate?.status === 'amber'
          ? 'bg-amber-400'
          : 'bg-emerald-400';

  const pillLabel = connectingLocalPath
    ? 'Connecting model...'
    : selectedModel
      ? selectedModel.name
      : disconnectedGgufs.length > 0
        ? 'Select AI Model'
        : 'Get Vision Model';

  return (
    <div className="relative" ref={popoverRef}>
      {/* Single Calm Handy-Style Model Pill */}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label="Local AI Model"
        className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
          memoryEstimate?.status === 'red' && !overrideGuard
            ? 'border-rose-500/50 bg-rose-950/30 text-rose-200'
            : 'border-[#1F2937] bg-[#121821] text-slate-200 hover:border-slate-600 hover:text-white'
        }`}
      >
        <span className={`h-2 w-2 shrink-0 rounded-full ${dotClass}`} />
        <span className="max-w-[220px] truncate">{pillLabel}</span>
        {selectedModel && !selectedModel.isVision && (
          <span className="text-[10px] text-amber-300">(Text)</span>
        )}
        <svg
          className={`h-3.5 w-3.5 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {/* Handy-style Clean Dropdown Popover */}
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-[340px] overflow-hidden rounded-xl border border-[#1F2937] bg-[#111722] shadow-2xl">
          <div className="flex items-center justify-between border-b border-[#1F2937] px-3.5 py-2.5">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              AI Models
            </span>
            <button
              type="button"
              onClick={onRefreshModels}
              className="text-[11px] text-sky-400 hover:text-sky-300 cursor-pointer"
            >
              Rescan
            </button>
          </div>

          <div className="max-h-64 overflow-y-auto p-1.5 space-y-0.5">
            {models.length === 0 && disconnectedGgufs.length === 0 ? (
              <div className="p-3 text-center text-xs text-slate-400">
                No local models detected yet. Click <strong className="text-slate-200">Download / Manage Models</strong> below to grab Qwen3-VL 4B.
              </div>
            ) : (
              <>
                {models.map((m) => {
                  const active = m.uid === selectedModelUid;
                  return (
                    <button
                      key={m.uid}
                      type="button"
                      onClick={() => {
                        onSelectModel(m.uid);
                        setOpen(false);
                      }}
                      className={`group flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors cursor-pointer ${
                        active
                          ? 'bg-sky-500/15 text-white'
                          : 'text-slate-300 hover:bg-[#192231]'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
                          <span className="truncate font-medium">{m.name}</span>
                        </div>
                        <div className="mt-0.5 pl-3 text-[10px] text-slate-400">
                          {m.runtimeLabel} · {m.isVision ? 'Vision' : 'Text-only'}
                        </div>
                      </div>
                      {active ? (
                        <span className="text-[10px] font-medium text-sky-300">Active</span>
                      ) : (
                        <span className="text-[10px] font-medium text-sky-400 opacity-0 transition-opacity group-hover:opacity-100">
                          Use
                        </span>
                      )}
                    </button>
                  );
                })}

                {disconnectedGgufs.map((g) => {
                  const isBestVision = g.isVision && g.parameterSizeB >= 2.5 && g.parameterSizeB <= 4.5;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      disabled={Boolean(connectingLocalPath)}
                      onClick={() => {
                        onConnectLocalGguf(g.filePath);
                        setOpen(false);
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-slate-300 hover:bg-[#192231] disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-slate-500" />
                          <span className="truncate font-medium">{g.name}</span>
                          {isBestVision && (
                            <span className="rounded bg-sky-500/15 px-1.5 py-0.2 text-[9px] font-semibold text-sky-300">
                              BEST
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 pl-3 text-[10px] text-slate-400">
                          {g.searchRootLabel} · {g.sizeMB} MB · {g.isVision ? 'Vision' : 'Text-only'}
                        </div>
                      </div>
                      <span className="text-[10px] font-medium text-sky-400">Connect</span>
                    </button>
                  );
                })}
              </>
            )}
          </div>

          {/* Pre-Flight Memory Guard & Mode Controls (Collapsed cleanly inside popover) */}
          <div className="border-t border-[#1F2937] bg-[#0D1219] px-3.5 py-2.5 space-y-2.5 text-[11px]">
            {memoryEstimate && (
              <div
                className={`rounded-md border px-2.5 py-1.5 ${
                  memoryEstimate.status === 'red'
                    ? 'border-rose-500/40 bg-rose-950/30 text-rose-200'
                    : memoryEstimate.status === 'amber'
                      ? 'border-amber-500/30 bg-amber-950/20 text-amber-200'
                      : 'border-[#1F2937] bg-[#121821] text-slate-300'
                }`}
              >
                <div className="flex items-center justify-between font-medium">
                  <span>{memoryEstimate.modeLabel}</span>
                  <span className="font-mono-code">
                    {memoryEstimate.totalEstimatedMB} MB
                  </span>
                </div>
                {memoryEstimate.status === 'red' && (
                  <div className="mt-1 space-y-1 text-[10px] text-rose-300">
                    <div>{memoryEstimate.reason}</div>
                    <label className="flex cursor-pointer items-center gap-1.5 font-medium text-rose-200">
                      <input
                        type="checkbox"
                        checked={overrideGuard}
                        onChange={(e) => onOverrideGuardChange(e.target.checked)}
                        className="accent-rose-500"
                      />
                      <span>Override Anyway</span>
                    </label>
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-between text-slate-400">
              <span>Inference Mode</span>
              <div className="flex rounded border border-[#1F2937] bg-[#0B0F14] p-0.5">
                <button
                  type="button"
                  onClick={() => onModeChange('single-pass')}
                  className={`rounded px-2 py-0.5 text-[10px] font-medium cursor-pointer ${
                    mode === 'single-pass' ? 'bg-[#1D2838] text-sky-300' : 'text-slate-400'
                  }`}
                >
                  Single
                </button>
                <button
                  type="button"
                  onClick={() => onModeChange('two-pass')}
                  className={`rounded px-2 py-0.5 text-[10px] font-medium cursor-pointer ${
                    mode === 'two-pass' ? 'bg-[#1D2838] text-sky-300' : 'text-slate-400'
                  }`}
                >
                  Two-Pass
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between text-slate-400">
              <span>Context Budget</span>
              <select
                value={numCtx}
                onChange={(e) => onNumCtxChange(Number.parseInt(e.target.value, 10))}
                className="rounded border border-[#1F2937] bg-[#0B0F14] px-2 py-0.5 font-mono-code text-[10px] text-slate-200"
              >
                <option value={8192}>8192 tokens</option>
                <option value={4096}>4096 tokens</option>
              </select>
            </div>

            {telemetry && (
              <div className="flex items-center justify-between font-mono-code text-[10px] text-slate-400">
                <span>
                  {telemetry.hasDiscreteVram
                    ? `VRAM ${formatGb(telemetry.vramFreeMB)}/${formatGb(telemetry.vramTotalMB)}`
                    : telemetry.gpuVendor}
                </span>
                <span>
                  RAM {formatGb(telemetry.ramFreeMB)}/{formatGb(telemetry.ramTotalMB)}
                </span>
              </div>
            )}

            <div className="flex items-center gap-2 pt-0.5">
              {ollamaOfflineButInstalled && (
                <button
                  type="button"
                  onClick={onStartOllama}
                  disabled={startingOllama}
                  className="rounded-md border border-sky-500/40 bg-sky-500/15 px-2.5 py-1.5 text-[11px] font-medium text-sky-300 hover:bg-sky-500/25 cursor-pointer"
                >
                  {startingOllama ? 'Starting...' : 'Start Ollama'}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onOpenModels();
                }}
                className="flex-1 rounded-md border border-[#1F2937] bg-[#121821] px-3 py-1.5 text-center text-[11px] font-medium text-slate-200 hover:border-slate-600 hover:text-white cursor-pointer"
              >
                Download / Manage Models...
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
