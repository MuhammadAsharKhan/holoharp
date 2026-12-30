/** One-line first-time hint shown inside the instrument view. */
export const LIVE_HINT_TEXT = 'Sweep your hand across a string'

export const LIVE_HINT_STORAGE_KEY = 'holoharp:live-hint-dismissed'

/** Small DOM controller for the live hint; detailed help stays in Onboarding. */
export class LiveHint {
  private readonly element: HTMLElement

  constructor(element: HTMLElement) {
    this.element = element
  }

  /** Show the hint for first-time players unless it was dismissed before. */
  showIfNeeded(): void {
    try {
      if (localStorage.getItem(LIVE_HINT_STORAGE_KEY) === '1') return
    } catch {
      // Private mode: show the hint for this visit.
    }
    this.element.textContent = LIVE_HINT_TEXT
    this.element.hidden = false
  }

  /** Hide after the first pluck and remember the dismissal. */
  dismiss(): void {
    this.element.hidden = true
    try {
      localStorage.setItem(LIVE_HINT_STORAGE_KEY, '1')
    } catch {
      // The hint stays hidden for this visit even without storage.
    }
  }

  isVisible(): boolean {
    return this.element.hidden === false
  }
}
