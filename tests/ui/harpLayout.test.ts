import { describe, expect, it } from 'vitest'
import { getNotesForScale } from '../../src/audio/scale'
import { layoutHarp, selectHarpNoteIndices } from '../../src/state/harpLayout'
import {
  HARP_SIDE_MARGIN_SHORT_SIDES,
  HARP_STRING_COUNT,
  HARP_STRING_SPACING_SHORT_SIDES,
} from '../../src/config/feel'

describe('ready harp layout', () => {
  it('selects eight evenly spaced notes from the current scale', () => {
    const notes = getNotesForScale('major-pentatonic')
    const indices = selectHarpNoteIndices(notes.length)
    expect(indices).toHaveLength(HARP_STRING_COUNT)
    expect(indices[0]).toBe(0)
    expect(indices[indices.length - 1]).toBe(notes.length - 1)
    for (let i = 1; i < indices.length; i += 1) {
      expect(indices[i]!).toBeGreaterThan(indices[i - 1]!)
    }
  })

  it('lays out eight tuned, ordered strings with comfortable short-side spacing in landscape', () => {
    const notes = getNotesForScale('major-pentatonic')
    const width = 1280
    const height = 720
    const topPx = 60
    const bottomPx = 160
    const layout = layoutHarp(width, height, notes, { topPx, bottomPx, sidePx: 0 })

    expect(layout).toHaveLength(8)
    for (let i = 0; i < layout.length; i += 1) {
      const s = layout[i]!
      expect(s.noteName).toBe(notes[s.noteIndex]!.name)
      expect(s.frequency).toBe(notes[s.noteIndex]!.freq)
      if (i > 0) expect(s.noteIndex).toBeGreaterThan(layout[i - 1]!.noteIndex)
      expect(s.p1.y).toBeLessThan(s.p2.y)
      expect(s.p1.x).toBeGreaterThanOrEqual(HARP_SIDE_MARGIN_SHORT_SIDES * height / width)
      expect(s.p1.x).toBeLessThanOrEqual(1 - HARP_SIDE_MARGIN_SHORT_SIDES * height / width)
      expect(s.p1.y * height).toBeGreaterThanOrEqual(topPx)
      expect(s.p2.y * height).toBeLessThanOrEqual(height - bottomPx)
    }

    const spacingPx = (layout[1]!.p1.x - layout[0]!.p1.x) * width
    expect(spacingPx).toBeCloseTo(height * HARP_STRING_SPACING_SHORT_SIDES, 5)
    const centerX = ((layout[0]!.p1.x + layout[7]!.p1.x) / 2) * width
    expect(centerX).toBeCloseTo(width / 2, 5)
  })

  it('adapts to a portrait canvas and stays clear of edges and bottom controls', () => {
    const notes = getNotesForScale('major-pentatonic')
    const width = 390
    const height = 844
    const topPx = 56
    const bottomPx = 210
    const layout = layoutHarp(width, height, notes, { topPx, bottomPx, sidePx: 0 })

    expect(layout).toHaveLength(8)
    for (const s of layout) {
      expect(s.p1.x).toBeGreaterThan(0)
      expect(s.p1.x).toBeLessThan(1)
      expect(s.p1.y * height).toBeGreaterThanOrEqual(topPx)
      expect(s.p2.y * height).toBeLessThanOrEqual(height - bottomPx)
    }
    const spacingPx = (layout[1]!.p1.x - layout[0]!.p1.x) * width
    expect(spacingPx).toBeCloseTo(width * HARP_STRING_SPACING_SHORT_SIDES, 5)
  })

  it('uses the selected scale notes rather than a fixed note list', () => {
    const notes = getNotesForScale('dorian')
    const layout = layoutHarp(900, 600, notes, { topPx: 40, bottomPx: 120, sidePx: 0 })
    expect(layout).toHaveLength(8)
    for (const s of layout) {
      expect(s.noteName).toBe(notes[s.noteIndex]!.name)
      expect(s.degreeCount).toBe(7)
    }
  })
})
