import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CapturePreview } from './components/CapturePreview';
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
  VaultRunSummary
} from './types';

export const App: React.FC = () => {
  const [url, setUrl] = useState<string>('https://example.com');
  const [framework, setFramework] = useState<TargetFramework>('React + Tailwind');
  const [mode, setMode] = useState<GenerationMode>('single-pass');
  const [numCtx, setNumCtx] = useState<number>(8192);
  const [overrideGuard, setOverrideGuard] = useState<boolean>(false);

  const [runtimes, setRuntimes] = useState<DiscoveredRuntime[]>([]);
  const [models, setModels] = useState<DiscoveredModel[]>([]);
  const [selectedModelUid, setSelectedModelUid] = useState<string>('');
  const [ollamaInstalled, setOllamaInstalled] = useState<boolean>(false);
  const [startingOllama, setStartingOllama] = useState<boolean>(false);
  const [probingModels, setProbingModels] = useState<boolean>(false);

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

  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);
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
    setProbingModels(true);
    try {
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
    } finally {
      setProbingModels(false);
    }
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

  // Initial load + live 5s telemetry polling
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

  // Search history reactively
  useEffect(() => {
    refreshHistory(historySearch);
  }, [historySearch, refreshHistory]);

  // Reset override checkbox when switching models
  useEffect(() => {
    setOverrideGuard(false);
  }, [selectedModelUid]);

  // Subscribe to pipeline & model download streaming events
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

  const handleAnalyze = async () => {
    if (!window.forgeApi || !selectedModel || isRunning) return;
    const normalizedUrl = normalizeInputUrl(url);
    if (!normalizedUrl) return;
    setUrl(normalizedUrl);

    setIsRunning(true);
    setPromptMarkdown('');
    setActiveVaultRunId(null);
    setActiveFolderPath(null);
    setCapture(null);
    setProgress({
      runId: 'pending',
      stage: 'preflight',
      message: 'Running Pre-Flight Memory Guard...'
    });

    try {
      const res = await window.forgeApi.analyzeUrl({
        url: normalizedUrl,
        model: selectedModel,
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
      refreshTelemetryAndGuard(selectedModel, numCtx, overrideGuard);
    }
  };

  const handleRerun = async () => {
    if (!window.forgeApi || !selectedModel || !activeVaultRunId || isRunning) return;
    setIsRunning(true);
    setPromptMarkdown('');
    setProgress({
      runId: 'rerun',
      stage: 'preflight',
      message: `Re-running saved capture with ${selectedModel.name}...`
    });

    try {
      const res = await window.forgeApi.rerunFromVault({
        sourceRunId: activeVaultRunId,
        model: selectedModel,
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
      refreshTelemetryAndGuard(selectedModel, numCtx, overrideGuard);
    }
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
      message: `Loaded saved vault run (${detail.modelId} · ${detail.framework})`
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

  const canAnalyze = Boolean(
    selectedModel &&
      url.trim().length > 0 &&
      (!memoryEstimate?.blocked || overrideGuard)
  );

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#0B0F14] text-slate-100">
      <UrlBar
        url={url}
        onUrlChange={setUrl}
        framework={framework}
        onFrameworkChange={setFramework}
        mode={mode}
        onModeChange={setMode}
        isRunning={isRunning}
        canAnalyze={canAnalyze}
        sidebarOpen={sidebarOpen}
        historyCount={historyRuns.length}
        onToggleSidebar={() => setSidebarOpen((o) => !o)}
        onAnalyze={handleAnalyze}
        onCancel={handleCancel}
      />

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
        probingModels={probingModels}
        onRefreshModels={refreshModels}
        telemetry={telemetry}
        memoryEstimate={memoryEstimate}
        numCtx={numCtx}
        onNumCtxChange={setNumCtx}
        overrideGuard={overrideGuard}
        onOverrideGuardChange={setOverrideGuard}
        onOpenModels={() => setModelsModalOpen(true)}
        onOpenDocs={() => setDocsOpen(true)}
      />

      <div className="flex flex-1 min-h-0 overflow-hidden">
        <HistorySidebar
          open={sidebarOpen}
          runs={historyRuns}
          activeRunId={activeVaultRunId}
          searchQuery={historySearch}
          onSearchChange={setHistorySearch}
          onSelectRun={handleSelectHistoryRun}
          onDeleteRun={handleDeleteHistoryRun}
        />

        <main className="grid flex-1 min-w-0 grid-cols-1 divide-y divide-[#1F2937] lg:grid-cols-2 lg:divide-x lg:divide-y-0">
          <div className="min-h-0 overflow-hidden">
            <CapturePreview
              capture={capture}
              isScraping={progress?.stage === 'airlock'}
            />
          </div>
          <div className="min-h-0 overflow-hidden">
            <PromptOutput
              promptMarkdown={promptMarkdown}
              progress={progress}
              isRunning={isRunning}
              activeVaultRunId={activeVaultRunId}
              activeFolderPath={activeFolderPath}
              canRerun={Boolean(selectedModel && (!memoryEstimate?.blocked || overrideGuard))}
              onRerunWithSelectedModel={handleRerun}
              onOpenFolder={(folder) => window.forgeApi?.openVaultFolder(folder)}
              onExportPrompt={(runId) => window.forgeApi?.exportVaultPrompt(runId)}
            />
          </div>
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
