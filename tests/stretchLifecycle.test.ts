import { describe, expect, it } from 'vitest'
import { StringCreationEngine } from '../src/gestures/stringCreation'
import {
  isStringLongEnough,
  nextNoteIndexWithHysteresis,
  noteIndexForLength,
  notePositionForLength,
  sampleTimedPoint,
  stringLengthShortSides,
} from '../src/gestures/stretch'
import {
  STRETCH_PREVIEW_HYSTERESIS,
  STRING_LENGTH_MAX_SHORT_SIDES,
  STRING_LENGTH_MIN_SHORT_SIDES,
} from '../src/config/feel'
import { getNotesForScale } from '../src/audio/scale'
import type { StringRecord } from '../src/state/stringStore'

type NormPoint = { x: number; y: number }
type Hand = { id: number; pinch: boolean; indexTip: NormPoint }
type Preview = { noteIndex: number; noteName: string; frequency: number; lengthShortSides: number; pan: number }

const TEST_W = 1280
const TEST_H = 720
const nx = (x: number): number => x / TEST_W
const ny = (y: number): number => y / TEST_H

const hand = (id: number, pinch: boolean, x: number, y: number): Hand => ({
  id,
  pinch,
  indexTip: { x: nx(x), y: ny(y) },
})

interface EngineHarness {
  engine: StringCreationEngine
  created: StringRecord[]
  deleted: string[]
  removed: string[]
  previews: Preview[]
}

function makeEngine(width = TEST_W, height = TEST_H): EngineHarness {
  const created: StringRecord[] = []
  const deleted: string[] = []
  const removed: string[] = []
  const previews: Preview[] = []
  const engine = new StringCreationEngine({
    canvasWidth: width,
    canvasHeight: height,
    onStringCreated: (record) => created.push(record),
    onStringDeleted: (id) => deleted.push(id),
    onStringRemoved: (record) => removed.push(record.id),
    onPreviewNote: (event) => previews.push({
      noteIndex: event.noteIndex,
      noteName: event.noteName,
      frequency: event.frequency,
      lengthShortSides: event.lengthShortSides,
      pan: event.pan,
    }),
  })
  return { engine, created, deleted, removed, previews }
}

/** Raw note-position (0 low .. 15 high for 16 notes) -> horizontal pixel span. */
function horizontalSpanForRaw(raw: number, noteCount = 16): number {
  const t = 1 - raw / (noteCount - 1)
  const length = STRING_LENGTH_MIN_SHORT_SIDES + t * (STRING_LENGTH_MAX_SHORT_SIDES - STRING_LENGTH_MIN_SHORT_SIDES)
  return length * TEST_H
}

describe('stretch math (pure)', () => {
  const aspect = 16 / 9

  it('measures length in short-side units independent of string angle', () => {
    const horizontal = stringLengthShortSides(
      { x: 0.2, y: 0.5 },
      { x: 0.2 + 0.4 / (16 / 9), y: 0.5 },
      aspect,
    )
    const vertical = stringLengthShortSides({ x: 0.5, y: 0.2 }, { x: 0.5, y: 0.6 }, aspect)
    expect(horizontal).toBeCloseTo(0.4, 6)
    expect(vertical).toBeCloseTo(horizontal, 6)
  })

  it('maps comfortable arm range to notes with minimum length rejection', () => {
    const notes = 16
    expect(isStringLongEnough(STRING_LENGTH_MIN_SHORT_SIDES)).toBe(true)
    expect(isStringLongEnough(STRING_LENGTH_MIN_SHORT_SIDES - 0.001)).toBe(false)
    expect(noteIndexForLength(STRING_LENGTH_MIN_SHORT_SIDES, notes)).toBe(notes - 1)
    expect(noteIndexForLength(STRING_LENGTH_MAX_SHORT_SIDES, notes)).toBe(0)
    expect(noteIndexForLength(STRING_LENGTH_MAX_SHORT_SIDES + 0.5, notes)).toBe(0)
    expect(noteIndexForLength(0.4, notes)).toBeGreaterThan(noteIndexForLength(0.7, notes))
    expect(notePositionForLength(STRING_LENGTH_MIN_SHORT_SIDES, notes)).toBeCloseTo(notes - 1, 6)
  })

  it('maps the same short-side length to the same note on desktop and portrait canvases', () => {
    const desktopAspect = 1280 / 720
    const portraitAspect = 390 / 844
    const desktopDx = 0.4 / (1280 / 720)
    const portraitDx = 0.4 // portrait short-side scale x = 1
    const l1 = stringLengthShortSides({ x: 0.2, y: 0.5 }, { x: 0.2 + desktopDx, y: 0.5 }, desktopAspect)
    const l2 = stringLengthShortSides({ x: 0.2, y: 0.5 }, { x: 0.2 + portraitDx, y: 0.5 }, portraitAspect)
    expect(l1).toBeCloseTo(0.4, 6)
    expect(l2).toBeCloseTo(0.4, 6)
    expect(noteIndexForLength(l1, 16)).toBe(noteIndexForLength(l2, 16))
  })

  it('adds hysteresis around note boundaries', () => {
    const notes = 16
    const previous = 7
    // Boundary between 7 and 8 is raw 7.5. Small movement past it holds 7.
    expect(nextNoteIndexWithHysteresis(7.5, notes, previous)).toBe(7)
    expect(nextNoteIndexWithHysteresis(7 + 0.5 + STRETCH_PREVIEW_HYSTERESIS - 0.01, notes, previous)).toBe(7)
    // Moving far enough commits 8; jitter back inside the band holds 8.
    expect(nextNoteIndexWithHysteresis(7 + 0.5 + STRETCH_PREVIEW_HYSTERESIS + 0.01, notes, previous)).toBe(8)
    expect(nextNoteIndexWithHysteresis(7.5, notes, 8)).toBe(8)
    expect(nextNoteIndexWithHysteresis(7.1, notes, 8)).toBe(7)
  })

  it('samples endpoint history at a target time with interpolation', () => {
    const history = [
      { x: 0, y: 0, time: 0 },
      { x: 10, y: 0, time: 100 },
      { x: 20, y: 0, time: 200 },
    ]
    expect(sampleTimedPoint(history, -50)).toEqual({ x: 0, y: 0 })
    expect(sampleTimedPoint(history, 50)).toEqual({ x: 5, y: 0 })
    expect(sampleTimedPoint(history, 150)).toEqual({ x: 15, y: 0 })
    expect(sampleTimedPoint(history, 500)).toEqual({ x: 20, y: 0 })
    expect(sampleTimedPoint([], 100)).toBeNull()
  })
})

describe('stretch preview while stretching', () => {
  it('shows the note, ticks only on real note changes, and holds through jitter', () => {
    const { engine, previews } = makeEngine()
    const posForRaw = (raw: number) => ({ x0: 100, x1: 100 + horizontalSpanForRaw(raw), y: 400 })

    let p = posForRaw(7.4)
    engine.update([hand(0, false, p.x0, p.y), hand(1, false, p.x1, p.y)], [], 1000)
    // Both pinch -> STRETCHING starts preview immediately.
    engine.update([hand(0, true, p.x0, p.y), hand(1, true, p.x1, p.y)], [], 1000)
    expect(engine.activeStretch).not.toBeNull()
    expect(engine.activeStretch!.preview.noteIndex).toBe(7)
    expect(engine.activeStretch!.preview.noteName).toBe(getNotesForScale('major-pentatonic')[7]!.name)
    expect(previews).toHaveLength(1)
    expect(previews[0]!.noteIndex).toBe(7)

    // Cross the 7/8 boundary slightly: hysteresis keeps note 7, no new tick.
    p = posForRaw(7.55)
    engine.update([hand(0, true, p.x0, p.y), hand(1, true, p.x1, p.y)], [], 1016)
    expect(engine.activeStretch!.preview.noteIndex).toBe(7)
    expect(previews).toHaveLength(1)

    // Move clearly into note 8: one tick.
    p = posForRaw(7.75)
    engine.update([hand(0, true, p.x0, p.y), hand(1, true, p.x1, p.y)], [], 1032)
    expect(engine.activeStretch!.preview.noteIndex).toBe(8)
    expect(previews).toHaveLength(2)
    expect(previews[1]!.noteIndex).toBe(8)

    // Jitter back inside the hysteresis band: stays 8, no tick.
    p = posForRaw(7.6)
    engine.update([hand(0, true, p.x0, p.y), hand(1, true, p.x1, p.y)], [], 1048)
    expect(engine.activeStretch!.preview.noteIndex).toBe(8)
    expect(previews).toHaveLength(2)

    // Move clearly back into 7: second change tick.
    p = posForRaw(7.2)
    engine.update([hand(0, true, p.x0, p.y), hand(1, true, p.x1, p.y)], [], 1064)
    expect(engine.activeStretch!.preview.noteIndex).toBe(7)
    expect(previews).toHaveLength(3)
    expect(previews.map((e) => e.noteIndex)).toEqual([7, 8, 7])
  })

  it('marks too-short stretches as too short and does not tick a note', () => {
    const { engine, previews } = makeEngine()
    engine.update([hand(0, false, 100, 400), hand(1, false, 150, 400)], [], 1000)
    engine.update([hand(0, true, 100, 400), hand(1, true, 150, 400)], [], 1000)
    expect(engine.activeStretch).not.toBeNull()
    expect(engine.activeStretch!.preview.tooShort).toBe(true)
    expect(engine.activeStretch!.preview.noteName).toBeNull()
    expect(previews).toHaveLength(0)
  })
})

describe('commit, release history, and rejection', () => {
  it('rejects a string shorter than the minimum length', () => {
    const { engine, created } = makeEngine()
    engine.update([hand(0, false, 100, 400), hand(1, false, 160, 400)], [], 1000)
    engine.update([hand(0, true, 100, 400), hand(1, true, 160, 400)], [], 1000)
    engine.update([hand(0, false, 100, 400), hand(1, true, 160, 400)], [], 1016)
    // Hold the release past STRETCH_PINCH_RELEASE_MS: still rejected as too short.
    engine.update([hand(0, false, 100, 400), hand(1, false, 160, 400)], [], 1200)
    expect(engine.stringCount).toBe(0)
    expect(created).toHaveLength(0)

    // Next valid stretch works normally.
    engine.update([hand(0, false, 100, 400), hand(1, false, 500, 400)], [], 1600)
    engine.update([hand(0, false, 100, 400), hand(1, false, 500, 400)], [], 1600)
    engine.update([hand(0, true, 100, 400), hand(1, true, 500, 400)], [], 1600)
    engine.update([hand(0, false, 100, 400), hand(1, true, 500, 400)], [], 1600)
    engine.update([hand(0, false, 100, 400), hand(1, false, 500, 400)], [], 1800)
    expect(engine.stringCount).toBe(1)
    expect(created).toHaveLength(1)
  })

  it('commits endpoints from about 100 ms before pinch release', () => {
    const { engine, created } = makeEngine()
    engine.update([hand(0, false, 100, 400), hand(1, false, 300, 400)], [], 1000)
    engine.update([hand(0, true, 100, 400), hand(1, true, 300, 400)], [], 1000)

    // Move hand 1 right by 50 px every 50 ms: 300 -> 500 at t=1200.
    for (const [t, x1] of [[1050, 350], [1100, 400], [1150, 450], [1200, 500]] as const) {
      engine.update([hand(0, true, 100, 400), hand(1, true, x1, 400)], [], t)
    }

    // Release at t=1300 while fingers have parted to x=600; the release must
    // persist STRETCH_PINCH_RELEASE_MS before the string commits.
    engine.update([hand(0, false, 100, 400), hand(1, true, 600, 400)], [], 1300)
    engine.update([hand(0, false, 100, 400), hand(1, true, 600, 400)], [], 1400)
    engine.update([hand(0, false, 100, 400), hand(1, true, 600, 400)], [], 1460)
    expect(created).toHaveLength(1)
    const record = created[0]!
    expect(record.p2.x).toBeCloseTo(500 / TEST_W, 4)
    expect(record.p2.x).not.toBeCloseTo(600 / TEST_W, 4)
  })

  it('waits through a brief hand dropout, then commits after the full grace time', () => {
    const { engine, created } = makeEngine()
    engine.update([hand(0, false, 100, 400), hand(1, false, 300, 400)], [], 1000)
    engine.update([hand(0, true, 100, 400), hand(1, true, 300, 400)], [], 1000)

    // Hand 1 missing for 80 ms (< 400 ms) then returns: no commit.
    engine.update([hand(0, true, 100, 400)], [], 1100)
    engine.update([hand(0, true, 100, 400)], [], 1180)
    engine.update([hand(0, true, 100, 400), hand(1, true, 300, 400)], [], 1200)
    expect(engine.stringCount).toBe(0)

    // Missing again: waits 300 ms (< 400 ms), commits after 400 ms.
    engine.update([hand(0, true, 100, 400)], [], 1300)
    engine.update([hand(0, true, 100, 400)], [], 1600)
    expect(engine.stringCount).toBe(0)
    engine.update([hand(0, true, 100, 400)], [], 1700)
    expect(engine.stringCount).toBe(1)
    expect(created).toHaveLength(1)
    expect(created[0]!.p2.x).toBeCloseTo(300 / TEST_W, 4)
  })
})

describe('grab, adjust and drag-off delete', () => {
  function makeString(engine: StringCreationEngine): void {
    engine.update([hand(0, false, 200, 300), hand(1, false, 800, 300)], [], 1000)
    engine.update([hand(0, true, 200, 300), hand(1, true, 800, 300)], [], 1000)
    engine.update([hand(0, false, 200, 300), hand(1, true, 800, 300)], [], 1016)
    // Hold the release past STRETCH_PINCH_RELEASE_MS so the string commits.
    engine.update([hand(0, false, 200, 300), hand(1, false, 800, 300)], [], 1200)
    expect(engine.stringCount).toBe(1)
  }

  it('pinching near an end grabs it and retunes live', () => {
    const { engine } = makeEngine()
    makeString(engine)
    const before = engine.allStrings[0]!.noteIndex

    // Pinch 10 px from p1 (200,300) -> end grab, not a new string.
    engine.update([hand(2, true, 210, 300)], [], 1300)
    expect(engine.grabView?.mode).toBe('end')
    expect(engine.grabView?.stringId).toBe(engine.allStrings[0]!.id)
    expect(engine.stringCount).toBe(1)

    // Drag p1 toward p2: the end keeps its 10 px pinch offset, so p1 lands
    // at 690 px (200 + (700 - 210)); length shrinks -> note index rises.
    engine.update([hand(2, true, 700, 300)], [], 1400)
    expect(engine.allStrings[0]!.p1.x).toBeCloseTo(690 / TEST_W, 4)
    expect(engine.allStrings[0]!.noteIndex).toBeGreaterThan(before)
    expect(engine.stringCount).toBe(1)

    // Release persists past GRAB_PINCH_RELEASE_MS -> grab ends.
    engine.update([hand(2, false, 700, 300)], [], 1500)
    expect(engine.grabView?.mode).toBe('end')
    engine.update([hand(2, false, 700, 300)], [], 1650)
    expect(engine.grabView).toBeNull()
  })

  it('pinching near the middle moves the whole string', () => {
    const { engine } = makeEngine()
    makeString(engine)

    // Pinch 20 px below the midpoint -> move grab.
    engine.update([hand(2, true, 500, 320)], [], 1300)
    expect(engine.grabView?.mode).toBe('move')

    engine.update([hand(2, true, 600, 320)], [], 1400)
    const s = engine.allStrings[0]!
    expect(s.p1.x).toBeCloseTo((200 + 100) / TEST_W, 4)
    expect(s.p2.x).toBeCloseTo((800 + 100) / TEST_W, 4)
    expect(s.p1.y).toBeCloseTo(300 / TEST_H, 4)
    expect(s.p2.y).toBeCloseTo(300 / TEST_H, 4)
  })

  it('removes a grabbed string dragged off the left edge', () => {
    const { engine, removed } = makeEngine()
    makeString(engine)
    const stringId = engine.allStrings[0]!.id

    engine.update([hand(2, true, 500, 320)], [], 1300)
    expect(engine.grabView?.mode).toBe('move')

    // Drag the midpoint far off the left edge -> removed.
    engine.update([hand(2, true, -300, 320)], [], 1400)
    expect(engine.stringCount).toBe(0)
    expect(removed).toEqual([stringId])
    expect(engine.grabView).toBeNull()
  })

  it('keeps the grab through a brief pinch flicker, releases after the grace window', () => {
    const { engine } = makeEngine()
    makeString(engine)

    engine.update([hand(2, true, 500, 320)], [], 1300)
    expect(engine.grabView?.mode).toBe('move')

    // Fast movement flickers the pinch off for 100 ms: grab survives and the
    // string holds its position.
    engine.update([hand(2, false, 560, 320)], [], 1350)
    expect(engine.grabView?.mode).toBe('move')
    expect(engine.allStrings[0]!.p1.x).toBeCloseTo(200 / TEST_W, 4)

    // Pinch back on before GRAB_PINCH_RELEASE_MS: motion resumes.
    engine.update([hand(2, true, 560, 320)], [], 1400)
    expect(engine.grabView?.mode).toBe('move')
    expect(engine.allStrings[0]!.p1.x).toBeCloseTo((200 + 60) / TEST_W, 4)

    // A release that persists past the grace window ends the grab.
    engine.update([hand(2, false, 560, 320)], [], 1450)
    expect(engine.grabView?.mode).toBe('move')
    engine.update([hand(2, false, 560, 320)], [], 1600)
    expect(engine.grabView).toBeNull()
    expect(engine.stringCount).toBe(1)
  })

  it('does not flicker the note at a boundary while dragging an end', () => {
    const { engine } = makeEngine()
    makeString(engine)

    engine.update([hand(2, true, 210, 300)], [], 1300)
    // Sweep p1 slowly across a note boundary region; note must be monotonic-ish,
    // never flip back and forth within the hysteresis window.
    const notes: number[] = []
    for (let i = 0; i < 20; i++) {
      const x = 210 + i * 8
      engine.update([hand(2, true, x, 300)], [], 1300 + i * 16)
      notes.push(engine.allStrings[0]!.noteIndex)
    }
    // Strictly non-decreasing while length shrinks.
    for (let i = 1; i < notes.length; i++) {
      expect(notes[i]!).toBeGreaterThanOrEqual(notes[i - 1]!)
    }
  })
})
