import { createApiMiddleware } from './api.js';
import { loadEnvironment, readNonNegativeNumber, readPositiveInteger } from './env.js';
import { SupabaseSeedStore } from './supabase-store.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export function createServerRuntime(env: NodeJS.ProcessEnv = process.env) {
  loadEnvironment(env);
  const supabaseUrl = env.SUPABASE_URL?.trim() || env.VITE_SUPABASE_URL?.trim();
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const store = supabaseUrl && serviceRoleKey
    ? new SupabaseSeedStore(supabaseUrl, serviceRoleKey)
    : undefined;
  const activeWindowSeconds = readPositiveInteger(env.ACTIVE_WINDOW_SECONDS, 120);
  const retentionDays = readNonNegativeNumber(env.RETENTION_DAYS, 0);
  const now = (): number => Date.now();
  let retentionTimer: NodeJS.Timeout | undefined;
  let rateLimitTimer: NodeJS.Timeout | undefined;

  if (store && retentionDays > 0) {
    const prune = (): void => {
      void store.deleteOlderThan(now() - retentionDays * DAY_MS)
        .catch(() => console.error('Unable to apply seed retention policy'));
    };
    prune();
    retentionTimer = setInterval(prune, DAY_MS);
    retentionTimer.unref();
  }

  if (store) {
    const purge = (): void => {
      void store.purgeRateLimits(now() - DAY_MS)
        .catch(() => console.error('Unable to purge stale rate limits'));
    };
    purge();
    rateLimitTimer = setInterval(purge, DAY_MS);
    rateLimitTimer.unref();
  } else {
    console.warn('Supabase API disabled; configure SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY');
  }

  const middleware = createApiMiddleware({
    store,
    devPhrase: env.DEV_PHRASE,
    sessionSecret: env.SESSION_SECRET,
    trustProxy: env.TRUST_PROXY === '1',
    activeWindowSeconds,
    now,
  });

  return {
    middleware,
    close(): void {
      if (retentionTimer) clearInterval(retentionTimer);
      if (rateLimitTimer) clearInterval(rateLimitTimer);
    },
  };
}
