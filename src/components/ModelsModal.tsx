import React, { useEffect } from 'react';
import type {
  LocalGgufModel,
  LocalModelManagerSnapshot,
  ModelDownloadProgress
} from '../types';

interface ModelsModalProps {
  open: boolean;
  onClose: () => void;
  snapshot: LocalModelManagerSnapshot | null;
  downloads: Record<string, ModelDownloadProgress>;
  connectingPath: string | null;
  actionError: string | null;
  onRefresh: () => void;
  onDownloadAndConnect: (catalogId: string) => void;
  onCancelDownload: (catalogId: string) => void;
  onConnectLocal: (model: LocalGgufModel) => void;
  onDisconnectServer: () => void;
  onDeleteLocal: (filePath: string) => void;
  onAddSearchPath: () => void;
  onRemoveSearchPath: (dirPath: string) => void;
  onOpenModelsFolder: () => void;
}

const RatingMeter: React.FC<{ label: string; value: number; accentClass: string }> = ({
  label,
  value,
  accentClass
}) => {
  return (
    <div className="flex items-center gap-2 text-[11px]">
      <span className="w-12 text-slate-400">{label}</span>
      <div className="flex gap-1">
        {[1, 2, 3, 4, 5].map((step) => {
          const filled = value >= step - 0.25;
          return (
            <span
              key={step}
              className={`h-1.5 w-4 rounded-sm ${filled ? accentClass : 'bg-[#1F2937]'}`}
            />
          );
        })}
      </div>
    </div>
  );
};

export const ModelsModal: React.FC<ModelsModalProps> = ({
  open,
  onClose,
  snapshot,
  downloads,
  connectingPath,
  actionError,
  onRefresh,
  onDownloadAndConnect,
  onCancelDownload,
  onConnectLocal,
  onDisconnectServer,
  onDeleteLocal,
  onAddSearchPath,
  onRemoveSearchPath,
  onOpenModelsFolder
}) => {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const catalog = snapshot?.catalog ?? [];
  const localModels = snapshot?.localModels ?? [];
  const searchPaths = snapshot?.searchPaths ?? [];
  const managed = snapshot?.managedServer;

  const isPathConnected = (filePath: string) =>
    Boolean(
      managed?.running &&
        managed.modelPath &&
        managed.modelPath.toLowerCase() === filePath.toLowerCase()
    );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Local AI Models Manager"
    >
      <div
        className="flex max-h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-[#1F2937] bg-[#0E141D] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1F2937] bg-[#121821] px-5 py-3">
          <div className="flex items-center gap-2.5">
            <span className="h-2 w-2 rounded-full bg-sky-400" />
            <h2 className="text-sm font-semibold text-slate-100">
              Local AI Models &amp; Multi-Path Discovery
            </h2>
            <span
              className={`rounded border px-2 py-0.5 text-[10px] font-medium ${
                snapshot?.llamaServerInstalled
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
              }`}
              title={snapshot?.llamaServerPath || 'Will auto-download official llama.cpp binary on first connect'}
            >
              {snapshot?.llamaServerInstalled ? 'llama-server ready' : 'Runtime auto-installs'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onAddSearchPath}
              className="rounded-md border border-[#1F2937] bg-[#0B0F14] px-2.5 py-1 text-xs font-medium text-slate-300 hover:border-slate-600 hover:text-white cursor-pointer"
            >
              + Add Folder...
            </button>
            <button
              type="button"
              onClick={onOpenModelsFolder}
              className="rounded-md border border-[#1F2937] bg-[#0B0F14] px-2.5 py-1 text-xs font-medium text-slate-300 hover:border-slate-600 hover:text-white cursor-pointer"
            >
              Open Models Folder
            </button>
            <button
              type="button"
              onClick={onRefresh}
              className="rounded-md border border-[#1F2937] bg-[#0B0F14] px-2.5 py-1 text-xs font-medium text-slate-300 hover:border-slate-600 hover:text-white cursor-pointer"
            >
              Rescan All Paths
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-[#1F2937] bg-[#0B0F14] px-2.5 py-1 text-xs font-medium text-slate-300 hover:border-slate-600 hover:text-white cursor-pointer"
            >
              Close (Esc)
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {actionError && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 px-3.5 py-2.5 text-xs text-rose-200">
              {actionError}
            </div>
          )}

          {managed?.running && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-950/20 px-4 py-2.5 text-xs text-emerald-200">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
                <span>
                  Connected: <strong className="text-white">{managed.modelName}</strong> on{' '}
                  <code className="font-mono-code text-emerald-300">{managed.baseUrl}</code>
                </span>
              </div>
              <button
                type="button"
                onClick={onDisconnectServer}
                className="rounded border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/20"
              >
                Disconnect &amp; Unload
              </button>
            </div>
          )}

          {/* Handy-Style Curated Download Gallery */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                  Direct Download Gallery (No Ollama Required)
                </h3>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  Click any model below to download verified GGUF weights from HuggingFace and connect directly via standalone <code className="font-mono-code text-slate-300">llama-server</code>.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {catalog.map((item) => {
                const downloadedLocal = localModels.find((m) => m.catalogId === item.id);
                const dl = downloads[item.id];
                const isDownloading = dl && (dl.stage === 'downloading' || dl.stage === 'installing-runtime' || dl.stage === 'connecting');
                const connected = downloadedLocal ? isPathConnected(downloadedLocal.filePath) : false;
                const isConnecting = downloadedLocal ? connectingPath === downloadedLocal.filePath : false;

                return (
                  <div
                    key={item.id}
                    className={`flex flex-col justify-between rounded-lg border p-3.5 transition-colors ${
                      connected
                        ? 'border-emerald-500/40 bg-[#121C24]'
                        : 'border-[#1F2937] bg-[#121821]'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <h4 className="text-sm font-semibold text-white">{item.name}</h4>
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-medium border ${
                                item.isVision
                                  ? 'border-sky-500/30 bg-sky-500/10 text-sky-300'
                                  : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                              }`}
                            >
                              {item.isVision ? 'VISION' : 'TEXT-ONLY'}
                            </span>
                            <span className="rounded border border-[#1F2937] bg-[#0B0F14] px-1.5 py-0.5 font-mono-code text-[10px] text-slate-300">
                              {item.quantization}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[11px] font-medium text-sky-400/90">
                            {item.recommendedFor} · {item.totalSizeMB} MB
                          </div>
                        </div>
                      </div>

                      <p className="mt-2 text-xs leading-relaxed text-slate-400">{item.subtitle}</p>

                      <div className="mt-3 space-y-1">
                        <RatingMeter label="Speed" value={item.speedRating} accentClass="bg-sky-400" />
                        <RatingMeter label="Quality" value={item.qualityRating} accentClass="bg-emerald-400" />
                      </div>
                    </div>

                    <div className="mt-3.5 border-t border-[#1F2937] pt-3">
                      {isDownloading ? (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-[11px] text-sky-300">
                            <span className="truncate pr-2">{dl.message}</span>
                            <span className="font-mono-code shrink-0">{dl.percent}%</span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded bg-[#0B0F14]">
                            <div
                              className="h-full bg-sky-500 transition-all"
                              style={{ width: `${Math.max(4, dl.percent)}%` }}
                            />
                          </div>
                          <div className="flex justify-end">
                            <button
                              type="button"
                              onClick={() => onCancelDownload(item.id)}
                              className="text-[11px] text-rose-300 hover:text-rose-200"
                            >
                              Cancel Download
                            </button>
                          </div>
                        </div>
                      ) : downloadedLocal ? (
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-mono-code text-[10px] text-slate-400" title={downloadedLocal.filePath}>
                            Ready · {downloadedLocal.searchRootLabel}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {connected ? (
                              <span className="rounded border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-300">
                                Connected
                              </span>
                            ) : (
                              <button
                                type="button"
                                data-catalog-connect={item.id}
                                disabled={Boolean(connectingPath)}
                                onClick={() => onConnectLocal(downloadedLocal)}
                                className="rounded-md bg-sky-500 px-3 py-1 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
                              >
                                {isConnecting ? 'Connecting...' : 'Connect'}
                              </button>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] text-slate-400">Not downloaded yet</span>
                          <button
                            type="button"
                            onClick={() => onDownloadAndConnect(item.id)}
                            className="rounded-md border border-sky-500/40 bg-sky-500/15 px-3 py-1 text-xs font-semibold text-sky-300 hover:bg-sky-500/25 cursor-pointer"
                          >
                            Download &amp; Connect
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Multi-Path Scanned Local Models */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
                Detected Local GGUF Models Across Disk ({localModels.length})
              </h3>
              <span className="text-[11px] text-slate-400">
                Auto-scans App Managed, ~/models, HuggingFace cache, LM Studio, GPT4All, Jan &amp; custom folders
              </span>
            </div>

            {localModels.length === 0 ? (
              <div className="rounded-lg border border-[#1F2937] bg-[#121821] p-4 text-xs text-slate-400">
                No local <code className="font-mono-code text-slate-200">.gguf</code> files found in scanned directories yet. Download one above or click <strong className="text-slate-200">+ Add Folder...</strong>.
              </div>
            ) : (
              <div className="divide-y divide-[#1F2937] overflow-hidden rounded-lg border border-[#1F2937] bg-[#121821]">
                {localModels.map((model) => {
                  const connected = isPathConnected(model.filePath);
                  const isConnecting = connectingPath === model.filePath;
                  return (
                    <div
                      key={model.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold text-white">{model.name}</span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-medium border ${
                              model.isVision
                                ? 'border-sky-500/30 bg-sky-500/10 text-sky-300'
                                : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                            }`}
                          >
                            {model.isVision ? 'VISION' : 'TEXT-ONLY'}
                          </span>
                          <span className="rounded border border-[#1F2937] bg-[#0B0F14] px-1.5 py-0.5 font-mono-code text-[10px] text-slate-300">
                            {model.sizeMB} MB
                          </span>
                          <span className="rounded border border-sky-500/20 bg-sky-500/5 px-1.5 py-0.5 text-[10px] text-sky-300">
                            {model.searchRootLabel}
                          </span>
                          {model.mmprojPath && (
                            <span className="rounded border border-emerald-500/20 bg-emerald-500/5 px-1.5 py-0.5 text-[10px] text-emerald-300">
                              +mmproj paired
                            </span>
                          )}
                        </div>
                        <div className="truncate font-mono-code text-[11px] text-slate-400" title={model.filePath}>
                          {model.filePath}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {connected ? (
                          <button
                            type="button"
                            onClick={onDisconnectServer}
                            className="rounded border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25"
                          >
                            Connected (Stop)
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={Boolean(connectingPath)}
                            onClick={() => onConnectLocal(model)}
                            className="rounded-md bg-sky-500 px-3 py-1 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
                          >
                            {isConnecting ? 'Loading...' : 'Connect'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onDeleteLocal(model.filePath)}
                          title="Delete GGUF file from disk"
                          className="rounded border border-[#1F2937] bg-[#0B0F14] px-2 py-1 text-xs text-slate-400 hover:border-rose-500/40 hover:text-rose-300"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Active Search Paths Summary */}
            <div className="rounded-lg border border-[#1F2937] bg-[#0B0F14] p-3">
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Scanned Model Search Paths
              </div>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {searchPaths.map((sp) => (
                  <div
                    key={sp.path}
                    className="flex items-center justify-between gap-2 rounded border border-[#1F2937] bg-[#121821] px-2.5 py-1.5 text-[11px]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            sp.exists ? 'bg-emerald-400' : 'bg-slate-600'
                          }`}
                        />
                        <span className="font-medium text-slate-200">{sp.label}</span>
                        <span className="font-mono-code text-[10px] text-slate-400">
                          ({sp.modelCount})
                        </span>
                      </div>
                      <div className="truncate font-mono-code text-[10px] text-slate-400" title={sp.path}>
                        {sp.path}
                      </div>
                    </div>
                    {sp.isCustom && (
                      <button
                        type="button"
                        onClick={() => onRemoveSearchPath(sp.path)}
                        className="rounded px-1.5 py-0.5 text-[10px] text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
