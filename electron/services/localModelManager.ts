import { execFile, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  CatalogModelEntry,
  HardwareTelemetry,
  LocalGgufModel,
  ManagedServerState,
  ModelDownloadProgress,
  ModelSearchPathInfo
} from '../types';
import { getHardwareTelemetry, parseModelSpecs } from './hardwareMonitor';
import { isVisionCapableModel } from './modelDiscovery';

const execFileAsync = promisify(execFile);

export const CURATED_MODEL_CATALOG: CatalogModelEntry[] = [
  {
    id: 'qwen3-vl-4b-instruct',
    name: 'Qwen3-VL 4B Instruct',
    subtitle: 'Best overall vision model for layout hierarchy, colors & transitions (Q4_K_M + mmproj). Pure 6 GB VRAM.',
    isVision: true,
    parameterSizeB: 4,
    quantization: 'Q4_K_M',
    totalSizeMB: 2815,
    speedRating: 4,
    qualityRating: 5,
    recommendedFor: 'Recommended · Best Vision (6 GB VRAM)',
    folderSlug: 'qwen3-vl-4b-instruct',
    modelFile: {
      filename: 'Qwen3VL-4B-Instruct-Q4_K_M.gguf',
      url: 'https://huggingface.co/Qwen/Qwen3-VL-4B-Instruct-GGUF/resolve/main/Qwen3VL-4B-Instruct-Q4_K_M.gguf',
      sizeMB: 2382
    },
    mmprojFile: {
      filename: 'mmproj-Qwen3VL-4B-Instruct-Q8_0.gguf',
      url: 'https://huggingface.co/Qwen/Qwen3-VL-4B-Instruct-GGUF/resolve/main/mmproj-Qwen3VL-4B-Instruct-Q8_0.gguf',
      sizeMB: 433
    }
  },
  {
    id: 'qwen2.5-vl-3b-instruct',
    name: 'Qwen2.5-VL 3B Instruct',
    subtitle: 'Compact 3B vision-language model (Q4_K_M + mmproj) balancing speed and accurate layout perception.',
    isVision: true,
    parameterSizeB: 3,
    quantization: 'Q4_K_M',
    totalSizeMB: 2646,
    speedRating: 4.3,
    qualityRating: 4.3,
    recommendedFor: 'Balanced Vision · 4–6 GB VRAM',
    folderSlug: 'qwen2.5-vl-3b-instruct',
    modelFile: {
      filename: 'Qwen2.5-VL-3B-Instruct-Q4_K_M.gguf',
      url: 'https://huggingface.co/ggml-org/Qwen2.5-VL-3B-Instruct-GGUF/resolve/main/Qwen2.5-VL-3B-Instruct-Q4_K_M.gguf',
      sizeMB: 1840
    },
    mmprojFile: {
      filename: 'mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf',
      url: 'https://huggingface.co/ggml-org/Qwen2.5-VL-3B-Instruct-GGUF/resolve/main/mmproj-Qwen2.5-VL-3B-Instruct-Q8_0.gguf',
      sizeMB: 806
    }
  },
  {
    id: 'smolvlm-500m-instruct',
    name: 'SmolVLM 500M Instruct',
    subtitle: 'Ultra-lightweight multimodal vision model (Q8_0 + mmproj). Ideal for rapid smoke tests on low RAM.',
    isVision: true,
    parameterSizeB: 0.5,
    quantization: 'Q8_0',
    totalSizeMB: 521,
    speedRating: 5,
    qualityRating: 2.5,
    recommendedFor: 'Ultra-Light Vision · Quick Smoke Tests',
    folderSlug: 'smolvlm-500m-instruct',
    modelFile: {
      filename: 'SmolVLM-500M-Instruct-Q8_0.gguf',
      url: 'https://huggingface.co/ggml-org/SmolVLM-500M-Instruct-GGUF/resolve/main/SmolVLM-500M-Instruct-Q8_0.gguf',
      sizeMB: 417
    },
    mmprojFile: {
      filename: 'mmproj-SmolVLM-500M-Instruct-Q8_0.gguf',
      url: 'https://huggingface.co/ggml-org/SmolVLM-500M-Instruct-GGUF/resolve/main/mmproj-SmolVLM-500M-Instruct-Q8_0.gguf',
      sizeMB: 104
    }
  },
  {
    id: 'llama-3.2-1b-instruct',
    name: 'Llama 3.2 1B Instruct',
    subtitle: 'Official Meta Llama 3.2 lightest 1B instruction model (Q4_K_M). Fast DOM + design token reasoning.',
    isVision: false,
    parameterSizeB: 1.2,
    quantization: 'Q4_K_M',
    totalSizeMB: 770,
    speedRating: 5,
    qualityRating: 3.2,
    recommendedFor: 'Lightest Llama · Text/DOM Mode',
    folderSlug: 'llama-3.2-1b-instruct',
    modelFile: {
      filename: 'llama-3.2-1b-instruct-q4_k_m.gguf',
      url: 'https://huggingface.co/hugging-quants/Llama-3.2-1B-Instruct-Q4_K_M-GGUF/resolve/main/llama-3.2-1b-instruct-q4_k_m.gguf',
      sizeMB: 770
    }
  }
];

interface SearchRootDescriptor {
  path: string;
  label: string;
  isCustom: boolean;
}

export function getDefaultSearchRoots(userDataDir: string): SearchRootDescriptor[] {
  const home = os.homedir();
  const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
  const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');

  const rawRoots: SearchRootDescriptor[] = [
    { path: path.join(userDataDir, 'models'), label: 'App Managed Models', isCustom: false },
    { path: path.join(appData, 'ui-prompt-forge', 'models'), label: 'App Managed Models', isCustom: false },
    { path: path.join(appData, 'UI Prompt Forge', 'models'), label: 'App Managed Models', isCustom: false },
    { path: path.join(home, 'models'), label: 'Home ~/models', isCustom: false },
    { path: path.join(home, '.cache', 'huggingface', 'hub'), label: 'HuggingFace Hub Cache', isCustom: false },
    { path: path.join(home, '.lmstudio', 'models'), label: 'LM Studio Models', isCustom: false },
    { path: path.join(home, '.cache', 'lm-studio', 'models'), label: 'LM Studio Cache', isCustom: false },
    { path: path.join(home, 'jan', 'models'), label: 'Jan Models', isCustom: false }
  ];

  if (process.platform === 'win32') {
    rawRoots.push(
      { path: path.join(localAppData, 'nomic.ai', 'GPT4All'), label: 'GPT4All Models', isCustom: false },
      { path: path.join(appData, 'Jan', 'data', 'models'), label: 'Jan AppData Models', isCustom: false }
    );
  } else if (process.platform === 'darwin') {
    rawRoots.push(
      { path: path.join(home, 'Library', 'Application Support', 'nomic.ai', 'GPT4All'), label: 'GPT4All Models', isCustom: false },
      { path: path.join(home, 'Library', 'Application Support', 'Jan', 'data', 'models'), label: 'Jan AppData Models', isCustom: false }
    );
  } else {
    rawRoots.push(
      { path: path.join(home, '.local', 'share', 'nomic.ai', 'GPT4All'), label: 'GPT4All Models', isCustom: false },
      { path: path.join(home, '.local', 'share', 'Jan', 'data', 'models'), label: 'Jan AppData Models', isCustom: false }
    );
  }

  // Deduplicate normalized roots
  const seen = new Set<string>();
  return rawRoots.filter((r) => {
    const norm = path.resolve(r.path).toLowerCase();
    if (seen.has(norm)) return false;
    seen.add(norm);
    return true;
  });
}

function getPathsConfigFile(userDataDir: string): string {
  return path.join(userDataDir, 'model-paths.json');
}

export function loadCustomSearchPaths(userDataDir: string): string[] {
  const cfgPath = getPathsConfigFile(userDataDir);
  try {
    if (!fs.existsSync(cfgPath)) return [];
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as { customPaths?: string[] };
    return Array.isArray(parsed.customPaths)
      ? parsed.customPaths.filter((p) => typeof p === 'string' && p.trim().length > 0)
      : [];
  } catch {
    return [];
  }
}

export function saveCustomSearchPaths(userDataDir: string, pathsList: string[]): void {
  fs.mkdirSync(userDataDir, { recursive: true });
  const unique = Array.from(new Set(pathsList.map((p) => path.resolve(p))));
  fs.writeFileSync(getPathsConfigFile(userDataDir), JSON.stringify({ customPaths: unique }, null, 2), 'utf-8');
}

export function addCustomSearchPath(userDataDir: string, dirPath: string): string[] {
  const resolved = path.resolve(dirPath);
  const current = loadCustomSearchPaths(userDataDir);
  if (!current.some((p) => path.resolve(p).toLowerCase() === resolved.toLowerCase())) {
    current.push(resolved);
    saveCustomSearchPaths(userDataDir, current);
  }
  return current;
}

export function removeCustomSearchPath(userDataDir: string, dirPath: string): string[] {
  const resolvedLower = path.resolve(dirPath).toLowerCase();
  const next = loadCustomSearchPaths(userDataDir).filter(
    (p) => path.resolve(p).toLowerCase() !== resolvedLower
  );
  saveCustomSearchPaths(userDataDir, next);
  return next;
}

function isMmprojFilename(filename: string): boolean {
  return /(^|[-_.])mmproj([-_.]|$)/i.test(filename);
}

function pickBestMmproj(modelFile: string, mmprojs: string[]): string | null {
  if (mmprojs.length === 0) return null;
  if (mmprojs.length === 1) return mmprojs[0];

  const cleanBase = modelFile
    .toLowerCase()
    .replace(/\.gguf$/, '')
    .replace(/-(q\d[^-]*|iq\d[^-]*|f16|bf16)$/i, '');

  const exactMatch = mmprojs.find((mp) => mp.toLowerCase().includes(cleanBase));
  if (exactMatch) return exactMatch;

  // Prefer Q8_0 over F16 when multiple mmproj files sit in the same folder
  const q8Match = mmprojs.find((mp) => /q8_0/i.test(mp));
  return q8Match ?? mmprojs[0];
}

function isNonChatAudioModel(filename: string): boolean {
  return /(^|[-_])(parakeet|whisper|silero|moonshine)([-_.]|$)/i.test(filename);
}

function collectGgufFilesRecursive(rootDir: string, maxDepth = 5): string[] {
  const found: string[] = [];
  const visitedDirs = new Set<string>();

  const walk = (dir: string, depth: number) => {
    if (depth > maxDepth) return;
    let realDir = dir;
    try {
      realDir = fs.realpathSync(dir);
    } catch {
      return;
    }
    const dirKey = realDir.toLowerCase();
    if (visitedDirs.has(dirKey)) return;
    visitedDirs.add(dirKey);

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath, depth + 1);
      } else if (entry.isFile() || entry.isSymbolicLink()) {
        if (entry.name.toLowerCase().endsWith('.gguf') && !entry.name.toLowerCase().endsWith('.part')) {
          found.push(fullPath);
        }
      }
    }
  };

  walk(rootDir, 0);
  return found;
}

function matchCatalogId(filename: string, folderPath: string): string | undefined {
  const combined = `${folderPath} ${filename}`.toLowerCase();
  for (const entry of CURATED_MODEL_CATALOG) {
    if (
      combined.includes(entry.id) ||
      filename.toLowerCase() === entry.modelFile.filename.toLowerCase()
    ) {
      return entry.id;
    }
  }
  return undefined;
}

export function scanLocalModelsAcrossPaths(userDataDir: string): {
  models: LocalGgufModel[];
  searchPaths: ModelSearchPathInfo[];
} {
  const defaults = getDefaultSearchRoots(userDataDir);
  const customPaths = loadCustomSearchPaths(userDataDir).map((p) => ({
    path: p,
    label: `Custom (${path.basename(p) || p})`,
    isCustom: true
  }));

  const combinedRoots: SearchRootDescriptor[] = [];
  const seenRoots = new Set<string>();
  for (const root of [...defaults, ...customPaths]) {
    const key = path.resolve(root.path).toLowerCase();
    if (seenRoots.has(key)) continue;
    seenRoots.add(key);
    combinedRoots.push({ ...root, path: path.resolve(root.path) });
  }

  const models: LocalGgufModel[] = [];
  const seenModelFiles = new Set<string>();
  const searchPaths: ModelSearchPathInfo[] = [];

  for (const root of combinedRoots) {
    const exists = fs.existsSync(root.path);
    if (!exists) {
      searchPaths.push({
        path: root.path,
        label: root.label,
        exists: false,
        isCustom: root.isCustom,
        modelCount: 0
      });
      continue;
    }

    const allGgufs = collectGgufFilesRecursive(root.path, 5);
    // Group by parent directory to pair mmproj files accurately
    const byDir = new Map<string, string[]>();
    for (const file of allGgufs) {
      const parent = path.dirname(file);
      const list = byDir.get(parent) ?? [];
      list.push(file);
      byDir.set(parent, list);
    }

    let rootCount = 0;
    for (const [dir, filesInDir] of byDir.entries()) {
      const mmprojs = filesInDir.filter((f) => isMmprojFilename(path.basename(f)));
      const modelFiles = filesInDir.filter((f) => {
        const base = path.basename(f);
        return !isMmprojFilename(base) && !isNonChatAudioModel(base);
      });

      for (const filePath of modelFiles) {
        let realFile = filePath;
        let stat: fs.Stats;
        try {
          realFile = fs.realpathSync(filePath);
          stat = fs.statSync(realFile);
        } catch {
          continue;
        }
        // Ignore tiny stub or split placeholders < 5 MB
        if (stat.size < 5 * 1024 * 1024) continue;

        const realKey = realFile.toLowerCase();
        if (seenModelFiles.has(realKey)) continue;
        seenModelFiles.add(realKey);

        const filename = path.basename(filePath);
        const mmprojName = pickBestMmproj(
          filename,
          mmprojs.map((m) => path.basename(m))
        );
        const mmprojPath = mmprojName ? path.join(dir, mmprojName) : null;
        let totalSizeBytes = stat.size;
        if (mmprojPath && fs.existsSync(mmprojPath)) {
          try {
            totalSizeBytes += fs.statSync(mmprojPath).size;
          } catch {
            // ignore
          }
        }

        const displayName = filename.replace(/\.gguf$/i, '');
        const specs = parseModelSpecs({ id: `${path.basename(dir)}-${displayName}`, name: displayName });
        const isVision = Boolean(mmprojPath) || isVisionCapableModel(`${dir} ${displayName}`);

        models.push({
          id: `gguf:${realFile}`,
          name: displayName,
          filePath,
          directoryPath: dir,
          searchRoot: root.path,
          searchRootLabel: root.label,
          sizeBytes: totalSizeBytes,
          sizeMB: Math.round(totalSizeBytes / (1024 * 1024)),
          mmprojPath,
          isVision,
          isMoE: specs.isMoE,
          parameterSizeB: specs.parameterSizeB,
          quantization: specs.quantization,
          catalogId: matchCatalogId(filename, dir)
        });
        rootCount += 1;
      }
    }

    searchPaths.push({
      path: root.path,
      label: root.label,
      exists: true,
      isCustom: root.isCustom,
      modelCount: rootCount
    });
  }

  // Sort vision first, prioritizing 3B-4.5B Pure-VRAM models ahead of ultra-tiny 0.5B models
  models.sort((a, b) => {
    if (a.isVision !== b.isVision) return a.isVision ? -1 : 1;
    const score = (m: LocalGgufModel) =>
      m.isVision && m.parameterSizeB >= 2.5 && m.parameterSizeB <= 4.5 ? 0 : m.isVision ? 1 : 2;
    const diff = score(a) - score(b);
    if (diff !== 0) return diff;
    return b.sizeMB - a.sizeMB || a.name.localeCompare(b.name);
  });

  return { models, searchPaths };
}

export async function findLlamaServerExecutable(userDataDir: string): Promise<string | null> {
  const exeName = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server';
  const candidates: string[] = [];

  // 1. App-managed runtime directory
  const managedRuntimeDir = path.join(userDataDir, 'runtime');
  if (fs.existsSync(managedRuntimeDir)) {
    const direct = path.join(managedRuntimeDir, exeName);
    if (fs.existsSync(direct)) return direct;
    try {
      for (const entry of fs.readdirSync(managedRuntimeDir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          const nested = path.join(managedRuntimeDir, entry.name, exeName);
          if (fs.existsSync(nested)) return nested;
        }
      }
    } catch {
      // ignore
    }
  }

  // 2. WinGet ggml.llamacpp packages & links on Windows
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || '';
    if (localAppData) {
      candidates.push(path.join(localAppData, 'Microsoft', 'WinGet', 'Links', exeName));
      const packagesDir = path.join(localAppData, 'Microsoft', 'WinGet', 'Packages');
      if (fs.existsSync(packagesDir)) {
        try {
          for (const pkg of fs.readdirSync(packagesDir)) {
            if (pkg.toLowerCase().includes('ggml.llamacpp')) {
              candidates.push(path.join(packagesDir, pkg, exeName));
            }
          }
        } catch {
          // ignore
        }
      }
    }
  } else if (process.platform === 'darwin') {
    candidates.push('/opt/homebrew/bin/llama-server', '/usr/local/bin/llama-server');
  } else {
    candidates.push('/usr/local/bin/llama-server', '/usr/bin/llama-server');
  }

  for (const candidate of candidates) {
    try {
      if (candidate && fs.existsSync(candidate)) {
        return candidate;
      }
    } catch {
      // ignore
    }
  }

  // 3. PATH lookup
  try {
    const cmd = process.platform === 'win32' ? 'where' : 'which';
    const { stdout } = await execFileAsync(cmd, ['llama-server'], { timeout: 1200, windowsHide: true });
    const first = stdout.split(/\r?\n/).map((s) => s.trim()).find(Boolean);
    if (first && fs.existsSync(first)) return first;
  } catch {
    // not on PATH
  }

  return null;
}

async function isPortFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.once('listening', () => {
      srv.close(() => resolve(true));
    });
    srv.listen(port, '127.0.0.1');
  });
}

async function allocateFreeLlamaPort(): Promise<number> {
  const candidates = [8080, 18080, 18081, 18082, 18083, 18084, 18085];
  for (const port of candidates) {
    if (await isPortFree(port)) return port;
  }
  throw new Error('Could not find a free local TCP port in range 8080 / 18080–18085 for llama-server.');
}

async function streamFileDownload(params: {
  url: string;
  destPath: string;
  label: string;
  catalogId: string;
  signal?: AbortSignal;
  onProgress?: (progress: ModelDownloadProgress) => void;
}): Promise<void> {
  fs.mkdirSync(path.dirname(params.destPath), { recursive: true });
  const partPath = `${params.destPath}.part`;

  const response = await fetch(params.url, {
    method: 'GET',
    redirect: 'follow',
    signal: params.signal,
    headers: { 'User-Agent': 'UI-Prompt-Forge/1.0' }
  });

  if (!response.ok || !response.body) {
    throw new Error(`Download failed for ${params.label} (HTTP ${response.status})`);
  }

  const totalBytes = Number.parseInt(response.headers.get('content-length') || '0', 10) || 0;
  const reader = response.body.getReader();
  const writeStream = fs.createWriteStream(partPath);
  let downloadedBytes = 0;
  let lastEmit = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        downloadedBytes += value.byteLength;
        await new Promise<void>((resolve, reject) => {
          const ok = writeStream.write(value, (err) => (err ? reject(err) : resolve()));
          if (!ok) writeStream.once('drain', resolve);
        });
        const now = Date.now();
        if (now - lastEmit > 150) {
          lastEmit = now;
          const percent = totalBytes > 0 ? Math.min(99, Math.round((downloadedBytes / totalBytes) * 100)) : 0;
          params.onProgress?.({
            catalogId: params.catalogId,
            stage: 'downloading',
            fileLabel: params.label,
            downloadedBytes,
            totalBytes,
            percent,
            message: `Downloading ${params.label} (${Math.round(downloadedBytes / 1048576)} / ${
              totalBytes > 0 ? Math.round(totalBytes / 1048576) : '?'
            } MB)...`
          });
        }
      }
    }

    await new Promise<void>((resolve, reject) => {
      writeStream.end((err?: Error | null) => (err ? reject(err) : resolve()));
    });

    if (fs.existsSync(params.destPath)) {
      fs.unlinkSync(params.destPath);
    }
    fs.renameSync(partPath, params.destPath);
  } catch (err) {
    writeStream.destroy();
    if (fs.existsSync(partPath)) {
      try {
        fs.unlinkSync(partPath);
      } catch {
        // ignore cleanup
      }
    }
    throw err;
  }
}

export async function ensureLlamaServerInstalled(
  userDataDir: string,
  onProgress?: (progress: ModelDownloadProgress) => void,
  catalogId = 'runtime'
): Promise<string> {
  const existing = await findLlamaServerExecutable(userDataDir);
  if (existing) return existing;

  onProgress?.({
    catalogId,
    stage: 'installing-runtime',
    fileLabel: 'llama-server runtime',
    downloadedBytes: 0,
    totalBytes: 0,
    percent: 10,
    message: 'Fetching latest official ggml-org/llama.cpp release binary...'
  });

  const relRes = await fetch('https://api.github.com/repos/ggml-org/llama.cpp/releases/latest', {
    headers: { 'User-Agent': 'UI-Prompt-Forge/1.0', Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(15000)
  });

  if (!relRes.ok) {
    throw new Error(`Could not query ggml-org/llama.cpp releases (HTTP ${relRes.status}).`);
  }

  const release = (await relRes.json()) as {
    assets?: Array<{ name: string; browser_download_url: string }>;
  };
  const assets = release.assets || [];

  let assetPattern: RegExp;
  if (process.platform === 'win32') {
    assetPattern = /win-vulkan-x64\.zip$|win-cpu-x64\.zip$/i;
  } else if (process.platform === 'darwin') {
    assetPattern = process.arch === 'arm64' ? /macos-arm64\.(zip|tar\.gz)$/i : /macos-x64\.(zip|tar\.gz)$/i;
  } else {
    assetPattern = /ubuntu-vulkan-x64\.(zip|tar\.gz)$|ubuntu-x64\.(zip|tar\.gz)$/i;
  }

  const asset =
    assets.find((a) => assetPattern.test(a.name)) ||
    assets.find((a) => process.platform === 'win32' && /win.*x64\.zip$/i.test(a.name));

  if (!asset) {
    throw new Error(
      `No compatible prebuilt llama.cpp binary asset found for ${process.platform}/${process.arch}.`
    );
  }

  const runtimeDir = path.join(userDataDir, 'runtime');
  fs.mkdirSync(runtimeDir, { recursive: true });
  const archivePath = path.join(runtimeDir, asset.name);

  await streamFileDownload({
    url: asset.browser_download_url,
    destPath: archivePath,
    label: asset.name,
    catalogId,
    onProgress
  });

  if (archivePath.endsWith('.zip')) {
    if (process.platform === 'win32') {
      await execFileAsync(
        'powershell.exe',
        [
          '-NoProfile',
          '-Command',
          `Expand-Archive -Path '${archivePath.replace(/'/g, "''")}' -DestinationPath '${runtimeDir.replace(/'/g, "''")}' -Force`
        ],
        { timeout: 120000, windowsHide: true }
      );
    } else {
      await execFileAsync('unzip', ['-o', archivePath, '-d', runtimeDir], { timeout: 120000 });
    }
  } else {
    await execFileAsync('tar', ['-xzf', archivePath, '-C', runtimeDir], { timeout: 120000 });
  }

  try {
    fs.unlinkSync(archivePath);
  } catch {
    // ignore zip cleanup
  }

  const installed = await findLlamaServerExecutable(userDataDir);
  if (!installed) {
    throw new Error('Downloaded llama.cpp archive, but llama-server executable was not found after extraction.');
  }
  return installed;
}

async function detectPreferredDeviceArg(executablePath: string): Promise<string | null> {
  try {
    const { stdout, stderr } = await execFileAsync(executablePath, ['--list-devices'], {
      timeout: 3000,
      windowsHide: true
    });
    const combined = `${stdout}\n${stderr}`;
    const lines = combined.split(/\r?\n/);
    // Prefer discrete GPUs (NVIDIA RTX/GTX/GeForce, AMD Radeon RX, Intel Arc) over integrated graphics
    const discreteMatch = lines.find((line) =>
      /\b(nvidia|geforce|rtx|gtx|quadro|tesla|radeon rx|intel.*arc)\b/i.test(line)
    );
    if (discreteMatch) {
      const idMatch = discreteMatch.trim().match(/^([A-Za-z0-9_:-]+):/);
      if (idMatch) return idMatch[1];
    }
  } catch {
    // ignore --list-devices fallback
  }
  return null;
}

class ManagedLlamaController {
  private child: ChildProcess | null = null;
  private state: ManagedServerState = {
    running: false,
    port: null,
    baseUrl: null,
    modelPath: null,
    modelName: null,
    mmprojPath: null,
    isVision: false,
    executablePath: null,
    pid: null
  };
  private downloadControllers = new Map<string, AbortController>();

  getState(): ManagedServerState {
    return { ...this.state };
  }

  getActiveBaseUrl(): string | null {
    return this.state.running ? this.state.baseUrl : null;
  }

  async stop(): Promise<void> {
    const proc = this.child;
    this.child = null;
    this.state = {
      ...this.state,
      running: false,
      port: null,
      baseUrl: null,
      pid: null,
      statusMessage: 'Managed llama-server stopped.'
    };

    if (!proc || proc.killed) return;

    await new Promise<void>((resolve) => {
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        resolve();
      };

      proc.once('exit', done);
      try {
        if (process.platform === 'win32' && proc.pid) {
          execFile('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { windowsHide: true }, () => done());
        } else {
          proc.kill('SIGTERM');
          setTimeout(() => {
            if (!proc.killed) proc.kill('SIGKILL');
            done();
          }, 1500);
        }
      } catch {
        done();
      }
      setTimeout(done, 2500);
    });
  }

  async connectModel(params: {
    userDataDir: string;
    model: LocalGgufModel;
    telemetry: HardwareTelemetry;
    numCtx?: number;
  }): Promise<ManagedServerState> {
    await this.stop();

    const executablePath = await findLlamaServerExecutable(params.userDataDir);
    if (!executablePath) {
      throw new Error(
        'llama-server binary not found on disk. Click Download & Connect on a catalog model or install ggml.llamacpp.'
      );
    }

    const port = await allocateFreeLlamaPort();
    const numCtx = params.numCtx ?? 8192;
    const baseUrl = `http://127.0.0.1:${port}`;
    const useGpu = params.telemetry.hasDiscreteVram || params.telemetry.gpuVendor === 'apple-silicon';
    const preferredDevice = useGpu ? await detectPreferredDeviceArg(executablePath) : null;

    const args: string[] = [
      '--model',
      params.model.filePath,
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
      '--ctx-size',
      String(numCtx),
      '-fa',
      'on',
      '-ctk',
      'q8_0',
      '-ctv',
      'q8_0',
      '-ngl',
      useGpu ? '99' : '0',
      '--alias',
      params.model.name
    ];

    if (preferredDevice) {
      args.push('--device', preferredDevice);
    }

    if (params.model.mmprojPath && fs.existsSync(params.model.mmprojPath)) {
      args.push('--mmproj', params.model.mmprojPath);
    }

    const stderrChunks: string[] = [];
    const child = spawn(executablePath, args, {
      cwd: path.dirname(executablePath),
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true
    });

    child.stderr?.on('data', (buf: Buffer) => {
      stderrChunks.push(buf.toString('utf-8'));
      if (stderrChunks.length > 30) stderrChunks.shift();
    });

    let exitedEarly = false;
    let exitCode: number | null = null;
    child.once('exit', (code) => {
      exitedEarly = true;
      exitCode = code;
      if (this.child === child) {
        this.child = null;
        this.state.running = false;
        this.state.pid = null;
      }
    });

    this.child = child;

    // Wait up to 45s for llama-server /v1/models to respond HTTP 200
    const deadline = Date.now() + 45000;
    while (Date.now() < deadline) {
      if (exitedEarly) {
        const tail = stderrChunks.join('').slice(-600);
        throw new Error(`llama-server exited prematurely (code ${exitCode}): ${tail}`);
      }
      try {
        const res = await fetch(`${baseUrl}/v1/models`, { signal: AbortSignal.timeout(800) });
        if (res.ok) {
          const payload = (await res.json()) as { data?: unknown[] };
          if (Array.isArray(payload?.data) && payload.data.length > 0) {
            const postTelemetry = await getHardwareTelemetry();
            const preFree = params.telemetry.vramFreeMB;
            const postFree = postTelemetry.vramFreeMB;
            const deltaVramMB =
              preFree !== null && postFree !== null ? Math.max(0, preFree - postFree) : 0;

            this.state = {
              running: true,
              port,
              baseUrl,
              modelPath: params.model.filePath,
              modelName: params.model.name,
              mmprojPath: params.model.mmprojPath,
              isVision: params.model.isVision,
              executablePath,
              pid: child.pid ?? null,
              residentVramMB: deltaVramMB > 64 ? deltaVramMB : undefined,
              statusMessage: `Connected ${params.model.name} on ${baseUrl}`
            };
            return this.getState();
          }
        }
      } catch {
        // still warming up weights
      }
      await new Promise((r) => setTimeout(r, 350));
    }

    await this.stop();
    throw new Error('Timed out waiting 45s for llama-server to finish loading model weights.');
  }

  async downloadCatalogModel(params: {
    userDataDir: string;
    catalogId: string;
    telemetry: HardwareTelemetry;
    connectAfterDownload?: boolean;
    numCtx?: number;
    onProgress?: (progress: ModelDownloadProgress) => void;
  }): Promise<{ localModel: LocalGgufModel; serverState?: ManagedServerState }> {
    const entry = CURATED_MODEL_CATALOG.find((c) => c.id === params.catalogId);
    if (!entry) {
      throw new Error(`Unknown catalog model id: "${params.catalogId}".`);
    }

    const abortController = new AbortController();
    this.downloadControllers.set(entry.id, abortController);
    const targetDir = path.join(params.userDataDir, 'models', entry.folderSlug);
    const modelDest = path.join(targetDir, entry.modelFile.filename);
    const mmprojDest = entry.mmprojFile ? path.join(targetDir, entry.mmprojFile.filename) : null;

    try {
      if (!fs.existsSync(modelDest)) {
        await streamFileDownload({
          url: entry.modelFile.url,
          destPath: modelDest,
          label: entry.modelFile.filename,
          catalogId: entry.id,
          signal: abortController.signal,
          onProgress: params.onProgress
        });
      }

      if (entry.mmprojFile && mmprojDest && !fs.existsSync(mmprojDest)) {
        await streamFileDownload({
          url: entry.mmprojFile.url,
          destPath: mmprojDest,
          label: entry.mmprojFile.filename,
          catalogId: entry.id,
          signal: abortController.signal,
          onProgress: params.onProgress
        });
      }

      const scan = scanLocalModelsAcrossPaths(params.userDataDir);
      const localModel =
        scan.models.find((m) => path.resolve(m.filePath) === path.resolve(modelDest)) ??
        ({
          id: `gguf:${modelDest}`,
          name: entry.modelFile.filename.replace(/\.gguf$/i, ''),
          filePath: modelDest,
          directoryPath: targetDir,
          searchRoot: path.join(params.userDataDir, 'models'),
          searchRootLabel: 'App Managed Models',
          sizeBytes: entry.totalSizeMB * 1024 * 1024,
          sizeMB: entry.totalSizeMB,
          mmprojPath: mmprojDest,
          isVision: entry.isVision,
          isMoE: false,
          parameterSizeB: entry.parameterSizeB,
          quantization: entry.quantization,
          catalogId: entry.id
        } satisfies LocalGgufModel);

      let serverState: ManagedServerState | undefined;
      if (params.connectAfterDownload) {
        await ensureLlamaServerInstalled(params.userDataDir, params.onProgress, entry.id);
        params.onProgress?.({
          catalogId: entry.id,
          stage: 'connecting',
          fileLabel: entry.name,
          downloadedBytes: entry.totalSizeMB * 1024 * 1024,
          totalBytes: entry.totalSizeMB * 1024 * 1024,
          percent: 99,
          message: `Launching llama-server for ${entry.name}...`
        });
        serverState = await this.connectModel({
          userDataDir: params.userDataDir,
          model: localModel,
          telemetry: params.telemetry,
          numCtx: params.numCtx
        });
      }

      params.onProgress?.({
        catalogId: entry.id,
        stage: 'complete',
        fileLabel: entry.name,
        downloadedBytes: entry.totalSizeMB * 1024 * 1024,
        totalBytes: entry.totalSizeMB * 1024 * 1024,
        percent: 100,
        message: params.connectAfterDownload
          ? `${entry.name} downloaded and connected on ${serverState?.baseUrl}.`
          : `${entry.name} downloaded to ${targetDir}.`
      });

      return { localModel, serverState };
    } catch (err) {
      const isAbort = abortController.signal.aborted;
      const msg = isAbort ? 'Download cancelled.' : err instanceof Error ? err.message : String(err);
      params.onProgress?.({
        catalogId: entry.id,
        stage: isAbort ? 'cancelled' : 'error',
        fileLabel: entry.name,
        downloadedBytes: 0,
        totalBytes: 0,
        percent: 0,
        message: msg,
        error: msg
      });
      throw err;
    } finally {
      this.downloadControllers.delete(entry.id);
    }
  }

  cancelDownload(catalogId: string): boolean {
    const ctrl = this.downloadControllers.get(catalogId);
    if (!ctrl) return false;
    ctrl.abort();
    return true;
  }

  async deleteLocalModel(userDataDir: string, filePath: string): Promise<boolean> {
    if (this.state.running && this.state.modelPath && path.resolve(this.state.modelPath) === path.resolve(filePath)) {
      await this.stop();
    }
    const resolved = path.resolve(filePath);
    const managedRoot = path.resolve(path.join(userDataDir, 'models'));
    if (!fs.existsSync(resolved)) return false;

    // Only delete automatically if inside managed models root or user explicitly clicked delete on that file
    fs.unlinkSync(resolved);
    const parent = path.dirname(resolved);
    // Clean empty managed folder (and orphaned mmproj if inside managed folder)
    if (parent.startsWith(managedRoot + path.sep) && fs.existsSync(parent)) {
      const remaining = fs.readdirSync(parent);
      if (remaining.every((f) => isMmprojFilename(f))) {
        fs.rmSync(parent, { recursive: true, force: true });
      }
    }
    return true;
  }
}

export const managedLlamaController = new ManagedLlamaController();
