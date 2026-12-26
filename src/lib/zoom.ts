/** The arithmetic behind the photo viewer. Positions are measured from the middle of the screen. */
export interface Point {
  x: number;
  y: number;
}
export interface Size {
  width: number;
  height: number;
}
/** How a photo lies on the screen: enlarged by `scale`, then moved. */
export interface View extends Point {
  scale: number;
}

export const FITTED: View = { scale: 1, x: 0, y: 0 };
/** What a double tap zooms to. */
const CLOSER = 2.5;

const between = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** The size of a photo that just fits the screen. */
export function fit(photo: Size, screen: Size): Size {
  if (!photo.width || !photo.height) return screen;
  const factor = Math.min(screen.width / photo.width, screen.height / photo.height);
  return { width: photo.width * factor, height: photo.height * factor };
}

/** Far enough to see every pixel of a large photo. `longSide` is its real size, in pixels. */
export const maxScale = (longSide: number, fitted: Size) =>
  between(longSide / Math.max(1, fitted.width, fitted.height), 4, 12);

/** Enlarges around one point, which stays where it is on the screen. */
export const zoomAt = (view: View, point: Point, scale: number): View => ({
  scale,
  x: point.x - ((point.x - view.x) * scale) / view.scale,
  y: point.y - ((point.y - view.y) * scale) / view.scale,
});

/** Two fingers: what was between them stays between them, while they spread and move. */
export function pinch(
  start: { view: View; middle: Point; distance: number },
  middle: Point,
  distance: number,
  max: number,
): View {
  const wanted = (start.view.scale * distance) / Math.max(1, start.distance);
  // Gives way a little beyond the limits, so that it does not feel stuck.
  const scale =
    wanted > max ? max * (wanted / max) ** 0.3 : wanted < 1 ? Math.max(0.5, wanted ** 0.5) : wanted;
  const { x, y } = zoomAt(start.view, start.middle, scale);
  return { scale, x: x + middle.x - start.middle.x, y: y + middle.y - start.middle.y };
}

/** Brings a photo back within the limits: no gap at a side while it is larger than the screen. */
export function settle(view: View, fitted: Size, screen: Size, max: number): View {
  const scale = between(view.scale, 1, max);
  // Shrinks around the middle of the screen, so what was looked at stays in view.
  const { x, y } = scale === view.scale ? view : zoomAt(view, { x: 0, y: 0 }, scale);
  const reach = (photo: number, room: number) => Math.max(0, (photo * scale - room) / 2);
  const [right, down] = [reach(fitted.width, screen.width), reach(fitted.height, screen.height)];
  // `+ 0` turns -0 into 0.
  return { scale, x: between(x, -right, right) + 0, y: between(y, -down, down) + 0 };
}

/** A double tap zooms in on that spot, or back out. */
export const toggleZoom = (view: View, point: Point): View =>
  view.scale > 1.01 ? FITTED : zoomAt(view, point, CLOSER);
