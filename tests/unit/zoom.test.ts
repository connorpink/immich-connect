import { describe, expect, it } from 'vitest';
import {
  FITTED,
  fit,
  maxScale,
  pinch,
  settle,
  toggleZoom,
  zoomAt,
  type Point,
  type View,
} from '../../src/lib/zoom.ts';

const phone = { width: 400, height: 800 };
const landscape = fit({ width: 4000, height: 3000 }, phone);
/** Which spot of the photo is shown at this point of the screen. */
const spotAt = (view: View, point: Point) => ({
  x: (point.x - view.x) / view.scale,
  y: (point.y - view.y) / view.scale,
});
const close = (a: Point, b: Point) => {
  expect(a.x).toBeCloseTo(b.x);
  expect(a.y).toBeCloseTo(b.y);
};

it('fits photos of any shape', () => {
  expect(landscape).toEqual({ width: 400, height: 300 });
  expect(fit({ width: 1000, height: 4000 }, phone)).toEqual({ width: 200, height: 800 });
  expect(fit({ width: 0, height: 0 }, phone)).toEqual(phone);
});

it('lets large photos be zoomed further', () => {
  expect(maxScale(4000, landscape)).toBe(10);
  expect(maxScale(0, landscape)).toBe(4);
  expect(maxScale(50_000, landscape)).toBe(12);
});

it('keeps the spot under a double tap in place, and goes back', () => {
  const point = { x: 90, y: -40 };
  const zoomed = toggleZoom(FITTED, point);
  close(spotAt(zoomed, point), spotAt(FITTED, point));
  expect(zoomed.scale).toBeGreaterThan(2);
  expect(toggleZoom(zoomed, point)).toEqual(FITTED);
});

describe('two fingers', () => {
  const start = { view: { scale: 1.5, x: 20, y: 10 }, middle: { x: 50, y: 60 }, distance: 100 };

  it('keep what is between them between them', () => {
    const middle = { x: -30, y: 90 };
    const view = pinch(start, middle, 200, 4);
    expect(view.scale).toBe(3);
    close(spotAt(view, middle), spotAt(start.view, start.middle));
  });

  it('only move the photo when they do not spread', () =>
    expect(pinch(start, { x: 60, y: 40 }, 100, 4)).toEqual({ scale: 1.5, x: 30, y: -10 }));

  it('give way a little at the limits', () => {
    const far = pinch(start, start.middle, 1000, 4).scale;
    expect(far).toBeGreaterThan(4);
    expect(far).toBeLessThan(7);
    expect(pinch(start, start.middle, 10, 4).scale).toBeGreaterThanOrEqual(0.5);
    expect(Number.isFinite(pinch({ ...start, distance: 0 }, start.middle, 50, 4).scale)).toBe(true);
  });
});

describe('letting go', () => {
  it('returns to the full photo when it was made smaller', () =>
    expect(settle({ scale: 0.6, x: 80, y: -30 }, landscape, phone, 4)).toEqual(FITTED));

  it('leaves no gap at the sides', () => {
    // Three times as large: 1200 x 900 on a screen of 400 x 800.
    expect(settle({ scale: 3, x: 999, y: -999 }, landscape, phone, 4)).toEqual({
      scale: 3,
      x: 400,
      y: -50,
    });
    // Still lower than the screen, so it stays in the middle.
    expect(settle({ scale: 2, x: 0, y: 70 }, landscape, phone, 4).y).toBe(0);
  });

  it('keeps the middle when it was zoomed too far', () => {
    const over = zoomAt(FITTED, { x: 10, y: 5 }, 6);
    const view = settle(over, landscape, phone, 4);
    expect(view.scale).toBe(4);
    close(spotAt(view, { x: 0, y: 0 }), spotAt(over, { x: 0, y: 0 }));
  });
});
