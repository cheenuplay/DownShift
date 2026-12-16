import { type IncomingMessage, type ServerResponse } from 'node:http';
import { errorMessage, redactSecrets } from './api-errors.js';
import { createApplicationApiMiddleware } from './application-api.js';

export function createVercelHandler() {
  const middleware = createApplicationApiMiddleware();
  const secrets = [
    process.env.SUPABASE_URL,
    process.env.VITE_SUPABASE_URL,
    process.env.SUPABASE_SECRET_KEY,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    process.env.DEV_PHRASE,
    process.env.SESSION_SECRET,
  ];
  return (req: IncomingMessage, res: ServerResponse): void => {
    middleware(req, res, (error?: unknown) => {
      if (error) {
        const message = redactSecrets(errorMessage(error), secrets);
        console.error(`[api] API route failure: ${message}`);
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ error: 'internal_error' }));
        return;
      }
      if (!res.writableEnded) {
        res.statusCode = 404;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ error: 'not_found' }));
      }
    });
  };
}
