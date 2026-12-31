/**
 * Per-frame interpolation between hand-detection samples.
 *
 * MediaPipe detection runs on new camera frames (~30 Hz) while the screen
 * renders at display rate. This keeps the last two detection samples per hand
 * and linearly interpolates every tracked point (pinch point + five fingertip
 * tips) to the current frame time, so strings and hand dots move every screen
 * frame with no snapping. Positions are held (never extrapolated) once the
 * newest sample is reached, which keeps a short tracking loss perfectly still.
 */

export interface SmoothHandTip {
  readonly tip: number
  readonly x: number
  readonly y: number
}

/** One detection sample for a single hand. */
export interface SmoothHandSample {
  readonly id: number
  readonly time: number
  readonly pinch: boolean
  readonly pinchRatio: number
  readonly pinchPoint: { x: number; y: number }
  readonly tips: ReadonlyArray<SmoothHandTip>
}

/** Interpolated hand state for one render frame. */
export interface SmoothHandView {
  readonly id: number
  readonly pinch: boolean
  readonly pinchRatio: number
  readonly pinchPoint: { x: number; y: number }
  readonly tips: ReadonlyArray<SmoothHandTip>
}

interface StoredSample {
  readonly time: number
  readonly pinch: boolean
  readonly pinchRatio: number
  readonly pinchPoint: { x: number; y: number }
  readonly tips: ReadonlyArray<SmoothHandTip>
}

const TIP_IDS = [4, 8, 12, 16, 20] as const

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

export class SmoothHands {
  private readonly hands = new Map<number, { prev: StoredSample | null; latest: StoredSample }>()

  /** Record one detection sample. Times must be non-decreasing per hand. */
  push(sample: SmoothHandSample): void {
    const stored: StoredSample = {
      time: sample.time,
      pinch: sample.pinch,
      pinchRatio: sample.pinchRatio,
      pinchPoint: { x: sample.pinchPoint.x, y: sample.pinchPoint.y },
      tips: sample.tips.map((t) => ({ tip: t.tip, x: t.x, y: t.y })),
    }
    const existing = this.hands.get(sample.id)
    if (existing === undefined || stored.time >= existing.latest.time) {
      this.hands.set(sample.id, {
        prev: existing?.latest ?? null,
        latest: stored,
      })
    }
  }

  /** Interpolated view of one hand at `now`, or null when never seen. */
  view(id: number, now: number): SmoothHandView | null {
    const entry = this.hands.get(id)
    if (entry === undefined) return null
    const { prev, latest } = entry

    let f = 1
    if (prev !== null && latest.time > prev.time) {
      f = Math.max(0, Math.min(1, (now - prev.time) / (latest.time - prev.time)))
    } else if (now < latest.time) {
      f = 0
    }
    // f === 1 once `now` passes the newest sample: hold, never extrapolate.

    const mix = (a: number, b: number): number => (f >= 1 ? b : f <= 0 ? a : lerp(a, b, f))

    const pinchPoint =
      prev === null
        ? { x: latest.pinchPoint.x, y: latest.pinchPoint.y }
        : {
            x: mix(prev.pinchPoint.x, latest.pinchPoint.x),
            y: mix(prev.pinchPoint.y, latest.pinchPoint.y),
          }

    const tips: SmoothHandTip[] = []
    const prevTips = new Map<number, SmoothHandTip>()
    if (prev !== null) {
      for (const t of prev.tips) prevTips.set(t.tip, t)
    }
    for (const t of latest.tips) {
      const before = prevTips.get(t.tip)
      tips.push({
        tip: t.tip,
        x: before === undefined ? t.x : mix(before.x, t.x),
        y: before === undefined ? t.y : mix(before.y, t.y),
      })
    }

    return {
      id,
      pinch: latest.pinch,
      pinchRatio: latest.pinchRatio,
      pinchPoint,
      tips,
    }
  }

  /** Drop samples for hands not seen since `now - maxAgeMs`. */
  prune(now: number, maxAgeMs: number): void {
    for (const [id, entry] of this.hands) {
      if (now - entry.latest.time > maxAgeMs) this.hands.delete(id)
    }
  }

  clear(): void {
    this.hands.clear()
  }

  /** Landmark IDs tracked per hand (thumbnails, index, middle, ring, pinky). */
  static readonly TIP_IDS: ReadonlyArray<number> = TIP_IDS
}
