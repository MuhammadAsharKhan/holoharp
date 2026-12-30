import {
  STRETCH_PREVIEW_HYSTERESIS,
  STRING_LENGTH_MAX_SHORT_SIDES,
  STRING_LENGTH_MIN_SHORT_SIDES,
} from '../config/feel'
import { shortSideScaleX, shortSideScaleY } from '../coordinates'

export interface StretchPoint {
  x: number
  y: number
}

export interface TimedPoint extends StretchPoint {
  /** Detection timestamp in ms. */
  time: number
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

/** String length in canvas short-side units (independent of string angle). */
export function stringLengthShortSides(
  p1: StretchPoint,
  p2: StretchPoint,
  aspect: number,
): number {
  const dx = (p2.x - p1.x) * shortSideScaleX(aspect)
  const dy = (p2.y - p1.y) * shortSideScaleY(aspect)
  return Math.hypot(dx, dy)
}

/** True when the string is at least the minimum allowed length. */
export function isStringLongEnough(lengthShortSides: number): boolean {
  return Number.isFinite(lengthShortSides) && lengthShortSides >= STRING_LENGTH_MIN_SHORT_SIDES
}

/**
 * Continuous note position for a length: 0 = lowest/longest note,
 * noteCount - 1 = highest/shortest note. Clamps outside the arm range.
 */
export function notePositionForLength(lengthShortSides: number, noteCount: number): number {
  if (noteCount <= 1) return 0
  const span = STRING_LENGTH_MAX_SHORT_SIDES - STRING_LENGTH_MIN_SHORT_SIDES
  const t = span > 0
    ? clamp((lengthShortSides - STRING_LENGTH_MIN_SHORT_SIDES) / span, 0, 1)
    : 0
  return (1 - t) * (noteCount - 1)
}

/** Nearest scale note index for a string length in short-side units. */
export function noteIndexForLength(lengthShortSides: number, noteCount: number): number {
  if (noteCount <= 1) return 0
  return Math.round(notePositionForLength(lengthShortSides, noteCount))
}

/**
 * Quantize a continuous note position with hysteresis. The previous note is
 * kept until the raw position moves more than half a step plus the hysteresis
 * margin past it, so small jitter near a boundary does not flicker.
 */
export function nextNoteIndexWithHysteresis(
  rawPosition: number,
  noteCount: number,
  previousIndex: number | null,
): number {
  if (noteCount <= 1) return 0
  const clamped = clamp(Number.isFinite(rawPosition) ? rawPosition : 0, 0, noteCount - 1)
  if (
    previousIndex !== null &&
    Number.isInteger(previousIndex) &&
    previousIndex >= 0 &&
    previousIndex < noteCount
  ) {
    if (Math.abs(clamped - previousIndex) <= 0.5 + STRETCH_PREVIEW_HYSTERESIS) {
      return previousIndex
    }
  }
  return Math.round(clamped)
}

/** Append a timed point and discard samples older than maxAgeMs. */
export function appendTimedPoint(
  history: TimedPoint[],
  point: StretchPoint,
  time: number,
  maxAgeMs: number,
): void {
  const last = history[history.length - 1]
  if (last !== undefined) {
    if (time === last.time) {
      history[history.length - 1] = { x: point.x, y: point.y, time }
      return
    }
    if (time < last.time) return
  }
  history.push({ x: point.x, y: point.y, time })
  const cutoff = time - maxAgeMs
  let remove = 0
  while (remove < history.length && history[remove]!.time < cutoff) remove += 1
  if (remove > 0) history.splice(0, remove)
}

/**
 * Sample endpoint history at targetMs. Interpolates between bracketing
 * samples; clamps to the first/last available sample outside the range.
 */
export function sampleTimedPoint(
  history: ReadonlyArray<TimedPoint>,
  targetMs: number,
): StretchPoint | null {
  if (history.length === 0) return null
  const first = history[0]!
  const last = history[history.length - 1]!
  if (targetMs <= first.time) return { x: first.x, y: first.y }
  if (targetMs >= last.time) return { x: last.x, y: last.y }
  for (let i = 1; i < history.length; i += 1) {
    const b = history[i]!
    if (b.time >= targetMs) {
      const a = history[i - 1]!
      const span = b.time - a.time
      if (!(span > 0)) return { x: b.x, y: b.y }
      const f = (targetMs - a.time) / span
      return {
        x: a.x + (b.x - a.x) * f,
        y: a.y + (b.y - a.y) * f,
      }
    }
  }
  return { x: last.x, y: last.y }
}
