import { describe, expect, it } from 'vitest'
import { StringCreationEngine } from '../src/gestures/stringCreation'
import {
  findStringCrossing,
  perpendicularSpeed,
  pluckDynamics,
} from '../src/gestures/pluck'
import {
  PLUCK_BRIGHTNESS_BASE,
  PLUCK_BRIGHTNESS_MAX,
  PLUCK_BRIGHTNESS_MIN,
  PLUCK_TAP_MIN_SPEED,
  PLUCK_VOLUME_MIN,
} from '../src/config/feel'
import type { StringRecord } from '../src/state/stringStore'

type NormPoint = { x: number; y: number }
type Hand = { id: number; pinch: boolean; indexTip: NormPoint }
type Fingertip = { id: number; tip: number; x: number; y: number; now: number }

interface PluckRecord {
  stringId: string
  noteIndex: number
  noteName: string
  speedShortSidePerSec: number
  volume: number
  brightness: number
  pan: number
  hitPoint: NormPoint
  timestamp: number
  delaySeconds: number
}

const TEST_W = 1280
const TEST_H = 720
const nx = (x: number): number => x / TEST_W
const ny = (y: number): number => y / TEST_H

const hand = (id: number, pinch: boolean, x: number, y: number): Hand => ({
  id,
  pinch,
  indexTip: { x: nx(x), y: ny(y) },
})

const makeTip = (tip: number, x: number, y: number, now: number): Fingertip => ({
  id: 0,
  tip,
  x: nx(x),
  y: ny(y),
  now,
})

function makeEngine(activeFingers?: number[]): {
  engine: StringCreationEngine
  plucked: PluckRecord[]
  created: StringRecord[]
} {
  const plucked: PluckRecord[] = []
  const created: StringRecord[] = []
  const engine = new StringCreationEngine({
    canvasWidth: TEST_W,
    canvasHeight: TEST_H,
    ...(activeFingers ? { activeFingers } : {}),
    onStringCreated: (record) => created.push(record),
    onPluck: (event) => plucked.push({
      stringId: event.stringId,
      noteIndex: event.noteIndex,
      noteName: event.noteName,
      speedShortSidePerSec: event.speedShortSidePerSec,
      volume: event.volume,
      brightness: event.brightness,
      pan: event.pan,
      hitPoint: event.hitPoint,
      timestamp: event.timestamp,
      delaySeconds: event.delaySeconds,
    }),
  })
  return { engine, plucked, created }
}

/** Create a string from hand 0 endpoint to hand 1 endpoint, then enter FROZEN. */
function createString(
  engine: StringCreationEngine,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  now = 1000,
): StringRecord {
  engine.update([hand(0, false, x1, y1), hand(1, false, x2, y2)], [], now)
  engine.update([hand(0, true, x1, y1), hand(1, true, x2, y2)], [], now)
  engine.update([hand(0, false, x1, y1), hand(1, true, x2, y2)], [], now)
  // A release must persist STRETCH_PINCH_RELEASE_MS before the string saves.
  engine.update([hand(0, false, x1, y1), hand(1, false, x2, y2)], [], now + 200)
  const strings = engine.allStrings
  return strings[strings.length - 1]!
}

/** Feed one active fingertip frame (hand 0 non-pinching). */
function moveFinger(
  engine: StringCreationEngine,
  tip: number,
  x: number,
  y: number,
  now: number,
): void {
  engine.update([hand(0, false, x, y)], [makeTip(tip, x, y, now)], now)
}

function createVerticalStrings(
  engine: StringCreationEngine,
  xPixels: number[],
): StringRecord[] {
  const made: StringRecord[] = []
  let now = 1000
  for (let i = 0; i < xPixels.length; i += 1) {
    const x = xPixels[i]!
    createString(engine, x, 140, x, 580, now)
    made.push(engine.allStrings[engine.allStrings.length - 1]!)
    now += 400
  }
  return made
}

describe('pure pluck geometry and dynamics', () => {
  const aspect = 16 / 9
  const a = { x: 0.2, y: 0.5 }
  const b = { x: 0.8, y: 0.5 }

  it('finds a strict segment crossing with path and string fractions', () => {
    const crossing = findStringCrossing({ x: 0.5, y: 0.4 }, { x: 0.5, y: 0.6 }, a, b, aspect)
    expect(crossing).not.toBeNull()
    expect(crossing!.pathT).toBeCloseTo(0.5, 6)
    expect(crossing!.stringT).toBeCloseTo(0.5, 6)
    expect(crossing!.hitPoint.x).toBeCloseTo(0.5, 6)
    expect(crossing!.hitPoint.y).toBeCloseTo(0.5, 6)
  })

  it('rejects sliding, same-side motion, and line-extension crossings', () => {
    // Parallel slide above the string.
    expect(findStringCrossing({ x: 0.2, y: 0.4 }, { x: 0.8, y: 0.4 }, a, b, aspect)).toBeNull()
    // Same side above.
    expect(findStringCrossing({ x: 0.5, y: 0.3 }, { x: 0.5, y: 0.4 }, a, b, aspect)).toBeNull()
    // Crosses the infinite line at x=0.1, outside segment x=0.2..0.8.
    expect(findStringCrossing({ x: 0.1, y: 0.4 }, { x: 0.1, y: 0.6 }, a, b, aspect)).toBeNull()
  })

  it('computes speed perpendicular to the string, not total path speed', () => {
    // Mostly horizontal diagonal path across a horizontal string.
    const prev = { x: 0.3, y: 0.48 }
    const curr = { x: 0.5, y: 0.52 }
    const dt = 0.02
    // Vertical short-side displacement is 0.04; horizontal part is rejected.
    expect(perpendicularSpeed(prev, curr, a, b, aspect, dt)).toBeCloseTo(0.04 / dt, 6)
  })

  it('uses a soft curve with audible floors and brighter tone at string ends', () => {
    const zero = pluckDynamics(0, 0.5)
    expect(zero.volume).toBeCloseTo(PLUCK_VOLUME_MIN, 6)
    expect(zero.brightness).toBeCloseTo(PLUCK_BRIGHTNESS_BASE, 6)

    const slow = pluckDynamics(2, 0.5)
    const fast = pluckDynamics(20, 0.5)
    expect(fast.volume).toBeGreaterThan(slow.volume)
    expect(fast.brightness).toBeGreaterThan(slow.brightness)
    expect(slow.volume).toBeGreaterThanOrEqual(PLUCK_VOLUME_MIN)
    expect(fast.volume).toBeLessThanOrEqual(1)
    expect(slow.brightness).toBeGreaterThanOrEqual(PLUCK_BRIGHTNESS_MIN)
    expect(fast.brightness).toBeLessThanOrEqual(PLUCK_BRIGHTNESS_MAX)

    const center = pluckDynamics(2, 0.5)
    const leftEnd = pluckDynamics(2, 0)
    const rightEnd = pluckDynamics(2, 1)
    expect(leftEnd.brightness).toBeGreaterThan(center.brightness)
    expect(rightEnd.brightness).toBeGreaterThan(center.brightness)
  })
})

describe('engine pluck behavior', () => {
  it('one crossing = one note, even when both active fingers cross together', () => {
    const { engine, plucked } = makeEngine()
    createString(engine, 200, 300, 800, 300)

    // Seed both default active fingertips (index 8, middle 12) far above.
    engine.update(
      [hand(0, false, 500, 220)],
      [makeTip(8, 500, 220, 1016), makeTip(12, 500, 220, 1016)],
      1016,
    )
    // Both cross the same string in one frame.
    engine.update(
      [hand(0, false, 500, 380)],
      [makeTip(8, 500, 380, 1032), makeTip(12, 500, 380, 1032)],
      1032,
    )

    expect(plucked).toHaveLength(1)
    expect(plucked[0]!.stringId).toBe('s0')
  })

  it('sliding along a string is silent', () => {
    const { engine, plucked } = makeEngine()
    createString(engine, 200, 300, 800, 300)

    // Far above -> armed; then 20 px above (outside tap-near, inside re-arm).
    moveFinger(engine, 8, 300, 220, 1016)
    moveFinger(engine, 8, 300, 280, 1032)
    expect(plucked).toHaveLength(0)

    let now = 1032
    for (const x of [350, 450, 550, 650, 750]) {
      now += 16
      moveFinger(engine, 8, x, 280, now)
    }
    expect(plucked).toHaveLength(0)
  })

  it('resting on a string is silent', () => {
    const { engine, plucked } = makeEngine()
    createString(engine, 200, 300, 800, 300)

    for (let i = 0; i < 8; i += 1) {
      const now = 1016 + i * 16
      moveFinger(engine, 8, 500, 300, now)
      expect(plucked).toHaveLength(0)
    }
  })

  it('a fast sweep across 8 strings fires 8 notes in crossing order with staggered delays', () => {
    const { engine, plucked } = makeEngine()
    const strings = createVerticalStrings(engine, [240, 350, 460, 570, 680, 790, 900, 1010])
    expect(strings).toHaveLength(8)
    expect(plucked).toHaveLength(0)

    // Seed left of all strings, then sweep right across all 8 in one frame.
    moveFinger(engine, 8, 80, 360, 2000)
    moveFinger(engine, 8, 1180, 360, 2016)

    expect(plucked).toHaveLength(8)
    expect(plucked.map((p) => p.stringId)).toEqual(strings.map((s) => s.id))
    expect(plucked[0]!.delaySeconds).toBe(0)
    for (let i = 1; i < plucked.length; i += 1) {
      expect(plucked[i]!.timestamp).toBeGreaterThan(plucked[i - 1]!.timestamp)
      expect(plucked[i]!.delaySeconds).toBeGreaterThanOrEqual(plucked[i - 1]!.delaySeconds)
    }
    expect(plucked[7]!.delaySeconds).toBeGreaterThan(0)
  })

  it('default active finger is the index tip only; inactive fingers cannot pluck', () => {
    for (const inactiveTip of [4, 12, 16, 20]) {
      const { engine, plucked } = makeEngine()
      createString(engine, 200, 300, 800, 300)
      moveFinger(engine, inactiveTip, 500, 220, 1016)
      moveFinger(engine, inactiveTip, 500, 380, 1032)
      expect(plucked).toHaveLength(0)
    }

    const { engine, plucked } = makeEngine()
    createString(engine, 200, 300, 800, 300)
    moveFinger(engine, 8, 500, 220, 1016)
    moveFinger(engine, 8, 500, 380, 1032)
    expect(plucked).toHaveLength(1)
  })

  it('active fingers are configurable', () => {
    const { engine, plucked } = makeEngine([4])
    createString(engine, 200, 300, 800, 300)
    moveFinger(engine, 4, 500, 220, 1016)
    moveFinger(engine, 4, 500, 380, 1032)
    expect(plucked).toHaveLength(1)
  })

  it('loudness and brightness follow perpendicular speed with a soft curve and audible floor', () => {
    const slow = makeEngine()
    createString(slow.engine, 200, 300, 800, 300)
    moveFinger(slow.engine, 8, 500, 220, 1016)
    moveFinger(slow.engine, 8, 500, 380, 1056) // dt 40 ms

    const fast = makeEngine()
    createString(fast.engine, 200, 300, 800, 300)
    moveFinger(fast.engine, 8, 500, 220, 1016)
    moveFinger(fast.engine, 8, 500, 380, 1036) // dt 20 ms

    expect(slow.plucked).toHaveLength(1)
    expect(fast.plucked).toHaveLength(1)
    expect(fast.plucked[0]!.speedShortSidePerSec / slow.plucked[0]!.speedShortSidePerSec).toBeCloseTo(2, 4)
    expect(fast.plucked[0]!.volume).toBeGreaterThan(slow.plucked[0]!.volume)
    expect(fast.plucked[0]!.brightness).toBeGreaterThan(slow.plucked[0]!.brightness)
    expect(slow.plucked[0]!.volume).toBeGreaterThanOrEqual(PLUCK_VOLUME_MIN)
    expect(slow.plucked[0]!.volume).toBeLessThan(1)
    expect(slow.plucked[0]!.brightness).toBeGreaterThanOrEqual(PLUCK_BRIGHTNESS_BASE)
    expect(fast.plucked[0]!.brightness).toBeLessThanOrEqual(PLUCK_BRIGHTNESS_MAX)
  })

  it('hitting near a string end is brighter than hitting the center at the same speed', () => {
    const { engine, plucked } = makeEngine()
    createString(engine, 200, 300, 800, 300)

    // Center crossing.
    moveFinger(engine, 8, 500, 240, 1016)
    moveFinger(engine, 8, 500, 360, 1056)
    // Move below the string to near the left end without crossing.
    moveFinger(engine, 8, 250, 360, 1096)
    // Same-speed crossing near the left end.
    moveFinger(engine, 8, 250, 240, 1136)

    expect(plucked).toHaveLength(2)
    expect(plucked[1]!.speedShortSidePerSec).toBeCloseTo(plucked[0]!.speedShortSidePerSec, 4)
    expect(plucked[1]!.brightness).toBeGreaterThan(plucked[0]!.brightness)
    expect(plucked[1]!.hitPoint.x).toBeLessThan(plucked[0]!.hitPoint.x)
  })

  it('re-arms only after moving clearly away from the string', () => {
    const { engine, plucked } = makeEngine()
    createString(engine, 200, 300, 800, 300)

    moveFinger(engine, 8, 500, 220, 1016) // far above -> armed
    moveFinger(engine, 8, 500, 320, 1032) // cross and end 20 px below (< re-arm)
    expect(plucked).toHaveLength(1)

    moveFinger(engine, 8, 500, 280, 1048) // cross back while still disarmed
    expect(plucked).toHaveLength(1)

    moveFinger(engine, 8, 500, 220, 1064) // move clearly away (80 px) -> re-arm
    expect(plucked).toHaveLength(1)

    moveFinger(engine, 8, 500, 320, 1080) // cross again -> second pluck
    expect(plucked).toHaveLength(2)
  })

  it('a new string stays silent until the finger leaves it once', () => {
    const { engine, plucked } = makeEngine()
    createString(engine, 400, 500, 400, 200) // vertical string; hand 0 at (400,500)

    // Creating finger remains near the endpoint, crosses while near, and is silent.
    moveFinger(engine, 8, 400, 500, 1016)
    moveFinger(engine, 8, 420, 500, 1032)
    expect(plucked).toHaveLength(0)

    // Leave clearly (> 32 px) and then cross -> one pluck.
    moveFinger(engine, 8, 480, 500, 1048)
    expect(plucked).toHaveLength(0)
    moveFinger(engine, 8, 360, 500, 1064)
    expect(plucked).toHaveLength(1)
  })

  it('tap fires once per approach and cannot double-fire on a crossing', () => {
    const tapped = makeEngine()
    createString(tapped.engine, 200, 300, 800, 300)
    moveFinger(tapped.engine, 8, 500, 220, 1016) // far above
    moveFinger(tapped.engine, 8, 500, 290, 1032) // 10 px above -> tap
    expect(tapped.plucked).toHaveLength(1)
    expect(tapped.plucked[0]!.speedShortSidePerSec).toBeGreaterThanOrEqual(PLUCK_TAP_MIN_SPEED)

    // Still touching near the same spot: no second tap.
    moveFinger(tapped.engine, 8, 500, 292, 1048)
    expect(tapped.plucked).toHaveLength(1)

    // A path that crosses and also lands tap-close fires only the crossing.
    const crossed = makeEngine()
    createString(crossed.engine, 200, 300, 800, 300)
    moveFinger(crossed.engine, 8, 500, 220, 1016) // far above
    moveFinger(crossed.engine, 8, 500, 310, 1032) // crosses, ends 10 px below
    expect(crossed.plucked).toHaveLength(1)
    moveFinger(crossed.engine, 8, 500, 312, 1048)
    expect(crossed.plucked).toHaveLength(1)
  })
})
