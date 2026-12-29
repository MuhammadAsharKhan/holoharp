import { describe, it, expect } from 'vitest'
import { NOTES, midiToNoteName } from '../../src/audio/scale'

describe('24-note scale strip', () => {
  it('has exactly 24 notes', () => {
    expect(NOTES).toHaveLength(24)
  })

  it('starts at C2 (midi 36)', () => {
    expect(NOTES[0]!.name).toBe('C2')
    expect(NOTES[0]!.midi).toBe(36)
  })

  it('ends at G6 (midi 91)', () => {
    expect(NOTES[23]!.name).toBe('G6')
    expect(NOTES[23]!.midi).toBe(91)
  })

  it('only contains C/D/Eb/G/Ab scale degrees', () => {
    const validDegrees = new Set(['C', 'D', 'Eb', 'G', 'Ab'])
    for (const note of NOTES) {
      const degree = note.name.replace(/\d+/, '')
      expect(validDegrees.has(degree)).toBe(true)
    }
  })

  it('frequencies are positive and finite', () => {
    for (const note of NOTES) {
      expect(note.freq).toBeGreaterThan(0)
      expect(Number.isFinite(note.freq)).toBe(true)
    }
  })

  it('frequencies increase monotonically', () => {
    for (let i = 1; i < NOTES.length; i += 1) {
      expect(NOTES[i]!.freq).toBeGreaterThan(NOTES[i - 1]!.freq)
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