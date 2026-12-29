/** String model — one fixed string in mirrored canvas pixel coordinates. */
export interface StringRecord {
  readonly id: string
  readonly p1: { readonly x: number; readonly y: number } // start (pinky-end)
  readonly p2: { readonly x: number; readonly y: number } // end (index-end)
  readonly noteIndex: number
  readonly frequency: number
  readonly noteName: string
  readonly createdAt: number
  readonly pluckCooldownUntil: number
}

/** Fixed-string store — max 12 strings, FIFO eviction. */
export class StringStore {
  private strings = new Map<string, StringRecord>()
  private nextId = 0
  private readonly maxCount = 12

  /** Create a new string with given endpoints and note. */
  addString(p1: { x: number; y: number }, p2: { x: number; y: number }, noteIndex: number, frequency: number, noteName: string): StringRecord {
    // Evict oldest if at capacity
    if (this.strings.size >= this.maxCount) {
      const firstKey = this.strings.keys().next().value
      if (firstKey !== undefined) {
        this.strings.delete(firstKey)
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
      createdAt,
      pluckCooldownUntil: 0,
    }
    this.strings.set(id, record)
    return record
  }

  removeString(id: string): boolean {
    return this.strings.delete(id)
  }

  clearStrings(): void {
    this.strings.clear()
    this.nextId = 0
  }

  undoLastString(): void {
    const keys = Array.from(this.strings.keys())
    if (keys.length > 0) {
      const lastKey = keys[keys.length - 1]!
      this.strings.delete(lastKey)
    }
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
