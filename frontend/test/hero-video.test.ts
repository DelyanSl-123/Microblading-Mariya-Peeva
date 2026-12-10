import { describe, expect, it } from 'vitest';
import { heroFadeOpacity, shouldPlayHeroVideo } from '../src/modules/hero-video.ts';

describe('shouldPlayHeroVideo', () => {
  it('plays by default', () => {
    expect(shouldPlayHeroVideo(false, undefined)).toBe(true);
    expect(shouldPlayHeroVideo(false, {})).toBe(true);
    expect(shouldPlayHeroVideo(false, { saveData: false })).toBe(true);
  });
  it('stays off for reduced motion', () => {
    expect(shouldPlayHeroVideo(true, undefined)).toBe(false);
  });
  it('stays off with data saver', () => {
    expect(shouldPlayHeroVideo(false, { saveData: true })).toBe(false);
  });
});

describe('heroFadeOpacity', () => {
  const d = 8;
  it('is fully visible in the middle of the clip', () => {
    expect(heroFadeOpacity(3, d, true)).toBe(1);
    expect(heroFadeOpacity(d - 1, d, true)).toBe(1);
  });
  it('fades out over the last second, down to the plum background', () => {
    expect(heroFadeOpacity(d - 0.5, d, false)).toBeCloseTo(0.5);
    expect(heroFadeOpacity(d - 0.25, d, false)).toBeLessThan(0.5);
    expect(heroFadeOpacity(d, d, false)).toBe(0);
  });
  it('fades back in after a restart, but not on the very first round', () => {
    expect(heroFadeOpacity(0, d, true)).toBe(0);
    expect(heroFadeOpacity(0.4, d, true)).toBeCloseTo(0.5);
    expect(heroFadeOpacity(0.8, d, true)).toBe(1);
    expect(heroFadeOpacity(0, d, false)).toBe(1);
  });
  it('stays visible when the length is unknown or too short', () => {
    expect(heroFadeOpacity(1, NaN, true)).toBe(1);
    expect(heroFadeOpacity(1, Infinity, true)).toBe(1);
    expect(heroFadeOpacity(1, 1.5, true)).toBe(1);
  });
});
