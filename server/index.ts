import { createReadStream, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { devPageMiddleware } from './dev-page.js';
import { readPositiveInteger } from './env.js';
import { createServerRuntime } from './runtime.js';

const CONTENT_TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.wav': 'audio/wav',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

function sendError(res: ServerResponse, statusCode: number, message: string): void {
  res.removeHeader('Content-Length');
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.end(message);
}

function serveStatic(
  req: IncomingMessage,
  res: ServerResponse,
  distDirectory: string,
): void {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    sendError(res, 405, 'Method not allowed');
    return;
  }

  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
  } catch {
    sendError(res, 400, 'Invalid request path');
    return;
  }

  let relativePath = pathname === '/' ? 'index.html' : pathname.slice(1);
  if (pathname === '/dev' || pathname === '/dev/') relativePath = 'dev/index.html';
  const filePath = resolve(distDirectory, relativePath);
  const fileRelativeToDist = relative(distDirectory, filePath);
  if (
    fileRelativeToDist === '..' ||
    fileRelativeToDist.startsWith(`..${sep}`) ||
    isAbsolute(fileRelativeToDist)
  ) {
    sendError(res, 403, 'Forbidden');
    return;
  }

  let fileSize: number;
  try {
    const file = statSync(filePath);
    if (!file.isFile()) {
      sendError(res, 404, 'Not found');
      return;
    }
    fileSize = file.size;
  } catch {
    sendError(res, 404, 'Not found');
    return;
  }

  res.statusCode = 200;
  res.setHeader('Content-Type', CONTENT_TYPES[extname(filePath)] ?? 'application/octet-stream');
  res.setHeader('Content-Length', fileSize);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }

  const stream = createReadStream(filePath);
  stream.on('error', () => {
    if (!res.headersSent) sendError(res, 500, 'Unable to read file');
    else res.destroy();
  });
  stream.pipe(res);
}

const runtime = createServerRuntime();
const distDirectory = resolve(process.cwd(), 'dist');
const server = createServer((req, res) => {
  runtime.middleware(req, res, (error?: unknown) => {
    if (error) {
      sendError(res, 500, 'Internal server error');
      return;
    }
    devPageMiddleware(req, res, () => serveStatic(req, res, distDirectory));
  });
});
const port = readPositiveInteger(process.env.PORT, 3000);

server.once('close', runtime.close);
server.listen(port, () => {
  console.log(`GEAR Up: DownShift server listening on port ${port}`);
});
