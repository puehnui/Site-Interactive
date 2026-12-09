import { deflateSync, inflateSync } from 'fflate';
import type { QuizBundle } from './types';

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: true });

const BASE64URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const BASE64URL_LOOKUP = new Int16Array(128).fill(-1);
for (let i = 0; i < BASE64URL_ALPHABET.length; i++) {
  BASE64URL_LOOKUP[BASE64URL_ALPHABET.charCodeAt(i)] = i;
}

/** Encode arbitrary bytes into unpadded base64url. */
function encodeBase64Url(bytes: Uint8Array): string {
  let out = '';
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i];
    const hasB1 = i + 1 < len;
    const hasB2 = i + 2 < len;
    const b1 = hasB1 ? bytes[i + 1] : 0;
    const b2 = hasB2 ? bytes[i + 2] : 0;

    out += BASE64URL_ALPHABET[b0 >> 2];
    out += BASE64URL_ALPHABET[((b0 & 0x03) << 4) | (b1 >> 4)];
    if (hasB1) {
      out += BASE64URL_ALPHABET[((b1 & 0x0f) << 2) | (b2 >> 6)];
    }
    if (hasB2) {
      out += BASE64URL_ALPHABET[b2 & 0x3f];
    }
  }
  return out;
}

/** Decode base64url (or standard base64 with/without '=' padding) into bytes. */
function decodeBase64Url(input: string): Uint8Array {
  const normalized = input.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  if (normalized.length === 0 || normalized.length % 4 === 1) {
    throw new Error('Invalid base64url payload length.');
  }

  const outLen = Math.floor((normalized.length * 3) / 4);
  const out = new Uint8Array(outLen);
  let outIdx = 0;

  for (let i = 0; i < normalized.length; i += 4) {
    const c0 = readBase64Char(normalized, i);
    const c1 = readBase64Char(normalized, i + 1);
    const hasC2 = i + 2 < normalized.length;
    const hasC3 = i + 3 < normalized.length;
    const c2 = hasC2 ? readBase64Char(normalized, i + 2) : 0;
    const c3 = hasC3 ? readBase64Char(normalized, i + 3) : 0;

    out[outIdx++] = (c0 << 2) | (c1 >> 4);
    if (hasC2) {
      out[outIdx++] = ((c1 & 0x0f) << 4) | (c2 >> 2);
    }
    if (hasC3) {
      out[outIdx++] = ((c2 & 0x03) << 6) | c3;
    }
  }

  return out;
}

function readBase64Char(str: string, index: number): number {
  const code = str.charCodeAt(index);
  if (code >= 128) {
    throw new Error(`Invalid character in base64url payload at position ${index}.`);
  }
  const val = BASE64URL_LOOKUP[code];
  if (val < 0) {
    throw new Error(`Invalid base64url character '${str[index]}' at position ${index}.`);
  }
  return val;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) {
    total += part.length;
  }
  const combined = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    combined.set(part, offset);
    offset += part.length;
  }
  return combined;
}

/** Build the UTF-8 envelope matching tools/generate_link.py byte-for-byte. */
function buildEnvelope(bundle: QuizBundle): Uint8Array {
  if (bundle.kind === 'pair') {
    const qBytes = textEncoder.encode(bundle.questionsMd);
    const sBytes = textEncoder.encode(bundle.solutionsMd);
    const header = textEncoder.encode(`P\n${qBytes.length}\n`);
    return concatBytes([header, qBytes, sBytes]);
  }
  const cBytes = textEncoder.encode(bundle.questionsMd);
  const header = textEncoder.encode('S\n');
  return concatBytes([header, cBytes]);
}

/**
 * Escape base64url ('-', '_') into WhatsApp-safe tokens without '_', '*', or '~':
 * '-' -> '-a', '_' -> '-b' (no consecutive hyphens, never ends with '-').
 */
function encodeWhatsappSafe(b64url: string): string {
  return b64url.replace(/[-_]/g, (ch) => (ch === '-' ? '-a' : '-b'));
}

/** Decode a v2 WhatsApp-safe token back into standard unpadded base64url. */
function decodeWhatsappSafe(token: string): string {
  if (!token || !/^[A-Za-z0-9-]+$/.test(token)) {
    throw new Error('Invalid character in v2 quiz link payload.');
  }
  let out = '';
  for (let i = 0; i < token.length; i++) {
    const ch = token[i];
    if (ch !== '-') {
      out += ch;
      continue;
    }
    const next = token[i + 1];
    if (next === 'a') {
      out += '-';
      i++;
    } else if (next === 'b') {
      out += '_';
      i++;
    } else {
      throw new Error(`Invalid v2 escape sequence at position ${i}.`);
    }
  }
  return out;
}

/** Extract version and token from #v2.<tok>, #v1.<b64>, ?d=<b64>, full URL, or bare <b64>. */
function extractEncodedToken(hashOrPayload: string): { version: 'v1' | 'v2'; token: string } {
  let raw = hashOrPayload.trim();
  if (!raw) {
    throw new Error('Quiz link payload is empty.');
  }

  const hashIdx = raw.indexOf('#');
  if (hashIdx >= 0) {
    raw = raw.slice(hashIdx + 1).trim();
  } else if (raw.startsWith('?') || /(?:^|[?&])d=/.test(raw)) {
    const queryStart = raw.indexOf('?');
    const queryStr = queryStart >= 0 ? raw.slice(queryStart + 1) : raw;
    const params = new URLSearchParams(queryStr);
    const dVal = params.get('d');
    if (!dVal) {
      throw new Error('Missing "d" query parameter in quiz URL.');
    }
    raw = dVal.trim();
  }

  if (raw.startsWith('v2.')) {
    return { version: 'v2', token: raw.slice(3) };
  }

  if (raw.startsWith('v1.')) {
    return { version: 'v1', token: raw.slice(3) };
  }

  const versionMatch = raw.match(/^(v\d+)\./);
  if (versionMatch) {
    throw new Error(
      `Unsupported quiz payload version "${versionMatch[1]}". Expected "v2" or "v1".`,
    );
  }

  return { version: 'v1', token: raw };
}

/** Encode a QuizBundle into WhatsApp-safe "v2.<token>" (no '_', '*', '~') using raw deflate level 9. */
export function encodeBundle(bundle: QuizBundle): string {
  const envelope = buildEnvelope(bundle);
  const compressed = deflateSync(envelope, { level: 9 });
  return `v2.${encodeWhatsappSafe(encodeBase64Url(compressed))}`;
}

/** Decode "#v2.<tok>", "#v1.<b64>", "?d=<b64>", or bare "<b64>" back into a QuizBundle. */
export function decodeBundle(hashOrPayload: string): QuizBundle {
  const { version, token } = extractEncodedToken(hashOrPayload);
  const b64Token = version === 'v2' ? decodeWhatsappSafe(token) : token;
  const compressed = decodeBase64Url(b64Token);

  let raw: Uint8Array;
  try {
    raw = inflateSync(compressed);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(`Corrupted quiz payload: failed to decompress deflate stream (${detail}).`);
  }

  if (raw.length < 2 || raw[1] !== 0x0a) {
    throw new Error('Invalid quiz envelope: missing format header.');
  }

  const kindByte = raw[0];
  if (kindByte === 0x50) {
    // 'P\n<qLen>\n<questions><solutions>'
    const secondNl = raw.indexOf(0x0a, 2);
    if (secondNl < 0) {
      throw new Error('Invalid pair quiz envelope: missing question byte-length delimiter.');
    }
    const lenAscii = new TextDecoder('ascii').decode(raw.subarray(2, secondNl));
    if (!/^\d+$/.test(lenAscii)) {
      throw new Error(`Invalid pair quiz envelope: malformed question length "${lenAscii}".`);
    }
    const qLen = Number.parseInt(lenAscii, 10);
    const bodyStart = secondNl + 1;
    if (!Number.isSafeInteger(qLen) || bodyStart + qLen > raw.length) {
      throw new Error('Invalid pair quiz envelope: question byte length exceeds payload size.');
    }

    try {
      const questionsMd = textDecoder.decode(raw.subarray(bodyStart, bodyStart + qLen));
      const solutionsMd = textDecoder.decode(raw.subarray(bodyStart + qLen));
      return { kind: 'pair', questionsMd, solutionsMd };
    } catch {
      throw new Error('Invalid pair quiz envelope: payload is not valid UTF-8.');
    }
  }

  if (kindByte === 0x53) {
    // 'S\n<combined>'
    try {
      const questionsMd = textDecoder.decode(raw.subarray(2));
      return { kind: 'single', questionsMd, solutionsMd: '' };
    } catch {
      throw new Error('Invalid single quiz envelope: payload is not valid UTF-8.');
    }
  }

  throw new Error(`Invalid quiz envelope kind byte: 0x${kindByte.toString(16)}.`);
}

/** Deterministic 12-char lowercase hex identifier derived from the payload string. */
export function computeQuizId(payload: string): string {
  const bytes = textEncoder.encode(payload);
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;

  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    h1 ^= b;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 = (h2 ^ (b + ((i & 0xff) << 3))) >>> 0;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }

  // Final avalanche mix (keep unsigned 32-bit before hex formatting)
  h1 ^= h1 >>> 16;
  h1 = Math.imul(h1, 0x7feb352d) >>> 0;
  h1 = (h1 ^ (h1 >>> 15)) >>> 0;

  h2 ^= h2 >>> 13;
  h2 = Math.imul(h2, 0xc2b2ae35) >>> 0;
  h2 = (h2 ^ (h2 >>> 16)) >>> 0;

  const part1 = h1.toString(16).padStart(8, '0');
  const part2 = (h2 & 0xffff).toString(16).padStart(4, '0');
  return part1 + part2;
}

/** Return UTF-8 plaintext byte count, encoded character count, and compression ratio. */
export function getCompressionStats(
  bundle: QuizBundle,
  encoded: string,
): { rawBytes: number; encodedChars: number; ratio: number } {
  const rawBytes =
    textEncoder.encode(bundle.questionsMd).length +
    textEncoder.encode(bundle.solutionsMd).length;
  const encodedChars = encoded.length;
  const ratio = rawBytes > 0 ? Number((encodedChars / rawBytes).toFixed(4)) : 0;
  return { rawBytes, encodedChars, ratio };
}
