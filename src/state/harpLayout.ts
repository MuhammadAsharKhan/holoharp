import type { NoteInfo } from '../audio/scale'
import {
  HARP_BOTTOM_CLEARANCE_SHORT_SIDES,
  HARP_SIDE_MARGIN_SHORT_SIDES,
  HARP_STRING_COUNT,
  HARP_STRING_SPACING_SHORT_SIDES,
  HARP_TOP_MARGIN_SHORT_SIDES,
} from '../config/feel'

/** Pixel clearances measured from the app DOM around the canvas. */
export interface HarpInsets {
  readonly topPx: number
  readonly bottomPx: number
  readonly sidePx: number
}

/** One ready-made harp string, in normalized canvas coordinates. */
export interface HarpStringLayout {
  readonly slot: number
  readonly p1: { readonly x: number; readonly y: number }
  readonly p2: { readonly x: number; readonly y: number }
  readonly noteIndex: number
  readonly frequency: number
  readonly noteName: string
  readonly degreeIndex: number
  readonly degreeCount: number
}

/** Pick evenly spaced notes from the current scale, lowest to highest. */
export function selectHarpNoteIndices(
  noteCount: number,
  stringCount = HARP_STRING_COUNT,
): number[] {
  if (noteCount <= 0 || stringCount <= 0) return []
  if (noteCount === 1) return Array.from({ length: stringCount }, () => 0)
  if (noteCount <= stringCount) {
    return Array.from({ length: stringCount }, (_, i) => Math.min(noteCount - 1, i))
  }
  return Array.from({ length: stringCount }, (_, i) =>
    Math.round((i * (noteCount - 1)) / (stringCount - 1)),
  )
}

/**
 * Lay out vertical harp strings in the safe area between the top bar and the
 * bottom controls. Spacing uses canvas short sides, so portrait and landscape
 * keep a comfortable hand span; narrow canvases shrink spacing to fit.
 */
export function layoutHarp(
  canvasWidth: number,
  canvasHeight: number,
  notes: ReadonlyArray<NoteInfo>,
  insets: HarpInsets,
): HarpStringLayout[] {
  const width = Math.max(1, canvasWidth)
  const height = Math.max(1, canvasHeight)
  const shortSide = Math.min(width, height)
  const indices = selectHarpNoteIndices(notes.length, HARP_STRING_COUNT)
  if (indices.length === 0) return []

  const sideMargin = Math.max(
    Math.max(0, insets.sidePx),
    shortSide * HARP_SIDE_MARGIN_SHORT_SIDES,
  )
  const top = Math.max(Math.max(0, insets.topPx), shortSide * HARP_TOP_MARGIN_SHORT_SIDES)
  const bottomInset = Math.max(
    Math.max(0, insets.bottomPx),
    shortSide * HARP_BOTTOM_CLEARANCE_SHORT_SIDES,
  )
  // Leave room for the string itself even when controls cover much of a small screen.
  const maxY = height - bottomInset
  const minStringLength = Math.max(1, shortSide * 0.2)
  const yBottom = maxY - top >= minStringLength ? maxY : Math.min(height, top + minStringLength)
  const yTop = Math.min(top, yBottom - minStringLength)

  const availableWidth = Math.max(1, width - sideMargin * 2)
  const idealSpacing = shortSide * HARP_STRING_SPACING_SHORT_SIDES
  const count = indices.length
  const spacing = count > 1 ? Math.min(idealSpacing, availableWidth / (count - 1)) : 0
  const totalWidth = spacing * Math.max(0, count - 1)
  const firstX = (width - totalWidth) / 2

  return indices.map((noteIndex, slot) => {
    const note = notes[noteIndex]!
    const x = firstX + spacing * slot
    return {
      slot,
      p1: { x: x / width, y: yTop / height },
      p2: { x: x / width, y: yBottom / height },
      noteIndex,
      frequency: note.freq,
      noteName: note.name,
      degreeIndex: note.degreeIndex,
      degreeCount: note.degreeCount,
    }
  })
}
