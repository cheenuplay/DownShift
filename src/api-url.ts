import { Capacitor } from '@capacitor/core';

export const LIVE_API_BASE_URL = 'https://downshift-orpin.vercel.app';

/**
 * Resolves backend API routes:
 * - On normal web deployments: relative path (`/api/...`) so same-origin cookies & proxies work.
 * - Inside the offline-bundled Android Capacitor APK: full live Vercel URL so heartbeat, bans,
 *   seeds, and feedback still connect to Supabase whenever the device is online.
 */
export function apiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  if (Capacitor.isNativePlatform()) {
    return `${LIVE_API_BASE_URL}${normalized}`;
  }
  return normalized;
}
