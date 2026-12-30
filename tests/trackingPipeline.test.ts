import { describe, expect, it, vi } from 'vitest'
import type { NormalizedLandmark } from '@mediapipe/tasks-vision'
import { createCoverFitMapping } from '../src/tracking/coordinateMapper'
import { HandTracker } from '../src/tracking/handTracker'
import { OneEuroFilter, OneEuroLandmarkFilter } from '../src/tracking/oneEuroFilter'
import {
  HAND_LOST_GRACE_MS,
  ONE_EURO_BETA,
  ONE_EURO_D_CUTOFF,
  ONE_EURO_MIN_CUTOFF,
  PINCH_OFF_RATIO,
  PINCH_ON_RATIO,
  PINCH_PERSISTENCE_MS,
} from '../src/config/feel'
import { StringCreationEngine } from '../src/gestures/stringCreation'

type RawPoint = { x: number; y: number }

const CONFIG = {
  minCutoff: ONE_EURO_MIN_CUTOFF,
  beta: ONE_EURO_BETA,
  dCutoff: ONE_EURO_D_CUTOFF,
}

function makeHand(
  ratio: number,
  centerX = 0.5,
  centerY = 0.4,
  noise?: (pointIndex: number) => RawPoint,
): RawPoint[] {
  const aspect = 16 / 9
  const palm = 0.4
  const gap = (ratio * palm) / aspect
  const points = Array.from({ length: 21 }, (_, index) => {
    const n = noise?.(index) ?? { x: 0, y: 0 }
    return { x: centerX + n.x, y: centerY + n.y }
  })
  const base = noise?.(0) ?? { x: 0, y: 0 }
  points[0] = { x: centerX + base.x, y: 0.7 + base.y }
  points[9] = { x: centerX + base.x, y: 0.3 + base.y }
  const thumbNoise = noise?.(4) ?? { x: 0, y: 0 }
  const indexNoise = noise?.(8) ?? { x: 0, y: 0 }
  points[4] = {
    x: centerX + gap / 2 + thumbNoise.x,
    y: centerY + thumbNoise.y,
  }
  points[8] = {
    x: centerX - gap / 2 + indexNoise.x,
    y: centerY + indexNoise.y,
  }
  return points
}

function createTrackerHarness() {
  const mapping = createCoverFitMapping(1280, 720, 1280, 720)
  const tracker = new HandTracker(mapping)
  let landmarks: RawPoint[][] = []
  let handedness = [{ categoryName: 'Left' }, { categoryName: 'Right' }]
  const detectForVideo = vi.fn(() => ({ landmarks, handedness }))
  ;(tracker as unknown as { landmarker: unknown }).landmarker = { detectForVideo }
  const video = { readyState: 2, currentTime: 0 }
  let sequence = 0

  const feed = (hands: RawPoint[][], timeMs: number): void => {
    landmarks = hands
    handedness = hands.map((_, index) => ({
      categoryName: index === 0 ? 'Left' : 'Right',
    }))
    sequence += 1
    video.currentTime = sequence / 30
    expect(
      tracker.detectIfNewFrame(
        video as unknown as HTMLVideoElement,
        timeMs,
      ),
    ).toBe(true)
  }

  return { tracker, feed }
}

describe('One Euro landmark filter', () => {
  it('reduces jitter when still and follows fast motion with little lag', () => {
    const filter = new OneEuroFilter()
    let rawMin = Infinity
    let rawMax = -Infinity
    let filteredMin = Infinity
    let filteredMax = -Infinity
    for (let i = 0; i < 120; i += 1) {
      const raw = 0.5 + (i % 2 === 0 ? 0.01 : -0.01)
      const filtered = filter.filter(raw, i * 33, CONFIG)
      if (i > 20) {
        rawMin = Math.min(rawMin, raw)
        rawMax = Math.max(rawMax, raw)
        filteredMin = Math.min(filteredMin, filtered)
        filteredMax = Math.max(filteredMax, filtered)
      }
    }
    expect(filteredMax - filteredMin).toBeLessThan((rawMax - rawMin) * 0.6)

    const moving = new OneEuroLandmarkFilter(21)
    const input = Array.from({ length: 21 }, () => ({ x: 0.2, y: 0.5 }))
    const output = Array.from({ length: 21 }, () => ({ x: 0, y: 0 }))
    let finalLag = 0
    for (let i = 0; i < 24; i += 1) {
      const x = 0.2 + (0.6 * i) / 23
      for (const point of input) point.x = x
      moving.filter(input, i * 16, CONFIG, output)
      if (i >= 20) finalLag = Math.max(finalLag, Math.abs(output[0]!.x - x))
    }
    expect(finalLag).toBeLessThan(0.08)
  })
})

describe('HandTracker filtering and pinch stability', () => {
  it('filters all landmarks per stable hand ID using detection timestamps', () => {
    const { tracker, feed } = createTrackerHarness()
    let seed = 12345
    const nextNoise = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return (seed / 0xffffffff - 0.5) * 0.02
    }
    let rawMin = Infinity
    let rawMax = -Infinity
    let filteredMin = Infinity
    let filteredMax = -Infinity
    for (let frame = 0; frame < 90; frame += 1) {
      const raw = makeHand(0.1, 0.5, 0.4, () => ({ x: nextNoise(), y: 0 }))
      feed([raw], 1000 + frame * 33)
      if (frame > 20) {
        const hand = tracker.trackedHands[0]!
        const rawIndexX = 1 - raw[8]!.x
        const filteredX = hand.mappedLandmarks[8]!.x
        rawMin = Math.min(rawMin, rawIndexX)
        rawMax = Math.max(rawMax, rawIndexX)
        filteredMin = Math.min(filteredMin, filteredX)
        filteredMax = Math.max(filteredMax, filteredX)
      }
    }
    expect(filteredMax - filteredMin).toBeLessThan((rawMax - rawMin) * 0.7)
    expect(tracker.count).toBe(1)
  })

  it('holds a noisy synthetic pinch without ever flickering', () => {
    const { tracker, feed } = createTrackerHarness()
    let seed = 987654321
    const noise = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return (seed / 0xffffffff - 0.5) * 0.018
    }
    let becamePinching = false
    let id = -1
    for (let frame = 0; frame < 150; frame += 1) {
      const raw = makeHand(0.15, 0.5, 0.4, () => ({ x: noise(), y: noise() * 0.25 }))
      feed([raw], 2000 + frame * 33)
      const hand = tracker.trackedHands[0]!
      if (id === -1) id = hand.id
      expect(hand.id).toBe(id)
      if (hand.pinch.isPinching) becamePinching = true
      if (becamePinching) expect(hand.pinch.isPinching).toBe(true)
    }
    expect(becamePinching).toBe(true)
  })

  it('keeps a missing hand ID, landmarks and pinch state during the grace period', () => {
    const { tracker, feed } = createTrackerHarness()
    const pinchedLeft = makeHand(0.1, 0.3, 0.4)
    const pinchedRight = makeHand(0.1, 0.7, 0.4)
    feed([pinchedLeft, pinchedRight], 1000)
    feed([pinchedLeft, pinchedRight], 1033)
    feed([pinchedLeft, pinchedRight], 1066)
    feed([pinchedLeft, pinchedRight], 1099)
    expect(tracker.count).toBe(2)
    const ids = tracker.trackedHands.slice(0, 2).map((hand) => hand.id)
    const lostId = tracker.trackedHands[1]!.id

    // Right hand disappears for two detections (66 ms) — inside the grace window.
    feed([pinchedLeft], 1132)
    feed([pinchedLeft], 1165)
    expect(tracker.count).toBe(2)
    const ghost = tracker.trackedHands.slice(0, tracker.count).find((hand) => hand.id === lostId)
    expect(ghost).toBeDefined()
    expect(ghost!.pinch.isPinching).toBe(true)
    expect(ghost!.mappedLandmarks[8]!.x).toBeCloseTo(tracker.trackedHands[1]!.mappedLandmarks[8]!.x)

    // It returns inside the grace window and keeps both ID and pinch state.
    feed([makeHand(0.1, 0.31, 0.4), makeHand(0.1, 0.71, 0.4)], 1198)
    expect(tracker.count).toBe(2)
    expect(tracker.trackedHands[0]!.id).toBe(ids[0])
    expect(tracker.trackedHands[1]!.id).toBe(ids[1])
    expect(tracker.trackedHands[1]!.pinch.isPinching).toBe(true)
  })

  it('drops a missing hand after the grace period expires', () => {
    const { tracker, feed } = createTrackerHarness()
    const left = makeHand(0.1, 0.3, 0.4)
    const right = makeHand(0.1, 0.7, 0.4)
    feed([left, right], 1000)
    feed([left, right], 1033)
    feed([left, right], 1066)
    feed([left, right], 1099)
    expect(tracker.count).toBe(2)
    feed([left], 1099 + HAND_LOST_GRACE_MS + 1)
    expect(tracker.count).toBe(1)
  })

  it('reports the thumb-index midpoint as the pinch point', () => {
    const { tracker, feed } = createTrackerHarness()
    feed([makeHand(0.2, 0.5, 0.4)], 1000)
    const hand = tracker.trackedHands[0]!
    expect(hand.pinch.pinchPoint.x).toBeCloseTo(
      (hand.pinch.thumbTip.x + hand.pinch.indexTip.x) / 2,
    )
    expect(hand.pinch.pinchPoint.y).toBeCloseTo(
      (hand.pinch.thumbTip.y + hand.pinch.indexTip.y) / 2,
    )
    expect(hand.pinch.pinchPoint.x).not.toBeCloseTo(hand.pinch.indexTip.x)
  })

  it('uses pinchPoint for string endpoints instead of the index tip', () => {
    const engine = new StringCreationEngine({
      canvasWidth: 1280,
      canvasHeight: 720,
      onStringCreated: () => {},
      onStringDeleted: () => {},
      onCleared: () => {},
      onPluck: () => {},
    })
    const left = {
      id: 0,
      pinch: true,
      pinchPoint: { x: 0.2, y: 0.5 },
      indexTip: { x: 0.1, y: 0.1 },
    }
    const right = {
      id: 1,
      pinch: true,
      pinchPoint: { x: 0.8, y: 0.5 },
      indexTip: { x: 0.9, y: 0.9 },
    }
    engine.update([{ ...left, pinch: false }, { ...right, pinch: false }], [], 1000)
    engine.update([left, right], [], 1000)
    engine.update([{ ...left, pinch: false }, right], [], 1000)
    // Hold the release past STRETCH_PINCH_RELEASE_MS so the string commits.
    engine.update([{ ...left, pinch: false }, right], [], 1200)
    expect(engine.allStrings).toHaveLength(1)
    expect(engine.allStrings[0]!.p1).toEqual(left.pinchPoint)
    expect(engine.allStrings[0]!.p2).toEqual(right.pinchPoint)
  })
})

describe('pinch thresholds and persistence wiring', () => {
  it('uses the configured hysteresis and 60 ms persistence defaults', () => {
    expect(PINCH_ON_RATIO).toBe(0.18)
    expect(PINCH_OFF_RATIO).toBe(0.28)
    expect(PINCH_PERSISTENCE_MS).toBe(60)
    expect(HAND_LOST_GRACE_MS).toBeGreaterThan(60)
  })
})
