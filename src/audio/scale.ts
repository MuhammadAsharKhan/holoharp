import { SCALE_END_MIDI, SCALE_START_MIDI } from '../config/feel.ts'

/** Selectable scale identifiers. */
export type ScaleId = 'major-pentatonic' | 'minor-pentatonic' | 'hirajoshi' | 'major' | 'dorian'

export interface ScaleDefinition {
  readonly id: ScaleId
  readonly label: string
  /** Semitone offsets from the C root, ascending within one octave. */
  readonly semitones: ReadonlyArray<number>
}

/** All selectable scales, all rooted on C and covering C3..C6 inclusive. */
export const SCALES: ReadonlyArray<ScaleDefinition> = [
  { id: 'major-pentatonic', label: 'Major pentatonic', semitones: [0, 2, 4, 7, 9] },
  { id: 'minor-pentatonic', label: 'Minor pentatonic', semitones: [0, 3, 5, 7, 10] },
  { id: 'hirajoshi', label: 'Hirajoshi', semitones: [0, 2, 3, 7, 8] },
  { id: 'major', label: 'Major', semitones: [0, 2, 4, 5, 7, 9, 11] },
  { id: 'dorian', label: 'Dorian', semitones: [0, 2, 3, 5, 7, 9, 10] },
]

/** Default scale: C major pentatonic (C D E G A). */
export const DEFAULT_SCALE_ID: ScaleId = 'major-pentatonic'

export interface NoteInfo {
  readonly midi: number
  readonly freq: number
  readonly name: string
  /** Index of this note's pitch class within the selected scale (0..degreeCount-1). */
  readonly degreeIndex: number
  /** Number of scale degrees in the selected scale (5 for pentatonic/Hirajoshi, 7 for Major/Dorian). */
  readonly degreeCount: number
  readonly scaleId: ScaleId
}

const NOTE_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const

/** MIDI note number -> note name using flat spellings (e.g. 39 -> Eb2). */
export function midiToNoteName(midi: number): string {
  const pitchClass = ((Math.round(midi) % 12) + 12) % 12
  const octave = Math.floor(Math.round(midi) / 12) - 1
  return `${NOTE_NAMES[pitchClass]!}${octave}`
}

/** Frequency in Hz for a MIDI note number (A4 = 440 Hz). */
export function midiToFrequency(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12)
}

export function getScaleDefinition(scaleId: ScaleId): ScaleDefinition {
  const definition = SCALES.find((scale) => scale.id === scaleId)
  if (!definition) throw new Error(`Unknown scale: ${scaleId}`)
  return definition
}

/** Generate all notes of a scale across the configured C3..C6 range. */
export function generateNotes(scaleId: ScaleId = DEFAULT_SCALE_ID): ReadonlyArray<NoteInfo> {
  const definition = getScaleDefinition(scaleId)
  const degreeCount = definition.semitones.length
  const notes: NoteInfo[] = []
  for (let midi = SCALE_START_MIDI; midi <= SCALE_END_MIDI; midi += 1) {
    const pitchClass = ((midi % 12) + 12) % 12
    const degreeIndex = definition.semitones.indexOf(pitchClass)
    if (degreeIndex < 0) continue
    notes.push({
      midi,
      freq: midiToFrequency(midi),
      name: midiToNoteName(midi),
      degreeIndex,
      degreeCount,
      scaleId,
    })
  }
  return notes
}

const notesByScale = new Map<string, ReadonlyArray<NoteInfo>>()

/** Cached notes for a selected scale (keyed by current MIDI range). */
export function getNotesForScale(scaleId: ScaleId = DEFAULT_SCALE_ID): ReadonlyArray<NoteInfo> {
  const cacheKey = `${scaleId}:${SCALE_START_MIDI}:${SCALE_END_MIDI}`
  const cached = notesByScale.get(cacheKey)
  if (cached) return cached
  const notes = generateNotes(scaleId)
  notesByScale.set(cacheKey, notes)
  return notes
}

/** Default scale notes (C major pentatonic, C3..C6, 16 notes). */
export const NOTES = getNotesForScale(DEFAULT_SCALE_ID)

/** Index of the note whose frequency is nearest (in cents) to the given frequency. */
export function nearestNoteIndex(
  frequency: number,
  notes: ReadonlyArray<Pick<NoteInfo, 'freq'>>,
): number {
  if (notes.length === 0) return 0
  const targetLog = Math.log2(Math.max(frequency, 1e-9))
  let bestIndex = 0
  let bestDistance = Infinity
  for (let i = 0; i < notes.length; i += 1) {
    const distance = Math.abs(Math.log2(notes[i]!.freq) - targetLog)
    if (distance < bestDistance) {
      bestDistance = distance
      bestIndex = i
    }
  }
  return bestIndex
}
