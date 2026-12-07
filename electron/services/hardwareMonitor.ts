import { execFile } from 'node:child_process';
import os from 'node:os';
import { promisify } from 'node:util';
import type {
  DiscoveredModel,
  HardwareTelemetry,
  PreFlightMemoryEstimate
} from '../types';

const execFileAsync = promisify(execFile);

export const DEFAULT_NUM_CTX = 8192;
export const VRAM_CEILING_6GB_MB = 5120; // 5.0 GB safety ceiling on 6 GB VRAM cards
export const MIN_DDR5_HEADROOM_MB = 2560; // 2.5 GB OS + runtime headroom

interface ParsedModelSpecs {
  parameterSizeB: number;
  activeParameterSizeB: number;
  quantization: string;
  isMoE: boolean;
}

const BYTES_PER_PARAM_BY_QUANT: Array<{ pattern: RegExp; bpp: number; label: string }> = [
  { pattern: /(?:^|[^a-z0-9])(iq2|q2)(?:_|\b)/i, bpp: 0.36, label: 'Q2_K' },
  { pattern: /(?:^|[^a-z0-9])(iq3|q3)(?:_|\b)/i, bpp: 0.48, label: 'Q3_K_M' },
  { pattern: /(?:^|[^a-z0-9])(q4|4bit|int4|awq)(?:_|\b|$)/i, bpp: 0.62, label: 'Q4_K_M' },
  { pattern: /(?:^|[^a-z0-9])(q5)(?:_|\b)/i, bpp: 0.74, label: 'Q5_K_M' },
  { pattern: /(?:^|[^a-z0-9])(q6)(?:_|\b)/i, bpp: 0.86, label: 'Q6_K' },
  { pattern: /(?:^|[^a-z0-9])(q8|8bit|int8)(?:_|\b|$)/i, bpp: 1.08, label: 'Q8_0' },
  { pattern: /(?:^|[^a-z0-9])(bf16|fp16|f16)(?:_|\b|$)/i, bpp: 2.05, label: 'F16' }
];

const MOE_INDICATORS = /\b(moe|mixtral|deepseek-v[23]|llama-?4-(?:scout|maverick)|qwen[\d.]*-?(?:\d+b-)?a\d+b|8x\d+b|\d+b-a\d+b)\b/i;

export function parseModelSpecs(model: Partial<DiscoveredModel> & { id: string }): ParsedModelSpecs {
  const combined = `${model.id} ${model.name ?? ''} ${model.quantization ?? ''}`;

  let quantization = model.quantization || 'Q4_K_M';
  let matchedQuant = false;
  for (const entry of BYTES_PER_PARAM_BY_QUANT) {
    if (entry.pattern.test(combined)) {
      quantization = model.quantization || entry.label;
      matchedQuant = true;
      break;
    }
  }
  if (!matchedQuant && model.quantization) {
    quantization = model.quantization;
  }

  let isMoE = Boolean(model.isMoE) || MOE_INDICATORS.test(combined);
  let parameterSizeB = model.parameterSizeB ?? 0;
  let activeParameterSizeB = model.activeParameterSizeB ?? 0;

  // Match MoE patterns like "30b-a3b", "26b-a4b", "35b-a3b"
  const activeMoEMatch = combined.match(/(\d+(?:\.\d+)?)b[-_ ]a(\d+(?:\.\d+)?)b/i);
  if (activeMoEMatch) {
    isMoE = true;
    if (!parameterSizeB) parameterSizeB = Number.parseFloat(activeMoEMatch[1]);
    if (!activeParameterSizeB) activeParameterSizeB = Number.parseFloat(activeMoEMatch[2]);
  }

  // Match Mixtral-style "8x7b" or "8x22b"
  const expertGridMatch = combined.match(/(\d+)x(\d+(?:\.\d+)?)b/i);
  if (expertGridMatch) {
    isMoE = true;
    const experts = Number.parseInt(expertGridMatch[1], 10);
    const expertSize = Number.parseFloat(expertGridMatch[2]);
    if (!parameterSizeB) {
      // Shared layers reduce raw product slightly (e.g. 8x7B ~= 46.7B)
      parameterSizeB = Number((experts * expertSize * 0.83).toFixed(1));
    }
    if (!activeParameterSizeB) {
      activeParameterSizeB = Number((expertSize * 1.85).toFixed(1));
    }
  }

  // Match standard sizes like ":4b", "-7b", ":12b", ":e4b", "1.8b", "500m"
  if (!parameterSizeB) {
    const paramMatchB = combined.match(/(?:^|[:\-_/\s])e?(\d+(?:\.\d+)?)b(?=$|[:\-_/\s])/i);
    if (paramMatchB) {
      parameterSizeB = Number.parseFloat(paramMatchB[1]);
    } else {
      const paramMatchM = combined.match(/(?:^|[:\-_/\s])(\d+(?:\.\d+)?)m(?=$|[:\-_/\s])/i);
      if (paramMatchM) {
        parameterSizeB = Number.parseFloat(paramMatchM[1]) / 1000;
      }
    }
  }

  // Conservative fallback if unknown model tag without explicit size
  if (!parameterSizeB || Number.isNaN(parameterSizeB)) {
    parameterSizeB = 7;
  }
  if (!activeParameterSizeB || Number.isNaN(activeParameterSizeB)) {
    activeParameterSizeB = isMoE ? Number(Math.max(2, parameterSizeB * 0.15).toFixed(1)) : parameterSizeB;
  }

  return {
    parameterSizeB,
    activeParameterSizeB,
    quantization,
    isMoE
  };
}

function getBytesPerParam(quantization: string): number {
  for (const entry of BYTES_PER_PARAM_BY_QUANT) {
    if (entry.pattern.test(quantization)) {
      return entry.bpp;
    }
  }
  return 0.62; // Q4_K_M default
}

export function parseNvidiaSmiCsv(stdout: string): {
  vramTotalMB: number;
  vramFreeMB: number;
  vramUsedMB: number;
} | null {
  const lines = stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length === 0) return null;

  let best: { vramTotalMB: number; vramFreeMB: number; vramUsedMB: number } | null = null;
  for (const line of lines) {
    const parts = line.split(',').map((p) => p.trim());
    if (parts.length < 3) continue;
    const total = Number.parseFloat(parts[0]);
    const free = Number.parseFloat(parts[1]);
    const used = Number.parseFloat(parts[2]);
    if (!Number.isFinite(total) || !Number.isFinite(free) || !Number.isFinite(used)) continue;
    if (!best || total > best.vramTotalMB) {
      best = {
        vramTotalMB: Math.round(total),
        vramFreeMB: Math.round(free),
        vramUsedMB: Math.round(used)
      };
    }
  }
  return best;
}

export async function getHardwareTelemetry(): Promise<HardwareTelemetry> {
  const ramTotalMB = Math.round(os.totalmem() / (1024 * 1024));
  const ramFreeMB = Math.round(os.freemem() / (1024 * 1024));
  const ramUsedMB = Math.max(0, ramTotalMB - ramFreeMB);

  let vramTotalMB: number | null = null;
  let vramFreeMB: number | null = null;
  let vramUsedMB: number | null = null;
  let gpuName: string | null = null;
  let gpuVendor: HardwareTelemetry['gpuVendor'] =
    process.platform === 'darwin' && process.arch === 'arm64' ? 'apple-silicon' : 'integrated';
  let hasDiscreteVram = false;

  try {
    const { stdout } = await execFileAsync(
      'nvidia-smi',
      ['--query-gpu=memory.total,memory.free,memory.used', '--format=csv,noheader,nounits'],
      { timeout: 2000, windowsHide: true }
    );
    const parsed = parseNvidiaSmiCsv(stdout);
    if (parsed && parsed.vramTotalMB > 0) {
      vramTotalMB = parsed.vramTotalMB;
      vramFreeMB = parsed.vramFreeMB;
      vramUsedMB = parsed.vramUsedMB;
      gpuVendor = 'nvidia';
      hasDiscreteVram = true;

      try {
        const nameRes = await execFileAsync(
          'nvidia-smi',
          ['--query-gpu=name', '--format=csv,noheader'],
          { timeout: 1500, windowsHide: true }
        );
        const firstLine = nameRes.stdout.split(/\r?\n/).map((s) => s.trim()).find(Boolean);
        if (firstLine) gpuName = firstLine;
      } catch {
        gpuName = 'NVIDIA GPU';
      }
    }
  } catch {
    // Non-NVIDIA or nvidia-smi unavailable — clean fallback
  }

  return {
    platform: process.platform,
    arch: process.arch,
    ramTotalMB,
    ramFreeMB,
    ramUsedMB,
    gpuVendor,
    gpuName,
    hasDiscreteVram,
    vramTotalMB,
    vramFreeMB,
    vramUsedMB,
    sampledAt: new Date().toISOString()
  };
}

export function estimateKvCacheMB(activeParamB: number, numCtx: number, isVision: boolean): number {
  const ctxScale = Math.max(0.25, numCtx / DEFAULT_NUM_CTX);
  let baseKv8192 = 640;
  let visionScratch = isVision ? 180 : 0;

  if (activeParamB <= 4.5) {
    baseKv8192 = 500;
    visionScratch = isVision ? 140 : 0;
  } else if (activeParamB <= 10) {
    baseKv8192 = 680;
    visionScratch = isVision ? 180 : 0;
  } else if (activeParamB <= 20) {
    baseKv8192 = 980;
    visionScratch = isVision ? 220 : 0;
  } else {
    baseKv8192 = 1440;
    visionScratch = isVision ? 260 : 0;
  }

  // q8_0 KV cache scales proportionally with context length; scratch stays relatively constant
  return Math.round(baseKv8192 * ctxScale + visionScratch);
}

export function evaluatePreFlightMemory(
  model: DiscoveredModel,
  telemetry: HardwareTelemetry,
  options: { numCtx?: number; override?: boolean } = {}
): PreFlightMemoryEstimate {
  const numCtx = options.numCtx ?? DEFAULT_NUM_CTX;
  const override = Boolean(options.override);
  const specs = parseModelSpecs(model);

  let modelWeightMB = 0;
  let mmprojMB = 0;

  if (model.sizeBytes && model.sizeBytes > 0) {
    const totalArtifactMB = model.sizeBytes / (1024 * 1024);
    if (model.isVision) {
      mmprojMB = Math.round(Math.min(720, Math.max(260, totalArtifactMB * 0.14)));
      modelWeightMB = Math.round(Math.max(120, totalArtifactMB - mmprojMB));
    } else {
      modelWeightMB = Math.round(totalArtifactMB);
    }
  } else {
    const bpp = getBytesPerParam(specs.quantization);
    // 1B parameters ~ 953.67 MiB raw * bpp
    modelWeightMB = Math.round(specs.parameterSizeB * 954 * bpp);
    if (model.isVision) {
      mmprojMB = specs.parameterSizeB <= 4.5 ? 450 : specs.parameterSizeB <= 14 ? 560 : 740;
    }
  }

  const kvCacheMB = estimateKvCacheMB(specs.activeParameterSizeB, numCtx, model.isVision);
  const totalEstimatedMB = modelWeightMB + mmprojMB + kvCacheMB;

  // Determine VRAM ceiling (add back residentVramMB if Managed llama-server already allocated this model into VRAM)
  const residentVramMB = Math.max(0, model.residentVramMB ?? 0);
  let vramCeilingMB: number | null = null;
  if (telemetry.hasDiscreteVram && telemetry.vramFreeMB !== null && telemetry.vramTotalMB !== null) {
    const effectiveVramFreeMB = Math.min(telemetry.vramTotalMB, telemetry.vramFreeMB + residentVramMB);
    if (telemetry.vramTotalMB <= 6656) {
      // Strict 5.0 GB ceiling on 6 GB cards so display/WDDM does not page into DDR5
      vramCeilingMB = Math.min(effectiveVramFreeMB, VRAM_CEILING_6GB_MB);
    } else {
      vramCeilingMB = Math.max(0, effectiveVramFreeMB - 512);
    }
  }

  const recommendations: string[] = [];

  // Discrete NVIDIA GPU evaluation path
  if (vramCeilingMB !== null && telemetry.vramFreeMB !== null) {
    if (totalEstimatedMB <= vramCeilingMB) {
      return {
        status: 'green',
        modeLabel: 'Pure VRAM',
        blocked: false,
        overrideApplied: false,
        numCtx,
        modelWeightMB,
        mmprojMB,
        kvCacheMB,
        totalEstimatedMB,
        hotVramMB: totalEstimatedMB,
        coldRamMB: 0,
        vramCeilingMB,
        ramHeadroomAfterMB: telemetry.ramFreeMB,
        overrunMB: 0,
        reason:
          residentVramMB > 0
            ? `Loaded in VRAM (~${residentVramMB} MB resident; ${telemetry.vramFreeMB} MB free headroom left). Fast pure-GPU path.`
            : `Fits inside free VRAM (${totalEstimatedMB} MB <= ${vramCeilingMB} MB ceiling). Fast pure-GPU path.`,
        recommendations: []
      };
    }

    // Sparse MoE hybrid check: attention + shared + mmproj + KV in VRAM, sparse experts in DDR5
    if (specs.isMoE) {
      const activeRatio = specs.activeParameterSizeB / Math.max(specs.parameterSizeB, 1);
      const hotFraction = Math.min(0.32, Math.max(0.16, activeRatio * 1.45));
      const hotVramMB = Math.round(modelWeightMB * hotFraction + mmprojMB + kvCacheMB);
      const coldRamMB = Math.max(0, totalEstimatedMB - hotVramMB);
      const ramHeadroomAfterMB = telemetry.ramFreeMB - coldRamMB;

      if (hotVramMB <= vramCeilingMB && ramHeadroomAfterMB >= MIN_DDR5_HEADROOM_MB) {
        return {
          status: 'amber',
          modeLabel: 'Controlled Hybrid MoE',
          blocked: false,
          overrideApplied: false,
          numCtx,
          modelWeightMB,
          mmprojMB,
          kvCacheMB,
          totalEstimatedMB,
          hotVramMB,
          coldRamMB,
          vramCeilingMB,
          ramHeadroomAfterMB,
          overrunMB: 0,
          reason: `Hybrid MoE: ${hotVramMB} MB hot attention/KV in VRAM + ${coldRamMB} MB sparse experts in DDR5 (${ramHeadroomAfterMB} MB DDR5 headroom retained).`,
          recommendations: []
        };
      }

      const vramOverrun = Math.max(0, hotVramMB - vramCeilingMB);
      const ramOverrun = Math.max(0, MIN_DDR5_HEADROOM_MB - ramHeadroomAfterMB);
      const overrunMB = Math.max(1, vramOverrun, ramOverrun);

      recommendations.push('Switch to a pure-VRAM 4B vision model such as qwen3-vl:4b or gemma3:4b.');
      if (numCtx > 4096) {
        recommendations.push('Lower num_ctx from 8192 to 4096 to reclaim KV cache memory.');
      }
      if (ramOverrun > 0) {
        recommendations.push(`Close memory-heavy background apps to restore at least ${ramOverrun} MB of DDR5 headroom.`);
      }

      return {
        status: 'red',
        modeLabel: 'Spillover / SSD Paging Risk',
        blocked: !override,
        overrideApplied: override,
        numCtx,
        modelWeightMB,
        mmprojMB,
        kvCacheMB,
        totalEstimatedMB,
        hotVramMB,
        coldRamMB,
        vramCeilingMB,
        ramHeadroomAfterMB,
        overrunMB,
        reason:
          ramOverrun > vramOverrun
            ? `MoE offload would breach the 2.5 GB DDR5 safety floor by ${ramOverrun} MB (SSD paging risk).`
            : `Hot MoE layers + KV cache exceed VRAM ceiling (${vramCeilingMB} MB) by ${vramOverrun} MB.`,
        recommendations
      };
    }

    // Dense model exceeding discrete VRAM ceiling -> RED (never silently spill dense models to DDR5)
    const overrunMB = Math.max(1, totalEstimatedMB - vramCeilingMB);
    recommendations.push('Use a lighter 4B vision quantization (e.g., qwen3-vl:4b or gemma3:4b) that stays under 5.0 GB VRAM.');
    if (numCtx > 4096) {
      recommendations.push('Lower num_ctx from 8192 to 4096 to reduce KV cache footprint.');
    }

    return {
      status: 'red',
      modeLabel: 'Spillover / SSD Paging Risk',
      blocked: !override,
      overrideApplied: override,
      numCtx,
      modelWeightMB,
      mmprojMB,
      kvCacheMB,
      totalEstimatedMB,
      hotVramMB: totalEstimatedMB,
      coldRamMB: 0,
      vramCeilingMB,
      ramHeadroomAfterMB: telemetry.ramFreeMB,
      overrunMB,
      reason: `Dense model requires ${totalEstimatedMB} MB but safe VRAM ceiling is ${vramCeilingMB} MB (+${overrunMB} MB overrun; dense DDR5 spillover disabled).`,
      recommendations
    };
  }

  // Fallback for Apple Silicon Unified Memory or Integrated / CPU-only hosts
  const usableRamBudgetMB = Math.max(0, telemetry.ramFreeMB - MIN_DDR5_HEADROOM_MB);
  const ramHeadroomAfterMB = telemetry.ramFreeMB - totalEstimatedMB;

  if (totalEstimatedMB <= usableRamBudgetMB) {
    const isAppleSilicon = telemetry.gpuVendor === 'apple-silicon';
    return {
      status: isAppleSilicon ? 'green' : 'amber',
      modeLabel: isAppleSilicon ? 'Unified Memory' : 'System RAM',
      blocked: false,
      overrideApplied: false,
      numCtx,
      modelWeightMB,
      mmprojMB,
      kvCacheMB,
      totalEstimatedMB,
      hotVramMB: 0,
      coldRamMB: totalEstimatedMB,
      vramCeilingMB: null,
      ramHeadroomAfterMB,
      overrunMB: 0,
      reason: isAppleSilicon
        ? `Fits in Apple Silicon unified memory (${totalEstimatedMB} MB; ${ramHeadroomAfterMB} MB headroom left).`
        : `No discrete NVIDIA VRAM detected. Fits in system RAM (${totalEstimatedMB} MB) while preserving ${ramHeadroomAfterMB} MB headroom.`,
      recommendations: []
    };
  }

  const overrunMB = Math.max(1, totalEstimatedMB - usableRamBudgetMB);
  recommendations.push('Select a lighter 4B Q4_K_M quantization (e.g., qwen3-vl:4b or gemma3:4b).');
  if (numCtx > 4096) {
    recommendations.push('Reduce num_ctx to 4096 to cut KV cache RAM usage.');
  }

  return {
    status: 'red',
    modeLabel: 'Spillover / SSD Paging Risk',
    blocked: !override,
    overrideApplied: override,
    numCtx,
    modelWeightMB,
    mmprojMB,
    kvCacheMB,
    totalEstimatedMB,
    hotVramMB: 0,
    coldRamMB: totalEstimatedMB,
    vramCeilingMB: null,
    ramHeadroomAfterMB,
    overrunMB,
    reason: `Requires ${totalEstimatedMB} MB RAM, exceeding safe budget (${usableRamBudgetMB} MB) by ${overrunMB} MB and breaching the 2.5 GB OS headroom floor.`,
    recommendations
  };
}
