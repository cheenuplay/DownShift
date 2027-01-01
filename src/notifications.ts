import { apiUrl } from './api-url';

export const APP_VERSION = '2.0.1';
const GITHUB_LATEST_RELEASE_URL = 'https://api.github.com/repos/cheenuplay/DownShift/releases/latest';
const DISMISSED_NOTIFICATIONS_KEY = 'dsDismissedNotifications';
const POLL_INTERVAL_MS = 60_000;

export interface LiveNotification {
  id: number;
  title: string;
  message: string;
  level: 'info' | 'update' | 'warning' | 'alert';
  ctaLabel: string | null;
  ctaUrl: string | null;
}

export interface UpdateInfo {
  version: string;
  tagName: string;
  notes: string;
  downloadUrl: string;
  releaseUrl: string;
}

function loadDismissed(): Set<number> {
  try {
    const raw = localStorage.getItem(DISMISSED_NOTIFICATIONS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((v): v is number => typeof v === 'number'));
  } catch {
    return new Set();
  }
}

function saveDismissed(ids: Set<number>): void {
  try {
    localStorage.setItem(DISMISSED_NOTIFICATIONS_KEY, JSON.stringify([...ids].slice(-100)));
  } catch {}
}

export function parseSemver(raw: string): [number, number, number] | null {
  const m = raw.match(/(\d+)\.(\d+)\.(\d+)/);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

export function isNewerVersion(current: string, candidate: string): boolean {
  const a = parseSemver(current);
  const b = parseSemver(candidate);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i += 1) {
    if (b[i]! > a[i]!) return true;
    if (b[i]! < a[i]!) return false;
  }
  return false;
}

function renderBanner(item: LiveNotification, dismissed: Set<number>): void {
  const banner = document.getElementById('notify-banner');
  const titleEl = document.getElementById('notify-banner-title');
  const msgEl = document.getElementById('notify-banner-msg');
  const ctaEl = document.getElementById('notify-banner-cta') as HTMLAnchorElement | null;
  const closeEl = document.getElementById('notify-banner-close');
  if (!banner || !titleEl || !msgEl || !closeEl) return;

  banner.className = `notify-banner level-${item.level}`;
  titleEl.textContent = item.title;
  msgEl.textContent = item.message;
  if (ctaEl) {
    if (item.ctaUrl && /^https:\/\//i.test(item.ctaUrl)) {
      ctaEl.href = item.ctaUrl;
      ctaEl.textContent = item.ctaLabel || 'Open';
      ctaEl.hidden = false;
    } else {
      ctaEl.hidden = true;
    }
  }
  closeEl.onclick = () => {
    dismissed.add(item.id);
    saveDismissed(dismissed);
    banner.classList.add('hidden');
  };
  banner.classList.remove('hidden');
}

function renderUpdateModal(update: UpdateInfo): void {
  const overlay = document.getElementById('update-overlay');
  const versionEl = document.getElementById('update-version');
  const notesEl = document.getElementById('update-notes');
  const dlEl = document.getElementById('update-download') as HTMLAnchorElement | null;
  const laterEl = document.getElementById('update-later');
  if (!overlay || !versionEl || !notesEl || !dlEl || !laterEl) return;

  versionEl.textContent = `v${APP_VERSION} → v${update.version}`;
  notesEl.textContent = update.notes || 'New improvements and fixes are available.';
  dlEl.href = update.downloadUrl || update.releaseUrl;
  laterEl.onclick = () => overlay.classList.add('hidden');
  overlay.classList.remove('hidden');
}

export async function checkForNotifications(): Promise<void> {
  try {
    const response = await fetch(apiUrl('/api/notifications'), { cache: 'no-store' });
    if (!response.ok) return;
    const items = (await response.json()) as LiveNotification[];
    if (!Array.isArray(items) || items.length === 0) return;
    const dismissed = loadDismissed();
    const next = items.find((item) => !dismissed.has(item.id));
    if (next) renderBanner(next, dismissed);
  } catch {
    // Offline or backend unavailable — stay completely silent!
  }
}

export async function checkForGithubUpdate(): Promise<void> {
  try {
    const response = await fetch(GITHUB_LATEST_RELEASE_URL, {
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-store',
    });
    if (!response.ok) return;
    const data = (await response.json()) as {
      tag_name?: string;
      body?: string;
      html_url?: string;
      assets?: Array<{ name?: string; browser_download_url?: string }>;
    };
    const tag = data.tag_name ?? '';
    if (!isNewerVersion(APP_VERSION, tag)) return;
    const apk = data.assets?.find((asset) => asset.name?.toLowerCase().endsWith('.apk'));
    const parsed = parseSemver(tag);
    renderUpdateModal({
      version: parsed ? parsed.join('.') : tag,
      tagName: tag,
      notes: (data.body ?? '').trim().slice(0, 500),
      downloadUrl: apk?.browser_download_url ?? data.html_url ?? '',
      releaseUrl: data.html_url ?? '',
    });
  } catch {
    // Offline — skip silently
  }
}

export function startNotificationEngine(): void {
  void checkForNotifications();
  void checkForGithubUpdate();
  window.setInterval(() => { void checkForNotifications(); }, POLL_INTERVAL_MS);
}
