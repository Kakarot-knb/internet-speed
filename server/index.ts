import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { speedMiddleware } from './speedMiddleware';

const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 4173);

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(CURRENT_DIR, '..', 'dist');

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

function sendPlainError(res: http.ServerResponse, statusCode: number, message: string): void {
  if (res.writableEnded || res.destroyed) {
    return;
  }
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(message);
}

function cacheHeaderFor(pathname: string, resolvedPath: string): string {
  if (pathname.startsWith('/assets/') || pathname.startsWith('/fonts/')) {
    return 'public, max-age=31536000, immutable';
  }
  if (path.basename(resolvedPath) === 'index.html' || path.extname(resolvedPath) === '.html') {
    return 'no-cache';
  }
  return 'public, max-age=3600';
}

function serveFile(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  filePath: string,
): void {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(filePath);
    if (!stat.isFile()) {
      sendPlainError(res, 404, 'Not found');
      return;
    }
  } catch {
    sendPlainError(res, 404, 'Not found');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  res.statusCode = 200;
  res.setHeader('Content-Type', MIME_TYPES[ext] ?? 'application/octet-stream');
  res.setHeader('Content-Length', String(stat.size));
  res.setHeader('Cache-Control', cacheHeaderFor(pathname, filePath));
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method === 'HEAD') {
    res.end();
    return;
  }

  const stream = fs.createReadStream(filePath);
  const onClose = (): void => {
    if (!stream.destroyed) {
      stream.destroy();
    }
  };
  res.once('close', onClose);
  stream.once('error', () => {
    res.removeListener('close', onClose);
    if (!res.headersSent) {
      sendPlainError(res, 500, 'Internal server error');
    } else if (!res.writableEnded) {
      res.end();
    }
  });
  stream.once('end', () => {
    res.removeListener('close', onClose);
  });
  stream.pipe(res);
}

function serveStatic(req: http.IncomingMessage, res: http.ServerResponse): void {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    sendPlainError(res, 405, 'Method not allowed');
    return;
  }

  const rawPath = (req.url ?? '/').split('?')[0] ?? '/';
  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(rawPath);
  } catch {
    sendPlainError(res, 400, 'Bad request');
    return;
  }

  const normalized = path.posix.normalize(`/${decodedPath}`);
  const relative = normalized === '/' ? 'index.html' : normalized.slice(1);
  const candidate = path.resolve(DIST_DIR, relative);

  if (candidate !== DIST_DIR && !candidate.startsWith(DIST_DIR + path.sep)) {
    sendPlainError(res, 403, 'Forbidden');
    return;
  }

  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    serveFile(req, res, normalized, candidate);
    return;
  }

  const indexPath = path.resolve(DIST_DIR, 'index.html');
  if (path.extname(normalized) === '' && fs.existsSync(indexPath)) {
    serveFile(req, res, '/index.html', indexPath);
    return;
  }

  sendPlainError(res, 404, 'Not found');
}

const server = http.createServer((req, res) => {
  speedMiddleware(req, res, () => {
    serveStatic(req, res);
  });
});

let shuttingDown = false;

function shutdown(signal: string): void {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  console.log(`Received ${signal}, shutting down SIGNAL server...`);
  const forceTimer = setTimeout(() => {
    process.exit(1);
  }, 5000);
  forceTimer.unref();

  server.close((err) => {
    clearTimeout(forceTimer);
    if (err) {
      console.error('Error while closing server:', err);
      process.exit(1);
    }
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

server.listen(PORT, HOST, () => {
  console.log(`SIGNAL server listening at http://${HOST}:${PORT}`);
});
