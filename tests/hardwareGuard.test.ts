import { describe, expect, it } from 'vitest';
import {
  evaluatePreFlightMemory,
  parseModelSpecs,
  parseNvidiaSmiCsv
} from '../electron/services/hardwareMonitor';
import type { DiscoveredModel, HardwareTelemetry } from '../electron/types';

const RTX_4050_16GB_TELEMETRY: HardwareTelemetry = {
  platform: 'win32',
  arch: 'x64',
  ramTotalMB: 15655,
  ramFreeMB: 8600,
  ramUsedMB: 7055,
  gpuVendor: 'nvidia',
  gpuName: 'NVIDIA GeForce RTX 4050 Laptop GPU',
  hasDiscreteVram: true,
  vramTotalMB: 6141,
  vramFreeMB: 5005,
  vramUsedMB: 916,
  sampledAt: '2026-12-07T15:00:00.000Z'
};

function makeModel(overrides: Partial<DiscoveredModel> & { id: string }): DiscoveredModel {
  const specs = parseModelSpecs(overrides);
  return {
    uid: `ollama:${overrides.id}`,
    name: overrides.id,
    runtime: 'ollama',
    runtimeLabel: 'Ollama',
    baseUrl: 'http://127.0.0.1:11434',
    parameterSizeB: specs.parameterSizeB,
    activeParameterSizeB: specs.activeParameterSizeB,
    quantization: specs.quantization,
    isVision: true,
    isMoE: specs.isMoE,
    ...overrides
  };
}

describe('Stage 1 Hardware Monitor & Pre-Flight Memory Guard', () => {
  it('parses nvidia-smi CSV output cleanly and picks largest discrete GPU', () => {
    const parsed = parseNvidiaSmiCsv('6141, 5005, 916\n');
    expect(parsed).toEqual({ vramTotalMB: 6141, vramFreeMB: 5005, vramUsedMB: 916 });

    const multiGpu = parseNvidiaSmiCsv('2048, 1800, 248\n12288, 11400, 888\n');
    expect(multiGpu).toEqual({ vramTotalMB: 12288, vramFreeMB: 11400, vramUsedMB: 888 });
    expect(parseNvidiaSmiCsv('')).toBeNull();
  });

  it('classifies dense 4B vision model (qwen3-vl:4b) as GREEN Pure VRAM on 6 GB RTX 4050', () => {
    const qwen4b = makeModel({
      id: 'qwen3-vl:4b',
      sizeBytes: 3300 * 1024 * 1024 // ~3.3 GB Ollama artifact
    });

    const res = evaluatePreFlightMemory(qwen4b, RTX_4050_16GB_TELEMETRY, { numCtx: 8192 });
    expect(res.status).toBe('green');
    expect(res.modeLabel).toBe('Pure VRAM');
    expect(res.blocked).toBe(false);
    expect(res.overrunMB).toBe(0);
    expect(res.vramCeilingMB).toBe(5005);
    expect(res.totalEstimatedMB).toBe(res.modelWeightMB + res.mmprojMB + res.kvCacheMB);
    expect(res.totalEstimatedMB).toBeLessThanOrEqual(5005);
  });

  it('blocks dense 12B vision model (gemma3:12b) as RED with exact MB overrun and zero DDR5 spillover', () => {
    const gemma12b = makeModel({
      id: 'gemma3:12b',
      sizeBytes: 8100 * 1024 * 1024 // ~8.1 GB dense
    });

    const res = evaluatePreFlightMemory(gemma12b, RTX_4050_16GB_TELEMETRY, { numCtx: 8192 });
    expect(res.status).toBe('red');
    expect(res.modeLabel).toBe('Spillover / SSD Paging Risk');
    expect(res.blocked).toBe(true);
    expect(res.overrunMB).toBe(res.totalEstimatedMB - (res.vramCeilingMB ?? 0));
    expect(res.overrunMB).toBeGreaterThan(3000);
    expect(res.recommendations.some((r) => r.includes('qwen3-vl:4b'))).toBe(true);
    expect(res.recommendations.some((r) => r.includes('4096'))).toBe(true);
  });

  it('allows explicit Override Anyway on RED only when user insists', () => {
    const dense8b = makeModel({
      id: 'qwen2.5-vl:7b',
      sizeBytes: 6000 * 1024 * 1024
    });

    const blockedRes = evaluatePreFlightMemory(dense8b, RTX_4050_16GB_TELEMETRY, {
      numCtx: 8192,
      override: false
    });
    expect(blockedRes.status).toBe('red');
    expect(blockedRes.blocked).toBe(true);

    const overrideRes = evaluatePreFlightMemory(dense8b, RTX_4050_16GB_TELEMETRY, {
      numCtx: 8192,
      override: true
    });
    expect(overrideRes.status).toBe('red');
    expect(overrideRes.blocked).toBe(false);
    expect(overrideRes.overrideApplied).toBe(true);
  });

  it('classifies sparse MoE model (qwen3-vl-30b-a3b) as AMBER Controlled Hybrid MoE when >= 2.5 GB DDR5 headroom remains', () => {
    const sparseMoe = makeModel({
      id: 'qwen3-vl-30b-a3b:q4_k_m',
      isMoE: true,
      parameterSizeB: 30,
      activeParameterSizeB: 3,
      sizeBytes: 15000 * 1024 * 1024 // ~15 GB total, sparse experts offloaded to DDR5
    });

    const ampleRamTelemetry: HardwareTelemetry = {
      ...RTX_4050_16GB_TELEMETRY,
      ramFreeMB: 17500, // plenty of DDR5 for cold experts + >2.5 GB floor
      ramTotalMB: 32768
    };

    const amberRes = evaluatePreFlightMemory(sparseMoe, ampleRamTelemetry, { numCtx: 8192 });
    expect(amberRes.status).toBe('amber');
    expect(amberRes.modeLabel).toBe('Controlled Hybrid MoE');
    expect(amberRes.blocked).toBe(false);
    expect(amberRes.hotVramMB).toBeLessThanOrEqual(amberRes.vramCeilingMB ?? 0);
    expect(amberRes.ramHeadroomAfterMB).toBeGreaterThanOrEqual(2560);
  });

  it('blocks sparse MoE as RED if cold expert offload breaches the 2.5 GB DDR5 safety floor', () => {
    const sparseMoe = makeModel({
      id: 'qwen3-vl-30b-a3b:q4_k_m',
      isMoE: true,
      parameterSizeB: 30,
      activeParameterSizeB: 3,
      sizeBytes: 15000 * 1024 * 1024
    });

    const tightRamTelemetry: HardwareTelemetry = {
      ...RTX_4050_16GB_TELEMETRY,
      ramFreeMB: 5500 // 5.5 GB free cannot hold ~12 GB cold experts + 2.5 GB floor
    };

    const redRes = evaluatePreFlightMemory(sparseMoe, tightRamTelemetry, { numCtx: 8192 });
    expect(redRes.status).toBe('red');
    expect(redRes.blocked).toBe(true);
    expect(redRes.overrunMB).toBeGreaterThan(0);
    expect(redRes.reason).toContain('2.5 GB DDR5');
  });

  it('handles non-NVIDIA / Apple Silicon fallback cleanly', () => {
    const appleTelemetry: HardwareTelemetry = {
      platform: 'darwin',
      arch: 'arm64',
      ramTotalMB: 16384,
      ramFreeMB: 10240,
      ramUsedMB: 6144,
      gpuVendor: 'apple-silicon',
      gpuName: null,
      hasDiscreteVram: false,
      vramTotalMB: null,
      vramFreeMB: null,
      vramUsedMB: null,
      sampledAt: '2026-12-07T15:00:00.000Z'
    };

    const gemma4b = makeModel({
      id: 'gemma3:4b',
      sizeBytes: 3300 * 1024 * 1024
    });

    const res = evaluatePreFlightMemory(gemma4b, appleTelemetry, { numCtx: 8192 });
    expect(res.status).toBe('green');
    expect(res.modeLabel).toBe('Unified Memory');
    expect(res.blocked).toBe(false);
  });

  it('does not double-count residentVramMB already allocated by managed llama-server on 6 GB VRAM cards', () => {
    const postLoadTelemetry: HardwareTelemetry = {
      ...RTX_4050_16GB_TELEMETRY,
      vramFreeMB: 2310, // after Qwen3-VL 4B weights + mmproj + KV cache already loaded into VRAM
      vramUsedMB: 3670
    };

    const qwen4bLoaded = makeModel({
      id: 'Qwen3VL-4B-Instruct-Q4_K_M',
      runtime: 'llama-server',
      runtimeLabel: 'Managed llama-server',
      parameterSizeB: 4,
      sizeBytes: 2815 * 1024 * 1024,
      residentVramMB: 3450
    });

    const loadedRes = evaluatePreFlightMemory(qwen4bLoaded, postLoadTelemetry, { numCtx: 8192 });
    expect(loadedRes.status).toBe('green');
    expect(loadedRes.modeLabel).toBe('Pure VRAM');
    expect(loadedRes.blocked).toBe(false);
    expect(loadedRes.reason).toContain('Loaded in VRAM');
  });
});
