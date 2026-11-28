import { describe, expect, it } from 'vitest';
import { deviceLandscape, watchLayoutOf } from './watchLayout';

describe('watchLayoutOf', () => {
  const web = { tv: false };

  it('two columns where there is room for them', () => {
    expect(watchLayoutOf({ ...web, width: 1440, height: 900, landscape: true })).toBe('wide');
    expect(watchLayoutOf({ ...web, width: 1024, height: 768, landscape: true })).toBe('wide');
  });

  it('one column on a phone held upright, a tablet, a narrow window', () => {
    expect(watchLayoutOf({ ...web, width: 375, height: 812, landscape: false })).toBe('column');
    expect(watchLayoutOf({ ...web, width: 768, height: 1024, landscape: false })).toBe('column');
    expect(watchLayoutOf({ ...web, width: 900, height: 700, landscape: true })).toBe('column');
  });

  it('the stage alone on a phone on its side', () => {
    expect(watchLayoutOf({ ...web, width: 812, height: 375, landscape: true })).toBeNull();
  });

  it('an upright phone stays in its column while a keyboard takes most of the window', () => {
    expect(watchLayoutOf({ ...web, width: 360, height: 280, landscape: false })).toBe('column');
  });

  it('the Fire TV app has two columns in its 960 px window', () => {
    expect(watchLayoutOf({ tv: true, width: 960, height: 540, landscape: true })).toBe('wide');
  });

  it('without a word about a TV there is none', () => {
    expect(watchLayoutOf({ width: 412, height: 892, landscape: false })).toBe('column');
  });
});

describe('deviceLandscape', () => {
  it('asks the device where it can', () => {
    expect(deviceLandscape({ innerWidth: 360, innerHeight: 280, screen: { orientation: { type: 'portrait-primary' } } })).toBe(false);
    expect(deviceLandscape({ innerWidth: 812, innerHeight: 375, screen: { orientation: { type: 'landscape-secondary' } } })).toBe(true);
  });

  it('reads the old angle where that is all there is', () => {
    expect(deviceLandscape({ innerWidth: 375, innerHeight: 300, orientation: 0 })).toBe(false);
    expect(deviceLandscape({ innerWidth: 667, innerHeight: 375, orientation: -90 })).toBe(true);
  });

  it('falls back to the window\'s shape', () => {
    expect(deviceLandscape({ innerWidth: 800, innerHeight: 600 })).toBe(true);
    expect(deviceLandscape({ innerWidth: 600, innerHeight: 800 })).toBe(false);
  });
});
