import { createApiMiddleware, type ApiMiddleware } from './api.js';
import { MissingConfigurationError, SupabaseCallError, redactSecrets } from './api-errors.js';
import { SupabaseSeedStore } from './supabase-store.js';

function isSet(value: string | undefined): boolean {
  return Boolean(value?.trim());
}

function createHealthErrorReporter(secrets: readonly (string | undefined)[]) {
  return (error: unknown): string => {
    if (error instanceof MissingConfigurationError) {
      const message = redactSecrets(error.message, secrets);
      console.error(`[api] Supabase health check unavailable: ${message}`);
      return `config_missing: ${message}`;
    }
    if (error instanceof SupabaseCallError) {
      const message = redactSecrets(error.supabaseMessage, secrets);
      console.error(
        `[api] Supabase call ${error.operation} failed (code ${error.code}): ${message}`,
      );
      return `${error.code}: ${message}`;
    }
    const message = redactSecrets(
      error instanceof Error ? error.message : String(error),
      secrets,
    );
    console.error(`[api] Supabase health check failed: ${message}`);
    return message;
  };
}

export function createApplicationApiMiddleware(
  env: NodeJS.ProcessEnv = process.env,
): ApiMiddleware {
  const supabaseUrl = env.SUPABASE_URL?.trim() || env.VITE_SUPABASE_URL?.trim() || undefined;
  const secretKey = env.SUPABASE_SECRET_KEY?.trim() ||
    env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    undefined;
  const authKey = env.SUPABASE_ANON_KEY?.trim() || env.VITE_SUPABASE_ANON_KEY?.trim() || undefined;
  const sessionSecret = env.SESSION_SECRET?.trim() || undefined;
  const store = new SupabaseSeedStore(supabaseUrl, secretKey, undefined, authKey);
  const configuredActiveWindow = Number(env.ACTIVE_WINDOW_SECONDS);
  const activeWindowSeconds = Number.isSafeInteger(configuredActiveWindow) &&
      configuredActiveWindow > 0
    ? configuredActiveWindow
    : 120;
  const secrets = [
    supabaseUrl,
    secretKey,
    sessionSecret,
    env.SUPABASE_URL,
    env.VITE_SUPABASE_URL,
    env.SUPABASE_SECRET_KEY,
    env.SUPABASE_SERVICE_ROLE_KEY,
    env.SESSION_SECRET,
  ];

  const middleware = createApiMiddleware({
    store,
    sessionSecret,
    trustProxy: env.TRUST_PROXY === '1',
    vercelDeployment: env.VERCEL === '1',
    activeWindowSeconds,
    environment: {
      SUPABASE_URL: isSet(env.SUPABASE_URL),
      SECRET_KEY: isSet(secretKey),
      ADMIN_AUTH: isSet(supabaseUrl) && isSet(secretKey),
      SESSION_SECRET: isSet(sessionSecret),
    },
    reportHealthError: createHealthErrorReporter(secrets),
  });

  return (req, res, next): void => {
    middleware(req, res, (error?: unknown) => {
      if (!error) {
        next();
        return;
      }

      if (error instanceof MissingConfigurationError) {
        const message = redactSecrets(error.message, secrets);
        console.error(`[api] Configuration error: ${message}`);
        res.statusCode = 503;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ error: 'config_missing' }));
        return;
      }

      if (error instanceof SupabaseCallError) {
        const message = redactSecrets(error.supabaseMessage, secrets);
        console.error(
          `[api] Supabase call ${error.operation} failed (code ${error.code}): ${message}`,
        );
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ error: 'db_error' }));
        return;
      }

      const message = redactSecrets(
        error instanceof Error ? error.message : String(error),
        secrets,
      );
      console.error(`[api] Internal API error: ${message}`);
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'internal_error' }));
    });
  };
}
