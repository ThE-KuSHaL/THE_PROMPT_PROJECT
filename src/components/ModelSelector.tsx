import React, { useState } from 'react';
import type {
  DiscoveredModel,
  DiscoveredRuntime,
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
  probingModels: boolean;
  onRefreshModels: () => void;
  telemetry: HardwareTelemetry | null;
  memoryEstimate: PreFlightMemoryEstimate | null;
  numCtx: number;
  onNumCtxChange: (ctx: number) => void;
  overrideGuard: boolean;
  onOverrideGuardChange: (override: boolean) => void;
  onOpenModels: () => void;
  onOpenDocs: () => void;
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
  probingModels,
  onRefreshModels,
  telemetry,
  memoryEstimate,
  numCtx,
  onNumCtxChange,
  overrideGuard,
  onOverrideGuardChange,
  onOpenModels,
  onOpenDocs
}) => {
  const [guardPopoverOpen, setGuardPopoverOpen] = useState(false);

  const selectedModel = models.find((m) => m.uid === selectedModelUid) || null;
  const ollamaRuntime = runtimes.find((r) => r.kind === 'ollama');
  const ollamaOfflineButInstalled = ollamaInstalled && ollamaRuntime?.status !== 'online';
  const onlineRuntimes = runtimes.filter((r) => r.status === 'online');

  const guardBadgeStyle =
    memoryEstimate?.status === 'green'
      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
      : memoryEstimate?.status === 'amber'
        ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
        : 'border-rose-500/50 bg-rose-500/15 text-rose-300';

  const guardDotStyle =
    memoryEstimate?.status === 'green'
      ? 'bg-emerald-400'
      : memoryEstimate?.status === 'amber'
        ? 'bg-amber-400'
        : 'bg-rose-400';

  // Local GGUF models not already active in the connected list
  const disconnectedGgufs = localGgufModels.filter(
    (g) => !models.some((m) => m.name.toLowerCase() === g.name.toLowerCase())
  );

  const handleDropdownChange = (val: string) => {
    if (val.startsWith('connect-gguf::')) {
      const filePath = val.slice('connect-gguf::'.length);
      onConnectLocalGguf(filePath);
      return;
    }
    onSelectModel(val);
  };

  return (
    <div className="relative border-b border-[#1F2937] bg-[#0B0F14] px-3 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Left: Model dropdown + status badges */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              Model
            </span>
            <select
              value={selectedModelUid}
              onChange={(e) => handleDropdownChange(e.target.value)}
              disabled={Boolean(connectingLocalPath) || (models.length === 0 && disconnectedGgufs.length === 0)}
              aria-label="Local AI Model"
              className="max-w-[300px] rounded-md border border-[#1F2937] bg-[#121821] px-2.5 py-1 text-xs text-slate-100 focus:border-sky-500 focus:outline-none disabled:text-slate-400"
            >
              {connectingLocalPath ? (
                <option value="">Connecting local GGUF model...</option>
              ) : models.length === 0 && disconnectedGgufs.length === 0 ? (
                <option value="">No models yet — click Models to download</option>
              ) : (
                <>
                  {models.length === 0 && (
                    <option value="">Select a local GGUF below to connect...</option>
                  )}
                  {models.length > 0 && (
                    <optgroup label="Connected Models">
                      {models.map((m) => (
                        <option key={m.uid} value={m.uid}>
                          {m.name} ({m.runtimeLabel}) · {m.isVision ? 'Vision' : 'Text-only'}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {disconnectedGgufs.length > 0 && (
                    <optgroup label="Local GGUF on Disk (Select to Connect)">
                      {disconnectedGgufs.map((g) => (
                        <option key={g.id} value={`connect-gguf::${g.filePath}`}>
                          [Connect] {g.name} ({g.searchRootLabel}) · {g.isVision ? 'Vision' : 'Text-only'}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </>
              )}
            </select>

            <button
              type="button"
              onClick={onRefreshModels}
              disabled={probingModels}
              title="Re-probe runtimes & rescan local model directories"
              className="rounded-md border border-[#1F2937] bg-[#121821] p-1.5 text-slate-400 hover:border-slate-600 hover:text-slate-100 disabled:opacity-50"
            >
              <svg
                className={`h-3.5 w-3.5 ${probingModels ? 'animate-spin text-sky-400' : ''}`}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
                <path d="M21 3v5h-5" />
              </svg>
            </button>
          </div>

          {ollamaOfflineButInstalled && (
            <button
              type="button"
              onClick={onStartOllama}
              disabled={startingOllama}
              className="flex items-center gap-1.5 rounded-md border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 text-xs font-medium text-sky-300 hover:bg-sky-500/25 disabled:opacity-60"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
              {startingOllama ? 'Starting Ollama...' : 'Start Ollama'}
            </button>
          )}

          {selectedModel && (
            <span
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium border ${
                selectedModel.isVision
                  ? 'border-sky-500/30 bg-sky-500/10 text-sky-300'
                  : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
              }`}
              title={
                selectedModel.isVision
                  ? 'Vision-capable model: receives compressed 1280x800 screenshot + DOM + tokens'
                  : 'Text-only model: screenshot omitted; visual layout accuracy will be reduced'
              }
            >
              {selectedModel.isVision ? 'VISION' : 'TEXT-ONLY · Reduced Visual Accuracy'}
            </span>
          )}

          {memoryEstimate && (
            <button
              type="button"
              onClick={() => setGuardPopoverOpen((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] font-medium transition-colors ${guardBadgeStyle}`}
              title="Click to inspect Pre-Flight Memory Guard breakdown"
            >
              <span className={`h-2 w-2 rounded-full ${guardDotStyle}`} />
              <span>{memoryEstimate.modeLabel}</span>
              <span className="font-mono-code opacity-85">
                ({memoryEstimate.totalEstimatedMB} MB)
              </span>
              {memoryEstimate.overrunMB > 0 && (
                <span className="font-mono-code font-semibold">
                  +{memoryEstimate.overrunMB} MB over
                </span>
              )}
            </button>
          )}
        </div>

        {/* Right: Hardware telemetry pill + runtime status + Models + Docs */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="hidden items-center gap-2 rounded-md border border-[#1F2937] bg-[#121821] px-2.5 py-1 text-[11px] text-slate-300 xl:flex"
            title={
              onlineRuntimes.length > 0
                ? `Online runtimes: ${onlineRuntimes.map((r) => `${r.label}:${r.port}`).join(', ')}`
                : 'No local LLM runtimes currently responding'
            }
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                onlineRuntimes.length > 0 ? 'bg-emerald-400' : 'bg-slate-500'
              }`}
            />
            <span className="text-slate-400">
              {onlineRuntimes.length > 0
                ? onlineRuntimes.map((r) => r.label).join(' · ')
                : `${localGgufModels.length} GGUF on disk`}
            </span>
          </div>

          {telemetry && (
            <div className="flex items-center gap-2 rounded-md border border-[#1F2937] bg-[#121821] px-2.5 py-1 font-mono-code text-[11px] text-slate-300 tabular-nums">
              {telemetry.hasDiscreteVram ? (
                <span>
                  VRAM{' '}
                  <strong className="text-slate-100">{formatGb(telemetry.vramFreeMB)}</strong>/
                  {formatGb(telemetry.vramTotalMB)} free
                </span>
              ) : (
                <span>
                  GPU{' '}
                  <strong className="text-slate-100">
                    {telemetry.gpuVendor === 'apple-silicon' ? 'Unified' : 'Integrated'}
                  </strong>
                </span>
              )}
              <span className="text-slate-600">·</span>
              <span>
                RAM <strong className="text-slate-100">{formatGb(telemetry.ramFreeMB)}</strong>/
                {formatGb(telemetry.ramTotalMB)} free
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={onOpenModels}
            className="flex items-center gap-1.5 rounded-md border border-sky-500/35 bg-sky-500/10 px-2.5 py-1 text-xs font-medium text-sky-300 hover:bg-sky-500/20 transition-colors"
            title="Download models directly or connect local GGUF models across multiple disk paths"
          >
            <span>Models</span>
            <span className="rounded bg-[#0B0F14] px-1.5 font-mono-code text-[10px] text-sky-200">
              {localGgufModels.length}
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenDocs}
            className="flex items-center gap-1 rounded-md border border-[#1F2937] bg-[#121821] px-2.5 py-1 text-xs font-medium text-slate-300 hover:border-slate-600 hover:text-white transition-colors"
          >
            <svg className="h-3.5 w-3.5 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" />
            </svg>
            Docs
          </button>
        </div>
      </div>

      {/* Pre-Flight Memory Guard Inspector Bar / Alert */}
      {(guardPopoverOpen || memoryEstimate?.status === 'red') && memoryEstimate && (
        <div
          className={`mt-2 rounded-md border px-3 py-2 text-xs ${
            memoryEstimate.status === 'red'
              ? 'border-rose-500/40 bg-rose-950/25 text-rose-200'
              : memoryEstimate.status === 'amber'
                ? 'border-amber-500/30 bg-amber-950/20 text-amber-200'
                : 'border-[#1F2937] bg-[#121821] text-slate-300'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-1">
              <div className="font-medium">{memoryEstimate.reason}</div>
              <div className="flex flex-wrap items-center gap-3 font-mono-code text-[11px] opacity-90">
                <span>Weights: {memoryEstimate.modelWeightMB} MB</span>
                <span>mmproj: {memoryEstimate.mmprojMB} MB</span>
                <span>KV (q8_0 @ {memoryEstimate.numCtx}): {memoryEstimate.kvCacheMB} MB</span>
                <span>Total: {memoryEstimate.totalEstimatedMB} MB</span>
                {memoryEstimate.vramCeilingMB !== null && (
                  <span>VRAM Ceiling: {memoryEstimate.vramCeilingMB} MB</span>
                )}
                <span>DDR5 After: {memoryEstimate.ramHeadroomAfterMB} MB</span>
              </div>
              {memoryEstimate.recommendations.length > 0 && (
                <ul className="list-disc pl-4 text-[11px] text-slate-300">
                  {memoryEstimate.recommendations.map((rec, idx) => (
                    <li key={idx}>{rec}</li>
                  ))}
                </ul>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1.5 text-[11px] text-slate-300">
                <span>num_ctx</span>
                <select
                  value={numCtx}
                  onChange={(e) => onNumCtxChange(Number.parseInt(e.target.value, 10))}
                  className="rounded border border-[#1F2937] bg-[#0B0F14] px-1.5 py-0.5 font-mono-code text-[11px] text-slate-100"
                >
                  <option value={8192}>8192</option>
                  <option value={4096}>4096</option>
                </select>
              </label>

              {memoryEstimate.status === 'red' && (
                <label className="flex cursor-pointer items-center gap-1.5 rounded border border-rose-500/40 bg-rose-500/10 px-2 py-1 text-[11px] font-medium text-rose-200 hover:bg-rose-500/20">
                  <input
                    type="checkbox"
                    checked={overrideGuard}
                    onChange={(e) => onOverrideGuardChange(e.target.checked)}
                    className="accent-rose-500"
                  />
                  <span>Override Anyway</span>
                </label>
              )}

              <button
                type="button"
                onClick={() => setGuardPopoverOpen(false)}
                className="rounded border border-[#1F2937] bg-[#0B0F14] px-2 py-0.5 text-[11px] text-slate-400 hover:text-white"
              >
                Hide
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
