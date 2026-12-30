import { describe, expect, it } from 'vitest'
import { StringCreationEngine } from '../src/gestures/stringCreation'
import type { StringRecord } from '../src/state/stringStore'

type NormPoint = { x: number; y: number }

interface EngineHarness {
  engine: StringCreationEngine
  created: StringRecord[]
  deleted: string[]
  plucked: Array<{ stringId: string; noteIndex: number }>
}

function makeEngine(width = 390, height = 844): EngineHarness {
  const created: StringRecord[] = []
  const deleted: string[] = []
  const plucked: Array<{ stringId: string; noteIndex: number }> = []
  const engine = new StringCreationEngine({
    canvasWidth: width,
    canvasHeight: height,
    onStringCreated: (record) => created.push(record),
    onStringDeleted: (id) => deleted.push(id),
    onPluck: (event) => plucked.push({ stringId: event.stringId, noteIndex: event.noteIndex }),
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
