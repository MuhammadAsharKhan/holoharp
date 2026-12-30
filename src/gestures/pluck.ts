import {
  PLUCK_BRIGHTNESS_BASE,
  PLUCK_BRIGHTNESS_MAX,
  PLUCK_BRIGHTNESS_MIN,
  PLUCK_BRIGHTNESS_REF_SPEED,
  PLUCK_EDGE_BRIGHTNESS_BOOST,
  PLUCK_VOLUME_MIN,
  PLUCK_VOLUME_REF_SPEED,
} from '../config/feel'
import { shortSideScaleX, shortSideScaleY } from '../coordinates'

export interface PluckPoint {
  x: number
  y: number
}

export interface PluckCrossing {
  /** Fraction 0..1 along the fingertip path from previous to current. */
  pathT: number
  /** Fraction 0..1 along the string from p1 to p2. */
  stringT: number
  /** Crossing point in normalized canvas coordinates. */
  hitPoint: PluckPoint
}

export interface PluckDynamics {
  /** Gain 0..1: loudness from perpendicular speed. */
  volume: number
  /** Filter coefficient 0.6..1.5: brightness from speed and hit position. */
  brightness: number
}

export interface ClosestStringPoint {
  /** Fraction 0..1 along the string from p1 to p2. */
  t: number
  /** Closest point on the string in normalized canvas coordinates. */
  point: PluckPoint
  /** Distance from the fingertip in canvas short-side units. */
  distance: number
}

interface ScaledPoint {
  x: number
  y: number
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function shortSidePoint(p: PluckPoint, aspect: number): ScaledPoint {
  return {
    x: p.x * shortSideScaleX(aspect),
    y: p.y * shortSideScaleY(aspect),
  }
}

/** Signed side of point p relative to the directed line a -> b (short-side space). */
function signedSide(p: ScaledPoint, a: ScaledPoint, b: ScaledPoint): number {
  return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)
}

/** Closest point on segment (a,b) to point p, in short-side distance and normalized position. */
export function closestPointOnString(
  p: PluckPoint,
  a: PluckPoint,
  b: PluckPoint,
  aspect: number,
): ClosestStringPoint {
  const sp = shortSidePoint(p, aspect)
  const sa = shortSidePoint(a, aspect)
  const sb = shortSidePoint(b, aspect)
  const dx = sb.x - sa.x
  const dy = sb.y - sa.y
  const lenSq = dx * dx + dy * dy
  const rawT = lenSq > 0 ? ((sp.x - sa.x) * dx + (sp.y - sa.y) * dy) / lenSq : 0
  const t = clamp(rawT, 0, 1)
  const closestX = sa.x + t * dx
  const closestY = sa.y + t * dy
  return {
    t,
    point: {
      x: a.x + t * (b.x - a.x),
      y: a.y + t * (b.y - a.y),
    },
    distance: Math.hypot(sp.x - closestX, sp.y - closestY),
  }
}

/** Distance from point p to segment (a,b) in canvas short-side units. */
export function distanceToSegment(
  p: PluckPoint,
  a: PluckPoint,
  b: PluckPoint,
  aspect: number,
): number {
  return closestPointOnString(p, a, b, aspect).distance
}

/**
 * Proper segment crossing: fingertip path (prev -> curr) crosses the string
 * segment (a -> b). Returns null when there is no strict side change or when
 * the intersection lies on the infinite-line extension outside the string.
 */
export function findStringCrossing(
  prev: PluckPoint,
  curr: PluckPoint,
  a: PluckPoint,
  b: PluckPoint,
  aspect: number,
): PluckCrossing | null {
  const p = shortSidePoint(prev, aspect)
  const q = shortSidePoint(curr, aspect)
  const sa = shortSidePoint(a, aspect)
  const sb = shortSidePoint(b, aspect)
  const sidePrev = signedSide(p, sa, sb)
  const sideCurr = signedSide(q, sa, sb)
  if (!(sidePrev * sideCurr < 0)) return null

  const rx = q.x - p.x
  const ry = q.y - p.y
  const sx = sb.x - sa.x
  const sy = sb.y - sa.y
  const denom = rx * sy - ry * sx
  if (Math.abs(denom) < 1e-12) return null

  const qx = sa.x - p.x
  const qy = sa.y - p.y
  const pathT = (qx * sy - qy * sx) / denom
  const stringT = (qx * ry - qy * rx) / denom
  if (pathT < 0 || pathT > 1 || stringT < 0 || stringT > 1) return null

  return {
    pathT,
    stringT,
    hitPoint: {
      x: prev.x + pathT * (curr.x - prev.x),
      y: prev.y + pathT * (curr.y - prev.y),
    },
  }
}

/** Fingertip speed perpendicular to the string line, in short sides per second. */
export function perpendicularSpeed(
  prev: PluckPoint,
  curr: PluckPoint,
  a: PluckPoint,
  b: PluckPoint,
  aspect: number,
  dtSeconds: number,
): number {
  if (!(dtSeconds > 0)) return 0
  const p = shortSidePoint(prev, aspect)
  const q = shortSidePoint(curr, aspect)
  const sa = shortSidePoint(a, aspect)
  const sb = shortSidePoint(b, aspect)
  const sx = sb.x - sa.x
  const sy = sb.y - sa.y
  const len = Math.hypot(sx, sy)
  if (!(len > 0)) return 0
  const nx = -sy / len
  const ny = sx / len
  const dx = q.x - p.x
  const dy = q.y - p.y
  return Math.abs(dx * nx + dy * ny) / dtSeconds
}

/**
 * Map perpendicular speed to loudness and brightness with soft saturation.
 * Both outputs have audible floors; hit position near the string ends adds
 * brightness above the same-speed center hit.
 */
export function pluckDynamics(
  perpendicularSpeedShortSidesPerSec: number,
  stringT: number,
): PluckDynamics {
  const speed = Number.isFinite(perpendicularSpeedShortSidesPerSec)
    ? Math.max(0, perpendicularSpeedShortSidesPerSec)
    : 0
  const t = clamp(Number.isFinite(stringT) ? stringT : 0.5, 0, 1)
  const edge = Math.abs(2 * t - 1)

  const volumeCurve = 1 - Math.exp(-speed / PLUCK_VOLUME_REF_SPEED)
  const volume = clamp(
    PLUCK_VOLUME_MIN + (1 - PLUCK_VOLUME_MIN) * volumeCurve,
    PLUCK_VOLUME_MIN,
    1,
  )

  const brightnessCurve = 1 - Math.exp(-speed / PLUCK_BRIGHTNESS_REF_SPEED)
  const brightnessBase =
    PLUCK_BRIGHTNESS_BASE +
    (PLUCK_BRIGHTNESS_MAX - PLUCK_BRIGHTNESS_BASE) * brightnessCurve
  const brightness = clamp(
    brightnessBase + PLUCK_EDGE_BRIGHTNESS_BOOST * edge,
    PLUCK_BRIGHTNESS_MIN,
    PLUCK_BRIGHTNESS_MAX,
  )

  return { volume, brightness }
}

/** Closest string within maxDistance short sides of point p. */
export function nearestStringToPoint<
  T extends { readonly id: string; readonly p1: PluckPoint; readonly p2: PluckPoint },
>(
  strings: ReadonlyArray<T>,
  p: PluckPoint,
  maxDistance: number,
  aspect: number,
): { string: T; t: number; point: PluckPoint; distance: number } | null {
  let best: { string: T; t: number; point: PluckPoint; distance: number } | null = null
  for (const string of strings) {
    const closest = closestPointOnString(p, string.p1, string.p2, aspect)
    if (closest.distance > maxDistance) continue
    if (best === null || closest.distance < best.distance) {
      best = {
        string,
        t: closest.t,
        point: closest.point,
        distance: closest.distance,
      }
    }
  }
  return best
}
