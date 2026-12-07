import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import type { AirlockCaptureResult, DesignTokens } from '../types';

export const AIRLOCK_VIEWPORT = { width: 1280, height: 800 };
export const AIRLOCK_SETTLE_MS = 2000;
export const AIRLOCK_HARD_TIMEOUT_MS = 20000;
export const MAX_DOM_SKELETON_CHARS = 14000; // ~3,500 tokens
export const MAX_SCREENSHOT_WIDTH = 1280;
export const SCREENSHOT_JPEG_QUALITY = 82;

export class AirlockValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AirlockValidationError';
  }
}

export class AirlockBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AirlockBlockedError';
  }
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const num = Number.parseInt(part, 10);
    if (num < 0 || num > 255) return null;
    value = (value << 8) | num;
  }
  return value >>> 0;
}

function expandIpv6(rawIp: string): number[] | null {
  let ip = rawIp.toLowerCase();
  const zoneIdx = ip.indexOf('%');
  if (zoneIdx !== -1) ip = ip.slice(0, zoneIdx);

  // Handle embedded IPv4 tail if present (e.g. ::ffff:127.0.0.1)
  const lastColon = ip.lastIndexOf(':');
  if (lastColon !== -1 && ip.slice(lastColon + 1).includes('.')) {
    const v4Part = ip.slice(lastColon + 1);
    const v4Int = ipv4ToInt(v4Part);
    if (v4Int === null) return null;
    const hi = ((v4Int >>> 16) & 0xffff).toString(16);
    const lo = (v4Int & 0xffff).toString(16);
    ip = `${ip.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const halves = ip.split('::');
  if (halves.length > 2) return null;

  const parseGroups = (seg: string): number[] | null => {
    if (!seg) return [];
    const items = seg.split(':');
    const out: number[] = [];
    for (const item of items) {
      if (!/^[0-9a-f]{1,4}$/i.test(item)) return null;
      out.push(Number.parseInt(item, 16));
    }
    return out;
  };

  if (halves.length === 1) {
    const groups = parseGroups(halves[0]);
    return groups && groups.length === 8 ? groups : null;
  }

  const left = parseGroups(halves[0]);
  const right = parseGroups(halves[1]);
  if (!left || !right) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

export function isPrivateOrReservedIp(ipInput: string): boolean {
  const cleaned = ipInput.trim().replace(/^\[|\]$/g, '');
  const version = net.isIP(cleaned);

  if (version === 4) {
    const n = ipv4ToInt(cleaned);
    if (n === null) return true;
    const a = (n >>> 24) & 0xff;
    const b = (n >>> 16) & 0xff;
    const c = (n >>> 8) & 0xff;

    if (a === 0) return true; // 0.0.0.0/8 ("this" network)
    if (a === 10) return true; // 10.0.0.0/8 private
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 private
    if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // 192.0.0.0/24 & TEST-NET-1
    if (a === 192 && b === 168) return true; // 192.168.0.0/16 private
    if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmarking
    if (a >= 224) return true; // multicast & reserved 240.0.0.0/4 & broadcast
    return false;
  }

  if (version === 6) {
    const groups = expandIpv6(cleaned);
    if (!groups) return true;

    const allZero = groups.every((g) => g === 0);
    if (allZero) return true; // ::

    const isLoopback = groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1;
    if (isLoopback) return true; // ::1

    // IPv4-mapped IPv6 ::ffff:0:0/96 or IPv4-compatible ::0:0/96
    const isV4Mapped =
      groups.slice(0, 5).every((g) => g === 0) && (groups[5] === 0xffff || groups[5] === 0);
    if (isV4Mapped) {
      const embeddedIp = `${(groups[6] >>> 8) & 0xff}.${groups[6] & 0xff}.${(groups[7] >>> 8) & 0xff}.${groups[7] & 0xff}`;
      return isPrivateOrReservedIp(embeddedIp);
    }

    // fc00::/7 Unique Local Address (fc00..fdff)
    if ((groups[0] & 0xfe00) === 0xfc00) return true;
    // fe80::/10 Link-Local (fe80..febf)
    if ((groups[0] & 0xffc0) === 0xfe80) return true;
    // ff00::/8 Multicast
    if ((groups[0] & 0xff00) === 0xff00) return true;

    return false;
  }

  return false;
}

export function validatePublicHttpUrl(rawUrl: string): URL {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new AirlockValidationError('Please enter a website URL.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new AirlockValidationError(`Invalid URL format: "${trimmed}".`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new AirlockValidationError(
      `Blocked protocol "${parsed.protocol}". Only http:// and https:// public URLs are allowed.`
    );
  }

  if (parsed.username || parsed.password) {
    throw new AirlockValidationError('URLs with embedded credentials are not permitted.');
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) {
    throw new AirlockValidationError('URL must contain a valid public hostname.');
  }

  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === 'localhost.localdomain' ||
    host === 'ip6-localhost' ||
    host === 'ip6-loopback' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new AirlockValidationError(`SSRF blocked: local or internal host "${host}" is not allowed.`);
  }

  if (net.isIP(host) !== 0) {
    if (isPrivateOrReservedIp(host)) {
      throw new AirlockValidationError(`SSRF blocked: private or reserved IP "${host}" is not allowed.`);
    }
    return parsed;
  }

  // Must look like a public domain with at least one dot (blocks single-label intranet hosts)
  if (!host.includes('.')) {
    throw new AirlockValidationError(`SSRF blocked: single-label host "${host}" is not a public domain.`);
  }

  return parsed;
}

export async function assertSafePublicDestination(rawUrl: string): Promise<URL> {
  const parsed = validatePublicHttpUrl(rawUrl);
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');

  if (net.isIP(host) === 0) {
    let records: Array<{ address: string; family: number }>;
    try {
      records = await dns.lookup(host, { all: true });
    } catch {
      throw new AirlockValidationError(`Could not resolve hostname "${host}". Check your internet connection or URL.`);
    }
    if (!records || records.length === 0) {
      throw new AirlockValidationError(`DNS lookup returned no addresses for "${host}".`);
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        throw new AirlockValidationError(
          `SSRF blocked: "${host}" resolved to private/reserved IP ${rec.address}.`
        );
      }
    }
  }

  return parsed;
}

export interface PageBlockSignals {
  title: string;
  bodyText: string;
  html: string;
  hasTurnstileWidget: boolean;
  hasRecaptchaOrHcaptchaWall: boolean;
  visibleElementCount: number;
}

export function detectBlockedOrEmptyPage(signals: PageBlockSignals): string | null {
  const title = signals.title.trim().toLowerCase();
  const bodyText = signals.bodyText.trim();
  const bodyLower = bodyText.toLowerCase();
  const htmlLower = signals.html.toLowerCase();

  // Cloudflare Turnstile / Waiting Room detection
  if (
    title.includes('just a moment') ||
    title.includes('attention required! | cloudflare') ||
    bodyLower.includes('checking your browser before accessing') ||
    bodyLower.includes('enable javascript and cookies to continue') ||
    bodyLower.includes('verify you are human by completing the action below') ||
    (signals.hasTurnstileWidget && bodyText.length < 900) ||
    (htmlLower.includes('challenges.cloudflare.com/turnstile') && bodyText.length < 900)
  ) {
    return 'Target site presented a Cloudflare Turnstile / browser verification wall. Airlock aborted so block-page HTML is not sent to the LLM.';
  }

  // Generic CAPTCHA / anti-bot interstitials
  if (
    title.includes('captcha') ||
    title.includes('verify you are human') ||
    title.includes('robot or human') ||
    title.includes('access denied') ||
    title.includes('sorry, you have been blocked') ||
    (signals.hasRecaptchaOrHcaptchaWall && bodyText.length < 700) ||
    (bodyLower.includes('please verify you are a human') && bodyText.length < 900)
  ) {
    return 'Target site presented an anti-bot / CAPTCHA challenge wall instead of page content.';
  }

  // Empty body / failed render
  if (bodyText.length < 20 && signals.visibleElementCount < 3) {
    return 'Page rendered an empty body with fewer than 3 visible elements (possible bot block or blank SPA failure).';
  }

  return null;
}

// --- Lightweight Zero-Dependency HTML Skeleton Pruner ---

interface HtmlNode {
  type: 'element' | 'text' | 'comment';
  tag?: string;
  attrs?: Array<[string, string]>;
  children?: HtmlNode[];
  text?: string;
  voidElement?: boolean;
}

const STRIP_TAGS = new Set(['script', 'style', 'noscript', 'template', 'meta', 'link', 'iframe', 'object', 'embed']);
const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const KEEP_ATTRS = new Set(['id', 'class', 'role', 'aria-label', 'type', 'placeholder', 'alt', 'href', 'name', 'for', 'title', 'viewbox']);
const TRACKING_ATTR_PREFIXES = ['data-gtm', 'data-ga', 'data-analytics', 'data-tracking', 'data-pixel', 'data-fb', 'data-utm', 'data-sentry', 'on'];

function cleanAttributes(tag: string, rawAttrString: string): Array<[string, string]> {
  const attrs: Array<[string, string]> = [];
  const attrRegex = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match: RegExpExecArray | null;

  while ((match = attrRegex.exec(rawAttrString)) !== null) {
    const name = match[1].toLowerCase();
    const val = match[2] ?? match[3] ?? match[4] ?? '';

    if (TRACKING_ATTR_PREFIXES.some((prefix) => name.startsWith(prefix))) {
      continue;
    }

    if (name.startsWith('data-')) {
      // Keep only compact semantic state attributes
      if ((name === 'data-state' || name === 'data-theme' || name === 'data-variant') && val.length <= 32) {
        attrs.push([name, val]);
      }
      continue;
    }

    if (!KEEP_ATTRS.has(name)) {
      continue;
    }

    let cleanedVal = val.replace(/\s+/g, ' ').trim();
    if (name === 'href') {
      if (cleanedVal.startsWith('javascript:') || cleanedVal.startsWith('data:')) continue;
      if (cleanedVal.length > 80) cleanedVal = `${cleanedVal.slice(0, 77)}...`;
    } else if (name === 'class') {
      // Keep up to 6 utility/semantic class names to save tokens while retaining visual intent
      const parts = cleanedVal.split(' ').filter(Boolean);
      cleanedVal = parts.slice(0, 6).join(' ');
    } else if (cleanedVal.length > 90) {
      cleanedVal = `${cleanedVal.slice(0, 87)}...`;
    }

    if (cleanedVal || name === 'alt') {
      attrs.push([name === 'viewbox' && tag === 'svg' ? 'viewBox' : name, cleanedVal]);
    }
  }

  return attrs;
}

function parseHtmlToTree(html: string): HtmlNode[] {
  const root: HtmlNode = { type: 'element', tag: 'root', children: [] };
  const stack: HtmlNode[] = [root];

  const tokenRegex = /<!--[\s\S]*?-->|<\/?[a-zA-Z][a-zA-Z0-9:-]*(?:\s+[^<>]*?)?\s*\/?>|[^<]+/g;
  let tokenMatch: RegExpExecArray | null;
  let skippingTag: string | null = null;
  let skippingDepth = 0;

  while ((tokenMatch = tokenRegex.exec(html)) !== null) {
    const token = tokenMatch[0];

    // Inside stripped tag (<script>, <style>, <noscript>, <svg> internals)
    if (skippingTag) {
      if (token.startsWith('</')) {
        const closeName = token.slice(2, -1).trim().toLowerCase();
        if (closeName === skippingTag) {
          skippingDepth -= 1;
          if (skippingDepth <= 0) {
            if (skippingTag === 'svg') {
              const parent = stack[stack.length - 1];
              if (parent.tag === 'svg') {
                parent.children = [{ type: 'comment', text: 'svg' }];
                stack.pop();
              }
            }
            skippingTag = null;
            skippingDepth = 0;
          }
        }
      } else if (token.startsWith('<') && !token.startsWith('<!')) {
        const openMatch = token.match(/^<([a-zA-Z][a-zA-Z0-9:-]*)/);
        if (openMatch && openMatch[1].toLowerCase() === skippingTag && !token.endsWith('/>')) {
          skippingDepth += 1;
        }
      }
      continue;
    }

    if (token.startsWith('<!--')) {
      continue; // strip existing HTML comments
    }

    if (token.startsWith('</')) {
      const closeTag = token.slice(2, -1).trim().toLowerCase();
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].tag === closeTag) {
          stack.length = i;
          break;
        }
      }
      continue;
    }

    if (token.startsWith('<')) {
      const openMatch = token.match(/^<([a-zA-Z][a-zA-Z0-9:-]*)([\s\S]*?)(\/?)>$/);
      if (!openMatch) continue;
      const tag = openMatch[1].toLowerCase();
      const rawAttrs = openMatch[2] || '';
      const selfClosing = openMatch[3] === '/' || VOID_TAGS.has(tag);

      if (STRIP_TAGS.has(tag)) {
        if (!selfClosing) {
          skippingTag = tag;
          skippingDepth = 1;
        }
        continue;
      }

      const node: HtmlNode = {
        type: 'element',
        tag,
        attrs: cleanAttributes(tag, rawAttrs),
        children: [],
        voidElement: VOID_TAGS.has(tag)
      };

      stack[stack.length - 1].children!.push(node);

      if (tag === 'svg') {
        if (selfClosing) {
          node.children = [{ type: 'comment', text: 'svg' }];
        } else {
          stack.push(node);
          skippingTag = 'svg';
          skippingDepth = 1;
        }
        continue;
      }

      if (!selfClosing) {
        stack.push(node);
      }
      continue;
    }

    // Text node
    const normalized = token.replace(/\s+/g, ' ');
    if (normalized.trim().length > 0) {
      stack[stack.length - 1].children!.push({
        type: 'text',
        text: normalized.trim()
      });
    }
  }

  return root.children || [];
}

function getStructuralSignature(node: HtmlNode): string {
  if (node.type !== 'element') return node.type;
  const classAttr = node.attrs?.find(([k]) => k === 'class')?.[1] || '';
  const firstClass = classAttr.split(' ').slice(0, 2).join('.');
  const childTags = (node.children || [])
    .filter((c) => c.type === 'element')
    .slice(0, 6)
    .map((c) => c.tag)
    .join(',');
  return `${node.tag}|${firstClass}|${childTags}`;
}

function collapseRepeatedSiblings(nodes: HtmlNode[]): HtmlNode[] {
  const processed = nodes.map((node) => {
    if (node.type === 'element' && node.children && node.children.length > 0) {
      return {
        ...node,
        children: collapseRepeatedSiblings(node.children)
      };
    }
    return node;
  });

  // First collapse 1-element runs, then 2-element and 3-element repeating cycles (e.g. table item + subtext + spacer)
  const elemIndices: number[] = [];
  for (let idx = 0; idx < processed.length; idx++) {
    if (processed[idx].type === 'element') {
      elemIndices.push(idx);
    }
  }
  if (elemIndices.length < 3) return processed;

  const sigs = elemIndices.map((idx) => getStructuralSignature(processed[idx]));
  const result: HtmlNode[] = [];
  let ePos = 0;
  let rawCursor = 0;

  const pushRawUpTo = (targetIdx: number) => {
    while (rawCursor < targetIdx) {
      result.push(processed[rawCursor]);
      rawCursor += 1;
    }
  };

  while (ePos < elemIndices.length) {
    let matchedPeriod = 0;
    let matchedCycles = 0;

    for (const period of [1, 2, 3]) {
      if (ePos + period * 3 > elemIndices.length) continue;
      let cycles = 1;
      while (ePos + (cycles + 1) * period <= elemIndices.length) {
        let same = true;
        for (let k = 0; k < period; k++) {
          if (sigs[ePos + k] !== sigs[ePos + cycles * period + k]) {
            same = false;
            break;
          }
        }
        if (!same) break;
        cycles += 1;
      }
      if (cycles > 2) {
        matchedPeriod = period;
        matchedCycles = cycles;
        break;
      }
    }

    if (matchedPeriod > 0) {
      // Keep any non-element text/comments preceding this run, plus first 2 cycles
      const endOfKeptElemIdx = elemIndices[ePos + matchedPeriod * 2 - 1];
      pushRawUpTo(endOfKeptElemIdx + 1);
      const omitted = matchedCycles - 2;
      result.push({
        type: 'comment',
        text: matchedPeriod === 1 ? `+${omitted} similar items` : `+${omitted} similar item groups`
      });
      const lastSkippedElemIdx = elemIndices[ePos + matchedPeriod * matchedCycles - 1];
      rawCursor = lastSkippedElemIdx + 1;
      ePos += matchedPeriod * matchedCycles;
    } else {
      const currIdx = elemIndices[ePos];
      pushRawUpTo(currIdx + 1);
      ePos += 1;
    }
  }

  pushRawUpTo(processed.length);
  return result;
}

function serializeNodes(nodes: HtmlNode[], depth = 0, maxTextChars = 220, maxDepth = 14): string {
  if (depth > maxDepth) {
    return `${'  '.repeat(depth)}<!-- ...nested content truncated... -->\n`;
  }

  let out = '';
  const indent = '  '.repeat(depth);

  for (const node of nodes) {
    if (node.type === 'comment') {
      out += `${indent}<!-- ${node.text} -->\n`;
      continue;
    }

    if (node.type === 'text') {
      const txt = node.text || '';
      const clipped = txt.length > maxTextChars ? `${txt.slice(0, maxTextChars - 3)}...` : txt;
      out += `${indent}${clipped}\n`;
      continue;
    }

    const tag = node.tag || 'div';
    const attrStr =
      node.attrs && node.attrs.length > 0
        ? ' ' + node.attrs.map(([k, v]) => (v === '' ? k : `${k}="${v.replace(/"/g, '&quot;')}"`)).join(' ')
        : '';

    if (node.voidElement) {
      out += `${indent}<${tag}${attrStr}>\n`;
      continue;
    }

    const children = node.children || [];
    if (children.length === 0) {
      out += `${indent}<${tag}${attrStr}></${tag}>\n`;
      continue;
    }

    if (children.length === 1 && children[0].type === 'text') {
      const txt = children[0].text || '';
      const clipped = txt.length > maxTextChars ? `${txt.slice(0, maxTextChars - 3)}...` : txt;
      out += `${indent}<${tag}${attrStr}>${clipped}</${tag}>\n`;
      continue;
    }

    if (children.length === 1 && children[0].type === 'comment' && tag === 'svg') {
      out += `${indent}<svg${attrStr}><!-- svg --></svg>\n`;
      continue;
    }

    out += `${indent}<${tag}${attrStr}>\n`;
    out += serializeNodes(children, depth + 1, maxTextChars, maxDepth);
    out += `${indent}</${tag}>\n`;
  }

  return out;
}

export function pruneDomHtml(
  rawHtml: string,
  maxChars = MAX_DOM_SKELETON_CHARS
): { skeleton: string; domChars: number; domTokensEst: number } {
  // Prefer body content if full document provided
  const bodyMatch = rawHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  const targetHtml = bodyMatch ? `<body>\n${bodyMatch[1]}\n</body>` : rawHtml;

  const tree = parseHtmlToTree(targetHtml);
  const collapsed = collapseRepeatedSiblings(tree);

  // Progressive tightening to stay <= maxChars (~3,500 tokens) while keeping rich structure
  const presets: Array<[number, number]> = [
    [200, 16],
    [130, 13],
    [90, 11],
    [70, 9]
  ];
  let serialized = '';
  for (const [textCap, depthCap] of presets) {
    serialized = serializeNodes(collapsed, 0, textCap, depthCap).trim();
    if (serialized.length <= maxChars) {
      break;
    }
  }
  if (serialized.length > maxChars) {
    // Keep highest-detail representation cleanly capped at maxChars without collapsing whole tree
    serialized = serializeNodes(collapsed, 0, 120, 12).trim();
    const notice = '\n<!-- DOM skeleton capped to stay within token budget -->';
    serialized = serialized.slice(0, Math.max(0, maxChars - notice.length)).trimEnd() + notice;
  }

  const domChars = serialized.length;
  const domTokensEst = Math.ceil(domChars / 4);

  return {
    skeleton: serialized,
    domChars,
    domTokensEst
  };
}

const IN_PAGE_EXTRACT_SCRIPT = `(() => {
  const rgbToHex = (raw) => {
    if (!raw || raw === 'transparent') return null;
    const m = raw.match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)(?:,\\s*([\\d.]+))?\\)/i);
    if (!m) return null;
    if (m[4] !== undefined && parseFloat(m[4]) === 0) return null;
    const hex = [m[1], m[2], m[3]]
      .map((v) => Math.max(0, Math.min(255, parseInt(v, 10))).toString(16).padStart(2, '0'))
      .join('');
    return '#' + hex.toUpperCase();
  };

  const colorCounts = new Map();
  const addColor = (hex, role, weight) => {
    if (!hex) return;
    const key = hex + '|' + role;
    const cur = colorCounts.get(key) || { hex, role, count: 0, sampleRgb: '' };
    cur.count += weight;
    colorCounts.set(key, cur);
  };

  const body = document.body;
  const bodyText = body ? (body.innerText || body.textContent || '') : '';
  const allEls = Array.from(document.querySelectorAll('body, body *')).slice(0, 450);

  let visibleElementCount = 0;
  const radiiSet = new Set();
  const shadowSet = new Set();
  const fontSet = new Set();
  const layoutPrimitives = [];

  const bodyCs = body ? getComputedStyle(body) : null;
  if (bodyCs) {
    addColor(rgbToHex(bodyCs.backgroundColor), 'background', 50);
    addColor(rgbToHex(bodyCs.color), 'text', 20);
    if (bodyCs.fontFamily) fontSet.add(bodyCs.fontFamily);
  }
  const htmlCs = getComputedStyle(document.documentElement);
  addColor(rgbToHex(htmlCs.backgroundColor), 'background', 40);

  for (const el of allEls) {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity || '1') === 0) continue;

    visibleElementCount += 1;
    const areaWeight = Math.max(1, Math.min(20, Math.round((rect.width * rect.height) / 15000)));
    const tag = el.tagName.toLowerCase();

    const bgHex = rgbToHex(cs.backgroundColor);
    if (bgHex) {
      const mRgb = cs.backgroundColor.match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)/i);
      const sat = mRgb ? Math.max(+mRgb[1], +mRgb[2], +mRgb[3]) - Math.min(+mRgb[1], +mRgb[2], +mRgb[3]) : 0;
      const isAccentEl = tag === 'button' || tag === 'a' || el.getAttribute('role') === 'button' || (sat > 45 && rect.height < 120);
      const isCanvas = rect.width * rect.height > window.innerWidth * window.innerHeight * 0.55;
      addColor(bgHex, isAccentEl ? 'accent' : isCanvas ? 'background' : 'surface', isAccentEl ? 8 : areaWeight);
    }

    const txtHex = rgbToHex(cs.color);
    if (txtHex) addColor(txtHex, 'text', 2);

    const borderHex = rgbToHex(cs.borderTopColor);
    if (borderHex && parseFloat(cs.borderTopWidth || '0') > 0) {
      addColor(borderHex, 'border', 1);
    }

    if (cs.fontFamily && fontSet.size < 8) {
      fontSet.add(cs.fontFamily);
    }
    if (cs.borderRadius && cs.borderRadius !== '0px' && radiiSet.size < 8) {
      radiiSet.add(cs.borderRadius);
    }
    if (cs.boxShadow && cs.boxShadow !== 'none' && shadowSet.size < 6) {
      shadowSet.add(cs.boxShadow);
    }

    if ((cs.display === 'grid' || cs.display === 'flex') && layoutPrimitives.length < 10 && rect.width > 240 && rect.height > 40) {
      layoutPrimitives.push({
        tag,
        role: el.getAttribute('role') || el.id || (typeof el.className === 'string' ? el.className.split(' ').slice(0, 2).join('.') : ''),
        display: cs.display,
        gridTemplateColumns: cs.display === 'grid' ? cs.gridTemplateColumns : undefined,
        flexDirection: cs.display === 'flex' ? cs.flexDirection : undefined,
        gap: cs.gap && cs.gap !== 'normal' ? cs.gap : undefined,
        maxWidth: cs.maxWidth && cs.maxWidth !== 'none' ? cs.maxWidth : undefined
      });
    }
  }

  const pickTypography = (selector, label) => {
    const el = document.querySelector(selector);
    if (!el) return null;
    const cs = getComputedStyle(el);
    return {
      tag: label,
      fontFamily: cs.fontFamily,
      fontSize: cs.fontSize,
      fontWeight: cs.fontWeight,
      lineHeight: cs.lineHeight
    };
  };

  const typographyScale = [
    pickTypography('h1', 'h1'),
    pickTypography('h2', 'h2'),
    pickTypography('h3', 'h3'),
    pickTypography('body', 'body'),
    pickTypography('button, a[class*="btn"]', 'button')
  ].filter(Boolean);

  // Deduplicate colors prioritizing higher weight per role
  const topColors = Array.from(colorCounts.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 14);

  const hasTurnstileWidget = Boolean(
    document.querySelector('.cf-turnstile, iframe[src*="challenges.cloudflare.com"], input[name="cf-turnstile-response"]')
  );
  const hasRecaptchaOrHcaptchaWall = Boolean(
    document.querySelector('.g-recaptcha, .h-captcha, iframe[src*="recaptcha"], iframe[src*="hcaptcha"]')
  );

  return {
    title: document.title || '',
    bodyText,
    html: document.documentElement ? document.documentElement.outerHTML : '',
    visibleElementCount,
    hasTurnstileWidget,
    hasRecaptchaOrHcaptchaWall,
    tokens: {
      url: location.href,
      title: document.title || '',
      viewport: { width: window.innerWidth, height: window.innerHeight },
      colors: topColors,
      fontFamilies: Array.from(fontSet),
      typographyScale,
      borderRadii: Array.from(radiiSet),
      boxShadows: Array.from(shadowSet),
      layoutPrimitives
    }
  };
})()`;

export interface ScrapeAirlockOptions {
  url: string;
  outputDir: string;
  timeoutMs?: number;
  settleMs?: number;
}

export async function scrapeUrlInAirlock(options: ScrapeAirlockOptions): Promise<AirlockCaptureResult> {
  const safeUrl = await assertSafePublicDestination(options.url);
  const timeoutMs = options.timeoutMs ?? AIRLOCK_HARD_TIMEOUT_MS;
  const settleMs = options.settleMs ?? AIRLOCK_SETTLE_MS;

  // Lazy-require Electron so pure utilities remain testable under Vitest without Electron runtime
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { BrowserWindow, session } = require('electron') as typeof import('electron');

  const partition = `airlock-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const scraperSession = session.fromPartition(partition, { cache: true });

  // Block SSRF redirects or sub-requests to local/private hosts or forbidden protocols
  scraperSession.webRequest.onBeforeRequest((details, callback) => {
    try {
      const reqUrl = details.url;
      if (reqUrl.startsWith('data:') || reqUrl.startsWith('blob:') || reqUrl.startsWith('about:')) {
        callback({ cancel: false });
        return;
      }
      const parsed = new URL(reqUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        callback({ cancel: true });
        return;
      }
      const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
      if (host === 'localhost' || host.endsWith('.localhost') || (net.isIP(host) !== 0 && isPrivateOrReservedIp(host))) {
        callback({ cancel: true });
        return;
      }
      callback({ cancel: false });
    } catch {
      callback({ cancel: true });
    }
  });

  const win = new BrowserWindow({
    width: AIRLOCK_VIEWPORT.width,
    height: AIRLOCK_VIEWPORT.height,
    show: false,
    backgroundColor: '#FFFFFF',
    webPreferences: {
      partition,
      offscreen: true,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      autoplayPolicy: 'user-gesture-required'
    }
  });

  let timer: NodeJS.Timeout | null = null;
  let capturedResult: AirlockCaptureResult | null = null;
  try {
    win.webContents.setAudioMuted(true);

    const loadPromise = new Promise<void>((resolve, reject) => {
      let settled = false;

      const onFinish = () => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve();
      };

      const onFail = (
        _event: unknown,
        errorCode: number,
        errorDescription: string,
        _validatedURL: string,
        isMainFrame: boolean
      ) => {
        if (!isMainFrame || settled) return;
        // Ignore ERR_ABORTED (-3) if already navigating or benign
        if (errorCode === -3) return;
        settled = true;
        cleanup();
        reject(new Error(`Navigation failed (${errorCode}): ${errorDescription}`));
      };

      const cleanup = () => {
        win.webContents.removeListener('did-finish-load', onFinish);
        win.webContents.removeListener('did-fail-load', onFail);
      };

      win.webContents.once('did-finish-load', onFinish);
      win.webContents.on('did-fail-load', onFail);
      win.loadURL(safeUrl.toString()).catch((err) => {
        if (!settled) {
          settled = true;
          cleanup();
          reject(err);
        }
      });
    });

    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(new Error(`Airlock scraper timed out after ${Math.round(timeoutMs / 1000)}s.`));
      }, timeoutMs);
    });

    await Promise.race([loadPromise, timeoutPromise]);

    // Wait hydration settle window (capped within remaining timeout)
    await new Promise((resolve) => setTimeout(resolve, settleMs));

    if (win.isDestroyed()) {
      throw new Error('Scraper window closed unexpectedly before extraction.');
    }

    // Extract design tokens + DOM + block signals
    const extracted = (await win.webContents.executeJavaScript(IN_PAGE_EXTRACT_SCRIPT, true)) as {
      title: string;
      bodyText: string;
      html: string;
      visibleElementCount: number;
      hasTurnstileWidget: boolean;
      hasRecaptchaOrHcaptchaWall: boolean;
      tokens: DesignTokens;
    };

    const blockReason = detectBlockedOrEmptyPage({
      title: extracted.title,
      bodyText: extracted.bodyText,
      html: extracted.html,
      hasTurnstileWidget: extracted.hasTurnstileWidget,
      hasRecaptchaOrHcaptchaWall: extracted.hasRecaptchaOrHcaptchaWall,
      visibleElementCount: extracted.visibleElementCount
    });

    if (blockReason) {
      throw new AirlockBlockedError(blockReason);
    }

    // Capture offscreen page screenshot & resize to max 1280px, JPEG q82
    win.webContents.invalidate();
    let image = await win.webContents.capturePage();
    if (image.isEmpty()) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      image = await win.webContents.capturePage();
    }
    const size = image.getSize();
    if (size.width > MAX_SCREENSHOT_WIDTH) {
      image = image.resize({ width: MAX_SCREENSHOT_WIDTH, quality: 'good' });
    }
    const jpegBuffer = image.toJPEG(SCREENSHOT_JPEG_QUALITY);

    const { skeleton, domChars, domTokensEst } = pruneDomHtml(extracted.html, MAX_DOM_SKELETON_CHARS);

    fs.mkdirSync(options.outputDir, { recursive: true });
    const screenshotPath = path.join(options.outputDir, 'screenshot.jpg');
    const designTokensPath = path.join(options.outputDir, 'design-tokens.json');
    const domSkeletonPath = path.join(options.outputDir, 'dom-skeleton.html');

    fs.writeFileSync(screenshotPath, jpegBuffer);
    fs.writeFileSync(designTokensPath, JSON.stringify(extracted.tokens, null, 2), 'utf-8');
    fs.writeFileSync(domSkeletonPath, skeleton, 'utf-8');

    capturedResult = {
      url: safeUrl.toString(),
      domain: safeUrl.hostname,
      title: extracted.title || safeUrl.hostname,
      screenshotPath,
      screenshotBase64: jpegBuffer.toString('base64'),
      designTokensPath,
      designTokens: extracted.tokens,
      domSkeletonPath,
      domSkeleton: skeleton,
      domChars,
      domTokensEst,
      airlockDestroyed: false,
      capturedAt: new Date().toISOString()
    };
  } finally {
    if (timer) clearTimeout(timer);
    try {
      await scraperSession.clearCache();
      await scraperSession.clearStorageData();
    } catch {
      // ignore session cleanup error
    }
    if (!win.isDestroyed()) {
      win.destroy();
    }
    if (!win.isDestroyed()) {
      throw new Error('Mandatory airlock teardown verification failed: BrowserWindow remained alive.');
    }
    if (capturedResult) {
      capturedResult.airlockDestroyed = win.isDestroyed();
    }
  }

  return capturedResult;
}
