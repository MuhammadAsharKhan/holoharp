/**
 * HoloHarp Phase 5 — scale strip (bottom-left).
 *
 * Renders one cell per note of the selected scale (C3..C6), marks the scale
 * root in each octave, glows the active note for 250 ms after a pluck,
 * shows frequency on hover, and plays a note when a cell is clicked.
 */

import type { NoteInfo } from '../audio/scale'

export type { NoteInfo }

export interface ScaleStripOptions {
  readonly notes: ReadonlyArray<NoteInfo>
  /** Callback when a cell is clicked (plays the note). */
  readonly onNoteClick: (noteIndex: number) => void
}

export class ScaleStrip {
  private readonly container: HTMLElement
  private notes: ReadonlyArray<NoteInfo>
  private readonly onNoteClick: (noteIndex: number) => void
  private cells: HTMLElement[] = []

  private activeIndex: number | null = null
  private activeTimeout: ReturnType<typeof setTimeout> | null = null

  constructor(container: HTMLElement, options: ScaleStripOptions) {
    this.container = container
    this.notes = options.notes
    this.onNoteClick = options.onNoteClick
    this.render()
  }

  /** Rebuild the strip for a different scale's notes. */
  setNotes(notes: ReadonlyArray<NoteInfo>): void {
    this.clearActive()
    this.notes = notes
    this.render()
  }

  /** Highlight the given note index for 250 ms. */
  setActive(noteIndex: number): void {
    this.clearActive()
    if (noteIndex < 0 || noteIndex >= this.cells.length) return
    this.activeIndex = noteIndex
    this.cells[noteIndex]!.classList.add('active')
    this.activeTimeout = setTimeout(() => {
      if (this.activeIndex === noteIndex) {
        this.cells[noteIndex]?.classList.remove('active')
        this.activeIndex = null
      }
      this.activeTimeout = null
    }, 250)
  }

  private clearActive(): void {
    if (this.activeTimeout) {
      clearTimeout(this.activeTimeout)
      this.activeTimeout = null
    }
    if (this.activeIndex !== null) {
      this.cells[this.activeIndex]?.classList.remove('active')
      this.activeIndex = null
    }
  }

  private render(): void {
    this.container.replaceChildren()
    this.cells = []

    for (let i = 0; i < this.notes.length; i += 1) {
      const note = this.notes[i]!
      const cell = document.createElement('button')
      cell.type = 'button'
      cell.className = 'scale-cell'
      cell.setAttribute('role', 'button')
      cell.setAttribute('aria-label', `${note.name} · ${note.freq.toFixed(2)} Hz`)
      cell.setAttribute('data-note-index', String(i))

      if (note.degreeIndex === 0) {
        cell.classList.add('scale-degree')
      }

      const name = document.createElement('span')
      name.className = 'note-name'
      name.textContent = note.name

      const freq = document.createElement('span')
      freq.className = 'note-freq'
      freq.textContent = `${note.freq.toFixed(2)} Hz`

      cell.append(name, freq)
      this.container.appendChild(cell)
      this.cells.push(cell)

      // Native <button> maps Enter/Space to click; avoid a second key handler.
      cell.addEventListener('click', () => this.onNoteClick(i))
    }
  }
}
