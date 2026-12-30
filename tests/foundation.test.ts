import { describe, it, expect } from 'vitest'
import {
  StringCreationEngine,
  noteIndexForNormalizedLength,
  normalizedStringLength,
} from '../src/gestures/stringCreation'
import {
  aspectRatio,
  shortSideDistance,
  shortSideScaleY,
  toCanvasPx,
} from '../src/coordinates'
import { createCoverFitMapping, mapVideoToNormalized } from '../src/tracking/coordinateMapper'
import { HandTracker } from '../src/tracking/handTracker'
import { PerfGuard } from '../src/render/perfGuard'
import { NOTES } from '../src/audio/scale'

type NormPoint = { x: number; y: number }

const hand = (id: number, pinch: boolean, p: NormPoint) => ({
  id,
  pinch,
  indexTip: { x: p.x, y: p.y },
})

const tip = (id: number, p: NormPoint, now: number) => [
  { id, tip: 8, x: p.x, y: p.y, now },
]

function makeEngine(width: number, height: number): {
  engine: StringCreationEngine
  plucked: Array<{
    noteIndex: number
    volume: number
    brightness: number
    speedShortSidePerSec: number
    hitPoint: NormPoint
  }>
  created: Array<{ noteIndex: number; p1: NormPoint; p2: NormPoint }>
} {
  const plucked: Array<{
    noteIndex: number
    volume: number
    brightness: number
    speedShortSidePerSec: number
    hitPoint: NormPoint
  }> = []
  const created: Array<{ noteIndex: number; p1: NormPoint; p2: NormPoint }> = []
  const engine = new StringCreationEngine({
    canvasWidth: width,
    canvasHeight: height,
    onStringCreated: (record) => created.push({ noteIndex: record.noteIndex, p1: record.p1, p2: record.p2 }),
    onPluck: (event) =>
      plucked.push({
        noteIndex: event.noteIndex,
        volume: event.volume,
        brightness: event.brightness,
        speedShortSidePerSec: event.speedShortSidePerSec,
        hitPoint: event.hitPoint,
      }),
  })
  return { engine, plucked, created }
}

/** Create a horizontal string p0->p1, then cross it vertically with hand 0.
 *  The crossing uses the given normalized start/end points and a detection
 *  timestamp gap in milliseconds. */
function createStringAndCross(
  width: number,
  height: number,
  p0: NormPoint,
  p1: NormPoint,
  start: NormPoint,
  end: NormPoint,
  dtMs: number,
) {
  const { engine, plucked, created } = makeEngine(width, height)
  const pinchHand1 = hand(1, true, p1)

  // IDLE -> ARMED -> STRETCHING -> FROZEN
  engine.update([hand(0, false, p0), hand(1, false, p1)], [], 1000)
  engine.update([hand(0, true, p0), hand(1, true, p1)], [], 1000)
  engine.update([hand(0, true, p0), hand(1, true, p1)], [], 1000)
  engine.update([hand(0, false, p0), pinchHand1], [], 1000)

  // Hold the release past STRETCH_PINCH_RELEASE_MS so the string commits
  // before the pluck crossing frames run.
  engine.update([hand(0, false, p0), hand(1, false, p1)], [], 1200)

  // Two suppressed detection frames to seed the previous fingertip position.
  engine.update([hand(0, false, start), pinchHand1], tip(0, start, 1250), 1250)
  engine.update([hand(0, false, start), pinchHand1], tip(0, start, 1266), 1266)

  // Crossing detection frame.
  engine.update([hand(0, false, end), pinchHand1], tip(0, end, 1266 + dtMs), 1266 + dtMs)
  return { engine, plucked, created }
}

describe('A: PerfGuard judges frame work time, not camera rate', () => {
  it('stays on high quality for slow 30 fps frames with low work time', () => {
    const guard = new PerfGuard()
    for (let i = 0; i < 300; i += 1) guard.tick(3, 100 + i * 33.333)
    expect(guard.getQuality()).toBe('high')
  })
})

describe('B: strings are stored in resolution-independent normalized space', () => {
  it('stores normalized endpoints and keeps their visual place after resize', () => {
    const p0 = { x: 0.25, y: 0.5 }
    const p1 = { x: 0.75, y: 0.5 }
    const { engine, created } = createStringAndCross(1280, 720, p0, p1, { x: 0.5, y: 0.4 }, { x: 0.5, y: 0.6 }, 16)
    expect(created).toHaveLength(1)
    const record = engine.allStrings[0]!
    expect(record.p1.x).toBeCloseTo(0.25)
    expect(record.p1.y).toBeCloseTo(0.5)
    expect(record.p2.x).toBeCloseTo(0.75)
    expect(record.p2.y).toBeCloseTo(0.5)

    const before = toCanvasPx(record.p1, 1280, 720)
    engine.setCanvasSize(1920, 1080)
    const after = toCanvasPx(record.p1, 1920, 1080)
    expect(after.x / 1920).toBeCloseTo(before.x / 1280)
    expect(after.y / 1080).toBeCloseTo(before.y / 720)
    // Stored point did not change on resize.
    expect(engine.allStrings[0]!.p1).toEqual(record.p1)
  })

  it('maps video landmarks to normalized display coords independent of canvas size', () => {
    const small = createCoverFitMapping(640, 480, 1280, 720)
    const large = createCoverFitMapping(1920, 1440, 1280, 720)
    const a = mapVideoToNormalized({ x: 0.3, y: 0.4 }, small)
    const b = mapVideoToNormalized({ x: 0.3, y: 0.4 }, large)
    expect(a.x).toBeCloseTo(b.x)
    expect(a.y).toBeCloseTo(b.y)
  })

  it('keeps pitch the same for the same normalized string on different resolutions', () => {
    const p0 = { x: 0.2, y: 0.5 }
    const p1 = { x: 0.6, y: 0.5 }
    const hd = createStringAndCross(1280, 720, p0, p1, { x: 0.4, y: 0.4 }, { x: 0.4, y: 0.6 }, 16)
    const uhd = createStringAndCross(3840, 2160, p0, p1, { x: 0.4, y: 0.4 }, { x: 0.4, y: 0.6 }, 16)
    expect(hd.created[0]!.noteIndex).toBe(uhd.created[0]!.noteIndex)
    expect(NOTES[hd.created[0]!.noteIndex]!.freq).toBe(NOTES[uhd.created[0]!.noteIndex]!.freq)
  })
})

describe('C: pluck distances and speeds are relative to canvas short side', () => {
  it('gives the same volume for the same short-side movement on mobile and desktop', () => {
    const p0 = { x: 0.2, y: 0.5 }
    const p1 = { x: 0.6, y: 0.5 }
    const deltaShortSide = 0.05
    const dtMs = 33

    const move = (width: number, height: number) => {
      const aspect = aspectRatio(width, height)
      const dy = deltaShortSide / shortSideScaleY(aspect)
      return createStringAndCross(
        width,
        height,
        p0,
        p1,
        { x: 0.4, y: 0.5 - dy },
        { x: 0.4, y: 0.5 + dy },
        dtMs,
      )
    }

    // Mobile portrait vs desktop landscape: same short-side displacement.
    const mobile = move(390, 844)
    const desktop = move(1920, 1080)
    expect(mobile.plucked).toHaveLength(1)
    expect(desktop.plucked).toHaveLength(1)
    const expectedSpeed = (2 * deltaShortSide) / (dtMs / 1000)
    expect(mobile.plucked[0]!.speedShortSidePerSec).toBeCloseTo(expectedSpeed, 4)
    expect(desktop.plucked[0]!.speedShortSidePerSec).toBeCloseTo(expectedSpeed, 4)
    expect(mobile.plucked[0]!.volume).toBeCloseTo(desktop.plucked[0]!.volume, 6)
    expect(mobile.plucked[0]!.volume).toBeGreaterThan(0.5)
    expect(mobile.plucked[0]!.volume).toBeLessThanOrEqual(1)
  })

  it('gives the same volume for the same normalized movement at different pixel sizes and DPR', () => {
    const p0 = { x: 0.2, y: 0.5 }
    const p1 = { x: 0.6, y: 0.5 }
    const start = { x: 0.4, y: 0.4 }
    const end = { x: 0.4, y: 0.6 }
    const dpr1 = createStringAndCross(1280, 720, p0, p1, start, end, 16)
    const dpr2 = createStringAndCross(2560, 1440, p0, p1, start, end, 16)
    expect(dpr1.plucked).toHaveLength(1)
    expect(dpr2.plucked).toHaveLength(1)
    expect(dpr1.plucked[0]!.speedShortSidePerSec).toBeCloseTo(
      dpr2.plucked[0]!.speedShortSidePerSec,
      6,
    )
    expect(dpr1.plucked[0]!.volume).toBeCloseTo(dpr2.plucked[0]!.volume, 6)
  })

  it('distances in short-side units match the old 720-short-side pixel feel', () => {
    const aspect = aspectRatio(1280, 720)
    // 100 px horizontally on a 1280x720 canvas = 100/720 short sides.
    expect(shortSideDistance({ x: 0, y: 0 }, { x: 100 / 1280, y: 0 }, aspect)).toBeCloseTo(
      100 / 720,
      6,
    )
  })
})

describe('D: pluck speed uses detection timing and needs new hand data', () => {
  it('computes speed from the timestamps of two detections, not render frames', () => {
    const p0 = { x: 0.2, y: 0.5 }
    const p1 = { x: 0.6, y: 0.5 }
    const start = { x: 0.4, y: 0.47 }
    const end = { x: 0.4, y: 0.53 }
    // Both dt values sit inside the [8, 50] ms speed clamp.
    const fast = createStringAndCross(1280, 720, p0, p1, start, end, 20)
    const slow = createStringAndCross(1280, 720, p0, p1, start, end, 40)
    expect(fast.plucked).toHaveLength(1)
    expect(slow.plucked).toHaveLength(1)
    expect(fast.plucked[0]!.speedShortSidePerSec / slow.plucked[0]!.speedShortSidePerSec).toBeCloseTo(2, 4)
    expect(fast.plucked[0]!.volume).toBeGreaterThan(slow.plucked[0]!.volume)
  })

  it('does not pluck when positions stay identical between detections', () => {
    const { engine, plucked } = makeEngine(1280, 720)
    const p0 = { x: 0.2, y: 0.5 }
    const p1 = { x: 0.6, y: 0.5 }
    const pinchHand1 = hand(1, true, p1)
    engine.update([hand(0, false, p0), hand(1, false, p1)], [], 1000)
    engine.update([hand(0, true, p0), hand(1, true, p1)], [], 1000)
    engine.update([hand(0, true, p0), hand(1, true, p1)], [], 1000)
    engine.update([hand(0, false, p0), pinchHand1], [], 1000)
    const still = { x: 0.4, y: 0.5 }
    for (let i = 0; i < 10; i += 1) {
      const now = 1016 + i * 33
      engine.update([hand(0, false, still), pinchHand1], tip(0, still, now), now)
    }
    expect(plucked).toHaveLength(0)
  })

  it('HandTracker.detectIfNewFrame ignores duplicate video timestamps', () => {
    const mapping = createCoverFitMapping(1280, 720, 1280, 720)
    const tracker = new HandTracker(mapping)
    let detects = 0
    ;(tracker as unknown as { landmarker: unknown }).landmarker = {
      detectForVideo: () => {
        detects += 1
        return { landmarks: [], handedness: [] }
      },
    }
    const video = { readyState: 2, currentTime: 1 } as unknown as HTMLVideoElement
    expect(tracker.detectIfNewFrame(video, 1000)).toBe(true)
    expect(tracker.detectIfNewFrame(video, 1016)).toBe(false)
    ;(video as unknown as { currentTime: number }).currentTime = 1.033
    expect(tracker.detectIfNewFrame(video, 1033)).toBe(true)
    expect(detects).toBe(2)
  })
})

describe('pure length mapping helpers', () => {
  it('maps longer normalized strings to lower notes and shorter ones to higher notes', () => {
    const aspect = aspectRatio(1920, 1080)
    const longLength = normalizedStringLength({ x: 0.1, y: 0.5 }, { x: 0.8, y: 0.5 }, aspect)
    const shortLength = normalizedStringLength({ x: 0.4, y: 0.5 }, { x: 0.5, y: 0.5 }, aspect)
    expect(longLength).toBeGreaterThan(shortLength)
    expect(noteIndexForNormalizedLength(shortLength, NOTES.length)).toBeGreaterThan(
      noteIndexForNormalizedLength(longLength, NOTES.length),
    )
  })
})
