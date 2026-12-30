import { describe, it, expect } from 'vitest'
import {
  DEFAULT_SCALE_ID,
  NOTES,
  SCALES,
  getNotesForScale,
  midiToNoteName,
} from '../../src/audio/scale'

describe('default scale strip notes (C major pentatonic, C3..C6)', () => {
  it('uses the major pentatonic default and has 16 notes', () => {
    expect(DEFAULT_SCALE_ID).toBe('major-pentatonic')
    expect(NOTES).toHaveLength(16)
    expect(NOTES).toEqual(getNotesForScale('major-pentatonic'))
  })

  it('starts at C3 (midi 48)', () => {
    expect(NOTES[0]!.name).toBe('C3')
    expect(NOTES[0]!.midi).toBe(48)
  })

  it('ends at C6 (midi 84)', () => {
    expect(NOTES[15]!.name).toBe('C6')
    expect(NOTES[15]!.midi).toBe(84)
  })

  it('offers all five selectable scales with the expected note counts', () => {
    expect(SCALES.map((scale) => scale.id)).toEqual([
      'major-pentatonic',
      'minor-pentatonic',
      'hirajoshi',
      'major',
      'dorian',
    ])
    expect(getNotesForScale('minor-pentatonic')).toHaveLength(16)
    expect(getNotesForScale('hirajoshi')).toHaveLength(16)
    expect(getNotesForScale('major')).toHaveLength(22)
    expect(getNotesForScale('dorian')).toHaveLength(22)
  })

  it('frequencies are positive, finite, and increase monotonically', () => {
    for (const scale of SCALES) {
      const notes = getNotesForScale(scale.id)
      for (let i = 0; i < notes.length; i += 1) {
        expect(notes[i]!.freq).toBeGreaterThan(0)
        expect(Number.isFinite(notes[i]!.freq)).toBe(true)
        if (i > 0) expect(notes[i]!.freq).toBeGreaterThan(notes[i - 1]!.freq)
      }
    }
  })

  it('midiToNoteName converts correctly', () => {
    expect(midiToNoteName(36)).toBe('C2')
    expect(midiToNoteName(39)).toBe('Eb2')
    expect(midiToNoteName(50)).toBe('D3')
    expect(midiToNoteName(84)).toBe('C6')
    expect(midiToNoteName(91)).toBe('G6')
  })
})
