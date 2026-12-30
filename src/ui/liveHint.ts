/**
 * Instrument hint line: one sentence in the lower centre, shown in order.
 * Camera loading steps come first, then first actions; after the first
 * stretch commits the line hides. Demo mode starts at the sweep step and
 * hides after the first pluck.
 */

export const LIVE_HINT_STEPS: readonly string[] = [
  'Allow camera access to begin',
  'Loading hand tracking',
  'Show your hand to the camera',
  'Sweep your index finger across a string',
  'Pinch with both hands and pull apart to make a string',
]

type Stage =
  | 'permission'
  | 'tracking'
  | 'hand'
  | 'sweep'
  | 'pinch'
  | 'demo-sweep'
  | 'done'

export class LiveHint {
  private readonly element: HTMLElement
  private stage: Stage = 'done'

  constructor(element: HTMLElement) {
    this.element = element
  }

  /** Camera flow starts while the permission prompt is open. */
  beginCamera(): void {
    this.stage = 'permission'
    this.show(0)
  }

  /** Camera frame is active; hand tracking is loading. */
  cameraReady(): void {
    if (this.stage !== 'permission') return
    this.stage = 'tracking'
    this.show(1)
  }

  /** Tracker is ready; ask for a hand. */
  trackerReady(): void {
    if (this.stage !== 'tracking') return
    this.stage = 'hand'
    this.show(2)
  }

  /** Demo mode has no camera; start at the sweep step. */
  beginDemo(): void {
    this.stage = 'demo-sweep'
    this.show(3)
  }

  notifyHands(count: number): void {
    if (count > 0 && this.stage === 'hand') {
      this.stage = 'sweep'
      this.show(3)
    }
  }

  notifyPluck(): void {
    if (this.stage === 'sweep') {
      this.stage = 'pinch'
      this.show(4)
    } else if (this.stage === 'demo-sweep') {
      this.stage = 'done'
      this.hide()
    }
  }

  notifyStringCreated(): void {
    if (this.stage === 'pinch') {
      this.stage = 'done'
      this.hide()
    }
  }

  /** Hide immediately (camera denied, Help dismissed, teardown). */
  dismiss(): void {
    this.stage = 'done'
    this.hide()
  }

  isVisible(): boolean {
    return this.stage !== 'done' && this.element.hidden === false
  }

  private show(index: number): void {
    this.element.textContent = LIVE_HINT_STEPS[index] ?? ''
    this.element.hidden = false
  }

  private hide(): void {
    this.element.hidden = true
  }
}
