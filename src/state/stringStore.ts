import { STRING_MAX_COUNT } from '../config/feel'
import { nearestNoteIndex, type NoteInfo } from '../audio/scale'

/** String model — one fixed string in normalized mirrored canvas coordinates
 *  (x and y are fractions of canvas width and height, independent of pixels). */
export interface StringRecord {
  readonly id: string
  readonly p1: { readonly x: number; readonly y: number } // start (pinky-end)
  readonly p2: { readonly x: number; readonly y: number } // end (index-end)
  readonly noteIndex: number
  readonly frequency: number
  readonly noteName: string
  readonly degreeIndex: number
  readonly degreeCount: number
  readonly createdAt: number
  readonly pluckCooldownUntil: number
  /** Fixed harp slot (0..7) for ready-made strings; absent for player-created strings. */
  readonly harpSlot?: number
}

/** Fixed-string store — max 12 strings, FIFO eviction. */
export class StringStore {
  private strings = new Map<string, StringRecord>()
  private nextId = 0
  private get maxCount(): number {
    return STRING_MAX_COUNT
  }
  private onRemove: ((id: string) => void) | undefined
  private onClearAll: (() => void) | undefined
  private onEvict: ((id: string) => void) | undefined

  /** Optional listeners fired whenever a string leaves the store
   *  (delete, undo, FIFO eviction, clear) so render effects can be retired.
   *  `onEvict` fires only for capacity eviction so the UI can say so. */
  setListeners(
    onRemove: ((id: string) => void) | undefined,
    onClearAll: (() => void) | undefined,
    onEvict?: ((id: string) => void) | undefined,
  ): void {
    this.onRemove = onRemove
    this.onClearAll = onClearAll
    this.onEvict = onEvict
  }

  /** Create a new string with given endpoints and note. */
  addString(
    p1: { x: number; y: number },
    p2: { x: number; y: number },
    noteIndex: number,
    frequency: number,
    noteName: string,
    degreeIndex = 0,
    degreeCount = 1,
    harpSlot?: number,
  ): StringRecord {
    // Evict oldest if at capacity
    if (this.strings.size >= this.maxCount) {
      const firstKey = this.strings.keys().next().value
      if (firstKey !== undefined) {
        this.strings.delete(firstKey)
        this.onRemove?.(firstKey)
        this.onEvict?.(firstKey)
      }
    }

    const id = `s${this.nextId++}`
    const createdAt = performance.now()
    const record: StringRecord = {
      id,
      p1,
      p2,
      noteIndex,
      frequency,
      noteName,
      degreeIndex,
      degreeCount,
      createdAt,
      pluckCooldownUntil: 0,
      ...(harpSlot !== undefined ? { harpSlot } : {}),
    }
    this.strings.set(id, record)
    return record
  }

  /** Move an existing string to new endpoints (used when the harp reflows). */
  setGeometry(id: string, p1: { x: number; y: number }, p2: { x: number; y: number }): boolean {
    const record = this.strings.get(id)
    if (!record) return false
    this.strings.set(id, { ...record, p1, p2 })
    return true
  }

  /** Update the note fields of an existing string (live retune while adjusting). */
  setNote(
    id: string,
    noteIndex: number,
    frequency: number,
    noteName: string,
    degreeIndex: number,
    degreeCount: number,
  ): boolean {
    const record = this.strings.get(id)
    if (!record) return false
    this.strings.set(id, {
      ...record,
      noteIndex,
      frequency,
      noteName,
      degreeIndex,
      degreeCount,
    })
    return true
  }

  /** Retune every existing string to the nearest note in the new scale. */
  retuneStrings(notes: ReadonlyArray<NoteInfo>): number {
    if (notes.length === 0) return 0
    let changed = 0
    for (const [id, record] of this.strings) {
      const noteIndex = nearestNoteIndex(record.frequency, notes)
      const note = notes[noteIndex]!
      const unchanged =
        record.noteIndex === noteIndex &&
        record.frequency === note.freq &&
        record.noteName === note.name &&
        record.degreeIndex === note.degreeIndex &&
        record.degreeCount === note.degreeCount
      if (unchanged) continue
      this.strings.set(id, {
        ...record,
        noteIndex,
        frequency: note.freq,
        noteName: note.name,
        degreeIndex: note.degreeIndex,
        degreeCount: note.degreeCount,
      })
      changed += 1
    }
    return changed
  }

  removeString(id: string): boolean {
    const removed = this.strings.delete(id)
    if (removed) this.onRemove?.(id)
    return removed
  }

  clearStrings(): void {
    const hadStrings = this.strings.size > 0
    this.strings.clear()
    this.nextId = 0
    if (hadStrings) this.onClearAll?.()
  }

  undoLastString(): void {
    const keys = Array.from(this.strings.keys())
    if (keys.length > 0) {
      const lastKey = keys[keys.length - 1]!
      this.strings.delete(lastKey)
      this.onRemove?.(lastKey)
    }
  }

  /** Put previously cleared strings back (Undo after Clear all). Records get
   *  fresh ids so they can never collide with strings created since the
   *  clear; capacity is respected — overflow records are dropped. */
  restoreStrings(records: ReadonlyArray<StringRecord>): number {
    let restored = 0
    for (const record of records) {
      if (this.strings.size >= this.maxCount) break
      const id = `s${this.nextId++}`
      this.strings.set(id, { ...record, id })
      restored += 1
    }
    return restored
  }

  get allStrings(): ReadonlyArray<StringRecord> {
    return Array.from(this.strings.values())
  }

  get stringCount(): number {
    return this.strings.size
  }

  getCooldownUntil(id: string): number {
    const record = this.strings.get(id)
    return record?.pluckCooldownUntil ?? 0
  }

  setCooldownUntil(id: string, timestamp: number): void {
    const record = this.strings.get(id)
    if (record) {
      const updated: StringRecord = { ...record, pluckCooldownUntil: timestamp }
      this.strings.set(id, updated)
    }
  }
}
