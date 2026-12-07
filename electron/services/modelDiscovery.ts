import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { DiscoveredModel, DiscoveredRuntime, ManagedServerState, RuntimeKind } from '../types';
import { parseModelSpecs } from './hardwareMonitor';

const execFileAsync = promisify(execFile);

export const PORT_TIMEOUT_MS = 300;

export interface RuntimeTarget {
  kind: RuntimeKind;
  label: string;
  port: number;
  baseUrl: string;
  probePath: string;
}

export const RUNTIME_TARGETS: RuntimeTarget[] = [
  { kind: 'ollama', label: 'Ollama', port: 11434, baseUrl: 'http://127.0.0.1:11434', probePath: '/api/tags' },
  { kind: 'lmstudio', label: 'LM Studio', port: 1234, baseUrl: 'http://127.0.0.1:1234', probePath: '/v1/models' },
  { kind: 'jan', label: 'Jan', port: 1337, baseUrl: 'http://127.0.0.1:1337', probePath: '/v1/models' },
  { kind: 'gpt4all', label: 'GPT4All', port: 4891, baseUrl: 'http://127.0.0.1:4891', probePath: '/v1/models' },
  { kind: 'llama-server', label: 'llama-server', port: 8080, baseUrl: 'http://127.0.0.1:8080', probePath: '/v1/models' }
];

const VISION_MODEL_PATTERN = /(vl|vision|llava|smolvlm|gemma[-_]?3|gemma[-_]?4|minicpm[-_]?v|pixtral|moondream)/i;
const VISION_FAMILY_PATTERN = /(clip|mllama|vision|vl)/i;

export function isVisionCapableModel(modelId: string, families?: string[]): boolean {
  if (VISION_MODEL_PATTERN.test(modelId)) {
    return true;
  }
  if (Array.isArray(families) && families.some((fam) => VISION_FAMILY_PATTERN.test(fam))) {
    return true;
  }
  return false;
}

export async function findOllamaExecutable(): Promise<string | null> {
  const candidates: string[] = [];

  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || '';
    const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
    if (localAppData) {
      candidates.push(path.join(localAppData, 'Programs', 'Ollama', 'ollama.exe'));
    }
    candidates.push(path.join(programFiles, 'Ollama', 'ollama.exe'));
  } else if (process.platform === 'darwin') {
    candidates.push(
      '/Applications/Ollama.app/Contents/MacOS/ollama',
      '/opt/homebrew/bin/ollama',
      '/usr/local/bin/ollama'
    );
  } else {
    candidates.push('/usr/local/bin/ollama', '/usr/bin/ollama', '/bin/ollama');
  }

  for (const candidate of candidates) {
    try {
      if (candidate && fs.existsSync(candidate)) {
        return candidate;
      }
    } catch {
      // ignore fs access failures
    }
  }

  try {
    const cmd = process.platform === 'win32' ? 'where' : 'which';
    const { stdout } = await execFileAsync(cmd, ['ollama'], { timeout: 1000, windowsHide: true });
    const first = stdout.split(/\r?\n/).map((line) => line.trim()).find(Boolean);
    if (first && fs.existsSync(first)) {
      return first;
    }
  } catch {
    // not on PATH
  }

  return null;
}

interface OllamaTagsPayload {
  models?: Array<{
    name?: string;
    model?: string;
    size?: number;
    details?: {
      parameter_size?: string;
      quantization_level?: string;
      family?: string;
      families?: string[];
    };
  }>;
}

interface OpenAiModelsPayload {
  data?: Array<{
    id?: string;
    object?: string;
  }>;
}

function parseParameterTextB(text?: string): number | undefined {
  if (!text) return undefined;
  const m = text.trim().match(/^(\d+(?:\.\d+)?)\s*([BM])$/i);
  if (!m) return undefined;
  const val = Number.parseFloat(m[1]);
  return m[2].toUpperCase() === 'M' ? val / 1000 : val;
}

async function probeSingleTarget(
  target: RuntimeTarget,
  timeoutMs: number
): Promise<{ runtime: DiscoveredRuntime; models: DiscoveredModel[] }> {
  const started = Date.now();
  const url = `${target.baseUrl}${target.probePath}`;

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs)
    });

    const latencyMs = Date.now() - started;

    if (!response.ok) {
      return {
        runtime: {
          kind: target.kind,
          label: target.label,
          port: target.port,
          baseUrl: target.baseUrl,
          status: 'non-llm',
          error: `HTTP ${response.status} on ${target.probePath} (non-LLM service)`,
          latencyMs
        },
        models: []
      };
    }

    const payload = (await response.json()) as OllamaTagsPayload & OpenAiModelsPayload;

    if (target.kind === 'ollama') {
      if (!Array.isArray(payload?.models)) {
        return {
          runtime: {
            kind: target.kind,
            label: target.label,
            port: target.port,
            baseUrl: target.baseUrl,
            status: 'non-llm',
            error: 'Invalid /api/tags payload',
            latencyMs
          },
          models: []
        };
      }

      const models: DiscoveredModel[] = payload.models
        .map((entry) => {
          const id = entry.name || entry.model || '';
          if (!id) return null;
          const families = entry.details?.families;
          const isVision = isVisionCapableModel(id, families);
          const paramFromDetails = parseParameterTextB(entry.details?.parameter_size);
          const specs = parseModelSpecs({
            id,
            name: id,
            parameterSizeB: paramFromDetails,
            quantization: entry.details?.quantization_level
          });

          const model: DiscoveredModel = {
            uid: `${target.kind}:${id}`,
            id,
            name: id,
            runtime: target.kind,
            runtimeLabel: target.label,
            baseUrl: target.baseUrl,
            sizeBytes: typeof entry.size === 'number' ? entry.size : undefined,
            parameterSizeB: specs.parameterSizeB,
            activeParameterSizeB: specs.activeParameterSizeB,
            quantization: entry.details?.quantization_level || specs.quantization,
            family: entry.details?.family,
            families,
            isVision,
            isMoE: specs.isMoE
          };
          return model;
        })
        .filter((m): m is DiscoveredModel => m !== null);

      return {
        runtime: {
          kind: target.kind,
          label: target.label,
          port: target.port,
          baseUrl: target.baseUrl,
          status: 'online',
          latencyMs
        },
        models
      };
    }

    // OpenAI-compatible runtime (/v1/models)
    if (!Array.isArray(payload?.data)) {
      return {
        runtime: {
          kind: target.kind,
          label: target.label,
          port: target.port,
          baseUrl: target.baseUrl,
          status: 'non-llm',
          error: 'Invalid /v1/models payload',
          latencyMs
        },
        models: []
      };
    }

    const models: DiscoveredModel[] = payload.data
      .map((entry) => {
        const id = entry.id || '';
        if (!id) return null;
        const isVision = isVisionCapableModel(id);
        const specs = parseModelSpecs({ id, name: id });

        const model: DiscoveredModel = {
          uid: `${target.kind}:${id}`,
          id,
          name: id,
          runtime: target.kind,
          runtimeLabel: target.label,
          baseUrl: target.baseUrl,
          parameterSizeB: specs.parameterSizeB,
          activeParameterSizeB: specs.activeParameterSizeB,
          quantization: specs.quantization,
          isVision,
          isMoE: specs.isMoE
        };
        return model;
      })
      .filter((m): m is DiscoveredModel => m !== null);

    return {
      runtime: {
        kind: target.kind,
        label: target.label,
        port: target.port,
        baseUrl: target.baseUrl,
        status: 'online',
        latencyMs
      },
      models
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Connection refused';
    return {
      runtime: {
        kind: target.kind,
        label: target.label,
        port: target.port,
        baseUrl: target.baseUrl,
        status: 'offline',
        error: message
      },
      models: []
    };
  }
}

export async function discoverLocalModels(options: {
  targets?: RuntimeTarget[];
  timeoutMs?: number;
  managedServer?: ManagedServerState;
} = {}): Promise<{
  runtimes: DiscoveredRuntime[];
  models: DiscoveredModel[];
  ollamaInstalled: boolean;
  ollamaExecutable: string | null;
}> {
  const baseTargets = options.targets ? [...options.targets] : [...RUNTIME_TARGETS];
  const managed = options.managedServer;

  if (managed?.running && managed.baseUrl && managed.port) {
    const existingIdx = baseTargets.findIndex((t) => t.port === managed.port);
    const managedTarget: RuntimeTarget = {
      kind: 'llama-server',
      label: 'Managed llama-server',
      port: managed.port,
      baseUrl: managed.baseUrl,
      probePath: '/v1/models'
    };
    if (existingIdx >= 0) {
      baseTargets[existingIdx] = managedTarget;
    } else {
      baseTargets.push(managedTarget);
    }
  }

  const targets = baseTargets;
  const timeoutMs = options.timeoutMs ?? PORT_TIMEOUT_MS;

  const [probeResults, ollamaExecutable] = await Promise.all([
    Promise.all(targets.map((target) => probeSingleTarget(target, timeoutMs))),
    findOllamaExecutable()
  ]);

  const runtimes = probeResults.map((r) => {
    if (r.runtime.kind === 'ollama') {
      return {
        ...r.runtime,
        installedOnDisk: Boolean(ollamaExecutable),
        executablePath: ollamaExecutable
      };
    }
    return r.runtime;
  });

  // Enrich managed llama-server models with exact disk metadata (size + vision flag)
  let rawModels = probeResults.flatMap((r) => r.models);
  if (managed?.running && managed.baseUrl && managed.modelPath) {
    rawModels = rawModels.map((m) => {
      if (m.baseUrl === managed.baseUrl) {
        let sizeBytes = m.sizeBytes;
        try {
          if (fs.existsSync(managed.modelPath!)) {
            sizeBytes = fs.statSync(managed.modelPath!).size;
          }
          if (managed.mmprojPath && fs.existsSync(managed.mmprojPath)) {
            sizeBytes = (sizeBytes || 0) + fs.statSync(managed.mmprojPath).size;
          }
        } catch {
          // ignore
        }
        return {
          ...m,
          isVision: managed.isVision || m.isVision,
          sizeBytes,
          residentVramMB: managed.residentVramMB
        };
      }
      return m;
    });
  }

  // Prioritize capable 3B–4.5B Pure-VRAM Vision models first, then other vision models, then text models
  const modelScore = (m: DiscoveredModel): number => {
    const p = m.parameterSizeB ?? 7;
    if (m.isVision) {
      if (p >= 2.5 && p <= 4.5) return 0; // Optimal 3B-4B Pure-VRAM Vision tier
      if (p > 4.5 && p <= 8.5) return 1;
      if (p >= 1.5 && p < 2.5) return 2;
      if (p < 1.5) return 3; // Ultra-tiny 0.5B captioners below 3B-4B models
      return 4;
    }
    return 10 + p;
  };

  const models = rawModels.sort((a, b) => {
    const diff = modelScore(a) - modelScore(b);
    if (diff !== 0) return diff;
    return a.name.localeCompare(b.name);
  });

  return {
    runtimes,
    models,
    ollamaInstalled: Boolean(ollamaExecutable),
    ollamaExecutable
  };
}

export async function startOllamaServer(): Promise<{
  started: boolean;
  message: string;
}> {
  const ollamaExe = await findOllamaExecutable();
  if (!ollamaExe) {
    return {
      started: false,
      message: 'Ollama binary was not found on PATH or standard install locations.'
    };
  }

  // Check if already responding before spawning
  const preCheck = await probeSingleTarget(RUNTIME_TARGETS[0], PORT_TIMEOUT_MS);
  if (preCheck.runtime.status === 'online') {
    return { started: true, message: 'Ollama is already running on port 11434.' };
  }

  try {
    const child = spawn(ollamaExe, ['serve'], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: {
        ...process.env,
        OLLAMA_FLASH_ATTENTION: process.env.OLLAMA_FLASH_ATTENTION || '1',
        OLLAMA_KV_CACHE_TYPE: process.env.OLLAMA_KV_CACHE_TYPE || 'q8_0'
      }
    });
    child.unref();

    // Poll up to 8 seconds for Ollama HTTP endpoint to come online
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 400));
      const check = await probeSingleTarget(RUNTIME_TARGETS[0], 500);
      if (check.runtime.status === 'online') {
        return {
          started: true,
          message: 'Ollama started with OLLAMA_FLASH_ATTENTION=1 and OLLAMA_KV_CACHE_TYPE=q8_0.'
        };
      }
    }

    return {
      started: false,
      message: 'Launched `ollama serve`, but port 11434 did not respond within 8 seconds.'
    };
  } catch (err) {
    return {
      started: false,
      message: `Failed to start Ollama: ${err instanceof Error ? err.message : String(err)}`
    };
  }
}
