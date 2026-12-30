/**
 * Resolution-independent coordinate helpers.
 *
 * Normalized display coordinates store x and y as fractions of the canvas
 * width and height (0..1, values outside 0..1 are possible with cover-fit).
 * Short-side units divide pixels by min(canvasWidth, canvasHeight), so short
 * side = 1. Distances and speeds in short-side units stay the same when the
 * canvas resolution or DPR changes.
 */

export interface Point2D {
  x: number
  y: number
}

export interface ReadonlyPoint2D {
  readonly x: number
  readonly y: number
}

/** Aspect ratio width / height, safe for degenerate sizes. */
export function aspectRatio(width: number, height: number): number {
  return height > 0 ? width / height : 1
}

/** Normalized x multiplier for short-side units: max(1, aspect). */
export function shortSideScaleX(aspect: number): number {
  return Math.max(1, aspect)
}

/** Normalized y multiplier for short-side units: max(1, 1 / aspect). */
export function shortSideScaleY(aspect: number): number {
  return Math.max(1, 1 / aspect)
}

/** Length of the canvas diagonal in short-side units. */
export function shortSideDiagonal(aspect: number): number {
  return Math.hypot(shortSideScaleX(aspect), shortSideScaleY(aspect))
}

/** Convert normalized display coordinates to canvas pixels. */
export function toCanvasPx(
  p: ReadonlyPoint2D,
  width: number,
  height: number,
  target?: Point2D,
): Point2D {
  const point = target ?? { x: 0, y: 0 }
  point.x = p.x * width
  point.y = p.y * height
  return point
}

/** Convert canvas pixels to normalized display coordinates. */
export function toNormalized(
  p: ReadonlyPoint2D,
  width: number,
  height: number,
  target?: Point2D,
): Point2D {
  const point = target ?? { x: 0, y: 0 }
  point.x = width > 0 ? p.x / width : 0
  point.y = height > 0 ? p.y / height : 0
  return point
}

/** Distance between two normalized points in canvas short-side units. */
export function shortSideDistance(
  a: ReadonlyPoint2D,
  b: ReadonlyPoint2D,
  aspect: number,
): number {
  const dx = (b.x - a.x) * shortSideScaleX(aspect)
  const dy = (b.y - a.y) * shortSideScaleY(aspect)
  return Math.hypot(dx, dy)
}
