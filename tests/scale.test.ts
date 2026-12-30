import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SCALE_ID,
  NOTES,
  SCALES,
  getNotesForScale,
  nearestNoteIndex,
  type ScaleId,
} from '../src/audio/scale'
import {
  StringCreationEngine,
  noteIndexForNormalizedLength,
} from '../src/gestures/stringCreation'
import { StringStore } from '../src/state/stringStore'
import { NOTE_ACCENT_COLORS, noteAccentColor } from '../src/render/stringRenderer'
import { STRING_LENGTH_MAX_SHORT_SIDES, STRING_LENGTH_MIN_SHORT_SIDES } from '../src/config/feel'

const TEST_W = 1280
const TEST_H = 720
const nx = (x: number): number => x / TEST_W
const ny = (y: number): number => y / TEST_H
type Hand = { id: number; pinch: boolean; indexTip: { x: number; y: number } }
const hand = (id: number, pinch: boolean, x: number, y: number): Hand => ({
  id,
  pinch,
  indexTip: { x: nx(x), y: ny(y) },
})

function makeEngine(scaleId: ScaleId): StringCreationEngine {
  return new StringCreationEngine({
    canvasWidth: TEST_W,
    canvasHeight: TEST_H,
    scaleId,
    onStringCreated: () => {},
    onStringDeleted: () => {},
    onCleared: () => {},
    onPluck: () => {},
  })
}

function createString(engine: StringCreationEngine): void {
  engine.update([hand(0, false, 100, 100), hand(1, false, 300, 100)], [], 1000)
  engine.update([hand(0, true, 100, 100), hand(1, true, 300, 100)], [], 1000)
  engine.update([hand(0, false, 100, 100), hand(1, true, 300, 100)], [], 1000)
  // Hold the release past STRETCH_PINCH_RELEASE_MS so the string commits.
  engine.update([hand(0, false, 100, 100), hand(1, false, 300, 100)], [], 1200)
}

describe('selectable scales', () => {
  it('defaults to C major pentatonic with 16 notes from C3 to C6', () => {
    expect(DEFAULT_SCALE_ID).toBe('major-pentatonic')
    expect(NOTES).toHaveLength(16)
    expect(NOTES.map((note) => note.name)).toEqual([
      'C3', 'D3', 'E3', 'G3', 'A3',
      'C4', 'D4', 'E4', 'G4', 'A4',
      'C5', 'D5', 'E5', 'G5', 'A5',
      'C6',
    ])
  })

  it('generates every scale from C3 to C6 with degree metadata in sync', () => {
    const expectedCounts: Record<ScaleId, number> = {
      'major-pentatonic': 16,
      'minor-pentatonic': 16,
      hirajoshi: 16,
      major: 22,
      dorian: 22,
    }
    for (const scale of SCALES) {
      const notes = getNotesForScale(scale.id)
      expect(notes).toHaveLength(expectedCounts[scale.id])
      expect(notes[0]!.name).toBe('C3')
      expect(notes[notes.length - 1]!.name).toBe('C6')
      for (const note of notes) {
        expect(note.scaleId).toBe(scale.id)
        expect(note.degreeCount).toBe(scale.semitones.length)
        expect(note.degreeIndex).toBeGreaterThanOrEqual(0)
        expect(note.degreeIndex).toBeLessThan(scale.semitones.length)
        const pitchClass = ((note.midi % 12) + 12) % 12
        expect(scale.semitones[note.degreeIndex]).toBe(pitchClass)
      }
      expect(notes.filter((note) => note.degreeIndex === 0)).toHaveLength(4)
    }
  })

  it('uses the requested note names for Hirajoshi and Minor pentatonic', () => {
    expect(getNotesForScale('hirajoshi').slice(0, 5).map((note) => note.name)).toEqual([
      'C3', 'D3', 'Eb3', 'G3', 'Ab3',
    ])
    expect(getNotesForScale('minor-pentatonic').slice(0, 5).map((note) => note.name)).toEqual([
      'C3', 'Eb3', 'F3', 'G3', 'Bb3',
    ])
  })

  it('maps string length to the selected scale note count', () => {
    expect(noteIndexForNormalizedLength(STRING_LENGTH_MIN_SHORT_SIDES, 16)).toBe(15)
    expect(noteIndexForNormalizedLength(STRING_LENGTH_MAX_SHORT_SIDES, 16)).toBe(0)
    expect(noteIndexForNormalizedLength(STRING_LENGTH_MIN_SHORT_SIDES, 22)).toBe(21)
    expect(noteIndexForNormalizedLength(STRING_LENGTH_MAX_SHORT_SIDES, 22)).toBe(0)
    expect(noteIndexForNormalizedLength(0.4, 16)).toBeGreaterThan(
      noteIndexForNormalizedLength(0.7, 16),
    )
  })
})

describe('scale change retuning', () => {
  it('retunes existing strings to the nearest note and keeps endpoints/id', () => {
    const engine = makeEngine('hirajoshi')
    createString(engine)
    const before = engine.allStrings[0]!
    expect(before.noteName).toBe('Eb5')

    const retuned = engine.setScale('major-pentatonic')
    const after = engine.allStrings[0]!
    const newNotes = getNotesForScale('major-pentatonic')
    const expectedIndex = nearestNoteIndex(before.frequency, newNotes)
    expect(retuned).toBe(1)
    expect(after.id).toBe(before.id)
    expect(after.p1).toEqual(before.p1)
    expect(after.p2).toEqual(before.p2)
    expect(after.noteIndex).toBe(expectedIndex)
    expect(after.frequency).toBe(newNotes[expectedIndex]!.freq)
    expect(after.noteName).toBe(newNotes[expectedIndex]!.name)
    expect(after.degreeIndex).toBe(newNotes[expectedIndex]!.degreeIndex)
    expect(after.degreeCount).toBe(5)

    expect(engine.setScale('major-pentatonic')).toBe(0)
  })

  it('chooses the nearest frequency across a scale change', () => {
    const store = new StringStore()
    const record = store.addString({ x: 0, y: 0 }, { x: 1, y: 0 }, 0, 300, 'old')
    const major = getNotesForScale('major')
    expect(nearestNoteIndex(300, major)).toBe(8) // D4 = 293.66 Hz is closer than E4
    const changed = store.retuneStrings(major)
    expect(changed).toBe(1)
    const retuned = store.allStrings.find((s) => s.id === record.id)!
    expect(retuned.noteName).toBe('D4')
    expect(retuned.frequency).toBeCloseTo(major[8]!.freq, 6)
    expect(retuned.degreeIndex).toBe(1)
    expect(retuned.degreeCount).toBe(7)
  })

  it('uses the new scale range for newly created strings', () => {
    const engine = makeEngine('major')
    createString(engine)
    const record = engine.allStrings[0]!
    expect(record.noteIndex).toBeLessThan(getNotesForScale('major').length)
    expect(record.degreeCount).toBe(7)
  })
})

describe('string colours follow scale degrees', () => {
  it('maps degrees 0..6 to distinct accents without wrapping a 5-colour palette', () => {
    expect(NOTE_ACCENT_COLORS).toHaveLength(7)
    const colors = [0, 1, 2, 3, 4, 5, 6].map((degree) => noteAccentColor(degree))
    expect(new Set(colors).size).toBe(7)
    expect(noteAccentColor(0)).toBe(noteAccentColor(5 - 5))
    expect(noteAccentColor(5)).not.toBe(noteAccentColor(0))
  })

  it('gives 5 unique colours for pentatonic notes and 7 for major notes', () => {
    const pentatonicColors = new Set(
      getNotesForScale('major-pentatonic').map((note) => noteAccentColor(note.degreeIndex)),
    )
    const majorColors = new Set(
      getNotesForScale('major').map((note) => noteAccentColor(note.degreeIndex)),
    )
    expect(pentatonicColors.size).toBe(5)
    expect(majorColors.size).toBe(7)
  })
})
