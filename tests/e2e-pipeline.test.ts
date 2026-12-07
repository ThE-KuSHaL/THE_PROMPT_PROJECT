import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildSinglePassMessages, generatePromptWithLocalLlm } from '../electron/services/llmClient';
import {
  addCustomSearchPath,
  removeCustomSearchPath,
  scanLocalModelsAcrossPaths
} from '../electron/services/localModelManager';
import {
  discoverLocalModels,
  isVisionCapableModel,
  type RuntimeTarget
} from '../electron/services/modelDiscovery';
import { pruneDomHtml } from '../electron/services/scraperAirlock';
import { VaultDatabase } from '../electron/services/vaultDb';
import type { DesignTokens, DiscoveredModel } from '../electron/types';

function startMockServer(
  handler: (req: http.IncomingMessage, res: http.ServerResponse) => void
): Promise<{ server: http.Server; port: number }> {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      resolve({ server, port: addr.port });
    });
  });
}

function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf-8')) as Record<string, unknown>);
      } catch (err) {
        reject(err);
      }
    });
  });
}

const serversToClose: http.Server[] = [];
const tempDirsToClean: string[] = [];

afterEach(async () => {
  while (serversToClose.length > 0) {
    const s = serversToClose.pop()!;
    await new Promise<void>((resolve) => s.close(() => resolve()));
  }
  while (tempDirsToClean.length > 0) {
    const dir = tempDirsToClean.pop()!;
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('E2E Pipeline: Model Discovery, Streaming Inference & SQLite WASM Vault', () => {
  it('auto-detects vision models and flags text-only models accurately', () => {
    expect(isVisionCapableModel('qwen3-vl:4b')).toBe(true);
    expect(isVisionCapableModel('gemma3:4b')).toBe(true);
    expect(isVisionCapableModel('google/gemma-3-4b-it')).toBe(true);
    expect(isVisionCapableModel('gemma4:e4b')).toBe(true);
    expect(isVisionCapableModel('gemma-4-e4b-it')).toBe(true);
    expect(isVisionCapableModel('SmolVLM-500M-Instruct-Q8_0')).toBe(true);
    expect(isVisionCapableModel('llava:7b')).toBe(true);
    expect(isVisionCapableModel('minicpm-v:8b')).toBe(true);
    expect(isVisionCapableModel('pixtral-12b')).toBe(true);
    expect(isVisionCapableModel('moondream:latest')).toBe(true);
    expect(isVisionCapableModel('llama3.2:3b')).toBe(false);
    expect(isVisionCapableModel('qwen2.5-coder:7b')).toBe(false);
  });

  it('probes Ollama, OpenAI-compat, and non-LLM ports concurrently with 300ms timeout', async () => {
    const ollamaPayloads: Array<Record<string, unknown>> = [];

    const ollamaMock = await startMockServer(async (req, res) => {
      if (req.method === 'GET' && req.url === '/api/tags') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            models: [
              {
                name: 'qwen3-vl:4b',
                size: 3350000000,
                details: { parameter_size: '4B', quantization_level: 'Q4_K_M', families: ['qwen3vl', 'clip'] }
              },
              {
                name: 'qwen2.5:7b',
                size: 4700000000,
                details: { parameter_size: '7B', quantization_level: 'Q4_K_M', families: ['qwen2'] }
              }
            ]
          })
        );
        return;
      }

      if (req.method === 'POST' && req.url === '/api/chat') {
        const body = await readJsonBody(req);
        ollamaPayloads.push(body);
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
        res.write(JSON.stringify({ message: { content: '## 1. Visual Hierarchy\n' }, done: false }) + '\n');
        res.write(
          JSON.stringify({ message: { content: 'Clean dark workspace grid.' }, done: true }) + '\n'
        );
        res.end();
      }
    });
    serversToClose.push(ollamaMock.server);

    const lmStudioMock = await startMockServer(async (req, res) => {
      if (req.method === 'GET' && req.url === '/v1/models') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: [{ id: 'gemma-3-4b-it' }] }));
        return;
      }
      if (req.method === 'POST' && req.url === '/v1/chat/completions') {
        const body = await readJsonBody(req);
        const msgs = body.messages as Array<{ content: unknown }>;
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        if (JSON.stringify(msgs[0]).includes('JSON UI specification')) {
          res.write(
            `data: ${JSON.stringify({ choices: [{ delta: { content: '{"layoutModel":"grid"}' } }] })}\n\n`
          );
        } else {
          res.write(
            `data: ${JSON.stringify({
              choices: [{ delta: { content: '## 1. Visual Hierarchy\nTwo-pass Next.js spec.' } }]
            })}\n\n`
          );
        }
        res.write('data: [DONE]\n\n');
        res.end();
      }
    });
    serversToClose.push(lmStudioMock.server);

    const nonLlmMock = await startMockServer((_req, res) => {
      res.writeHead(403, { 'Content-Type': 'text/plain' });
      res.end('Forbidden');
    });
    serversToClose.push(nonLlmMock.server);

    const targets: RuntimeTarget[] = [
      {
        kind: 'ollama',
        label: 'Ollama',
        port: ollamaMock.port,
        baseUrl: `http://127.0.0.1:${ollamaMock.port}`,
        probePath: '/api/tags'
      },
      {
        kind: 'lmstudio',
        label: 'LM Studio',
        port: lmStudioMock.port,
        baseUrl: `http://127.0.0.1:${lmStudioMock.port}`,
        probePath: '/v1/models'
      },
      {
        kind: 'llama-server',
        label: 'llama-server',
        port: nonLlmMock.port,
        baseUrl: `http://127.0.0.1:${nonLlmMock.port}`,
        probePath: '/v1/models'
      }
    ];

    const discovery = await discoverLocalModels({ targets, timeoutMs: 300 });
    expect(discovery.runtimes.find((r) => r.kind === 'ollama')?.status).toBe('online');
    expect(discovery.runtimes.find((r) => r.kind === 'lmstudio')?.status).toBe('online');
    expect(discovery.runtimes.find((r) => r.kind === 'llama-server')?.status).toBe('non-llm');
    expect(discovery.models.length).toBe(3);

    const ollamaVision = discovery.models.find((m) => m.id === 'qwen3-vl:4b')!;
    const ollamaText = discovery.models.find((m) => m.id === 'qwen2.5:7b')!;
    const lmVision = discovery.models.find((m) => m.id === 'gemma-3-4b-it')!;
    expect(ollamaVision.isVision).toBe(true);
    expect(ollamaText.isVision).toBe(false);
    expect(lmVision.isVision).toBe(true);

    // Verify full Stage 2 -> Stage 3 -> Stage 4 pipeline with SQLite Vault + Re-run
    const sampleTokens: DesignTokens = {
      url: 'https://acme.example.com',
      title: 'Acme Platform',
      viewport: { width: 1280, height: 800 },
      colors: [{ hex: '#0B0F14', role: 'background', count: 50, sampleRgb: '' }],
      fontFamilies: ['Inter, sans-serif'],
      typographyScale: [],
      borderRadii: ['8px'],
      boxShadows: [],
      layoutPrimitives: []
    };
    const { skeleton, domChars, domTokensEst } = pruneDomHtml(
      '<body><main><h1>Acme Platform</h1><button>Get Started</button></main></body>'
    );

    const streamedChunks: string[] = [];
    const singlePassRes = await generatePromptWithLocalLlm({
      model: ollamaVision,
      framework: 'React + Tailwind',
      mode: 'single-pass',
      numCtx: 8192,
      url: 'https://acme.example.com',
      designTokens: sampleTokens,
      domSkeleton: skeleton,
      screenshotBase64: Buffer.from('fake-jpeg-bytes').toString('base64'),
      onToken: (chunk) => streamedChunks.push(chunk)
    });

    expect(singlePassRes.promptMarkdown).toContain('Visual Hierarchy');
    expect(streamedChunks.length).toBe(2);
    expect(ollamaPayloads[0].keep_alive).toBe('0');
    expect((ollamaPayloads[0].options as { num_ctx: number }).num_ctx).toBe(8192);

    // Save into SQLite WASM Vault
    const tempVaultDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-prompt-forge-vault-'));
    tempDirsToClean.push(tempVaultDir);

    const vault = new VaultDatabase(tempVaultDir);
    await vault.init();
    const runFolder = vault.allocateRunFolder('acme.example.com');
    const savedRun = vault.saveRun({
      url: 'https://acme.example.com',
      domain: 'acme.example.com',
      folderPath: runFolder,
      framework: 'React + Tailwind',
      mode: 'single-pass',
      modelId: ollamaVision.id,
      runtime: ollamaVision.runtime,
      isVisionModel: true,
      domChars,
      domTokensEst,
      durationMs: 1240,
      promptMarkdown: singlePassRes.promptMarkdown,
      screenshotBuffer: Buffer.from('fake-jpeg-bytes'),
      designTokens: sampleTokens,
      domSkeleton: skeleton
    });

    expect(fs.existsSync(path.join(runFolder, 'screenshot.jpg'))).toBe(true);
    expect(fs.existsSync(path.join(runFolder, 'design-tokens.json'))).toBe(true);
    expect(fs.existsSync(path.join(runFolder, 'dom-skeleton.html'))).toBe(true);
    expect(fs.existsSync(path.join(runFolder, 'prompt.md'))).toBe(true);
    expect(fs.existsSync(vault.getDbPath())).toBe(true);

    // Re-open Vault from disk to prove atomic persistence works across restarts
    vault.close();
    const vaultReopened = new VaultDatabase(tempVaultDir);
    await vaultReopened.init();
    const listed = vaultReopened.listRuns('acme');
    expect(listed.length).toBe(1);
    expect(listed[0].id).toBe(savedRun.id);

    // Re-run with Different Model (Two-Pass on LM Studio mock) without re-scraping
    const artifacts = vaultReopened.getRunArtifactsForRerun(savedRun.id)!;
    expect(artifacts).not.toBeNull();

    const lmModelTyped: DiscoveredModel = lmVision;
    const twoPassRes = await generatePromptWithLocalLlm({
      model: lmModelTyped,
      framework: 'Next.js + shadcn/ui',
      mode: 'two-pass',
      numCtx: 8192,
      url: artifacts.url,
      designTokens: artifacts.designTokens,
      domSkeleton: artifacts.domSkeleton,
      screenshotBase64: artifacts.screenshotBase64
    });

    expect(twoPassRes.intermediateSpecJson).toContain('layoutModel');
    expect(twoPassRes.promptMarkdown).toContain('Two-pass Next.js spec');

    const rerunFolder = vaultReopened.allocateRunFolder(artifacts.domain);
    const rerunSaved = vaultReopened.saveRun({
      url: artifacts.url,
      domain: artifacts.domain,
      folderPath: rerunFolder,
      framework: 'Next.js + shadcn/ui',
      mode: 'two-pass',
      modelId: lmModelTyped.id,
      runtime: lmModelTyped.runtime,
      isVisionModel: true,
      domChars: artifacts.domChars,
      domTokensEst: artifacts.domTokensEst,
      durationMs: 950,
      promptMarkdown: twoPassRes.promptMarkdown,
      screenshotBuffer: Buffer.from(artifacts.screenshotBase64, 'base64'),
      designTokens: artifacts.designTokens,
      domSkeleton: artifacts.domSkeleton
    });

    expect(vaultReopened.listRuns().length).toBe(2);
    expect(vaultReopened.deleteRun(savedRun.id)).toBe(true);
    expect(fs.existsSync(runFolder)).toBe(false);
    expect(vaultReopened.listRuns().map((r) => r.id)).toEqual([rerunSaved.id]);
    vaultReopened.close();
  });

  it('automatically scans and discovers local GGUF models across multiple separate disk paths and pairs mmproj', () => {
    const tempUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'upf-multipath-ud-'));
    const tempCustomDir = fs.mkdtempSync(path.join(os.tmpdir(), 'upf-multipath-custom-'));
    tempDirsToClean.push(tempUserData, tempCustomDir);

    // Path 1: <userData>/models/test-vision-a/ (vision + mmproj)
    const dirA = path.join(tempUserData, 'models', 'test-vision-a');
    fs.mkdirSync(dirA, { recursive: true });
    fs.writeFileSync(path.join(dirA, 'test-smolvlm-custom-q8_0.gguf'), Buffer.alloc(6 * 1024 * 1024));
    fs.writeFileSync(path.join(dirA, 'mmproj-test-smolvlm-custom-q8_0.gguf'), Buffer.alloc(6 * 1024 * 1024));

    // Path 2: custom separate folder on disk (isolated test Llama file)
    const dirB = path.join(tempCustomDir, 'test-llama-b');
    fs.mkdirSync(dirB, { recursive: true });
    fs.writeFileSync(path.join(dirB, 'test-llama-custom-q4_k_m.gguf'), Buffer.alloc(7 * 1024 * 1024));

    addCustomSearchPath(tempUserData, tempCustomDir);
    const scan = scanLocalModelsAcrossPaths(tempUserData);

    expect(scan.models.length).toBeGreaterThanOrEqual(2);
    const smol = scan.models.find((m) => m.name === 'test-smolvlm-custom-q8_0');
    const llama = scan.models.find((m) => m.name === 'test-llama-custom-q4_k_m');
    expect(smol).toBeDefined();
    expect(smol?.isVision).toBe(true);
    expect(smol?.mmprojPath).toContain('mmproj-test-smolvlm-custom-q8_0.gguf');
    expect(llama).toBeDefined();
    expect(llama?.isVision).toBe(false);
    expect(llama?.searchRoot).toBe(path.resolve(tempCustomDir));

    // Verify mmproj is NOT listed separately as a standalone chat model
    expect(scan.models.some((m) => m.name.toLowerCase().startsWith('mmproj'))).toBe(false);

    // Removing custom path unlists dirB cleanly
    removeCustomSearchPath(tempUserData, tempCustomDir);
    const afterRemove = scanLocalModelsAcrossPaths(tempUserData);
    expect(afterRemove.models.some((m) => m.filePath.includes(tempCustomDir))).toBe(false);
  });

  it('prioritizes 3B-4.5B vision models first, filters ASR weights, and injects motion/customizations into prompts', async () => {
    const tempUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'upf-asr-filter-ud-'));
    tempDirsToClean.push(tempUserData);

    const modelDir = path.join(tempUserData, 'models', 'mixed');
    fs.mkdirSync(modelDir, { recursive: true });
    fs.writeFileSync(path.join(modelDir, 'ggml-whisper-large-v3.gguf'), Buffer.alloc(6 * 1024 * 1024));
    fs.writeFileSync(path.join(modelDir, 'parakeet-tdt-0.6b.gguf'), Buffer.alloc(6 * 1024 * 1024));
    fs.writeFileSync(path.join(modelDir, 'qwen3vl-4b-instruct-q4_k_m.gguf'), Buffer.alloc(6 * 1024 * 1024));

    const scan = scanLocalModelsAcrossPaths(tempUserData);
    expect(scan.models.some((m) => m.name.includes('whisper'))).toBe(false);
    expect(scan.models.some((m) => m.name.includes('parakeet'))).toBe(false);
    expect(scan.models.some((m) => m.name === 'qwen3vl-4b-instruct-q4_k_m')).toBe(true);

    const multiModelMock = await startMockServer((req, res) => {
      if (req.method === 'GET' && req.url === '/api/tags') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            models: [
              { name: 'qwen2.5:7b', details: { parameter_size: '7B', families: ['qwen2'] } },
              { name: 'smolvlm:500m', details: { parameter_size: '0.5B', families: ['smolvlm', 'clip'] } },
              { name: 'qwen3-vl:4b', details: { parameter_size: '4B', families: ['qwen3vl', 'clip'] } }
            ]
          })
        );
        return;
      }
      res.writeHead(404);
      res.end();
    });
    serversToClose.push(multiModelMock.server);

    const discovery = await discoverLocalModels({
      targets: [
        {
          kind: 'ollama',
          label: 'Ollama',
          port: multiModelMock.port,
          baseUrl: `http://127.0.0.1:${multiModelMock.port}`,
          probePath: '/api/tags'
        }
      ],
      timeoutMs: 300
    });

    expect(discovery.models.map((m) => m.id)).toEqual(['qwen3-vl:4b', 'smolvlm:500m', 'qwen2.5:7b']);

    const messages = buildSinglePassMessages({
      framework: 'React + Tailwind',
      url: 'https://acme.example.com',
      isVision: true,
      screenshotBase64: 'ZmFrZQ==',
      domSkeleton: '<main><h1>Hello</h1></main>',
      designTokens: {
        url: 'https://acme.example.com',
        title: 'Acme',
        viewport: { width: 1280, height: 800 },
        colors: [{ hex: '#646CFF', role: 'accent', count: 15, sampleRgb: '' }],
        fontFamilies: ['Inter, sans-serif'],
        typographyScale: [],
        borderRadii: ['8px'],
        boxShadows: [],
        layoutPrimitives: [],
        motion: {
          scrollBehavior: 'smooth',
          pageHeightPx: 4200,
          scrollStopsCaptured: 3,
          transitions: [{ property: 'transform', duration: '0.2s', timingFunction: 'ease', sampleTag: 'button' }],
          animations: [],
          keyframes: ['fadeUp'],
          hoverEffects: ['button:hover { transform: translateY(-2px); }'],
          scrollRevealsCount: 2,
          scrollRevealSamples: ['section.hero (opacity 0->1)']
        }
      },
      customization: {
        colorOverrides: [{ from: '#646CFF', to: '#10B981', role: 'accent' }],
        changeNotes: 'Add frosted glass navbar with 200ms hover cards'
      }
    });

    expect(messages[0].text).toContain('Motion, Transitions & Scroll Choreography');
    expect(messages[1].text).toContain('multi-scroll capture (3 viewport stops');
    expect(messages[1].text).toContain('Replace accent color #646CFF with #10B981');
    expect(messages[1].text).toContain('Add frosted glass navbar with 200ms hover cards');
  });
});
