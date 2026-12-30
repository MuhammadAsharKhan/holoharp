/** Sequential first-time hints shown one at a time inside the instrument view. */

/** Short hints shown in order; each hides once its action is completed. */
export const LIVE_HINT_STEPS: readonly string[] = [
  'Show your hand',
  'Sweep your index finger across a string',
  'Pinch with both hands and pull apart to make a new one',
]

export const LIVE_HINT_STORAGE_KEY = 'holoharp:live-hint-mask'

const STEP_HANDS = 0
const STEP_PLUCK = 1
const STEP_STRETCH = 2
const ALL_DONE_MASK = (1 << LIVE_HINT_STEPS.length) - 1

/**
 * Small DOM controller for the guidance hints; detailed help stays in
 * Onboarding. Each step completes independently of order — the hint line
 * always shows the first unfinished step and hides when all are done.
 * Progress persists as a bitmask so a returning player resumes where they
 * left off.
 */
export class LiveHint {
  private readonly element: HTMLElement
  private doneMask = 0
  private finished = false

  constructor(element: HTMLElement) {
    this.element = element
  }

  /** Show the first incomplete hint unless the sequence already finished. */
  showIfNeeded(): void {
    this.doneMask = this.readStoredMask()
    if (this.doneMask === ALL_DONE_MASK) {
      this.finished = true
      return
    }
    this.showCurrent()
  }

  /** End the sequence immediately (e.g. Help dismissed the flow). */
  dismiss(): void {
    this.finished = true
    this.doneMask = ALL_DONE_MASK
    this.element.hidden = true
    this.persistMask()
  }

  /** Step "Show your hand" completes as soon as any hand is tracked. */
  notifyHands(count: number): void {
    if (count > 0) this.complete(STEP_HANDS)
  }

  /** Step "Sweep ... across a string" completes on the first pluck. */
  notifyPluck(): void {
    this.complete(STEP_PLUCK)
  }

  /** Step "Pinch ... to make a new one" completes on the first stretch commit. */
  notifyStringCreated(): void {
    this.complete(STEP_STRETCH)
  }

  isVisible(): boolean {
    return this.finished === false && this.element.hidden === false
  }

  private complete(step: number): void {
    if (this.finished || (this.doneMask & (1 << step)) !== 0) return
    this.doneMask |= 1 << step
    this.persistMask()
    if (this.doneMask === ALL_DONE_MASK) {
      this.finished = true
      this.element.hidden = true
      return
    }
    this.showCurrent()
  }

  private showCurrent(): void {
    for (let i = 0; i < LIVE_HINT_STEPS.length; i += 1) {
      if ((this.doneMask & (1 << i)) === 0) {
        this.element.textContent = LIVE_HINT_STEPS[i]!
        this.element.hidden = false
        return
      }
    }
    this.finished = true
    this.element.hidden = true
  }

  private readStoredMask(): number {
    try {
      const raw = localStorage.getItem(LIVE_HINT_STORAGE_KEY)
      const parsed = raw === null ? 0 : Number.parseInt(raw, 10)
      if (Number.isFinite(parsed)) {
        return Math.max(0, Math.min(ALL_DONE_MASK, parsed))
      }
    } catch {
      // Private mode: restart the sequence for this visit.
    }
    return 0
  }

  private persistMask(): void {
    try {
      localStorage.setItem(LIVE_HINT_STORAGE_KEY, String(this.doneMask))
    } catch {
      // Progress persistence is best-effort.
    }
  }
}
