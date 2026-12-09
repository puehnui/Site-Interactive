import { inflateSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import {
  computeQuizId,
  decodeBundle,
  encodeBundle,
  getCompressionStats,
} from '../codec';
import type { QuizBundle } from '../types';

describe('codec', () => {
  it('round-trips a pair bundle with Hebrew UTF-8 and LaTeX', () => {
    const bundle: QuizBundle = {
      kind: 'pair',
      questionsMd: '# בוחן 1\n### שאלה 1\nיהי $G = (V, E)$ גרף.\n1. כן\n2. לא\n3. תלוי\n',
      solutionsMd: '# פתרונות\n### שאלה 1\n**תשובה נכונה: 1**\nהסבר עם $\\aleph_0$.\n',
    };

    const encoded = encodeBundle(bundle);
    expect(encoded).toMatch(/^v2\.[A-Za-z0-9-]+$/);
    expect(encoded).not.toContain('_');
    expect(encoded).not.toContain('*');
    expect(encoded).not.toContain('~');
    expect(encoded).not.toContain('--');
    expect(encoded.endsWith('-')).toBe(false);
    expect(encoded).not.toContain('=');

    expect(decodeBundle(encoded)).toEqual(bundle);
    expect(decodeBundle(`#${encoded}`)).toEqual(bundle);
    expect(decodeBundle(`https://example.github.io/quiz/#${encoded}`)).toEqual(bundle);
  });

  it('round-trips a single combined bundle', () => {
    const bundle: QuizBundle = {
      kind: 'single',
      questionsMd: '# Single Quiz\n\n### Question 1\nChoose $\\pi$.\n1. 3\n2. 3.14\n3. 4\n',
      solutionsMd: '',
    };

    const encoded = encodeBundle(bundle);
    expect(decodeBundle(`#${encoded}`)).toEqual(bundle);
  });

  it('decodes legacy v1 and bare base64url payloads and unescapes consecutive -/_ cleanly', () => {
    const pair: QuizBundle = {
      kind: 'pair',
      questionsMd: 'שלום',
      solutionsMd: 'עולם',
    };
    const encodedPair = encodeBundle(pair);
    expect(encodedPair.startsWith('v2.')).toBe(true);
    expect(encodedPair).not.toContain('_');

    // Construct legacy v1 equivalent from v2 token
    const v1Token = encodedPair.slice(3).replace(/-([ab])/g, (_, ch) => (ch === 'a' ? '-' : '_'));
    expect(decodeBundle(`v1.${v1Token}`)).toEqual(pair);
    expect(decodeBundle(`#v1.${v1Token}`)).toEqual(pair);
    expect(decodeBundle(v1Token)).toEqual(pair);
    expect(decodeBundle(`?d=${v1Token}`)).toEqual(pair);

    const b64 = v1Token.replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
    const compressed = Uint8Array.from(atob(pad), (c) => c.charCodeAt(0));
    const envelope = new TextDecoder().decode(inflateSync(compressed));
    // 'שלום' is 8 bytes in UTF-8
    expect(envelope).toBe('P\n8\nשלוםעולם');
  });

  it('round-trips a >100KB payload cleanly without stack overflow', () => {
    const bigLine = '### שאלה 1\nיהי $G = (V, E)$ גרף מישורי עם $n \\ge 10$ קודקודים.\n';
    const questionsMd = bigLine.repeat(1200); // > 100KB UTF-8
    const solutionsMd = '**תשובה נכונה: 1**\nהסבר מפורט.\n'.repeat(1200);
    expect(new TextEncoder().encode(questionsMd).length).toBeGreaterThan(100_000);

    const bundle: QuizBundle = { kind: 'pair', questionsMd, solutionsMd };
    const encoded = encodeBundle(bundle);
    const decoded = decodeBundle(`#${encoded}`);
    expect(decoded).toEqual(bundle);

    const stats = getCompressionStats(bundle, encoded);
    expect(stats.rawBytes).toBeGreaterThan(150_000);
    expect(stats.encodedChars).toBe(encoded.length);
    expect(stats.ratio).toBeGreaterThan(0);
    expect(stats.ratio).toBeLessThan(0.1);
  });

  it('throws descriptive errors on invalid or corrupted payloads', () => {
    expect(() => decodeBundle('')).toThrow(/empty/i);
    expect(() => decodeBundle('v3.abc')).toThrow(/version/i);
    expect(() => decodeBundle('v2.abc_def')).toThrow(/invalid character/i);
    expect(() => decodeBundle('v2.abc-c')).toThrow(/escape/i);
    expect(() => decodeBundle('v2.abc-')).toThrow(/escape/i);
    expect(() => decodeBundle('v1.not*valid!chars')).toThrow(/base64url/i);
    expect(() => decodeBundle('v1.AAAA')).toThrow(/corrupted|decompress/i);
    expect(() => decodeBundle('v2.AAAA')).toThrow(/corrupted|decompress/i);
  });

  it('computes deterministic 12-char hex quiz IDs', () => {
    const id1 = computeQuizId('v1.abc123');
    const id2 = computeQuizId('v1.abc123');
    const id3 = computeQuizId('v1.abc124');
    expect(id1).toMatch(/^[0-9a-f]{12}$/);
    expect(id1).toBe(id2);
    expect(id1).not.toBe(id3);
  });
});
