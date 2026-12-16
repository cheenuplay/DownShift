import { createApiMiddleware } from './api.js';
import { SupabaseSeedStore } from './supabase-store.js';

export function createApplicationApiMiddleware(
  env: NodeJS.ProcessEnv = process.env,
) {
  const supabaseUrl = env.SUPABASE_URL?.trim() || env.VITE_SUPABASE_URL?.trim();
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const store = supabaseUrl && serviceRoleKey
    ? new SupabaseSeedStore(supabaseUrl, serviceRoleKey)
    : undefined;
  const configuredActiveWindow = Number(env.ACTIVE_WINDOW_SECONDS);
  const activeWindowSeconds = Number.isSafeInteger(configuredActiveWindow) &&
      configuredActiveWindow > 0
    ? configuredActiveWindow
    : 120;

  if (!store) {
    console.warn('Supabase API disabled; configure SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY');
  }

  return createApiMiddleware({
    store,
    devPhrase: env.DEV_PHRASE,
    sessionSecret: env.SESSION_SECRET,
    trustProxy: env.TRUST_PROXY === '1',
    activeWindowSeconds,
  });
}
