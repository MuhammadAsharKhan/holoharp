/**
 * HoloHarp Phase 5 — 24-note scale strip (bottom-left).
 *
 * Renders 24 cells (C2..G6), highlights scale degrees C/D/Eb/G/Ab,
 * glows the active note for 250ms after a pluck, shows freq on hover,
 * and plays a note when a cell is clicked.
 */

import { NOTES } from '../audio/scale'

export type NoteInfo = { readonly midi: number; readonly freq: number; readonly name: string }

export interface ScaleStripOptions {
  readonly notes: ReadonlyArray<NoteInfo>
  /** Callback when a cell is clicked (plays the note). */
  readonly onNoteClick: (noteIndex: number) => void
}

export class ScaleStrip {
  private readonly container: HTMLElement
  private readonly notes: ReadonlyArray<NoteInfo>
  private readonly onNoteClick: (noteIndex: number) => void
  private readonly cells: HTMLElement[] = []

  private activeIndex: number | null = null
  private activeTimeout: ReturnType<typeof setTimeout> | null = null

  constructor(container: HTMLElement, options: ScaleStripOptions) {
    this.container = container
    this.notes = options.notes
    this.onNoteClick = options.onNoteClick
    this.render()
  }

  /** Highlight the given note index for 250ms. */
  setActive(noteIndex: number): void {
    if (this.activeTimeout) {
      clearTimeout(this.activeTimeout)
      this.activeTimeout = null
    }
    if (this.activeIndex !== null) {
      this.cells[this.activeIndex]!.classList.remove('active')
    }
    this.activeIndex = noteIndex
    this.cells[noteIndex]!.classList.add('active')
    this.activeTimeout = setTimeout(() => {
      this.cells[noteIndex]!.classList.remove('active')
      this.activeIndex = null
      this.activeTimeout = null
    }, 250)
  }

  /** Wire up click-to-play (called from main.ts with the audio engine). */
  bindNoteClick(callback: (noteIndex: number) => void): void {
    for (let i = 0; i < this.cells.length; i += 1) {
      const cell = this.cells[i]!
      const clickHandler = () => callback(i)
      cell.removeEventListener('click', clickHandler as EventListener)
      cell.addEventListener('click', clickHandler)
      cell.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          callback(i)
        }
      })
    }
  }

  private render(): void {
    this.container.replaceChildren()
    // Every generated note IS a scale tone, so pitch-class membership can't
    // discriminate. Highlight the octave anchors (C of each octave) instead —
    // they give the strip visual structure.

    for (let i = 0; i < this.notes.length; i += 1) {
      const note = this.notes[i]!
      const cell = document.createElement('button')
      cell.type = 'button'
      cell.className = 'scale-cell'
      cell.setAttribute('role', 'button')
      cell.setAttribute('aria-label', `${note.name} · ${note.freq.toFixed(2)} Hz`)
      cell.setAttribute('data-note-index', String(i))

      if (note.midi % 12 === 0) {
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

      // Click / keyboard handler for this cell.
      cell.addEventListener('click', () => this.onNoteClick(i))
      cell.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          this.onNoteClick(i)
        }
      })
    }
  }
}