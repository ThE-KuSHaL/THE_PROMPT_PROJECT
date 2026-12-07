import type {
  DesignTokens,
  DiscoveredModel,
  GenerationMode,
  TargetFramework,
  UserPromptCustomization
} from '../types';

export interface LlmRunInput {
  model: DiscoveredModel;
  framework: TargetFramework;
  mode: GenerationMode;
  numCtx: number;
  url: string;
  designTokens: DesignTokens;
  domSkeleton: string;
  screenshotBase64?: string;
  customization?: UserPromptCustomization;
  signal?: AbortSignal;
  onPassChange?: (pass: 1 | 2, statusMessage: string) => void;
  onToken?: (chunk: string, fullText: string, pass: 1 | 2) => void;
}

export interface LlmRunOutput {
  promptMarkdown: string;
  intermediateSpecJson?: string;
  mode: GenerationMode;
}

interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  text: string;
  imageBase64?: string;
}

function getFrameworkGuidance(framework: TargetFramework): string {
  switch (framework) {
    case 'React + Tailwind':
      return [
        '- Target Stack: React 19 + TypeScript + Tailwind CSS.',
        '- Specify clean modular React functional components, typed props, Tailwind utility class patterns, and CSS variable tokens in `index.css`.'
      ].join('\n');
    case 'Next.js + shadcn/ui':
      return [
        '- Target Stack: Next.js App Router + TypeScript + Tailwind CSS + shadcn/ui.',
        '- Specify Server vs Client Components (`"use client"` only where interactivity demands), shadcn/ui primitives (`Button`, `Card`, `Badge`, `Sheet`, `Tabs`, `Input`), and `tailwind.config` / CSS variables.'
      ].join('\n');
    case 'HTML + CSS + Vanilla JS':
      return [
        '- Target Stack: Semantic HTML5 + Modern CSS (custom properties, Grid, Flexbox) + Vanilla ES Modules JS.',
        '- Specify zero-framework DOM structure, `:root` design token variables, responsive `@media` breakpoints, and lightweight event delegation for interactive states.'
      ].join('\n');
  }
}

function formatCustomizationBlock(customization?: UserPromptCustomization): string {
  if (!customization) return '';
  const parts: string[] = [];
  if (customization.colorOverrides && customization.colorOverrides.length > 0) {
    parts.push(
      'User Color Swaps (MUST apply these instead of original extracted hexes):',
      ...customization.colorOverrides.map(
        (c) => `- Replace ${c.role} color ${c.from} with ${c.to}`
      )
    );
  }
  if (customization.changeNotes && customization.changeNotes.trim()) {
    parts.push(`User Requested Design Changes:\n${customization.changeNotes.trim()}`);
  }
  return parts.length > 0 ? `\n\n### Requested Customizations\n${parts.join('\n')}` : '';
}

export function buildSinglePassMessages(input: {
  framework: TargetFramework;
  url: string;
  designTokens: DesignTokens;
  domSkeleton: string;
  isVision: boolean;
  screenshotBase64?: string;
  customization?: UserPromptCustomization;
}): ChatMessage[] {
  const systemPrompt = [
    'You are a Principal Frontend Architect. Convert the captured web page evidence (multi-scroll screenshot, computed colors/typography, motion/animation telemetry, and pruned DOM) into a concrete, self-contained, copy-pasteable engineering prompt that a coding agent can execute immediately.',
    '',
    'Target Stack Requirements:',
    getFrameworkGuidance(input.framework),
    '',
    'Strict Output Rules:',
    '1. Output clean, structured Markdown ONLY (no conversational preamble or meta commentary).',
    '2. Include these exact sections:',
    '   - `## 1. Visual Hierarchy & Layout Architecture` (overall grid/flex geometry, proportions, spacing cadence, top-to-bottom section breakdown)',
    '   - `## 2. Design System & Exact Tokens` (palette hexes mapped to background/surface/text/accent/border, font families, type scale sizes/weights, radii, shadows; honor any User Color Swaps)',
    '   - `## 3. Motion, Transitions & Scroll Choreography` (exact CSS transitions, `@keyframes` animations, hover micro-interactions, and scroll-reveal behaviors observed)',
    '   - `## 4. Component Breakdown & File Structure` (exact components/modules for the target stack)',
    '   - `## 5. Responsive Breakpoints & Interactive States` (mobile <640px, tablet 768px, desktop 1280px+ shifts, focus/active/drawer states)',
    '   - `## 6. Placeholder Content & Implementation Directives` (concrete build constraints and any User Requested Design Changes)',
    '3. IP & Copyright Safety: Replace all proprietary brand names, logos, taglines, and marketing copy with neutral placeholder branding and domain-analogous sample copy (e.g., "Acme Cloud", placeholder metrics). Never instruct copying copyrighted text or SVG logos verbatim.',
    '4. Ground every color hex, font stack, transition, layout column count, and UI section strictly in the provided screenshot, computed tokens, motion telemetry, and DOM skeleton.'
  ].join('\n');

  const scrollStops = input.designTokens.motion?.scrollStopsCaptured ?? 1;
  const visionNote = input.isVision
    ? scrollStops > 1
      ? `Attached: vertical stitched multi-scroll capture (${scrollStops} viewport stops from Top Hero -> Mid Sections -> Lower/Footer).`
      : 'Attached: full-viewport desktop screenshot (1280x800).'
    : 'NOTE: Text-only model active (no screenshot attached). Rely closely on computed design tokens, motion telemetry, and DOM skeleton.';

  const userText = [
    `Reference URL domain context: ${new URL(input.url).hostname}`,
    visionNote,
    '',
    '### Computed Design Tokens & Motion Telemetry (`design-tokens.json`)',
    '```json',
    JSON.stringify(input.designTokens, null, 2),
    '```',
    '',
    '### Pruned Semantic DOM Skeleton (`dom-skeleton.html`)',
    '```html',
    input.domSkeleton,
    '```',
    formatCustomizationBlock(input.customization),
    '',
    `Produce the complete engineering build prompt targeting **${input.framework}**.`
  ].join('\n');

  return [
    { role: 'system', text: systemPrompt },
    {
      role: 'user',
      text: userText,
      imageBase64: input.isVision ? input.screenshotBase64 : undefined
    }
  ];
}

export function buildTwoPassSpecMessages(input: {
  url: string;
  designTokens: DesignTokens;
  domSkeleton: string;
  isVision: boolean;
  screenshotBase64?: string;
  customization?: UserPromptCustomization;
}): ChatMessage[] {
  const systemPrompt = [
    'You are a Principal UI Systems Analyst. Extract a compact, strictly factual JSON UI specification from the webpage multi-scroll screenshot, computed tokens, motion telemetry, and DOM skeleton.',
    'Respond with valid JSON ONLY (no markdown prose outside JSON). Replace proprietary brand names/copy with neutral placeholder descriptions.',
    'Required JSON keys: { "layoutModel", "colorTokens", "typography", "radiiAndShadows", "motionAndTransitions": { "scrollBehavior", "transitions", "animations", "hoverStates", "scrollReveals" }, "sections": [{ "name", "layout", "elements", "spacing" }], "navigation", "responsiveBehavior", "recommendedComponents" }.'
  ].join('\n');

  const userText = [
    `Reference host: ${new URL(input.url).hostname}`,
    input.isVision
      ? 'Multi-scroll desktop screenshot attached.'
      : 'No image attached (text-only model). Infer layout from tokens + DOM skeleton.',
    '',
    'Computed Design Tokens & Motion:',
    JSON.stringify(input.designTokens),
    '',
    'DOM Skeleton:',
    input.domSkeleton,
    formatCustomizationBlock(input.customization)
  ].join('\n');

  return [
    { role: 'system', text: systemPrompt },
    {
      role: 'user',
      text: userText,
      imageBase64: input.isVision ? input.screenshotBase64 : undefined
    }
  ];
}

export function buildTwoPassPromptMessages(input: {
  framework: TargetFramework;
  specJson: string;
  designTokens: DesignTokens;
  customization?: UserPromptCustomization;
}): ChatMessage[] {
  const systemPrompt = [
    'You are a Principal Frontend Architect. Convert the structured UI Specification JSON, computed design tokens, and motion telemetry into a thorough, copy-pasteable engineering prompt.',
    '',
    getFrameworkGuidance(input.framework),
    '',
    'Required Markdown sections:',
    '- `## 1. Visual Hierarchy & Layout Architecture`',
    '- `## 2. Design System & Exact Tokens`',
    '- `## 3. Motion, Transitions & Scroll Choreography`',
    '- `## 4. Component Breakdown & File Structure`',
    '- `## 5. Responsive Breakpoints & Interactive States`',
    '- `## 6. Placeholder Content & Implementation Directives`',
    'Ensure zero proprietary brand names or copyrighted copy are preserved; use neutral placeholders and honor any User Color Swaps / Design Changes.'
  ].join('\n');

  const userText = [
    `Target Framework: ${input.framework}`,
    '',
    '### Extracted UI Specification (Pass 1)',
    '```json',
    input.specJson,
    '```',
    '',
    '### Exact Color, Typography & Motion Tokens',
    '```json',
    JSON.stringify(
      {
        colors: input.designTokens.colors,
        fontFamilies: input.designTokens.fontFamilies,
        typographyScale: input.designTokens.typographyScale,
        borderRadii: input.designTokens.borderRadii,
        boxShadows: input.designTokens.boxShadows,
        motion: input.designTokens.motion
      },
      null,
      2
    ),
    '```',
    formatCustomizationBlock(input.customization),
    '',
    'Write the complete frontend engineering prompt in Markdown.'
  ].join('\n');

  return [
    { role: 'system', text: systemPrompt },
    { role: 'user', text: userText }
  ];
}

async function unloadOllamaModel(baseUrl: string, modelId: string): Promise<void> {
  try {
    await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: modelId,
        messages: [],
        keep_alive: 0,
        stream: false
      }),
      signal: AbortSignal.timeout(2500)
    });
  } catch {
    // Best-effort VRAM unload
  }
}

async function streamOllamaChat(params: {
  baseUrl: string;
  modelId: string;
  messages: ChatMessage[];
  numCtx: number;
  keepAlive: string | number;
  signal?: AbortSignal;
  onToken?: (chunk: string, fullText: string) => void;
}): Promise<string> {
  const ollamaMessages = params.messages.map((msg) => {
    const out: { role: string; content: string; images?: string[] } = {
      role: msg.role,
      content: msg.text
    };
    if (msg.imageBase64) {
      out.images = [msg.imageBase64];
    }
    return out;
  });

  const response = await fetch(`${params.baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: params.signal,
    body: JSON.stringify({
      model: params.modelId,
      messages: ollamaMessages,
      stream: true,
      keep_alive: params.keepAlive,
      options: {
        num_ctx: params.numCtx,
        temperature: 0.2
      }
    })
  });

  if (!response.ok || !response.body) {
    const errBody = await response.text().catch(() => '');
    throw new Error(`Ollama /api/chat failed (${response.status}): ${errBody || response.statusText}`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let fullText = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let newlineIdx: number;
    while ((newlineIdx = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, newlineIdx).trim();
      buffer = buffer.slice(newlineIdx + 1);
      if (!line) continue;

      const parsed = JSON.parse(line) as {
        error?: string;
        message?: { content?: string };
        done?: boolean;
      };

      if (parsed.error) {
        throw new Error(`Ollama inference error: ${parsed.error}`);
      }
      const chunk = parsed.message?.content ?? '';
      if (chunk) {
        fullText += chunk;
        params.onToken?.(chunk, fullText);
      }
    }
  }

  if (buffer.trim()) {
    try {
      const parsed = JSON.parse(buffer.trim()) as { message?: { content?: string } };
      const chunk = parsed.message?.content ?? '';
      if (chunk) {
        fullText += chunk;
        params.onToken?.(chunk, fullText);
      }
    } catch {
      // ignore trailing incomplete fragment
    }
  }

  return fullText.trim();
}

async function streamOpenAiCompatChat(params: {
  baseUrl: string;
  modelId: string;
  messages: ChatMessage[];
  signal?: AbortSignal;
  onToken?: (chunk: string, fullText: string) => void;
}): Promise<string> {
  const openAiMessages = params.messages.map((msg) => {
    if (msg.imageBase64) {
      return {
        role: msg.role,
        content: [
          { type: 'text', text: msg.text },
          {
            type: 'image_url',
            image_url: { url: `data:image/jpeg;base64,${msg.imageBase64}` }
          }
        ]
      };
    }
    return {
      role: msg.role,
      content: msg.text
    };
  });

  const response = await fetch(`${params.baseUrl}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: params.signal,
    body: JSON.stringify({
      model: params.modelId,
      messages: openAiMessages,
      stream: true,
      temperature: 0.2,
      max_tokens: 3072
    })
  });

  if (!response.ok || !response.body) {
    const errBody = await response.text().catch(() => '');
    throw new Error(`OpenAI-compatible endpoint failed (${response.status}): ${errBody || response.statusText}`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let fullText = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let newlineIdx: number;
    while ((newlineIdx = buffer.indexOf('\n')) !== -1) {
      const rawLine = buffer.slice(0, newlineIdx).trim();
      buffer = buffer.slice(newlineIdx + 1);
      if (!rawLine || !rawLine.startsWith('data:')) continue;

      const dataStr = rawLine.slice(5).trim();
      if (dataStr === '[DONE]') {
        return fullText.trim();
      }

      const parsed = JSON.parse(dataStr) as {
        error?: { message?: string };
        choices?: Array<{ delta?: { content?: string }; message?: { content?: string } }>;
      };

      if (parsed.error?.message) {
        throw new Error(`LLM stream error: ${parsed.error.message}`);
      }

      const delta = parsed.choices?.[0]?.delta?.content ?? parsed.choices?.[0]?.message?.content ?? '';
      if (delta) {
        fullText += delta;
        params.onToken?.(delta, fullText);
      }
    }
  }

  return fullText.trim();
}

async function runChatCompletion(params: {
  model: DiscoveredModel;
  messages: ChatMessage[];
  numCtx: number;
  keepAlive: string | number;
  signal?: AbortSignal;
  onToken?: (chunk: string, fullText: string) => void;
}): Promise<string> {
  if (params.model.runtime === 'ollama') {
    return streamOllamaChat({
      baseUrl: params.model.baseUrl,
      modelId: params.model.id,
      messages: params.messages,
      numCtx: params.numCtx,
      keepAlive: params.keepAlive,
      signal: params.signal,
      onToken: params.onToken
    });
  }

  return streamOpenAiCompatChat({
    baseUrl: params.model.baseUrl,
    modelId: params.model.id,
    messages: params.messages,
    signal: params.signal,
    onToken: params.onToken
  });
}

export async function generatePromptWithLocalLlm(input: LlmRunInput): Promise<LlmRunOutput> {
  const isOllama = input.model.runtime === 'ollama';

  try {
    if (input.mode === 'single-pass') {
      input.onPassChange?.(1, `Streaming prompt from ${input.model.name} (num_ctx=${input.numCtx})...`);
      const messages = buildSinglePassMessages({
        framework: input.framework,
        url: input.url,
        designTokens: input.designTokens,
        domSkeleton: input.domSkeleton,
        isVision: input.model.isVision,
        screenshotBase64: input.screenshotBase64,
        customization: input.customization
      });

      const promptMarkdown = await runChatCompletion({
        model: input.model,
        messages,
        numCtx: input.numCtx,
        keepAlive: '0', // Immediately unload weights from VRAM when generation completes
        signal: input.signal,
        onToken: (chunk, fullText) => input.onToken?.(chunk, fullText, 1)
      });

      return { promptMarkdown, mode: 'single-pass' };
    }

    // Two-Pass Precision Mode (recommended for 4B vision models)
    input.onPassChange?.(1, `Pass 1/2: Extracting structured JSON UI spec via ${input.model.name}...`);
    const pass1Messages = buildTwoPassSpecMessages({
      url: input.url,
      designTokens: input.designTokens,
      domSkeleton: input.domSkeleton,
      isVision: input.model.isVision,
      screenshotBase64: input.screenshotBase64,
      customization: input.customization
    });

    const specJson = await runChatCompletion({
      model: input.model,
      messages: pass1Messages,
      numCtx: input.numCtx,
      keepAlive: '30s', // Retain weights briefly for Pass 2, then unload with keep_alive="0"
      signal: input.signal,
      onToken: (chunk, fullText) => input.onToken?.(chunk, fullText, 1)
    });

    input.onPassChange?.(2, `Pass 2/2: Forging ${input.framework} prompt from extracted UI spec...`);
    const pass2Messages = buildTwoPassPromptMessages({
      framework: input.framework,
      specJson,
      designTokens: input.designTokens,
      customization: input.customization
    });

    const promptMarkdown = await runChatCompletion({
      model: input.model,
      messages: pass2Messages,
      numCtx: input.numCtx,
      keepAlive: '0', // Immediately unload weights from VRAM after Pass 2 completes
      signal: paramsSafeSignal(input.signal),
      onToken: (chunk, fullText) => input.onToken?.(chunk, fullText, 2)
    });

    return {
      promptMarkdown,
      intermediateSpecJson: specJson,
      mode: 'two-pass'
    };
  } finally {
    // Guarantee VRAM release on Ollama if aborted or errored mid-stream
    if (isOllama && input.signal?.aborted) {
      await unloadOllamaModel(input.model.baseUrl, input.model.id);
    }
  }
}

function paramsSafeSignal(signal?: AbortSignal): AbortSignal | undefined {
  return signal;
}
