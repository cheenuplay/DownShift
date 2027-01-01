import { describe, expect, it } from 'vitest';
import { isNewerVersion, parseSemver } from './notifications';

describe('app update version comparison', () => {
  it('parses semantic versions from GitHub release tags', () => {
    expect(parseSemver('v2.0.1-android')).toEqual([2, 0, 1]);
    expect(parseSemver('2.10.0')).toEqual([2, 10, 0]);
    expect(parseSemver('nightly')).toBeNull();
  });

  it('detects newer versions accurately', () => {
    expect(isNewerVersion('2.0.1', 'v2.0.2-android')).toBe(true);
    expect(isNewerVersion('2.0.1', 'v2.1.0-android')).toBe(true);
    expect(isNewerVersion('2.0.1', 'v3.0.0')).toBe(true);
    expect(isNewerVersion('2.0.1', 'v2.0.1-android')).toBe(false);
    expect(isNewerVersion('2.0.1', 'v1.9.9-android')).toBe(false);
  });
});
