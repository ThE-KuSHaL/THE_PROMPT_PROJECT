import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CapturePreview, type ColorOverrideMap } from './components/CapturePreview';
import { DocsModal } from './components/DocsModal';
import { HistorySidebar } from './components/HistorySidebar';
import { ModelSelector } from './components/ModelSelector';
import { ModelsModal } from './components/ModelsModal';
import { PromptOutput } from './components/PromptOutput';
import { normalizeInputUrl, UrlBar } from './components/UrlBar';
import type {
  CapturePreviewData,
  DiscoveredModel,
  DiscoveredRuntime,
  GenerationMode,
  HardwareTelemetry,
  LocalGgufModel,
  LocalModelManagerSnapshot,
  ModelDownloadProgress,
  PipelineProgressEvent,
  PreFlightMemoryEstimate,
  TargetFramework,
  UserPromptCustomization,
  VaultRunSummary
} from './types';

function applyDeterministicOverridesToMarkdown(
  baseMarkdown: string,
  colorOverrides: ColorOverrideMap,
  changeNotes: string
): string {
  const cleanBase = baseMarkdown
    .replace(/^> \*\*Customized Overrides Applied:[\s\S]*?\n\n(?=#)/m, '')
    .replace(/\n*---\n## User Color & Design Customizations[\s\S]*$/m, '')
    .trim();
  const overrides = Object.values(colorOverrides);
  const trimmedNotes = changeNotes.trim();

  if (overrides.length === 0 && !trimmedNotes) {
    return cleanBase;
  }

  let updated = cleanBase;
  for (const ov of overrides) {
    const escaped = ov.from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    updated = updated.replace(new RegExp(escaped, 'gi'), ov.to);
  }

  const summaryBits: string[] = [];
  if (overrides.length > 0) {
    summaryBits.push(overrides.map((o) => `${o.role} ${o.from} -> ${o.to}`).join(', '));
  }
  if (trimmedNotes) {
    summaryBits.push(trimmedNotes);
  }

  const lines: string[] = [
    `> **Customized Overrides Applied:** ${summaryBits.join(' · ')}`,
    '',
    updated,
    '',
    '---',
    '## User Color & Design Customizations (Apply Strictly)'
  ];

  if (overrides.length > 0) {
    lines.push('### Updated Palette Tokens');
    for (const ov of overrides) {
      lines.push(`- **${ov.role}**: Use \`${ov.to}\` (replacing extracted \`${ov.from}\`)`);
    }
  }
  if (trimmedNotes) {
    lines.push('### Requested Modifications', trimmedNotes);
  }

  return lines.join('\n');
}

export const App: React.FC = () => {
  const [url, setUrl] = useState<string>('');
  const [framework, setFramework] = useState<TargetFramework>('React + Tailwind');
  const [mode, setMode] = useState<GenerationMode>('single-pass');
  const [numCtx, setNumCtx] = useState<number>(8192);
  const [overrideGuard, setOverrideGuard] = useState<boolean>(false);

  const [runtimes, setRuntimes] = useState<DiscoveredRuntime[]>([]);
  const [models, setModels] = useState<DiscoveredModel[]>([]);
  const [selectedModelUid, setSelectedModelUid] = useState<string>('');
  const [ollamaInstalled, setOllamaInstalled] = useState<boolean>(false);
  const [startingOllama, setStartingOllama] = useState<boolean>(false);

  const [localManagerSnapshot, setLocalManagerSnapshot] =
    useState<LocalModelManagerSnapshot | null>(null);
  const [downloads, setDownloads] = useState<Record<string, ModelDownloadProgress>>({});
  const [connectingLocalPath, setConnectingLocalPath] = useState<string | null>(null);
  const [modelActionError, setModelActionError] = useState<string | null>(null);
  const [modelsModalOpen, setModelsModalOpen] = useState<boolean>(false);

  const [telemetry, setTelemetry] = useState<HardwareTelemetry | null>(null);
  const [memoryEstimate, setMemoryEstimate] = useState<PreFlightMemoryEstimate | null>(null);

  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [progress, setProgress] = useState<PipelineProgressEvent | null>(null);
  const [capture, setCapture] = useState<CapturePreviewData | null>(null);
  const [promptMarkdown, setPromptMarkdown] = useState<string>('');
  const [activeVaultRunId, setActiveVaultRunId] = useState<string | null>(null);
  const [activeFolderPath, setActiveFolderPath] = useState<string | null>(null);

  const [colorOverrides, setColorOverrides] = useState<ColorOverrideMap>({});
  const [changeNotes, setChangeNotes] = useState<string>('');

  // History sidebar starts collapsed for a calm single-interface experience
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(false);
  const [historyRuns, setHistoryRuns] = useState<VaultRunSummary[]>([]);
  const [historySearch, setHistorySearch] = useState<string>('');
  const [docsOpen, setDocsOpen] = useState<boolean>(false);

  const selectedModel = useMemo(
    () => models.find((m) => m.uid === selectedModelUid) || null,
    [models, selectedModelUid]
  );

  const refreshHistory = useCallback(async (search: string) => {
    if (!window.forgeApi) return;
    const list = await window.forgeApi.listVaultRuns(search);
    setHistoryRuns(list);
  }, []);

  const refreshModels = useCallback(async () => {
    if (!window.forgeApi) return;
    const [discovery, localSnapshot] = await Promise.all([
      window.forgeApi.discoverModels(),
      window.forgeApi.getLocalModelManagerState()
    ]);
    setRuntimes(discovery.runtimes);
    setModels(discovery.models);
    setOllamaInstalled(discovery.ollamaInstalled);
    setLocalManagerSnapshot(localSnapshot);

    setSelectedModelUid((prev) => {
      if (prev && discovery.models.some((m) => m.uid === prev)) return prev;
      return discovery.models[0]?.uid ?? '';
    });
  }, []);

  const refreshTelemetryAndGuard = useCallback(
    async (model: DiscoveredModel | null, ctx: number, override: boolean) => {
      if (!window.forgeApi) return;
      if (model) {
        const res = await window.forgeApi.evaluateGuard({ model, numCtx: ctx, override });
        setTelemetry(res.telemetry);
        setMemoryEstimate(res.estimate);
      } else {
        const tel = await window.forgeApi.getTelemetry();
        setTelemetry(tel);
        setMemoryEstimate(null);
      }
    },
    []
  );

  useEffect(() => {
    refreshModels();
    refreshHistory('');
  }, [refreshModels, refreshHistory]);

  useEffect(() => {
    refreshTelemetryAndGuard(selectedModel, numCtx, overrideGuard);
    const id = setInterval(() => {
      refreshTelemetryAndGuard(selectedModel, numCtx, overrideGuard);
    }, 5000);
    return () => clearInterval(id);
  }, [selectedModel, numCtx, overrideGuard, refreshTelemetryAndGuard]);

  useEffect(() => {
    refreshHistory(historySearch);
  }, [historySearch, refreshHistory]);

  useEffect(() => {
    setOverrideGuard(false);
  }, [selectedModelUid]);

  useEffect(() => {
    if (!window.forgeApi) return;
    const unsubPipeline = window.forgeApi.onPipelineProgress((ev) => {
      setProgress(ev);
      if (ev.capture) {
        setCapture(ev.capture);
        setActiveFolderPath(ev.capture.screenshotPath.replace(/[/\\][^/\\]+$/, ''));
      }
      if (typeof ev.fullText === 'string') {
        setPromptMarkdown(ev.fullText);
      }
      if (ev.stage === 'complete' && ev.vaultRunId) {
        setActiveVaultRunId(ev.vaultRunId);
      }
    });

    const unsubDownloads = window.forgeApi.onModelDownloadProgress((prog) => {
      setDownloads((prev) => ({ ...prev, [prog.catalogId]: prog }));
    });

    return () => {
      unsubPipeline();
      unsubDownloads();
    };
  }, []);

  const handleStartOllama = async () => {
    if (!window.forgeApi || startingOllama) return;
    setStartingOllama(true);
    try {
      const res = await window.forgeApi.startOllama();
      setProgress({
        runId: 'ollama-start',
        stage: res.started ? 'preflight' : 'error',
        message: res.message
      });
      await refreshModels();
    } finally {
      setStartingOllama(false);
    }
  };

  const handleConnectLocalGguf = async (filePath: string) => {
    if (!window.forgeApi || connectingLocalPath) return;
    setModelActionError(null);
    setConnectingLocalPath(filePath);
    try {
      const res = await window.forgeApi.connectLocalGgufModel({ filePath, numCtx });
      if (!res.ok) {
        setModelActionError(res.error || 'Failed to start managed llama-server for model.');
        return;
      }
      await refreshModels();
      const updatedDiscovery = await window.forgeApi.discoverModels();
      const connectedModel = updatedDiscovery.models.find(
        (m) => res.serverState?.baseUrl && m.baseUrl === res.serverState.baseUrl
      );
      if (connectedModel) {
        setSelectedModelUid(connectedModel.uid);
      }
    } finally {
      setConnectingLocalPath(null);
    }
  };

  const handleDisconnectLocalServer = async () => {
    if (!window.forgeApi) return;
    await window.forgeApi.disconnectLocalGgufModel();
    await refreshModels();
  };

  const handleDownloadAndConnect = async (catalogId: string) => {
    if (!window.forgeApi) return;
    setModelActionError(null);
    const res = await window.forgeApi.downloadCatalogModel({
      catalogId,
      connectAfterDownload: true,
      numCtx
    });
    if (!res.ok) {
      setModelActionError(res.error || 'Model download failed.');
    }
    await refreshModels();
    if (res.ok && res.serverState?.baseUrl) {
      const updatedDiscovery = await window.forgeApi.discoverModels();
      const connectedModel = updatedDiscovery.models.find(
        (m) => m.baseUrl === res.serverState?.baseUrl
      );
      if (connectedModel) {
        setSelectedModelUid(connectedModel.uid);
      }
    }
  };

  const handleCancelDownload = async (catalogId: string) => {
    if (!window.forgeApi) return;
    await window.forgeApi.cancelModelDownload(catalogId);
  };

  const handleDeleteLocalModel = async (filePath: string) => {
    if (!window.forgeApi) return;
    setModelActionError(null);
    await window.forgeApi.deleteLocalGgufModel(filePath);
    await refreshModels();
  };

  const handleAddSearchPath = async () => {
    if (!window.forgeApi) return;
    const res = await window.forgeApi.addModelSearchPath();
    setLocalManagerSnapshot(res.snapshot);
    await refreshModels();
  };

  const handleRemoveSearchPath = async (dirPath: string) => {
    if (!window.forgeApi) return;
    const snap = await window.forgeApi.removeModelSearchPath(dirPath);
    setLocalManagerSnapshot(snap);
    await refreshModels();
  };

  const buildCustomizationPayload = (): UserPromptCustomization | undefined => {
    const overrides = Object.values(colorOverrides);
    if (overrides.length === 0 && !changeNotes.trim()) return undefined;
    return {
      colorOverrides: overrides,
      changeNotes: changeNotes.trim() || undefined
    };
  };

  const handleAnalyze = async () => {
    if (!window.forgeApi || isRunning) return;
    const normalizedUrl = normalizeInputUrl(url);
    if (!normalizedUrl) return;
    setUrl(normalizedUrl);

    // If no connected runtime yet, auto-connect the top discovered local vision model (e.g. Qwen3-VL 4B)
    let targetModel = selectedModel;
    if (!targetModel && (localManagerSnapshot?.localModels.length ?? 0) > 0) {
      const bestLocal = localManagerSnapshot!.localModels[0];
      setConnectingLocalPath(bestLocal.filePath);
      try {
        const res = await window.forgeApi.connectLocalGgufModel({
          filePath: bestLocal.filePath,
          numCtx
        });
        if (!res.ok) {
          setProgress({
            runId: 'connect-err',
            stage: 'error',
            message: res.error || 'Could not auto-connect local model.'
          });
          return;
        }
        await refreshModels();
        const updated = await window.forgeApi.discoverModels();
        targetModel =
          updated.models.find((m) => m.baseUrl === res.serverState?.baseUrl) || updated.models[0] || null;
        if (targetModel) setSelectedModelUid(targetModel.uid);
      } finally {
        setConnectingLocalPath(null);
      }
    }

    if (!targetModel) {
      setModelsModalOpen(true);
      return;
    }

    setIsRunning(true);
    setPromptMarkdown('');
    setActiveVaultRunId(null);
    setActiveFolderPath(null);
    setCapture(null);
    setColorOverrides({});
    setChangeNotes('');
    setProgress({
      runId: 'pending',
      stage: 'preflight',
      message: 'Checking GPU VRAM headroom...'
    });

    try {
      const res = await window.forgeApi.analyzeUrl({
        url: normalizedUrl,
        model: targetModel,
        framework,
        mode,
        numCtx,
        overrideGuard
      });

      if (res.preflight) {
        setMemoryEstimate(res.preflight);
      }
      if (res.run) {
        setActiveVaultRunId(res.run.id);
        setActiveFolderPath(res.run.folderPath);
        await refreshHistory(historySearch);
      }
    } finally {
      setIsRunning(false);
      refreshTelemetryAndGuard(targetModel, numCtx, overrideGuard);
    }
  };

  const handleRerun = async (withCustomization = false) => {
    if (!window.forgeApi || !selectedModel || !activeVaultRunId || isRunning) return;
    setIsRunning(true);
    setPromptMarkdown('');
    setProgress({
      runId: 'rerun',
      stage: 'preflight',
      message: withCustomization
        ? `Re-forging prompt with your color & design changes via ${selectedModel.name}...`
        : `Re-running saved capture with ${selectedModel.name}...`
    });

    try {
      const res = await window.forgeApi.rerunFromVault({
        sourceRunId: activeVaultRunId,
        model: selectedModel,
        framework,
        mode,
        numCtx,
        overrideGuard,
        customization: withCustomization ? buildCustomizationPayload() : undefined
      });
      if (res.preflight) {
        setMemoryEstimate(res.preflight);
      }
      if (res.run) {
        setActiveVaultRunId(res.run.id);
        setActiveFolderPath(res.run.folderPath);
        await refreshHistory(historySearch);
      }
    } finally {
      setIsRunning(false);
      refreshTelemetryAndGuard(selectedModel, numCtx, overrideGuard);
    }
  };

  const handleApplyQuickOverrides = () => {
    if (!promptMarkdown) return;
    setPromptMarkdown((prev) =>
      applyDeterministicOverridesToMarkdown(prev, colorOverrides, changeNotes)
    );
    setProgress({
      runId: 'override-applied',
      stage: 'complete',
      message: 'Applied your color swaps & change directives to the prompt.'
    });
  };

  const handleCancel = async () => {
    if (!window.forgeApi) return;
    await window.forgeApi.cancelPipeline();
  };

  const handleSelectHistoryRun = async (runId: string) => {
    if (!window.forgeApi || isRunning) return;
    const detail = await window.forgeApi.getVaultRun(runId);
    if (!detail) return;
    setUrl(detail.url);
    setFramework(detail.framework);
    setMode(detail.mode);
    setActiveVaultRunId(detail.id);
    setActiveFolderPath(detail.folderPath);
    setPromptMarkdown(detail.promptMarkdown);
    setColorOverrides({});
    setChangeNotes('');
    setCapture({
      url: detail.url,
      domain: detail.domain,
      title: detail.designTokens.title || detail.domain,
      screenshotDataUrl: detail.screenshotDataUrl,
      screenshotPath: detail.screenshotPath,
      designTokens: detail.designTokens,
      domSkeleton: detail.domSkeleton,
      domChars: detail.domChars,
      domTokensEst: detail.domTokensEst,
      airlockDestroyed: true
    });
    setProgress({
      runId: detail.id,
      stage: 'complete',
      message: `Loaded saved run (${detail.modelId} · ${detail.framework})`
    });
  };

  const handleDeleteHistoryRun = async (runId: string) => {
    if (!window.forgeApi) return;
    await window.forgeApi.deleteVaultRun(runId);
    if (activeVaultRunId === runId) {
      setActiveVaultRunId(null);
      setActiveFolderPath(null);
    }
    await refreshHistory(historySearch);
  };

  const hasResultOrActivity = Boolean(capture || promptMarkdown || progress || isRunning);
  const canAnalyze = Boolean(
    url.trim().length > 0 &&
      (selectedModel
        ? !memoryEstimate?.blocked || overrideGuard
        : (localManagerSnapshot?.localModels.length ?? 0) > 0)
  );

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#090D12] text-slate-100">
      {/* Quiet Minimalist Top Header (Only 3 Clean Controls) */}
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-[#1F2937] bg-[#0B0F14] px-4">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setSidebarOpen((o) => !o)}
            title={sidebarOpen ? 'Hide Saved History' : 'Saved History'}
            className={`flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs font-medium transition-colors cursor-pointer ${
              sidebarOpen
                ? 'border-sky-500/40 bg-sky-500/10 text-sky-300'
                : 'border-[#1F2937] bg-[#121821] text-slate-400 hover:border-slate-600 hover:text-slate-100'
            }`}
          >
            <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <line x1="9" y1="3" x2="9" y2="21" />
            </svg>
            {historyRuns.length > 0 && (
              <span className="font-mono-code text-[10px]">{historyRuns.length}</span>
            )}
          </button>

          <span className="text-xs font-semibold tracking-wide text-slate-200">
            UI Prompt Forge
          </span>
        </div>

        <div className="flex items-center gap-2">
          <ModelSelector
            runtimes={runtimes}
            models={models}
            localGgufModels={localManagerSnapshot?.localModels ?? []}
            selectedModelUid={selectedModelUid}
            onSelectModel={setSelectedModelUid}
            onConnectLocalGguf={handleConnectLocalGguf}
            connectingLocalPath={connectingLocalPath}
            ollamaInstalled={ollamaInstalled}
            startingOllama={startingOllama}
            onStartOllama={handleStartOllama}
            onRefreshModels={refreshModels}
            telemetry={telemetry}
            memoryEstimate={memoryEstimate}
            mode={mode}
            onModeChange={setMode}
            numCtx={numCtx}
            onNumCtxChange={setNumCtx}
            overrideGuard={overrideGuard}
            onOverrideGuardChange={setOverrideGuard}
            onOpenModels={() => setModelsModalOpen(true)}
          />

          <button
            type="button"
            onClick={() => setDocsOpen(true)}
            title="Documentation (README)"
            aria-label="Open Documentation"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#1F2937] bg-[#121821] text-xs font-semibold text-slate-400 hover:border-slate-600 hover:text-white transition-colors cursor-pointer"
          >
            ?
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        <HistorySidebar
          open={sidebarOpen}
          runs={historyRuns}
          activeRunId={activeVaultRunId}
          searchQuery={historySearch}
          onSearchChange={setHistorySearch}
          onSelectRun={handleSelectHistoryRun}
          onDeleteRun={handleDeleteHistoryRun}
          onClose={() => setSidebarOpen(false)}
        />

        <main className="flex-1 overflow-y-auto px-6 py-6">
          {!hasResultOrActivity ? (
            /* Clean Centered Launch State */
            <div className="flex h-full min-h-[360px] flex-col items-center justify-center">
              <UrlBar
                url={url}
                onUrlChange={setUrl}
                framework={framework}
                onFrameworkChange={setFramework}
                isRunning={isRunning}
                canAnalyze={canAnalyze}
                centeredHero={true}
                onAnalyze={handleAnalyze}
                onCancel={handleCancel}
              />

              {!selectedModel && (localManagerSnapshot?.localModels.length ?? 0) === 0 && (
                <button
                  type="button"
                  onClick={() => setModelsModalOpen(true)}
                  className="mt-4 text-xs text-sky-400 hover:text-sky-300 underline underline-offset-4 cursor-pointer"
                >
                  No local vision model yet — Download Qwen3-VL 4B directly
                </button>
              )}
            </div>
          ) : (
            /* Centered Workspace Flow: URL Bar -> Color & Motion Editor -> Forged Prompt */
            <div className="space-y-4 pb-8">
              <UrlBar
                url={url}
                onUrlChange={setUrl}
                framework={framework}
                onFrameworkChange={setFramework}
                isRunning={isRunning}
                canAnalyze={canAnalyze}
                centeredHero={false}
                onAnalyze={handleAnalyze}
                onCancel={handleCancel}
              />

              <CapturePreview
                capture={capture}
                colorOverrides={colorOverrides}
                onChangeColorOverride={(key, from, to, role) =>
                  setColorOverrides((prev) => ({ ...prev, [key]: { from, to, role } }))
                }
                onResetColorOverride={(key) =>
                  setColorOverrides((prev) => {
                    const next = { ...prev };
                    delete next[key];
                    return next;
                  })
                }
                changeNotes={changeNotes}
                onChangeNotes={setChangeNotes}
                canReforgeWithAi={Boolean(selectedModel && activeVaultRunId)}
                isRunning={isRunning}
                onApplyQuickOverrides={handleApplyQuickOverrides}
                onReforgeWithAi={() => handleRerun(true)}
              />

              <PromptOutput
                promptMarkdown={promptMarkdown}
                progress={progress}
                isRunning={isRunning}
                activeVaultRunId={activeVaultRunId}
                activeFolderPath={activeFolderPath}
                canRerun={Boolean(selectedModel && (!memoryEstimate?.blocked || overrideGuard))}
                onRerunWithSelectedModel={() => handleRerun(false)}
                onOpenFolder={(folder) => window.forgeApi?.openVaultFolder(folder)}
                onExportPrompt={(runId) => window.forgeApi?.exportVaultPrompt(runId)}
              />
            </div>
          )}
        </main>
      </div>

      <ModelsModal
        open={modelsModalOpen}
        onClose={() => setModelsModalOpen(false)}
        snapshot={localManagerSnapshot}
        downloads={downloads}
        connectingPath={connectingLocalPath}
        actionError={modelActionError}
        onRefresh={refreshModels}
        onDownloadAndConnect={handleDownloadAndConnect}
        onCancelDownload={handleCancelDownload}
        onConnectLocal={(m: LocalGgufModel) => handleConnectLocalGguf(m.filePath)}
        onDisconnectServer={handleDisconnectLocalServer}
        onDeleteLocal={handleDeleteLocalModel}
        onAddSearchPath={handleAddSearchPath}
        onRemoveSearchPath={handleRemoveSearchPath}
        onOpenModelsFolder={() => window.forgeApi?.openModelsFolder()}
      />

      <DocsModal open={docsOpen} onClose={() => setDocsOpen(false)} />
    </div>
  );
};

export default App;
