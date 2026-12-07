import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import {
  DEFAULT_NUM_CTX,
  evaluatePreFlightMemory,
  getHardwareTelemetry
} from './services/hardwareMonitor';
import { generatePromptWithLocalLlm } from './services/llmClient';
import {
  addCustomSearchPath,
  CURATED_MODEL_CATALOG,
  ensureLlamaServerInstalled,
  findLlamaServerExecutable,
  managedLlamaController,
  removeCustomSearchPath,
  scanLocalModelsAcrossPaths
} from './services/localModelManager';
import { discoverLocalModels, startOllamaServer } from './services/modelDiscovery';
import { assertSafePublicDestination, scrapeUrlInAirlock } from './services/scraperAirlock';
import { VaultDatabase } from './services/vaultDb';
import type {
  AnalyzeRequest,
  DiscoveredModel,
  ModelDownloadProgress,
  PipelineProgressEvent,
  RerunRequest
} from './types';

let mainWindow: BrowserWindow | null = null;
let vaultDb: VaultDatabase | null = null;
let activeAbortController: AbortController | null = null;

function emitProgress(event: PipelineProgressEvent): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('pipeline:progress', event);
  }
}

function emitDownloadProgress(progress: ModelDownloadProgress): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('localModels:downloadProgress', progress);
  }
}

function getVault(): VaultDatabase {
  if (!vaultDb) {
    const vaultRoot = path.join(app.getPath('userData'), 'vault');
    vaultDb = new VaultDatabase(vaultRoot);
  }
  return vaultDb;
}

async function buildLocalModelSnapshot() {
  const userDataDir = app.getPath('userData');
  const [scan, llamaServerPath] = await Promise.all([
    Promise.resolve(scanLocalModelsAcrossPaths(userDataDir)),
    findLlamaServerExecutable(userDataDir)
  ]);

  return {
    catalog: CURATED_MODEL_CATALOG,
    localModels: scan.models,
    searchPaths: scan.searchPaths,
    managedServer: managedLlamaController.getState(),
    llamaServerInstalled: Boolean(llamaServerPath),
    llamaServerPath
  };
}

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1380,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: '#0B0F14',
    title: 'UI Prompt Forge',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    win.loadURL(devUrl).catch((err) => {
      console.error('Failed to load dev server URL:', err);
    });
  } else {
    const indexHtml = path.join(__dirname, '../dist/index.html');
    win.loadFile(indexHtml).catch((err) => {
      console.error('Failed to load production index.html:', err);
    });
  }

  return win;
}

function registerIpcHandlers(): void {
  ipcMain.handle('system:getTelemetry', async () => {
    return getHardwareTelemetry();
  });

  ipcMain.handle('models:discover', async () => {
    return discoverLocalModels({
      managedServer: managedLlamaController.getState()
    });
  });

  ipcMain.handle('models:startOllama', async () => {
    return startOllamaServer();
  });

  ipcMain.handle(
    'models:evaluateGuard',
    async (_event, params: { model: DiscoveredModel; numCtx?: number; override?: boolean }) => {
      const telemetry = await getHardwareTelemetry();
      const estimate = evaluatePreFlightMemory(params.model, telemetry, {
        numCtx: params.numCtx ?? DEFAULT_NUM_CTX,
        override: Boolean(params.override)
      });
      return { telemetry, estimate };
    }
  );

  // Handy-style Local Model Manager & Multi-Path Scanner
  ipcMain.handle('localModels:getState', async () => {
    return buildLocalModelSnapshot();
  });

  ipcMain.handle('localModels:addSearchPath', async () => {
    const userDataDir = app.getPath('userData');
    const picked = await dialog.showOpenDialog(mainWindow!, {
      title: 'Select Local Models Folder (GGUF)',
      properties: ['openDirectory']
    });
    if (picked.canceled || picked.filePaths.length === 0) {
      return { added: false, snapshot: await buildLocalModelSnapshot() };
    }
    const chosen = picked.filePaths[0];
    addCustomSearchPath(userDataDir, chosen);
    return { added: true, path: chosen, snapshot: await buildLocalModelSnapshot() };
  });

  ipcMain.handle('localModels:removeSearchPath', async (_event, dirPath: string) => {
    const userDataDir = app.getPath('userData');
    removeCustomSearchPath(userDataDir, dirPath);
    return buildLocalModelSnapshot();
  });

  ipcMain.handle(
    'localModels:connect',
    async (_event, params: { filePath: string; numCtx?: number }) => {
      try {
        const userDataDir = app.getPath('userData');
        const scan = scanLocalModelsAcrossPaths(userDataDir);
        const match = scan.models.find(
          (m) => path.resolve(m.filePath).toLowerCase() === path.resolve(params.filePath).toLowerCase()
        );
        if (!match) {
          return { ok: false, error: `Local model file not found: ${params.filePath}` };
        }
        await ensureLlamaServerInstalled(userDataDir, emitDownloadProgress, match.catalogId || 'runtime');
        const telemetry = await getHardwareTelemetry();
        const serverState = await managedLlamaController.connectModel({
          userDataDir,
          model: match,
          telemetry,
          numCtx: params.numCtx ?? DEFAULT_NUM_CTX
        });
        return { ok: true, serverState };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  );

  ipcMain.handle('localModels:disconnect', async () => {
    await managedLlamaController.stop();
    return { ok: true };
  });

  ipcMain.handle(
    'localModels:download',
    async (_event, params: { catalogId: string; connectAfterDownload?: boolean; numCtx?: number }) => {
      try {
        const userDataDir = app.getPath('userData');
        const telemetry = await getHardwareTelemetry();
        const result = await managedLlamaController.downloadCatalogModel({
          userDataDir,
          catalogId: params.catalogId,
          telemetry,
          connectAfterDownload: params.connectAfterDownload ?? true,
          numCtx: params.numCtx ?? DEFAULT_NUM_CTX,
          onProgress: emitDownloadProgress
        });
        return { ok: true, ...result };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  );

  ipcMain.handle('localModels:cancelDownload', async (_event, catalogId: string) => {
    return { cancelled: managedLlamaController.cancelDownload(catalogId) };
  });

  ipcMain.handle('localModels:delete', async (_event, filePath: string) => {
    const userDataDir = app.getPath('userData');
    const deleted = await managedLlamaController.deleteLocalModel(userDataDir, filePath);
    return { deleted, snapshot: await buildLocalModelSnapshot() };
  });

  ipcMain.handle('localModels:openModelsFolder', async () => {
    const modelsDir = path.join(app.getPath('userData'), 'models');
    fs.mkdirSync(modelsDir, { recursive: true });
    const errMsg = await shell.openPath(modelsDir);
    return errMsg ? { ok: false, error: errMsg } : { ok: true };
  });

  ipcMain.handle('pipeline:cancel', async () => {
    if (activeAbortController) {
      activeAbortController.abort();
      return { cancelled: true };
    }
    return { cancelled: false };
  });

  ipcMain.handle('pipeline:analyze', async (_event, req: AnalyzeRequest) => {
    if (activeAbortController) {
      return { ok: false, error: 'A pipeline run is already in progress. Cancel or wait for it to finish.' };
    }

    const runId = crypto.randomUUID();
    const abortController = new AbortController();
    activeAbortController = abortController;
    const startedAt = Date.now();
    const numCtx = req.numCtx ?? DEFAULT_NUM_CTX;
    let allocatedFolder: string | null = null;
    let savedToVault = false;

    try {
      // Stage 1: Pre-Flight Memory Guard
      emitProgress({
        runId,
        stage: 'preflight',
        message: 'Evaluating live VRAM / DDR5 headroom before starting...'
      });

      const telemetry = await getHardwareTelemetry();
      const preflight = evaluatePreFlightMemory(req.model, telemetry, {
        numCtx,
        override: Boolean(req.overrideGuard)
      });

      if (preflight.blocked) {
        emitProgress({
          runId,
          stage: 'error',
          message: preflight.reason,
          error: preflight.reason
        });
        return { ok: false, blockedByGuard: true, preflight, error: preflight.reason };
      }

      // Stage 2: SSRF validation + Ephemeral Scraper Airlock
      const safeUrl = await assertSafePublicDestination(req.url);
      const vault = getVault();
      await vault.init();
      allocatedFolder = vault.allocateRunFolder(safeUrl.hostname);

      emitProgress({
        runId,
        stage: 'airlock',
        message: `Airlock scraping ${safeUrl.hostname} in isolated 1280x800 headless window...`
      });

      const capture = await scrapeUrlInAirlock({
        url: safeUrl.toString(),
        outputDir: allocatedFolder
      });

      if (abortController.signal.aborted) {
        throw new Error('Run cancelled by user.');
      }

      if (!capture.airlockDestroyed) {
        throw new Error('Airlock integrity failure: scraper BrowserWindow was not verified destroyed.');
      }

      const { screenshotBase64, ...captureRest } = capture;
      emitProgress({
        runId,
        stage: 'teardown',
        message: `Airlock BrowserWindow destroyed & cache purged. Captured ${capture.domTokensEst} DOM tokens.`,
        capture: {
          ...captureRest,
          screenshotDataUrl: `data:image/jpeg;base64,${screenshotBase64}`
        }
      });

      // Stage 3: Budgeted Vision Inference (runs strictly AFTER Airlock teardown)
      const llmOutput = await generatePromptWithLocalLlm({
        model: req.model,
        framework: req.framework,
        mode: req.mode,
        numCtx,
        url: capture.url,
        designTokens: capture.designTokens,
        domSkeleton: capture.domSkeleton,
        screenshotBase64,
        customization: req.customization,
        signal: abortController.signal,
        onPassChange: (pass, message) => {
          emitProgress({
            runId,
            stage: pass === 1 ? 'inference-pass-1' : 'inference-pass-2',
            pass,
            message
          });
        },
        onToken: (chunk, fullText, pass) => {
          emitProgress({
            runId,
            stage: pass === 1 ? 'inference-pass-1' : 'inference-pass-2',
            pass,
            message: pass === 1 ? 'Streaming Pass 1 output...' : 'Streaming final engineering prompt...',
            chunk,
            fullText
          });
        }
      });

      if (!llmOutput.promptMarkdown) {
        throw new Error('Local LLM returned an empty response.');
      }

      // Stage 4: Local Vault Persistence
      emitProgress({
        runId,
        stage: 'vault',
        message: 'Saving prompt and artifacts to local SQLite vault...'
      });

      const durationMs = Date.now() - startedAt;
      const runSummary = vault.saveRun({
        id: runId,
        url: capture.url,
        domain: capture.domain,
        folderPath: allocatedFolder,
        framework: req.framework,
        mode: req.mode,
        modelId: req.model.id,
        runtime: req.model.runtime,
        isVisionModel: req.model.isVision,
        domChars: capture.domChars,
        domTokensEst: capture.domTokensEst,
        durationMs,
        promptMarkdown: llmOutput.promptMarkdown
      });
      savedToVault = true;

      emitProgress({
        runId,
        stage: 'complete',
        message: `Completed in ${(durationMs / 1000).toFixed(1)}s. Model VRAM released.`,
        fullText: llmOutput.promptMarkdown,
        vaultRunId: runSummary.id
      });

      return { ok: true, preflight, run: runSummary };
    } catch (err) {
      const cancelled = abortController.signal.aborted;
      const msg = cancelled ? 'Generation cancelled by user.' : err instanceof Error ? err.message : String(err);

      if (!savedToVault && allocatedFolder && fs.existsSync(allocatedFolder)) {
        fs.rmSync(allocatedFolder, { recursive: true, force: true });
      }

      emitProgress({
        runId,
        stage: cancelled ? 'cancelled' : 'error',
        message: msg,
        error: msg
      });

      return { ok: false, cancelled, error: msg };
    } finally {
      activeAbortController = null;
    }
  });

  ipcMain.handle('pipeline:rerun', async (_event, req: RerunRequest) => {
    if (activeAbortController) {
      return { ok: false, error: 'A pipeline run is already in progress.' };
    }

    const runId = crypto.randomUUID();
    const abortController = new AbortController();
    activeAbortController = abortController;
    const startedAt = Date.now();
    const numCtx = req.numCtx ?? DEFAULT_NUM_CTX;
    let allocatedFolder: string | null = null;
    let savedToVault = false;

    try {
      const vault = getVault();
      await vault.init();
      const artifacts = vault.getRunArtifactsForRerun(req.sourceRunId);
      if (!artifacts) {
        throw new Error('Saved screenshot/tokens/DOM artifacts could not be loaded for this run.');
      }

      emitProgress({
        runId,
        stage: 'preflight',
        message: 'Checking live VRAM / DDR5 headroom for re-run...'
      });

      const telemetry = await getHardwareTelemetry();
      const preflight = evaluatePreFlightMemory(req.model, telemetry, {
        numCtx,
        override: Boolean(req.overrideGuard)
      });

      if (preflight.blocked) {
        emitProgress({
          runId,
          stage: 'error',
          message: preflight.reason,
          error: preflight.reason
        });
        return { ok: false, blockedByGuard: true, preflight, error: preflight.reason };
      }

      allocatedFolder = vault.allocateRunFolder(artifacts.domain);

      const llmOutput = await generatePromptWithLocalLlm({
        model: req.model,
        framework: req.framework,
        mode: req.mode,
        numCtx,
        url: artifacts.url,
        designTokens: artifacts.designTokens,
        domSkeleton: artifacts.domSkeleton,
        screenshotBase64: artifacts.screenshotBase64,
        customization: req.customization,
        signal: abortController.signal,
        onPassChange: (pass, message) => {
          emitProgress({
            runId,
            stage: pass === 1 ? 'inference-pass-1' : 'inference-pass-2',
            pass,
            message
          });
        },
        onToken: (chunk, fullText, pass) => {
          emitProgress({
            runId,
            stage: pass === 1 ? 'inference-pass-1' : 'inference-pass-2',
            pass,
            message: pass === 1 ? 'Streaming Pass 1 output...' : 'Streaming re-run engineering prompt...',
            chunk,
            fullText
          });
        }
      });

      if (!llmOutput.promptMarkdown) {
        throw new Error('Local LLM returned an empty response.');
      }

      const durationMs = Date.now() - startedAt;
      const runSummary = vault.saveRun({
        id: runId,
        url: artifacts.url,
        domain: artifacts.domain,
        folderPath: allocatedFolder,
        framework: req.framework,
        mode: req.mode,
        modelId: req.model.id,
        runtime: req.model.runtime,
        isVisionModel: req.model.isVision,
        domChars: artifacts.domChars,
        domTokensEst: artifacts.domTokensEst,
        durationMs,
        promptMarkdown: llmOutput.promptMarkdown,
        screenshotBuffer: Buffer.from(artifacts.screenshotBase64, 'base64'),
        designTokens: artifacts.designTokens,
        domSkeleton: artifacts.domSkeleton
      });
      savedToVault = true;

      emitProgress({
        runId,
        stage: 'complete',
        message: `Re-run completed in ${(durationMs / 1000).toFixed(1)}s using saved artifacts.`,
        fullText: llmOutput.promptMarkdown,
        vaultRunId: runSummary.id
      });

      return { ok: true, preflight, run: runSummary };
    } catch (err) {
      const cancelled = abortController.signal.aborted;
      const msg = cancelled ? 'Re-run cancelled by user.' : err instanceof Error ? err.message : String(err);

      if (!savedToVault && allocatedFolder && fs.existsSync(allocatedFolder)) {
        fs.rmSync(allocatedFolder, { recursive: true, force: true });
      }

      emitProgress({
        runId,
        stage: cancelled ? 'cancelled' : 'error',
        message: msg,
        error: msg
      });

      return { ok: false, cancelled, error: msg };
    } finally {
      activeAbortController = null;
    }
  });

  ipcMain.handle('vault:list', async (_event, query?: string) => {
    const vault = getVault();
    await vault.init();
    return vault.listRuns(query || '');
  });

  ipcMain.handle('vault:get', async (_event, runId: string) => {
    const vault = getVault();
    await vault.init();
    return vault.getRunDetail(runId);
  });

  ipcMain.handle('vault:delete', async (_event, runId: string) => {
    const vault = getVault();
    await vault.init();
    return vault.deleteRun(runId);
  });

  ipcMain.handle('vault:openFolder', async (_event, folderPath: string) => {
    const vault = getVault();
    const resolvedTarget = path.resolve(folderPath);
    const resolvedRoot = path.resolve(vault.getVaultRoot());
    if (!resolvedTarget.startsWith(resolvedRoot + path.sep) && resolvedTarget !== resolvedRoot) {
      return { ok: false, error: 'Refused to open folder outside vault root.' };
    }
    const errMessage = await shell.openPath(resolvedTarget);
    return errMessage ? { ok: false, error: errMessage } : { ok: true };
  });

  ipcMain.handle('vault:exportPrompt', async (_event, runId: string) => {
    const vault = getVault();
    await vault.init();
    const detail = vault.getRunDetail(runId);
    if (!detail) return { saved: false };

    const result = await dialog.showSaveDialog(mainWindow!, {
      title: 'Export Engineering Prompt',
      defaultPath: `${detail.domain}-prompt.md`,
      filters: [{ name: 'Markdown', extensions: ['md'] }]
    });

    if (result.canceled || !result.filePath) {
      return { saved: false };
    }

    fs.writeFileSync(result.filePath, detail.promptMarkdown, 'utf-8');
    return { saved: true, filePath: result.filePath };
  });

  ipcMain.handle('app:getReadme', async () => {
    const candidates = [
      path.join(app.getAppPath(), 'README.md'),
      path.join(__dirname, '../../README.md'),
      path.join(process.cwd(), 'README.md')
    ];
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        return fs.readFileSync(candidate, 'utf-8');
      }
    }
    return '# UI Prompt Forge\n\nREADME.md not found in application bundle.';
  });

  ipcMain.handle('app:openExternal', async (_event, url: string) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      await shell.openExternal(url);
    }
  });
}

app.whenReady().then(async () => {
  await getVault().init();
  registerIpcHandlers();
  mainWindow = createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow();
    }
  });
});

app.on('before-quit', () => {
  managedLlamaController.stop().catch(() => {});
});

app.on('window-all-closed', () => {
  managedLlamaController.stop().catch(() => {});
  if (vaultDb) {
    vaultDb.close();
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
