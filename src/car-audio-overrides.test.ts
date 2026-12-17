import { describe, expect, it } from 'vitest';
import {
  fetchCarAudioManifest,
  parseCarAudioManifest,
} from './car-audio-overrides';

describe('car audio manifests', () => {
  it('rejects unsafe filenames and malformed loop entries', () => {
    expect(parseCarAudioManifest({ pops: ['../pop.wav'] })).toBeNull();
    expect(parseCarAudioManifest({ loops: { idle: { file: 'idle.wav', recordedRpm: 0 } } })).toBeNull();
  });

  it('falls back for a missing manifest served as an HTML 200 page', async () => {
    const manifest = await fetchCarAudioManifest('custom-car', async () => new Response(
      '<!doctype html><html></html>',
      { status: 200, headers: { 'content-type': 'text/html' } },
    ));
    expect(manifest).toBeNull();
  });
});
