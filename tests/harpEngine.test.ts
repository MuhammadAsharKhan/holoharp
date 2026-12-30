import { describe, expect, it } from 'vitest'
import { getNotesForScale } from '../src/audio/scale'
import { StringCreationEngine } from '../src/gestures/stringCreation'

function makeEngine(width = 1280, height = 720): StringCreationEngine {
  return new StringCreationEngine({
    canvasWidth: width,
    canvasHeight: height,
    onStringCreated: () => {},
    onStringDeleted: () => {},
    onCleared: () => {},
    onPluck: () => {},
  })
}

const insets = { topPx: 60, bottomPx: 170, sidePx: 0 }

describe('ready harp in the string engine', () => {
  it('resetToHarp clears the canvas and creates 8 tuned strings', () => {
    const engine = makeEngine()
    engine.resetToHarp(insets)
    expect(engine.stringCount).toBe(8)
    const notes = getNotesForScale('major-pentatonic')
    const strings = engine.allStrings
    expect(strings).toHaveLength(8)
    for (const s of strings) {
      expect(s.harpSlot).toBeDefined()
      expect(s.noteName).toBe(notes[s.noteIndex]!.name)
      expect(s.frequency).toBe(notes[s.noteIndex]!.freq)
      expect(s.p1.y).toBeLessThan(s.p2.y)
    }
    expect(strings.map((s) => s.noteIndex)).toEqual(
      [...strings].map((s) => s.noteIndex).sort((a, b) => a - b),
    )
  })

  it('Clear empties and Reset to harp refills the 8-string harp', () => {
    const engine = makeEngine()
    engine.resetToHarp(insets)
    engine.clearStrings()
    expect(engine.stringCount).toBe(0)
    engine.resetToHarp(insets)
    expect(engine.stringCount).toBe(8)
  })

  it('reflows harp strings to portrait and back while preserving custom strings', () => {
    const engine = makeEngine(1280, 720)
    engine.resetToHarp(insets)
    const before = engine.allStrings
    const firstLandscapeX = before[0]!.p1.x

    // Create one custom string by stretching two hands.
    type Hand = { id: number; pinch: boolean; indexTip: { x: number; y: number } }
    const hand = (id: number, pinch: boolean, x: number, y: number): Hand => ({
      id,
      pinch,
      indexTip: { x: x / 1280, y: y / 720 },
    })
    engine.update([hand(0, false, 100, 300), hand(1, false, 500, 300)], [], 1000)
    engine.update([hand(0, true, 100, 300), hand(1, true, 500, 300)], [], 1000)
    engine.update([hand(0, false, 100, 300), hand(1, true, 500, 300)], [], 1016)
    // Hold the release past STRETCH_PINCH_RELEASE_MS so the string commits.
    engine.update([hand(0, false, 100, 300), hand(1, false, 500, 300)], [], 1200)
    expect(engine.stringCount).toBe(9)
    const custom = engine.allStrings.find((s) => s.harpSlot === undefined)!
    expect(custom).toBeDefined()
    const customP1 = { ...custom.p1 }

    // Portrait layout: normalized positions differ, custom string stays put.
    engine.setCanvasSize(390, 844)
    const portraitHarp = engine.allStrings.filter((s) => s.harpSlot !== undefined)
    expect(portraitHarp).toHaveLength(8)
    expect(portraitHarp[0]!.p1.x).not.toBeCloseTo(firstLandscapeX, 4)
    for (const s of portraitHarp) {
      expect(s.p1.x).toBeGreaterThan(0)
      expect(s.p1.x).toBeLessThan(1)
      expect(s.p1.y * 844).toBeGreaterThanOrEqual(insets.topPx)
      expect(s.p2.y * 844).toBeLessThanOrEqual(844 - insets.bottomPx)
    }
    const customAfter = engine.allStrings.find((s) => s.harpSlot === undefined)!
    expect(customAfter.p1).toEqual(customP1)

    // Rotate back to landscape: harp reflows again.
    engine.setCanvasSize(1280, 720)
    expect(engine.allStrings.find((s) => s.harpSlot === 0)!.p1.x).toBeCloseTo(firstLandscapeX, 6)
  })
})
