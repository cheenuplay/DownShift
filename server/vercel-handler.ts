import { type IncomingMessage, type ServerResponse } from 'node:http';
import { createApplicationApiMiddleware } from './application-api.js';

export function createVercelHandler() {
  const middleware = createApplicationApiMiddleware();
  return (req: IncomingMessage, res: ServerResponse): void => {
    middleware(req, res, (error?: unknown) => {
      if (error) {
        console.error('API request failed', error);
        res.statusCode = 500;
        res.end('Internal server error');
        return;
      }
      if (!res.writableEnded) {
        res.statusCode = 404;
        res.end('Not found');
      }
    });
  };
}
