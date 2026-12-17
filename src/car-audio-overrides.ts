export type CarLoopSlot = 'idle' | 'low' | 'mid' | 'high';

export interface CarAudioLoop {
  file: string;
  recordedRpm: number;
}

export interface CarAudioManifest {
  loops: Partial<Record<CarLoopSlot, CarAudioLoop>>;
  pops: string[];
  whistleLoop?: string;
}

const LOOP_SLOTS: readonly CarLoopSlot[] = ['idle', 'low', 'mid', 'high'];
const AUDIO_FILE_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]*\.(wav|mp3|ogg|webm)$/i;

export function parseCarAudioManifest(value: unknown): CarAudioManifest | null {
  if (!isRecord(value)) return null;
  const loops: Partial<Record<CarLoopSlot, CarAudioLoop>> = {};
  const rawLoops = value.loops;
  if (rawLoops !== undefined) {
    if (!isRecord(rawLoops)) return null;
    for (const [slot, loop] of Object.entries(rawLoops)) {
      if (!LOOP_SLOTS.includes(slot as CarLoopSlot) || !isRecord(loop)) return null;
      if (
        typeof loop.file !== 'string' ||
        !AUDIO_FILE_PATTERN.test(loop.file) ||
        typeof loop.recordedRpm !== 'number' ||
        !Number.isFinite(loop.recordedRpm) ||
        loop.recordedRpm <= 0
      ) return null;
      loops[slot as CarLoopSlot] = { file: loop.file, recordedRpm: loop.recordedRpm };
    }
  }

  const pops: string[] = [];
  if (value.pops !== undefined) {
    if (
      !Array.isArray(value.pops) ||
      value.pops.length > 32 ||
      !value.pops.every((file: unknown): file is string =>
        typeof file === 'string' && AUDIO_FILE_PATTERN.test(file))
    ) return null;
    pops.push(...value.pops);
  }

  let whistleLoop: string | undefined;
  if (value.whistleLoop !== undefined) {
    if (typeof value.whistleLoop !== 'string' || !AUDIO_FILE_PATTERN.test(value.whistleLoop)) return null;
    whistleLoop = value.whistleLoop;
  }
  if (Object.keys(loops).length === 0 && pops.length === 0 && whistleLoop === undefined) return null;
  return whistleLoop === undefined ? { loops, pops } : { loops, pops, whistleLoop };
}

export async function fetchCarAudioManifest(
  carId: string,
  fetcher: typeof fetch = fetch,
): Promise<CarAudioManifest | null> {
  if (!/^[a-z0-9-]+$/.test(carId)) return null;
  try {
    const response = await fetcher(`/audio/cars/${carId}/manifest.json`);
    if (!response.ok || !response.headers.get('content-type')?.toLowerCase().includes('json')) return null;
    const parsed: unknown = await response.json();
    return parseCarAudioManifest(parsed);
  } catch {
    return null;
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
