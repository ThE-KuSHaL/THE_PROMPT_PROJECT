import { contextBridge, ipcRenderer } from 'electron';
import type {
  AnalyzeRequest,
  CatalogModelEntry,
  DiscoveredModel,
  HardwareTelemetry,
  LocalGgufModel,
  ManagedServerState,
  ModelDownloadProgress,
  ModelSearchPathInfo,
  PipelineProgressEvent,
  PreFlightMemoryEstimate,
  RerunRequest,
  VaultRunDetail,
  VaultRunSummary
} from './types';

export interface DiscoveryResponse {
  runtimes: Array<{
    kind: string;
    label: string;
    port: number;
    baseUrl: string;
    status: 'online' | 'offline' | 'non-llm';
    error?: string;
    installedOnDisk?: boolean;
    executablePath?: string | null;
    latencyMs?: number;
  }>;
  models: DiscoveredModel[];
  ollamaInstalled: boolean;
  ollamaExecutable: string | null;
}

export interface LocalModelManagerSnapshot {
  catalog: CatalogModelEntry[];
  localModels: LocalGgufModel[];
  searchPaths: ModelSearchPathInfo[];
  managedServer: ManagedServerState;
  llamaServerInstalled: boolean;
  llamaServerPath: string | null;
}

export interface PipelineRunResult {
  ok: boolean;
  cancelled?: boolean;
  blockedByGuard?: boolean;
  preflight?: PreFlightMemoryEstimate;
  run?: VaultRunSummary;
  error?: string;
}

const api = {
  getTelemetry: (): Promise<HardwareTelemetry> => ipcRenderer.invoke('system:getTelemetry'),
  discoverModels: (): Promise<DiscoveryResponse> => ipcRenderer.invoke('models:discover'),
  startOllama: (): Promise<{ started: boolean; message: string }> => ipcRenderer.invoke('models:startOllama'),
  evaluateGuard: (params: {
    model: DiscoveredModel;
    numCtx?: number;
    override?: boolean;
  }): Promise<{ telemetry: HardwareTelemetry; estimate: PreFlightMemoryEstimate }> =>
    ipcRenderer.invoke('models:evaluateGuard', params),

  // Handy-style Local GGUF Manager & Multi-Path Scanner
  getLocalModelManagerState: (): Promise<LocalModelManagerSnapshot> =>
    ipcRenderer.invoke('localModels:getState'),
  addModelSearchPath: (): Promise<{ added: boolean; path?: string; snapshot: LocalModelManagerSnapshot }> =>
    ipcRenderer.invoke('localModels:addSearchPath'),
  removeModelSearchPath: (dirPath: string): Promise<LocalModelManagerSnapshot> =>
    ipcRenderer.invoke('localModels:removeSearchPath', dirPath),
  connectLocalGgufModel: (params: {
    filePath: string;
    numCtx?: number;
  }): Promise<{ ok: boolean; serverState?: ManagedServerState; error?: string }> =>
    ipcRenderer.invoke('localModels:connect', params),
  disconnectLocalGgufModel: (): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('localModels:disconnect'),
  downloadCatalogModel: (params: {
    catalogId: string;
    connectAfterDownload?: boolean;
    numCtx?: number;
  }): Promise<{ ok: boolean; localModel?: LocalGgufModel; serverState?: ManagedServerState; error?: string }> =>
    ipcRenderer.invoke('localModels:download', params),
  cancelModelDownload: (catalogId: string): Promise<{ cancelled: boolean }> =>
    ipcRenderer.invoke('localModels:cancelDownload', catalogId),
  deleteLocalGgufModel: (filePath: string): Promise<{ deleted: boolean; snapshot: LocalModelManagerSnapshot }> =>
    ipcRenderer.invoke('localModels:delete', filePath),
  openModelsFolder: (): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('localModels:openModelsFolder'),
  onModelDownloadProgress: (callback: (progress: ModelDownloadProgress) => void): (() => void) => {
    const handler = (_ipcEvent: Electron.IpcRendererEvent, payload: ModelDownloadProgress) => {
      callback(payload);
    };
    ipcRenderer.on('localModels:downloadProgress', handler);
    return () => ipcRenderer.removeListener('localModels:downloadProgress', handler);
  },

  analyzeUrl: (req: AnalyzeRequest): Promise<PipelineRunResult> =>
    ipcRenderer.invoke('pipeline:analyze', req),
  rerunFromVault: (req: RerunRequest): Promise<PipelineRunResult> =>
    ipcRenderer.invoke('pipeline:rerun', req),
  cancelPipeline: (): Promise<{ cancelled: boolean }> => ipcRenderer.invoke('pipeline:cancel'),

  onPipelineProgress: (callback: (event: PipelineProgressEvent) => void): (() => void) => {
    const handler = (_ipcEvent: Electron.IpcRendererEvent, payload: PipelineProgressEvent) => {
      callback(payload);
    };
    ipcRenderer.on('pipeline:progress', handler);
    return () => ipcRenderer.removeListener('pipeline:progress', handler);
  },

  listVaultRuns: (query?: string): Promise<VaultRunSummary[]> => ipcRenderer.invoke('vault:list', query),
  getVaultRun: (runId: string): Promise<VaultRunDetail | null> => ipcRenderer.invoke('vault:get', runId),
  deleteVaultRun: (runId: string): Promise<boolean> => ipcRenderer.invoke('vault:delete', runId),
  openVaultFolder: (folderPath: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke('vault:openFolder', folderPath),
  exportVaultPrompt: (runId: string): Promise<{ saved: boolean; filePath?: string }> =>
    ipcRenderer.invoke('vault:exportPrompt', runId),

  getReadme: (): Promise<string> => ipcRenderer.invoke('app:getReadme'),
  openExternal: (url: string): Promise<void> => ipcRenderer.invoke('app:openExternal', url)
};

contextBridge.exposeInMainWorld('forgeApi', api);

export type ForgeApi = typeof api;
