/** 24-note scale cycling C/D/Eb/G/Ab across octaves C2–G6. */
export const SCALE_SEMITONES = [0, 2, 3, 7, 8] // C, D, Eb, G, Ab

export const START_MIDI = 36 // C2

/** Flat note names for the five scale degrees (midi % 12 -> name). */
const SCALE_DEGREE_NAMES: Record<number, string> = {
  0: 'C',
  2: 'D',
  3: 'Eb',
  7: 'G',
  8: 'Ab',
}

/** Convert a midi note number to a flat note name (e.g. 36 -> 'C2', 39 -> 'Eb2'). */
export function midiToNoteName(midi: number): string {
  const name = SCALE_DEGREE_NAMES[midi % 12]
  if (name === undefined) {
    throw new Error(`midi ${midi} is not a scale degree of [${SCALE_SEMITONES}]`)
  }
  return name + (Math.floor(midi / 12) - 1)
}

/** Generate exactly 24 notes by cycling the scale across octaves. */
export function generateNotes(): ReadonlyArray<{ readonly midi: number; readonly freq: number; readonly name: string }> {
  const out: Array<{ midi: number; freq: number; name: string }> = []
  for (let octave = 0; octave <= 4 && out.length < 24; octave += 1) {
    for (let si = 0; si < SCALE_SEMITONES.length && out.length < 24; si += 1) {
      const semitone = SCALE_SEMITONES[si]!
      const midi = START_MIDI + octave * 12 + semitone
      out.push({
        midi,
        freq: 440 * 2 ** ((midi - 69) / 12),
        name: midiToNoteName(midi),
      })
    }
  }
  return out.slice(0, 24) as ReadonlyArray<{ readonly midi: number; readonly freq: number; readonly name: string }>
}

export const NOTES = generateNotes()
