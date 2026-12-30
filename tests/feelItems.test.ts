import { describe, expect, it } from 'vitest'
import { StringCreationEngine } from '../src/gestures/stringCreation'
import type { StringRecord } from '../src/state/stringStore'

type NormPoint = { x: number; y: number }

interface EngineHarness {
  engine: StringCreationEngine
  created: StringRecord[]
  deleted: string[]
  plucked: Array<{ stringId: string; noteIndex: number; timestamp: number }>
}

function makeEngine(width = 390, height = 844): EngineHarness {
  const created: StringRecord[] = []
  const deleted: string[] = []
  const plucked: Array<{ stringId: string; noteIndex: number; timestamp: number }> = []
  const engine = new StringCreationEngine({
    canvasWidth: width,
    canvasHeight: height,
    onStringCreated: (record) => created.push(record),
    onStringDeleted: (id) => deleted.push(id),
    onPluck: (event) =>
      plucked.push({ stringId: event.stringId, noteIndex: event.noteIndex, timestamp: event.timestamp }),
  })
  return { engine, created, deleted, plucked }
}

const hand = (id: number, pinch: boolean, p: NormPoint) => ({
  id,
  pinch,
  indexTip: { x: p.x, y: p.y },
})

const tip = (id: number, tipId: number, p: NormPoint, now: number) => [
  { id, tip: tipId, x: p.x, y: p.y, now },
]

describe('item 1: pre-made strings are playable immediately', () => {
  it('plucks a harp string while the engine is still IDLE', () => {
    const { engine, plucked } = makeEngine()
    engine.resetToHarp()
    expect(engine.stringCount).toBeGreaterThan(0)

    const target = engine.allStrings[0]!
    const mx = (target.p1.x + target.p2.x) / 2
    const my = (target.p1.y + target.p2.y) / 2
    const open = hand(1, false, { x: mx - 0.06, y: my })

    // First observation seeds the pair state + previous position (no pluck yet).
    engine.update([open], tip(1, 8, { x: mx - 0.06, y: my }, 1000), 1000)
    // Crossing frame: fingertip moves across the string.
    engine.update([open], tip(1, 8, { x: mx + 0.06, y: my }, 1016), 1016)

    expect(plucked).toHaveLength(1)
    expect(plucked[0]!.stringId).toBe(target.id)
  })

  it('still plucks after ARMED but before any stretch', () => {
    const { engine, plucked } = makeEngine()
    engine.resetToHarp()
    // Two open hands arm the engine (IDLE -> ARMED).
    engine.update(
      [hand(1, false, { x: 0.3, y: 0.5 }), hand(2, false, { x: 0.7, y: 0.5 })],
      [],
      1000,
    )
    const target = engine.allStrings[1]!
    const mx = (target.p1.x + target.p2.x) / 2
    const my = (target.p1.y + target.p2.y) / 2
    const open = hand(1, false, { x: mx - 0.06, y: my })
    engine.update([open, hand(2, false, { x: 0.7, y: 0.5 })], tip(1, 8, { x: mx - 0.06, y: my }, 1016), 1016)
    engine.update([open, hand(2, false, { x: 0.7, y: 0.5 })], tip(1, 8, { x: mx + 0.06, y: my }, 1032), 1032)
    expect(plucked.length).toBeGreaterThanOrEqual(1)
  })
})

describe('item 2: one hand = one finger, once per crossing', () => {
  it('ignores the middle fingertip; only the index fingertip plucks', () => {
    const { engine, plucked } = makeEngine()
    engine.resetToHarp()
    const target = engine.allStrings[0]!
    const mx = (target.p1.x + target.p2.x) / 2
    const my = (target.p1.y + target.p2.y) / 2
    const open = hand(1, false, { x: mx - 0.06, y: my })

    // Middle fingertip (12) sweeps across the string: no pluck.
    engine.update([open], tip(1, 12, { x: mx - 0.06, y: my }, 1000), 1000)
    engine.update([open], tip(1, 12, { x: mx + 0.06, y: my }, 1016), 1016)
    expect(plucked).toHaveLength(0)

    // Index fingertip (8) sweeps across: one pluck.
    engine.update([open], tip(1, 8, { x: mx - 0.06, y: my }, 1032), 1032)
    engine.update([open], tip(1, 8, { x: mx + 0.06, y: my }, 1048), 1048)
    expect(plucked).toHaveLength(1)
    expect(plucked[0]!.stringId).toBe(target.id)
  })

  it('sounds once per crossing: sliding along, jitter, and resting stay silent', () => {
    const { engine, plucked } = makeEngine()
    engine.resetToHarp()
    // Middle string: neighbors sit ~0.11 short sides away on both sides, so
    // test offsets stay clear of them.
    const target = engine.allStrings[4]!
    const mx = (target.p1.x + target.p2.x) / 2
    const my = (target.p1.y + target.p2.y) / 2
    const open = hand(1, false, { x: mx - 0.06, y: my })

    // Seed left of the string, then cross to just right of it -> pluck #1.
    engine.update([open], tip(1, 8, { x: mx - 0.06, y: my }, 1000), 1000)
    engine.update([open], tip(1, 8, { x: mx + 0.03, y: my }, 1016), 1016)
    expect(plucked).toHaveLength(1)

    // Cross back while still inside the re-arm distance: disarmed, silent.
    engine.update([open], tip(1, 8, { x: mx - 0.02, y: my }, 1032), 1032)
    // Slide along the string (parallel motion) near it: silent. Offsets stay
    // inside the re-arm distance so the pair remains disarmed.
    engine.update([open], tip(1, 8, { x: mx + 0.01, y: my + 0.01 }, 1048), 1048)
    engine.update([open], tip(1, 8, { x: mx + 0.005, y: my + 0.015 }, 1064), 1064)
    // Rest on the string: silent.
    engine.update([open], tip(1, 8, { x: mx, y: my + 0.015 }, 1080), 1080)
    engine.update([open], tip(1, 8, { x: mx, y: my + 0.015 }, 1096), 1096)
    expect(plucked).toHaveLength(1)

    // Move clearly away (re-arms), then cross again -> pluck #2.
    engine.update([open], tip(1, 8, { x: mx + 0.05, y: my + 0.015 }, 1112), 1112)
    engine.update([open], tip(1, 8, { x: mx - 0.05, y: my + 0.015 }, 1128), 1128)
    expect(plucked).toHaveLength(2)
  })
})
