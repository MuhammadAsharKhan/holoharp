import { describe, expect, it } from 'vitest'
import { StringCreationEngine } from '../src/gestures/stringCreation'
import type { StringRecord } from '../src/state/stringStore'

type NormPoint = { x: number; y: number }

interface EngineHarness {
  engine: StringCreationEngine
  created: StringRecord[]
  deleted: string[]
  removed: string[]
  plucked: Array<{ stringId: string; noteIndex: number; timestamp: number }>
}

function makeEngine(width = 390, height = 844): EngineHarness {
  const created: StringRecord[] = []
  const deleted: string[] = []
  const removed: string[] = []
  const plucked: Array<{ stringId: string; noteIndex: number; timestamp: number }> = []
  const engine = new StringCreationEngine({
    canvasWidth: width,
    canvasHeight: height,
    onStringCreated: (record) => created.push(record),
    onStringDeleted: (id) => deleted.push(id),
    onStringRemoved: (record) => removed.push(record.id),
    onPluck: (event) =>
      plucked.push({ stringId: event.stringId, noteIndex: event.noteIndex, timestamp: event.timestamp }),
  })
  return { engine, created, deleted, removed, plucked }
}

const hand = (id: number, pinch: boolean, p: NormPoint, pinchRatio?: number) => ({
  id,
  pinch,
  indexTip: { x: p.x, y: p.y },
  ...(pinchRatio === undefined ? {} : { pinchRatio }),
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

describe('item 3: stretch survives noise, releases deliberately, saves long strings', () => {
  const A = { x: 0.2, y: 0.5 }
  const B = { x: 0.7, y: 0.5 }

  /** Drive a fresh engine into STRETCHING with hands pinching A and B. */
  function startStretch(engine: StringCreationEngine): void {
    engine.update([hand(0, false, A), hand(1, false, B)], [], 1000)
    engine.update([hand(0, true, A), hand(1, true, B)], [], 1016)
    engine.update([hand(0, true, A), hand(1, true, { x: 0.75, y: 0.5 })], [], 1032)
  }

  it('a release must persist 150 ms before the string is saved; re-pinch cancels', () => {
    const { engine, created } = makeEngine()
    startStretch(engine)
    expect(engine.stringCount).toBe(0)

    // One released frame: nothing is saved yet.
    engine.update([hand(0, false, A), hand(1, true, { x: 0.75, y: 0.5 })], [], 1100)
    expect(engine.stringCount).toBe(0)
    expect(engine.activeStretch).not.toBeNull()

    // 100 ms into the release: still nothing.
    engine.update([hand(0, false, A), hand(1, true, { x: 0.75, y: 0.5 })], [], 1200)
    expect(engine.stringCount).toBe(0)

    // Re-pinch before 150 ms: the release is cancelled, stretch continues.
    engine.update([hand(0, true, A), hand(1, true, { x: 0.75, y: 0.5 })], [], 1230)
    engine.update([hand(0, true, A), hand(1, true, { x: 0.78, y: 0.5 })], [], 1400)
    expect(engine.stringCount).toBe(0)
    expect(engine.activeStretch).not.toBeNull()

    // A fresh release that persists commits the string.
    engine.update([hand(0, false, A), hand(1, true, { x: 0.78, y: 0.5 })], [], 1500)
    engine.update([hand(0, false, A), hand(1, true, { x: 0.78, y: 0.5 })], [], 1650)
    expect(engine.stringCount).toBe(1)
    expect(created).toHaveLength(1)
  })

  it('a hand lost for under 400 ms does not end the stretch', () => {
    const { engine } = makeEngine()
    startStretch(engine)

    // Hand 1 vanishes for 300 ms, then returns: stretch still alive.
    engine.update([hand(0, true, A)], [], 1100)
    engine.update([hand(0, true, A)], [], 1350)
    expect(engine.stringCount).toBe(0)
    engine.update([hand(0, true, A), hand(1, true, { x: 0.75, y: 0.5 })], [], 1400)
    expect(engine.stringCount).toBe(0)
    expect(engine.activeStretch).not.toBeNull()

    // Vanish again for over 400 ms: the stretch commits at the grace limit.
    engine.update([hand(0, true, A)], [], 1500)
    engine.update([hand(0, true, A)], [], 1850)
    expect(engine.stringCount).toBe(0)
    engine.update([hand(0, true, A)], [], 1910)
    expect(engine.stringCount).toBe(1)
  })

  it('a looser pinch ratio keeps the stretch alive; a wide-open hand releases it', () => {
    const { engine } = makeEngine()
    startStretch(engine)

    // Tracker says "not pinching" but the ratio is still grip-like: alive.
    engine.update(
      [hand(0, true, A), hand(1, false, { x: 0.75, y: 0.5 }, 0.4)],
      [],
      1100,
    )
    engine.update(
      [hand(0, true, A), hand(1, false, { x: 0.75, y: 0.5 }, 0.45)],
      [],
      1300,
    )
    expect(engine.stringCount).toBe(0)
    expect(engine.activeStretch).not.toBeNull()

    // Ratio beyond the relaxed limit starts the release debounce.
    engine.update(
      [hand(0, true, A), hand(1, false, { x: 0.75, y: 0.5 }, 0.8)],
      [],
      1400,
    )
    engine.update(
      [hand(0, true, A), hand(1, false, { x: 0.75, y: 0.5 }, 0.8)],
      [],
      1600,
    )
    expect(engine.stringCount).toBe(1)
  })

  it('commits endpoints sampled ~100 ms before the release, not the parting hands', () => {
    const { engine, created } = makeEngine()
    engine.update([hand(0, false, A), hand(1, false, B)], [], 1000)
    engine.update([hand(0, true, A), hand(1, true, B)], [], 1016)

    // Stretch hand 1 rightward, then release while it keeps parting.
    engine.update([hand(0, true, A), hand(1, true, { x: 0.75, y: 0.5 })], [], 1050)
    engine.update([hand(0, true, A), hand(1, true, { x: 0.8, y: 0.5 })], [], 1100)
    engine.update([hand(0, false, A), hand(1, true, { x: 0.9, y: 0.5 })], [], 1200)
    engine.update([hand(0, false, A), hand(1, true, { x: 0.9, y: 0.5 })], [], 1400)

    expect(created).toHaveLength(1)
    const record = created[0]!
    // p2 should come from ~100 ms before the release (t=1100 -> x=0.8),
    // not from the parting position x=0.9.
    expect(record.p2.x).toBeCloseTo(0.8, 3)
    expect(record.p2.x).toBeLessThan(0.88)
  })
})

describe('item 4: create/remove strings with pre-made strings present', () => {
  const A = { x: 0.2, y: 0.5 }
  const B = { x: 0.7, y: 0.5 }
  const B2 = { x: 0.75, y: 0.5 }

  /** One full create cycle: open hands -> pinch stretch -> release commit. */
  function createString(engine: StringCreationEngine, now: { t: number }): void {
    let t = now.t
    engine.update([hand(0, false, A), hand(1, false, B)], [], t); t += 50
    engine.update([hand(0, true, A), hand(1, true, B)], [], t); t += 50
    engine.update([hand(0, true, A), hand(1, true, B2)], [], t); t += 50
    engine.update([hand(0, false, A), hand(1, false, B2)], [], t); t += 50
    engine.update([hand(0, false, A), hand(1, false, B2)], [], t + 200)
    now.t = t + 250
  }

  it('creates a string while the pre-made harp is on screen', () => {
    const { engine, created } = makeEngine()
    engine.resetToHarp()
    const before = engine.stringCount
    expect(before).toBeGreaterThan(0)

    const now = { t: 1000 }
    createString(engine, now)

    expect(engine.stringCount).toBe(before + 1)
    expect(created).toHaveLength(1)
  })

  it('starts a stretch from IDLE even when both hands are already pinching', () => {
    const { engine } = makeEngine()
    // No open-hand frame first: the user pinches immediately on launch.
    engine.update([hand(0, true, A), hand(1, true, B)], [], 1000)
    engine.update([hand(0, true, A), hand(1, true, B2)], [], 1050)
    engine.update([hand(0, false, A), hand(1, false, B2)], [], 1100)
    engine.update([hand(0, false, A), hand(1, false, B2)], [], 1300)
    expect(engine.stringCount).toBe(1)
  })

  it('grab-dragging a string off the screen removes it, with undo', () => {
    const { engine, removed } = makeEngine()
    engine.resetToHarp()
    const before = engine.stringCount
    // Pick the longest harp string so the midpoint is far from both ends.
    const len = (s: StringRecord) => Math.hypot(s.p2.x - s.p1.x, s.p2.y - s.p1.y)
    const target = engine.allStrings.reduce((a, b) => (len(b) > len(a) ? b : a))
    const mx = (target.p1.x + target.p2.x) / 2
    const my = (target.p1.y + target.p2.y) / 2

    // Pinch on the middle -> move grab, no new string.
    engine.update([hand(1, true, { x: mx, y: my })], [], 1000)
    expect(engine.grabView?.mode).toBe('move')
    expect(engine.stringCount).toBe(before)

    // Drag the midpoint past the right edge -> string removed.
    engine.update([hand(1, true, { x: 1.1, y: my })], [], 1100)
    expect(engine.stringCount).toBe(before - 1)
    expect(removed).toContain(target.id)

    // Undo restores it exactly once.
    expect(engine.undoRemovedString()).toBe(1)
    expect(engine.stringCount).toBe(before)
    expect(engine.undoRemovedString()).toBe(0)
  })

  it('clearStrings + undoClear restores every cleared string once', () => {
    const { engine } = makeEngine()
    engine.resetToHarp()
    engine.clearStrings()
    expect(engine.stringCount).toBe(0)

    const restored = engine.undoClear()
    expect(restored).toBeGreaterThan(0)
    expect(engine.stringCount).toBe(restored)

    // Snapshot is consumed: a second undo restores nothing.
    expect(engine.undoClear()).toBe(0)
    expect(engine.stringCount).toBe(restored)
  })

  it('restored strings keep geometry, note and harp slot', () => {
    const { engine } = makeEngine()
    engine.resetToHarp()
    const before = engine.allStrings.map((s) => ({
      p1: s.p1, p2: s.p2, noteIndex: s.noteIndex, frequency: s.frequency,
      noteName: s.noteName, harpSlot: s.harpSlot,
    }))
    engine.clearStrings()
    engine.undoClear()
    const after = engine.allStrings
    expect(after).toHaveLength(before.length)
    for (let i = 0; i < before.length; i++) {
      expect(after[i]!.p1).toEqual(before[i]!.p1)
      expect(after[i]!.p2).toEqual(before[i]!.p2)
      expect(after[i]!.noteIndex).toBe(before[i]!.noteIndex)
      expect(after[i]!.frequency).toBe(before[i]!.frequency)
      expect(after[i]!.harpSlot).toBe(before[i]!.harpSlot)
    }
  })

  it('reports the 12-string limit instead of evicting silently', () => {
    let limitNotices = 0
    const created: StringRecord[] = []
    const engine = new StringCreationEngine({
      canvasWidth: 390,
      canvasHeight: 844,
      onStringCreated: (r) => created.push(r),
      onStringLimit: () => { limitNotices += 1 },
    })
    engine.resetToHarp()
    const now = { t: 1000 }
    // 8 harp + 4 created = 12 (at capacity, no eviction yet).
    for (let i = 0; i < 4; i++) createString(engine, now)
    expect(engine.stringCount).toBe(12)
    expect(limitNotices).toBe(0)

    // The 13th string evicts the oldest and says so.
    createString(engine, now)
    expect(engine.stringCount).toBe(12)
    expect(limitNotices).toBe(1)
    expect(created.length).toBeGreaterThanOrEqual(5)
  })
})
