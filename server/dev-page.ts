import { type IncomingMessage, type ServerResponse } from 'node:http';
import { type NextFunction } from './api.js';

export function devPageMiddleware(
  req: IncomingMessage,
  res: ServerResponse,
  next: NextFunction,
): void {
  const url = req.url ?? '/';
  const queryIndex = url.indexOf('?');
  const pathname = queryIndex < 0 ? url : url.slice(0, queryIndex);
  if (pathname === '/dev' || pathname === '/dev/' || pathname === '/dev/index.html') {
    res.setHeader('X-Robots-Tag', 'noindex');
    if (pathname !== '/dev/index.html') {
      req.url = `/dev/index.html${queryIndex < 0 ? '' : url.slice(queryIndex)}`;
    }
  }
  next();
}
