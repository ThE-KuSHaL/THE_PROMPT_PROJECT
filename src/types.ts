export type RuntimeKind = 'ollama' | 'lmstudio' | 'jan' | 'gpt4all' | 'llama-server';

export type TargetFramework =
  | 'React + Tailwind'
  | 'Next.js + shadcn/ui'
  | 'HTML + CSS + Vanilla JS';

export type GenerationMode = 'single-pass' | 'two-pass';

export type MemoryTrafficLight = 'green' | 'amber' | 'red';

export interface HardwareTelemetry {
  platform: string;
  arch: string;
  ramTotalMB: number;
  ramFreeMB: number;
  ramUsedMB: number;
  gpuVendor: 'nvidia' | 'apple-silicon' | 'integrated';
  gpuName: string | null;
  hasDiscreteVram: boolean;
  vramTotalMB: number | null;
  vramFreeMB: number | null;
  vramUsedMB: number | null;
  sampledAt: string;
}

export interface DiscoveredRuntime {
  kind: RuntimeKind;
  label: string;
  port: number;
  baseUrl: string;
  status: 'online' | 'offline' | 'non-llm';
  error?: string;
  installedOnDisk?: boolean;
  executablePath?: string | null;
  latencyMs?: number;
}

export interface DiscoveredModel {
  uid: string;
  id: string;
  name: string;
  runtime: RuntimeKind;
  runtimeLabel: string;
  baseUrl: string;
  sizeBytes?: number;
  parameterSizeB?: number;
  activeParameterSizeB?: number;
  quantization?: string;
  family?: string;
  families?: string[];
  isVision: boolean;
  isMoE: boolean;
  residentVramMB?: number;
}

export interface PreFlightMemoryEstimate {
  status: MemoryTrafficLight;
  modeLabel: 'Pure VRAM' | 'Controlled Hybrid MoE' | 'Spillover / SSD Paging Risk' | 'Unified Memory' | 'System RAM';
  blocked: boolean;
  overrideApplied: boolean;
  numCtx: number;
  modelWeightMB: number;
  mmprojMB: number;
  kvCacheMB: number;
  totalEstimatedMB: number;
  hotVramMB: number;
  coldRamMB: number;
  vramCeilingMB: number | null;
  ramHeadroomAfterMB: number;
  overrunMB: number;
  reason: string;
  recommendations: string[];
}

export interface DesignColorToken {
  hex: string;
  role: 'background' | 'surface' | 'text' | 'accent' | 'border';
  count: number;
  sampleRgb: string;
}

export interface TypographyScaleEntry {
  tag: string;
  fontFamily: string;
  fontSize: string;
  fontWeight: string;
  lineHeight: string;
}

export interface LayoutPrimitive {
  tag: string;
  role: string;
  display: 'grid' | 'flex';
  gridTemplateColumns?: string;
  flexDirection?: string;
  gap?: string;
  maxWidth?: string;
}

export interface MotionTransitionSample {
  property: string;
  duration: string;
  timingFunction: string;
  sampleTag: string;
}

export interface MotionAnimationSample {
  name: string;
  duration: string;
  timingFunction: string;
  iterationCount: string;
  sampleTag: string;
}

export interface MotionTokens {
  scrollBehavior: string;
  pageHeightPx: number;
  scrollStopsCaptured: number;
  transitions: MotionTransitionSample[];
  animations: MotionAnimationSample[];
  keyframes: string[];
  hoverEffects: string[];
  scrollRevealsCount: number;
  scrollRevealSamples: string[];
}

export interface DesignTokens {
  url: string;
  title: string;
  viewport: { width: number; height: number };
  colors: DesignColorToken[];
  fontFamilies: string[];
  typographyScale: TypographyScaleEntry[];
  borderRadii: string[];
  boxShadows: string[];
  layoutPrimitives: LayoutPrimitive[];
  motion?: MotionTokens;
}

export interface UserPromptCustomization {
  colorOverrides?: Array<{ from: string; to: string; role: string }>;
  changeNotes?: string;
}

export interface CapturePreviewData {
  url: string;
  domain: string;
  title: string;
  screenshotDataUrl: string;
  screenshotPath: string;
  designTokens: DesignTokens;
  domSkeleton: string;
  domChars: number;
  domTokensEst: number;
  airlockDestroyed?: boolean;
  capturedAt?: string;
}

export interface PipelineProgressEvent {
  runId: string;
  stage:
    | 'preflight'
    | 'airlock'
    | 'teardown'
    | 'inference-pass-1'
    | 'inference-pass-2'
    | 'vault'
    | 'complete'
    | 'error'
    | 'cancelled';
  message: string;
  pass?: 1 | 2;
  chunk?: string;
  fullText?: string;
  capture?: CapturePreviewData;
  vaultRunId?: string;
  error?: string;
}

export interface VaultRunSummary {
  id: string;
  url: string;
  domain: string;
  createdAt: string;
  folderPath: string;
  framework: TargetFramework;
  mode: GenerationMode;
  modelId: string;
  runtime: RuntimeKind;
  isVisionModel: boolean;
  domChars: number;
  domTokensEst: number;
  durationMs: number;
  promptPreview: string;
}

export interface VaultRunDetail extends VaultRunSummary {
  screenshotDataUrl: string;
  screenshotPath: string;
  designTokens: DesignTokens;
  domSkeleton: string;
  promptMarkdown: string;
}

export interface DiscoveryResponse {
  runtimes: DiscoveredRuntime[];
  models: DiscoveredModel[];
  ollamaInstalled: boolean;
  ollamaExecutable: string | null;
}

export interface CatalogModelFile {
  filename: string;
  url: string;
  sizeMB: number;
}

export interface CatalogModelEntry {
  id: string;
  name: string;
  subtitle: string;
  isVision: boolean;
  parameterSizeB: number;
  quantization: string;
  totalSizeMB: number;
  speedRating: number;
  qualityRating: number;
  recommendedFor: string;
  folderSlug: string;
  modelFile: CatalogModelFile;
  mmprojFile?: CatalogModelFile;
}

export interface LocalGgufModel {
  id: string;
  name: string;
  filePath: string;
  directoryPath: string;
  searchRoot: string;
  searchRootLabel: string;
  sizeBytes: number;
  sizeMB: number;
  mmprojPath: string | null;
  isVision: boolean;
  isMoE: boolean;
  parameterSizeB: number;
  quantization: string;
  catalogId?: string;
}

export interface ModelSearchPathInfo {
  path: string;
  label: string;
  exists: boolean;
  isCustom: boolean;
  modelCount: number;
}

export interface ManagedServerState {
  running: boolean;
  port: number | null;
  baseUrl: string | null;
  modelPath: string | null;
  modelName: string | null;
  mmprojPath: string | null;
  isVision: boolean;
  executablePath: string | null;
  pid: number | null;
  residentVramMB?: number;
  statusMessage?: string;
}

export interface ModelDownloadProgress {
  catalogId: string;
  stage: 'downloading' | 'installing-runtime' | 'connecting' | 'complete' | 'cancelled' | 'error';
  fileLabel: string;
  downloadedBytes: number;
  totalBytes: number;
  percent: number;
  message: string;
  error?: string;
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

export interface ForgeApi {
  getTelemetry: () => Promise<HardwareTelemetry>;
  discoverModels: () => Promise<DiscoveryResponse>;
  startOllama: () => Promise<{ started: boolean; message: string }>;
  evaluateGuard: (params: {
    model: DiscoveredModel;
    numCtx?: number;
    override?: boolean;
  }) => Promise<{ telemetry: HardwareTelemetry; estimate: PreFlightMemoryEstimate }>;

  getLocalModelManagerState: () => Promise<LocalModelManagerSnapshot>;
  addModelSearchPath: () => Promise<{ added: boolean; path?: string; snapshot: LocalModelManagerSnapshot }>;
  removeModelSearchPath: (dirPath: string) => Promise<LocalModelManagerSnapshot>;
  connectLocalGgufModel: (params: {
    filePath: string;
    numCtx?: number;
  }) => Promise<{ ok: boolean; serverState?: ManagedServerState; error?: string }>;
  disconnectLocalGgufModel: () => Promise<{ ok: boolean }>;
  downloadCatalogModel: (params: {
    catalogId: string;
    connectAfterDownload?: boolean;
    numCtx?: number;
  }) => Promise<{ ok: boolean; localModel?: LocalGgufModel; serverState?: ManagedServerState; error?: string }>;
  cancelModelDownload: (catalogId: string) => Promise<{ cancelled: boolean }>;
  deleteLocalGgufModel: (filePath: string) => Promise<{ deleted: boolean; snapshot: LocalModelManagerSnapshot }>;
  openModelsFolder: () => Promise<{ ok: boolean; error?: string }>;
  onModelDownloadProgress: (cb: (progress: ModelDownloadProgress) => void) => () => void;
  analyzeUrl: (req: {
    url: string;
    model: DiscoveredModel;
    framework: TargetFramework;
    mode: GenerationMode;
    numCtx?: number;
    overrideGuard?: boolean;
    customization?: UserPromptCustomization;
  }) => Promise<PipelineRunResult>;
  rerunFromVault: (req: {
    sourceRunId: string;
    model: DiscoveredModel;
    framework: TargetFramework;
    mode: GenerationMode;
    numCtx?: number;
    overrideGuard?: boolean;
    customization?: UserPromptCustomization;
  }) => Promise<PipelineRunResult>;
  cancelPipeline: () => Promise<{ cancelled: boolean }>;
  onPipelineProgress: (cb: (event: PipelineProgressEvent) => void) => () => void;
  listVaultRuns: (query?: string) => Promise<VaultRunSummary[]>;
  getVaultRun: (runId: string) => Promise<VaultRunDetail | null>;
  deleteVaultRun: (runId: string) => Promise<boolean>;
  openVaultFolder: (folderPath: string) => Promise<{ ok: boolean; error?: string }>;
  exportVaultPrompt: (runId: string) => Promise<{ saved: boolean; filePath?: string }>;
  getReadme: () => Promise<string>;
  openExternal: (url: string) => Promise<void>;
}

declare global {
  interface Window {
    forgeApi: ForgeApi;
  }
}
