import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { performance } from 'node:perf_hooks';
import type { TLSSocket } from 'node:tls';
import type { ConnectionMode } from '../src/types/signal';

export type NextFunction = (err?: unknown) => void;

const CHUNK_SIZE = 256 * 1024;
const DEFAULT_DOWNLOAD_BYTES = 8 * 1024 * 1024;
const MIN_DOWNLOAD_BYTES = 1024;
const MAX_TRANSFER_BYTES = 50 * 1024 * 1024;

// Pre-generated once at module load to avoid per-request CSPRNG overhead while
// preventing HTTP compression or deduplication artifacts.
const RANDOM_RING_BUFFER = crypto.randomBytes(CHUNK_SIZE);

function setNoStoreHeaders(res: ServerResponse): void {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('X-Content-Type-Options', 'nosniff');
}

function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  if (res.writableEnded || res.destroyed) {
    return;
  }
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(JSON.stringify(body));
}

function firstHeaderValue(value: string | string[] | undefined): string | null {
  if (typeof value === 'string') {
    const first = value.split(',')[0]?.trim();
    return first && first.length > 0 ? first : null;
  }
  if (Array.isArray(value) && value.length > 0) {
    const first = value[0]?.split(',')[0]?.trim();
    return first && first.length > 0 ? first : null;
  }
  return null;
}

function normalizeIp(rawIp: string | null): string | null {
  if (!rawIp) {
    return null;
  }
  const trimmed = rawIp.trim();
  if (!trimmed) {
    return null;
  }
  const mappedMatch = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(trimmed);
  if (mappedMatch) {
    return mappedMatch[1];
  }
  return trimmed;
}

function detectConnectionMode(clientIp: string | null): ConnectionMode {
  if (!clientIp) {
    return 'network-node';
  }
  const lower = clientIp.toLowerCase();
  if (lower === '127.0.0.1' || lower === '::1' || lower === 'localhost' || lower.startsWith('127.')) {
    return 'local-loopback';
  }
  return 'network-node';
}

function parseDownloadBytes(url: URL): number {
  const raw = url.searchParams.get('bytes');
  if (raw === null || raw.trim() === '') {
    return DEFAULT_DOWNLOAD_BYTES;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    return DEFAULT_DOWNLOAD_BYTES;
  }
  return Math.min(MAX_TRANSFER_BYTES, Math.max(MIN_DOWNLOAD_BYTES, Math.floor(parsed)));
}

function handlePing(req: IncomingMessage, res: ServerResponse): void {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }
  setNoStoreHeaders(res);
  res.statusCode = 204;
  res.end();
}

function handleDownload(req: IncomingMessage, res: ServerResponse, url: URL): void {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  const totalBytes = parseDownloadBytes(url);
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Length', String(totalBytes));
  res.setHeader('Content-Encoding', 'identity');
  res.setHeader('Cache-Control', 'no-store, no-transform');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method === 'HEAD') {
    res.end();
    return;
  }

  let remaining = totalBytes;
  let offset = 0;
  let closed = false;
  let waitingForDrain = false;

  const onDrain = (): void => {
    waitingForDrain = false;
    pump();
  };

  const cleanup = (): void => {
    if (closed) {
      return;
    }
    closed = true;
    res.removeListener('drain', onDrain);
    res.removeListener('close', onResClose);
    res.removeListener('error', cleanup);
    req.removeListener('aborted', cleanup);
    req.removeListener('close', onReqClose);
  };

  const onResClose = (): void => {
    if (!res.writableEnded) {
      cleanup();
    }
  };

  // On Node 18+, `req` emits `close` as soon as the GET body finishes reading,
  // so only abort when the underlying socket/request was actually interrupted.
  const onReqClose = (): void => {
    if (!res.writableEnded && (req.destroyed || req.socket?.destroyed)) {
      cleanup();
    }
  };

  res.once('close', onResClose);
  res.once('error', cleanup);
  req.once('aborted', cleanup);
  req.once('close', onReqClose);

  const pump = (): void => {
    if (closed || waitingForDrain || res.destroyed || res.writableEnded) {
      return;
    }

    while (remaining > 0) {
      const available = CHUNK_SIZE - offset;
      const toSend = Math.min(remaining, available);
      const chunk = RANDOM_RING_BUFFER.subarray(offset, offset + toSend);
      remaining -= toSend;
      offset = (offset + toSend) % CHUNK_SIZE;

      const canContinue = res.write(chunk);
      if (!canContinue) {
        waitingForDrain = true;
        res.once('drain', onDrain);
        return;
      }
      if (closed || res.destroyed) {
        return;
      }
    }

    cleanup();
    if (!res.writableEnded && !res.destroyed) {
      res.end();
    }
  };

  pump();
}

function handleUpload(req: IncomingMessage, res: ServerResponse): void {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  const start = performance.now();
  let bytesReceived = 0;
  let finished = false;

  const rejectTooLarge = (): void => {
    if (finished) {
      return;
    }
    finished = true;
    req.removeAllListeners('data');
    req.removeAllListeners('end');
    req.pause();
    res.setHeader('Connection', 'close');
    sendJson(res, 413, {
      error: 'Upload payload exceeds limit',
      maxBytes: MAX_TRANSFER_BYTES,
    });
    if (!req.destroyed) {
      req.destroy();
    }
  };

  const declaredLength = req.headers['content-length'];
  if (typeof declaredLength === 'string') {
    const parsedLength = Number(declaredLength);
    if (Number.isFinite(parsedLength) && parsedLength > MAX_TRANSFER_BYTES) {
      rejectTooLarge();
      return;
    }
  }

  req.on('data', (chunk: Buffer) => {
    if (finished) {
      return;
    }
    bytesReceived += chunk.byteLength;
    if (bytesReceived > MAX_TRANSFER_BYTES) {
      rejectTooLarge();
    }
  });

  req.once('aborted', () => {
    finished = true;
  });

  req.once('error', () => {
    if (finished) {
      return;
    }
    finished = true;
    if (!res.headersSent) {
      sendJson(res, 400, { error: 'Upload stream interrupted' });
    }
  });

  req.once('end', () => {
    if (finished) {
      return;
    }
    finished = true;
    const serverDurationMs = Math.max(0, Number((performance.now() - start).toFixed(3)));
    sendJson(res, 200, { bytesReceived, serverDurationMs });
  });
}

function handleConnectionInfo(req: IncomingMessage, res: ServerResponse): void {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  const forwardedIp = firstHeaderValue(req.headers['x-forwarded-for']);
  const clientIp = normalizeIp(forwardedIp ?? req.socket?.remoteAddress ?? null);
  const serverHost =
    firstHeaderValue(req.headers['x-forwarded-host']) ??
    firstHeaderValue(req.headers.host) ??
    'localhost';
  const forwardedProto = firstHeaderValue(req.headers['x-forwarded-proto'])?.toLowerCase();
  const socketEncrypted = Boolean((req.socket as TLSSocket | undefined)?.encrypted);
  const tls = forwardedProto === 'https' || socketEncrypted;
  const httpVersion = req.httpVersion || '1.1';
  const protocol = httpVersion === '2.0' || httpVersion === '2' ? 'HTTP/2' : `HTTP/${httpVersion}`;
  const mode = detectConnectionMode(clientIp);
  const serverTimeIso = new Date().toISOString();

  sendJson(res, 200, {
    clientIp,
    serverHost,
    protocol,
    tls,
    mode,
    serverTimeIso,
  });
}

export function speedMiddleware(
  req: IncomingMessage,
  res: ServerResponse,
  next: NextFunction,
): void {
  const rawUrl = req.url ?? '/';
  let url: URL;
  try {
    url = new URL(rawUrl, 'http://localhost');
  } catch {
    const pathname = rawUrl.split('?')[0] ?? '/';
    if (!pathname.startsWith('/api/')) {
      next();
      return;
    }
    sendJson(res, 400, { error: 'Invalid request URL' });
    return;
  }

  const { pathname } = url;
  if (!pathname.startsWith('/api/')) {
    next();
    return;
  }

  if (pathname === '/api/ping') {
    handlePing(req, res);
    return;
  }

  if (pathname === '/api/download') {
    handleDownload(req, res, url);
    return;
  }

  if (pathname === '/api/upload') {
    handleUpload(req, res);
    return;
  }

  if (pathname === '/api/connection-info') {
    handleConnectionInfo(req, res);
    return;
  }

  sendJson(res, 404, { error: 'Not found' });
}
