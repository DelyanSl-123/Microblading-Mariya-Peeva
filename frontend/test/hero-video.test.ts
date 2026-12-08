import { describe, expect, it } from 'vitest';
import { shouldPlayHeroVideo } from '../src/modules/hero-video.ts';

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
