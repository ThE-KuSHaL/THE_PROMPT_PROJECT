import { describe, expect, it } from 'vitest';
import {
  AirlockValidationError,
  detectBlockedOrEmptyPage,
  isPrivateOrReservedIp,
  MAX_DOM_SKELETON_CHARS,
  pruneDomHtml,
  validatePublicHttpUrl
} from '../electron/services/scraperAirlock';

describe('Stage 2 Airlock: SSRF URL Validation', () => {
  it('allows public http and https URLs', () => {
    expect(validatePublicHttpUrl('https://example.com').hostname).toBe('example.com');
    expect(validatePublicHttpUrl('http://news.ycombinator.com/newest').hostname).toBe(
      'news.ycombinator.com'
    );
    expect(validatePublicHttpUrl('https://1.1.1.1').hostname).toBe('1.1.1.1');
    expect(validatePublicHttpUrl('http://172.32.0.1').hostname).toBe('172.32.0.1');
  });

  it('blocks non-http protocols such as file://, javascript:, data:, and ftp://', () => {
    expect(() => validatePublicHttpUrl('file:///C:/Windows/System32/drivers/etc/hosts')).toThrow(
      AirlockValidationError
    );
    expect(() => validatePublicHttpUrl('javascript:alert(1)')).toThrow(AirlockValidationError);
    expect(() => validatePublicHttpUrl('data:text/html,<h1>hi</h1>')).toThrow(AirlockValidationError);
    expect(() => validatePublicHttpUrl('ftp://example.com/file')).toThrow(AirlockValidationError);
  });

  it('blocks localhost, loopback variants, decimal/hex IPs, and private/metadata ranges', () => {
    const blockedUrls = [
      'http://localhost:3000',
      'https://sub.localhost/admin',
      'http://127.0.0.1:8080',
      'http://127.1.2.3',
      'http://2130706433', // 127.0.0.1 integer form
      'http://0x7f.0.0.1', // 127.0.0.1 hex form
      'http://[::1]:11434',
      'http://[::ffff:127.0.0.1]',
      'http://[::ffff:10.0.0.1]',
      'http://10.0.0.5',
      'http://172.16.0.1',
      'http://172.31.255.254',
      'http://192.168.1.1',
      'http://169.254.169.254/latest/meta-data/',
      'http://[fe80::1]',
      'http://[fd12:3456:789a::1]',
      'http://internal-service'
    ];

    for (const bad of blockedUrls) {
      expect(() => validatePublicHttpUrl(bad), `Expected SSRF block for ${bad}`).toThrow(
        AirlockValidationError
      );
    }
  });

  it('detects private/reserved IPs accurately including IPv4-mapped IPv6', () => {
    expect(isPrivateOrReservedIp('127.0.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('::ffff:7f00:1')).toBe(true);
    expect(isPrivateOrReservedIp('::ffff:192.168.0.1')).toBe(true);
    expect(isPrivateOrReservedIp('8.8.8.8')).toBe(false);
    expect(isPrivateOrReservedIp('2606:4700:4700::1111')).toBe(false);
  });
});

describe('Stage 2 Airlock: Turnstile / CAPTCHA / Empty Body Detection', () => {
  it('flags Cloudflare Turnstile challenge walls', () => {
    const reason = detectBlockedOrEmptyPage({
      title: 'Just a moment...',
      bodyText: 'Checking your browser before accessing example.com.',
      html: '<html><body><div class="cf-turnstile"></div></body></html>',
      hasTurnstileWidget: true,
      hasRecaptchaOrHcaptchaWall: false,
      visibleElementCount: 4
    });
    expect(reason).toContain('Cloudflare Turnstile');
  });

  it('flags hCaptcha / reCAPTCHA interstitials and empty pages', () => {
    const captchaReason = detectBlockedOrEmptyPage({
      title: 'Security Check - Verify you are human',
      bodyText: 'Please complete the CAPTCHA to continue.',
      html: '<html><body><div class="h-captcha"></div></body></html>',
      hasTurnstileWidget: false,
      hasRecaptchaOrHcaptchaWall: true,
      visibleElementCount: 5
    });
    expect(captchaReason).toContain('CAPTCHA');

    const emptyReason = detectBlockedOrEmptyPage({
      title: '',
      bodyText: '   ',
      html: '<html><body></body></html>',
      hasTurnstileWidget: false,
      hasRecaptchaOrHcaptchaWall: false,
      visibleElementCount: 1
    });
    expect(emptyReason).toContain('empty body');
  });

  it('allows legitimate pages even if footer mentions reCAPTCHA alongside rich content', () => {
    const richBody = 'Welcome to Acme Engineering Platform. '.repeat(40);
    const reason = detectBlockedOrEmptyPage({
      title: 'Acme Engineering Platform',
      bodyText: richBody,
      html: `<html><body><main>${richBody}</main></body></html>`,
      hasTurnstileWidget: false,
      hasRecaptchaOrHcaptchaWall: true,
      visibleElementCount: 42
    });
    expect(reason).toBeNull();
  });
});

describe('Stage 2 Airlock: DOM Skeleton Pruning & Token Budget', () => {
  it('strips scripts, styles, noscript, tracking attributes, and SVG path internals', () => {
    const rawHtml = `
      <body>
        <script>window.secret = 1;</script>
        <style>.foo { color: red; }</style>
        <noscript>Enable JS</noscript>
        <header data-gtm-id="nav-123" data-analytics="top" onclick="track()">
          <nav aria-label="Main Navigation">
            <a href="/pricing" class="nav-link active">Pricing</a>
            <svg viewBox="0 0 24 24" class="logo-icon">
              <g><path d="M1 2 L3 4 L5 6 Z"></path><circle cx="12" cy="12" r="5"/></g>
            </svg>
          </nav>
        </header>
      </body>
    `;

    const { skeleton } = pruneDomHtml(rawHtml);
    expect(skeleton).not.toContain('<script');
    expect(skeleton).not.toContain('window.secret');
    expect(skeleton).not.toContain('<style');
    expect(skeleton).not.toContain('<noscript');
    expect(skeleton).not.toContain('data-gtm-id');
    expect(skeleton).not.toContain('data-analytics');
    expect(skeleton).not.toContain('onclick');
    expect(skeleton).not.toContain('<path');
    expect(skeleton).toContain('<!-- svg -->');
    expect(skeleton).toContain('aria-label="Main Navigation"');
    expect(skeleton).toContain('Pricing');
  });

  it('collapses repeated sibling cards/list items keeping at most 2 + summary comment', () => {
    const cards = Array.from({ length: 6 }, (_, idx) => {
      return `<article class="feature-card"><h3>Feature ${idx + 1}</h3><p>Description ${idx + 1}</p></article>`;
    }).join('\n');

    const { skeleton } = pruneDomHtml(`<body><section class="grid">${cards}</section></body>`);
    expect(skeleton).toContain('Feature 1');
    expect(skeleton).toContain('Feature 2');
    expect(skeleton).not.toContain('Feature 3');
    expect(skeleton).not.toContain('Feature 6');
    expect(skeleton).toContain('<!-- +4 similar items -->');
  });

  it('caps massive DOM documents strictly within <= 14,000 chars (~3,500 tokens)', () => {
    const hugeBlocks = Array.from({ length: 400 }, (_, i) => {
      return `<section id="sec-${i}"><h2>Section ${i}</h2><p>${'Long architectural copy '.repeat(12)}</p></section>`;
    }).join('');

    const { skeleton, domChars, domTokensEst } = pruneDomHtml(`<body>${hugeBlocks}</body>`);
    expect(domChars).toBeLessThanOrEqual(MAX_DOM_SKELETON_CHARS);
    expect(skeleton.length).toBeLessThanOrEqual(MAX_DOM_SKELETON_CHARS);
    expect(domTokensEst).toBeLessThanOrEqual(3500);
  });
});
