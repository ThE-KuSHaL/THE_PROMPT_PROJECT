import React, { useState } from 'react';
import type { CapturePreviewData } from '../types';

interface CapturePreviewProps {
  capture: CapturePreviewData | null;
  isScraping: boolean;
}

export const CapturePreview: React.FC<CapturePreviewProps> = ({ capture, isScraping }) => {
  const [activeTab, setActiveTab] = useState<'visual' | 'dom'>('visual');
  const [copiedHex, setCopiedHex] = useState<string | null>(null);
  const [zoomed, setZoomed] = useState(false);

  const handleCopyHex = async (hex: string) => {
    try {
      await navigator.clipboard.writeText(hex);
      setCopiedHex(hex);
      setTimeout(() => setCopiedHex((curr) => (curr === hex ? null : curr)), 1200);
    } catch {
      // ignore clipboard errors
    }
  };

  if (!capture) {
    return (
      <section className="flex h-full flex-col justify-center bg-[#0B0F14] p-6">
        <div className="mx-auto max-w-md rounded-xl border border-[#1F2937] bg-[#121821] p-5">
          <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-sky-400">
            <span className={`h-2 w-2 rounded-full ${isScraping ? 'animate-ping bg-sky-400' : 'bg-sky-500'}`} />
            {isScraping ? 'Airlock Active — Capturing 1280x800 Viewport' : 'Airlock Capture Pane'}
          </div>
          <p className="text-xs leading-relaxed text-slate-400">
            Enter any public <code className="font-mono-code text-slate-300">http(s)://</code> URL above to
            capture a 1280×800 Chromium screenshot, computed CSS tokens, and pruned DOM skeleton—then immediately
            destroy the browser window before local vision inference begins.
          </p>
          <div className="mt-4 grid grid-cols-2 gap-2 text-[11px] text-slate-400">
            <div className="rounded border border-[#1F2937] bg-[#0B0F14] p-2.5">
              <div className="font-semibold text-slate-200">Zero Memory Overlap</div>
              <div className="mt-0.5 text-slate-500">Scraper destroyed before weights load</div>
            </div>
            <div className="rounded border border-[#1F2937] bg-[#0B0F14] p-2.5">
              <div className="font-semibold text-slate-200">SSRF &amp; Bot Guarded</div>
              <div className="mt-0.5 text-slate-500">Blocks loopback, LAN IPs &amp; CAPTCHAs</div>
            </div>
          </div>
        </div>
      </section>
    );
  }

  const uniqueColors = capture.designTokens.colors.reduce<typeof capture.designTokens.colors>((acc, c) => {
    if (!acc.some((item) => item.hex === c.hex)) {
      acc.push(c);
    }
    return acc;
  }, []);

  return (
    <section className="flex h-full flex-col overflow-hidden bg-[#0B0F14]">
      {/* Pane Header */}
      <div className="flex items-center justify-between gap-2 border-b border-[#1F2937] bg-[#121821] px-4 py-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="truncate text-xs font-semibold text-slate-100">{capture.domain}</h2>
            {capture.airlockDestroyed && (
              <span className="rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                Airlock Destroyed
              </span>
            )}
          </div>
          <p className="truncate text-[11px] text-slate-400">{capture.title}</p>
        </div>

        <div className="flex items-center gap-2">
          <span
            className="rounded border border-[#1F2937] bg-[#0B0F14] px-2 py-0.5 font-mono-code text-[11px] text-slate-300 tabular-nums"
            title="Pruned semantic DOM size sent to LLM"
          >
            {capture.domTokensEst.toLocaleString()} tok ({capture.domChars.toLocaleString()} ch)
          </span>

          <div className="flex rounded-md border border-[#1F2937] bg-[#0B0F14] p-0.5">
            <button
              type="button"
              onClick={() => setActiveTab('visual')}
              className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                activeTab === 'visual' ? 'bg-[#1D2838] text-sky-300' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Tokens &amp; Preview
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('dom')}
              className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                activeTab === 'dom' ? 'bg-[#1D2838] text-sky-300' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              DOM Skeleton
            </button>
          </div>
        </div>
      </div>

      {/* Pane Content */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {activeTab === 'visual' ? (
          <>
            {/* Screenshot Preview */}
            <div className="overflow-hidden rounded-lg border border-[#1F2937] bg-[#121821]">
              <div className="flex items-center justify-between border-b border-[#1F2937] px-3 py-1.5 text-[11px] text-slate-400">
                <span>1280×800 Viewport Capture (JPEG q82)</span>
                <button
                  type="button"
                  onClick={() => setZoomed((z) => !z)}
                  className="text-sky-400 hover:text-sky-300"
                >
                  {zoomed ? 'Fit' : 'Expand'}
                </button>
              </div>
              {capture.screenshotDataUrl ? (
                <div className="bg-[#080B0F] p-2">
                  <img
                    src={capture.screenshotDataUrl}
                    alt={`Screenshot of ${capture.domain}`}
                    onClick={() => setZoomed((z) => !z)}
                    className={`w-full cursor-pointer rounded border border-[#1F2937] object-contain transition-all ${
                      zoomed ? 'max-h-none' : 'max-h-[300px]'
                    }`}
                  />
                </div>
              ) : (
                <div className="p-6 text-center text-xs text-slate-500">Screenshot unavailable</div>
              )}
            </div>

            {/* Color Swatches */}
            <div className="rounded-lg border border-[#1F2937] bg-[#121821] p-3">
              <div className="mb-2.5 flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Extracted Color Palette
                </h3>
                <span className="text-[11px] text-slate-500">Click swatch to copy hex</span>
              </div>

              {uniqueColors.length === 0 ? (
                <p className="text-xs text-slate-500">No computed colors extracted.</p>
              ) : (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {uniqueColors.slice(0, 12).map((token) => (
                    <button
                      key={`${token.hex}-${token.role}`}
                      type="button"
                      onClick={() => handleCopyHex(token.hex)}
                      className="flex items-center gap-2 rounded-md border border-[#1F2937] bg-[#0B0F14] px-2 py-1.5 text-left hover:border-slate-600 transition-colors"
                    >
                      <span
                        className="h-5 w-5 shrink-0 rounded border border-white/15"
                        style={{ backgroundColor: token.hex }}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="font-mono-code text-[11px] font-medium text-slate-100">
                          {copiedHex === token.hex ? 'Copied!' : token.hex}
                        </div>
                        <div className="text-[10px] uppercase tracking-wide text-slate-500">
                          {token.role}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Typography & Radii */}
            <div className="rounded-lg border border-[#1F2937] bg-[#121821] p-3 space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                Typography &amp; Surface Tokens
              </h3>

              <div className="space-y-1.5">
                <div className="text-[11px] text-slate-500">Font Families</div>
                <div className="flex flex-wrap gap-1.5">
                  {capture.designTokens.fontFamilies.length > 0 ? (
                    capture.designTokens.fontFamilies.map((font, idx) => (
                      <span
                        key={idx}
                        className="rounded border border-[#1F2937] bg-[#0B0F14] px-2 py-1 font-mono-code text-[11px] text-slate-200"
                      >
                        {font}
                      </span>
                    ))
                  ) : (
                    <span className="text-xs text-slate-500">System default stack</span>
                  )}
                </div>
              </div>

              {capture.designTokens.typographyScale.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[11px] text-slate-500">Type Scale</div>
                  <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                    {capture.designTokens.typographyScale.map((entry, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between rounded border border-[#1F2937] bg-[#0B0F14] px-2.5 py-1 text-[11px]"
                      >
                        <span className="font-mono-code font-semibold text-sky-300">{entry.tag}</span>
                        <span className="font-mono-code text-slate-300">
                          {entry.fontSize} / {entry.fontWeight}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {capture.designTokens.borderRadii.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-slate-500 mr-1">Radii:</span>
                  {capture.designTokens.borderRadii.map((r, idx) => (
                    <span
                      key={idx}
                      className="rounded border border-[#1F2937] bg-[#0B0F14] px-1.5 py-0.5 font-mono-code text-[11px] text-slate-300"
                    >
                      {r}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="overflow-hidden rounded-lg border border-[#1F2937] bg-[#090D12]">
            <div className="border-b border-[#1F2937] bg-[#121821] px-3 py-1.5 font-mono-code text-[11px] text-slate-400">
              dom-skeleton.html · {capture.domTokensEst.toLocaleString()} est tokens · {capture.domChars.toLocaleString()} chars
            </div>
            <pre className="overflow-x-auto p-3 font-mono-code text-[12px] leading-relaxed text-slate-200">
              <code>{capture.domSkeleton}</code>
            </pre>
          </div>
        )}
      </div>
    </section>
  );
};
