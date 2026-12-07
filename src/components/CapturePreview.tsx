import React, { useEffect, useRef, useState } from 'react';
import type { CapturePreviewData } from '../types';

export interface ColorOverrideMap {
  [originalHexAndRole: string]: {
    from: string;
    to: string;
    role: string;
  };
}

interface CapturePreviewProps {
  capture: CapturePreviewData | null;
  colorOverrides: ColorOverrideMap;
  onChangeColorOverride: (key: string, from: string, to: string, role: string) => void;
  onResetColorOverride: (key: string) => void;
  changeNotes: string;
  onChangeNotes: (val: string) => void;
  canReforgeWithAi: boolean;
  isRunning: boolean;
  onApplyQuickOverrides: () => void;
  onReforgeWithAi: () => void;
}

export const CapturePreview: React.FC<CapturePreviewProps> = ({
  capture,
  colorOverrides,
  onChangeColorOverride,
  onResetColorOverride,
  changeNotes,
  onChangeNotes,
  canReforgeWithAi,
  isRunning,
  onApplyQuickOverrides,
  onReforgeWithAi
}) => {
  const [drawerTab, setDrawerTab] = useState<'none' | 'screenshot' | 'dom'>('none');
  const [editingSwatchKey, setEditingSwatchKey] = useState<string | null>(null);
  const [copiedHex, setCopiedHex] = useState<string | null>(null);
  const swatchContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!editingSwatchKey) return;
    const onDocDown = (e: MouseEvent) => {
      if (swatchContainerRef.current && !swatchContainerRef.current.contains(e.target as Node)) {
        setEditingSwatchKey(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEditingSwatchKey(null);
    };
    document.addEventListener('mousedown', onDocDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [editingSwatchKey]);

  if (!capture) return null;

  // Deduplicate strictly by hex (preferring background > accent > surface > text > border)
  const rolePriority: Record<string, number> = {
    background: 0,
    accent: 1,
    surface: 2,
    text: 3,
    border: 4
  };
  const uniqueByHex = new Map<string, (typeof capture.designTokens.colors)[number]>();
  for (const c of capture.designTokens.colors) {
    const existing = uniqueByHex.get(c.hex);
    if (!existing || (rolePriority[c.role] ?? 9) < (rolePriority[existing.role] ?? 9)) {
      uniqueByHex.set(c.hex, c);
    }
  }
  const uniqueColors = Array.from(uniqueByHex.values()).slice(0, 6);

  const motion = capture.designTokens.motion;
  const hasCustomizations =
    Object.keys(colorOverrides).length > 0 || changeNotes.trim().length > 0;

  const handleCopyHex = async (hex: string) => {
    try {
      await navigator.clipboard.writeText(hex);
      setCopiedHex(hex);
      setTimeout(() => setCopiedHex((curr) => (curr === hex ? null : curr)), 1100);
    } catch {
      // ignore
    }
  };

  return (
    <section className="w-full max-w-4xl mx-auto rounded-xl border border-[#1F2937] bg-[#111722] overflow-hidden">
      {/* Compact Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1F2937] px-4 py-3">
        <div className="flex items-center gap-3 min-w-0">
          {capture.screenshotDataUrl && (
            <button
              type="button"
              onClick={() => setDrawerTab((t) => (t === 'screenshot' ? 'none' : 'screenshot'))}
              title="Toggle full multi-scroll visual capture"
              className="h-10 w-16 shrink-0 overflow-hidden rounded-md border border-[#263244] bg-[#0B0F14] hover:border-sky-400 transition-colors cursor-pointer"
            >
              <img
                src={capture.screenshotDataUrl}
                alt={`Capture of ${capture.domain}`}
                className="h-full w-full object-cover object-top"
              />
            </button>
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-sm font-semibold text-slate-100">{capture.domain}</h2>
              {capture.airlockDestroyed && (
                <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                  Airlock Destroyed
                </span>
              )}
              {motion && (
                <span className="font-mono-code text-[11px] text-slate-400">
                  {motion.scrollStopsCaptured} scroll stop{motion.scrollStopsCaptured > 1 ? 's' : ''} · {motion.pageHeightPx}px
                </span>
              )}
            </div>
            <p className="truncate text-xs text-slate-400">{capture.title}</p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setDrawerTab((t) => (t === 'screenshot' ? 'none' : 'screenshot'))}
            className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
              drawerTab === 'screenshot'
                ? 'border-sky-500/40 bg-sky-500/10 text-sky-300'
                : 'border-[#1F2937] bg-[#0B0F14] text-slate-300 hover:border-slate-600'
            }`}
          >
            {drawerTab === 'screenshot' ? 'Hide Capture' : 'View Scroll Capture'}
          </button>
          <button
            type="button"
            onClick={() => setDrawerTab((t) => (t === 'dom' ? 'none' : 'dom'))}
            className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
              drawerTab === 'dom'
                ? 'border-sky-500/40 bg-sky-500/10 text-sky-300'
                : 'border-[#1F2937] bg-[#0B0F14] text-slate-300 hover:border-slate-600'
            }`}
          >
            DOM ({capture.domTokensEst} tok)
          </button>
        </div>
      </div>

      {/* Expandable Screenshot / DOM Drawer */}
      {drawerTab === 'screenshot' && capture.screenshotDataUrl && (
        <div className="border-b border-[#1F2937] bg-[#080B0F] p-4 max-h-[420px] overflow-y-auto">
          <img
            src={capture.screenshotDataUrl}
            alt={`Multi-scroll capture of ${capture.domain}`}
            className="mx-auto w-full max-w-3xl rounded-lg border border-[#1F2937]"
          />
        </div>
      )}

      {drawerTab === 'dom' && (
        <div className="border-b border-[#1F2937] bg-[#090D12] p-4 max-h-[320px] overflow-y-auto">
          <pre className="font-mono-code text-[11.5px] leading-relaxed text-slate-300 overflow-x-auto">
            <code>{capture.domSkeleton}</code>
          </pre>
        </div>
      )}

      {/* Center Report: Detected Colors + Animations/Transitions + Agent Change Instructions */}
      <div className="p-4 space-y-4">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {/* Colors Detected (Click to Customize) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Colors Used (Click to Customize)
              </span>
              {Object.keys(colorOverrides).length > 0 && (
                <span className="text-[10px] text-sky-400">
                  {Object.keys(colorOverrides).length} customized
                </span>
              )}
            </div>

            <div ref={swatchContainerRef} className="flex flex-wrap gap-1.5">
              {uniqueColors.map((token) => {
                const key = `${token.hex}|${token.role}`;
                const override = colorOverrides[key];
                const displayHex = override ? override.to : token.hex;
                const isEditing = editingSwatchKey === key;

                return (
                  <div key={key} className="relative">
                    <button
                      type="button"
                      onClick={() => setEditingSwatchKey(isEditing ? null : key)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        handleCopyHex(displayHex);
                      }}
                      title={`Role: ${token.role} · Click to customize or right-click to copy`}
                      className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 text-left transition-colors cursor-pointer ${
                        override
                          ? 'border-sky-500/50 bg-sky-500/10'
                          : 'border-[#1F2937] bg-[#0B0F14] hover:border-slate-600'
                      }`}
                    >
                      <span
                        className="h-4 w-4 shrink-0 rounded border border-white/15"
                        style={{ backgroundColor: displayHex }}
                      />
                      <div>
                        <div className="font-mono-code text-[11px] text-slate-200">
                          {copiedHex === displayHex ? 'Copied' : displayHex}
                        </div>
                        <div className="text-[9px] uppercase text-slate-400">
                          {override ? `${token.role} (was ${token.hex})` : token.role}
                        </div>
                      </div>
                    </button>

                    {isEditing && (
                      <div className="absolute left-0 top-full z-40 mt-1.5 flex items-center gap-2 rounded-lg border border-[#263244] bg-[#0E141D] p-2 shadow-2xl">
                        <input
                          type="color"
                          value={displayHex}
                          onChange={(e) =>
                            onChangeColorOverride(key, token.hex, e.target.value.toUpperCase(), token.role)
                          }
                          aria-label={`Pick color for ${token.role}`}
                          className="h-7 w-7 cursor-pointer rounded border-0 bg-transparent p-0"
                        />
                        <input
                          type="text"
                          value={displayHex}
                          onChange={(e) =>
                            onChangeColorOverride(key, token.hex, e.target.value.toUpperCase(), token.role)
                          }
                          className="w-20 rounded border border-[#1F2937] bg-[#0B0F14] px-1.5 py-1 font-mono-code text-xs text-slate-100"
                        />
                        {override && (
                          <button
                            type="button"
                            onClick={() => {
                              onResetColorOverride(key);
                              setEditingSwatchKey(null);
                            }}
                            className="text-[11px] text-slate-400 hover:text-white cursor-pointer"
                          >
                            Reset
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setEditingSwatchKey(null)}
                          className="text-[11px] text-sky-400 hover:text-sky-300 cursor-pointer"
                        >
                          Done
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Motion, Animations & Transitions Summary */}
          <div className="space-y-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Animations, Transitions &amp; Typography
            </span>
            <div className="rounded-lg border border-[#1F2937] bg-[#0B0F14] p-2.5 text-xs space-y-1.5">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-300">
                <span>
                  <strong className="text-slate-400 font-medium">Fonts:</strong>{' '}
                  {capture.designTokens.fontFamilies[0] || 'System UI'}
                </span>
                {motion && (
                  <span>
                    <strong className="text-slate-400 font-medium">Scroll:</strong>{' '}
                    {motion.scrollBehavior}
                    {motion.scrollRevealsCount > 0 ? ` (${motion.scrollRevealsCount} reveals)` : ''}
                  </span>
                )}
              </div>

              {motion && motion.transitions.length > 0 ? (
                <div className="text-[11px] text-slate-400 truncate" title={motion.transitions.map((t) => `${t.sampleTag}: ${t.property} ${t.duration} ${t.timingFunction}`).join('\n')}>
                  <strong className="text-slate-300 font-medium">Transitions:</strong>{' '}
                  {motion.transitions
                    .slice(0, 3)
                    .map((t) => `${t.property} (${t.duration})`)
                    .join(' · ')}
                </div>
              ) : (
                <div className="text-[11px] text-slate-500">
                  Transitions: standard instant / minimal state shifts
                </div>
              )}

              {motion && (motion.keyframes.length > 0 || motion.hoverEffects.length > 0) && (
                <div className="text-[11px] text-slate-400 truncate">
                  <strong className="text-slate-300 font-medium">Motion:</strong>{' '}
                  {motion.keyframes.length > 0 && `@keyframes ${motion.keyframes.slice(0, 3).join(', ')}`}
                  {motion.keyframes.length > 0 && motion.hoverEffects.length > 0 ? ' · ' : ''}
                  {motion.hoverEffects.length > 0 && `${motion.hoverEffects.length} :hover effects`}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Interactive Agent Customization Prompt Bar */}
        <div className="border-t border-[#1F2937] pt-3">
          <label
            htmlFor="agent-change-notes"
            className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-slate-400"
          >
            What changes do you want for the agent building this site?
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              id="agent-change-notes"
              type="text"
              value={changeNotes}
              onChange={(e) => onChangeNotes(e.target.value)}
              disabled={isRunning}
              placeholder="e.g. Use dark OLED mode, keep sticky navbar with blur, add smooth 200ms hover lift..."
              className="flex-1 min-w-[240px] rounded-lg border border-[#1F2937] bg-[#0B0F14] px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
            />
            <button
              type="button"
              disabled={!hasCustomizations || isRunning}
              onClick={onApplyQuickOverrides}
              className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors cursor-pointer disabled:cursor-not-allowed ${
                hasCustomizations && !isRunning
                  ? 'border-slate-600 bg-[#0B0F14] text-slate-100 hover:border-slate-400 hover:text-white'
                  : 'border-[#1F2937] bg-[#0B0F14] text-slate-500 opacity-50'
              }`}
              title="Inject color swaps and requested changes directly into the prompt immediately"
            >
              Update Prompt
            </button>
            <button
              type="button"
              disabled={!hasCustomizations || !canReforgeWithAi || isRunning}
              onClick={onReforgeWithAi}
              className={`rounded-lg px-3 py-2 text-xs font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed ${
                hasCustomizations && canReforgeWithAi && !isRunning
                  ? 'bg-sky-500 text-slate-950 hover:bg-sky-400'
                  : 'border border-[#1F2937] bg-[#0B0F14] text-slate-500 opacity-50'
              }`}
              title="Re-run the local vision LLM with your color swaps & requested changes"
            >
              Re-forge with AI
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};
