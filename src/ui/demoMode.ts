// HoloHarp Phase 6 — demo / pointer fallback mode.
//
// When camera access is denied or unavailable, demo mode lets the user play the
// harp with mouse/touch on the canvas:
//   - Rest two pointers on the canvas (non-pinching) to arm, then drag them
//     apart to stretch and create a string (same state machine as the hand
//     tracker: IDLE → ARMED → STRETCHING → FROZEN).
//   - Drag a single pointer across strings to pluck them.
//   - Keys 1–8 play scale notes directly (handled by main.ts).
//
// The demo reuses StringCreationEngine.update() with synthetic hand data, so no
// gesture logic is duplicated. engine.update() is pumped once per frame by the
// main render loop (step() in main.ts calls demoMode.tick()).

import { getAudioEngine } from '../audio/audioEngine'
import { StringCreationEngine } from '../gestures/stringCreation'
import { HUD } from './hud'
import { ScaleStrip } from './scaleStrip'

export interface DemoModeCallbacks {
  onEnabled: () => void
  onDisabled: () => void
}

interface DemoPointer {
  x: number
  y: number
  /** Latched once the pointer has dragged > ~6 px — maps to "pinching". */
  moved: boolean
}

export class DemoMode {
  private readonly canvas: HTMLCanvasElement
  private readonly callbacks: DemoModeCallbacks
  private readonly engine: StringCreationEngine
  private readonly hud: HUD
  private readonly scaleStrip: ScaleStrip

  private enabled = false
  private pointers = new Map<number, DemoPointer>()
  private audioStarted = false

  // Bound listeners so they can be removed cleanly on disable.
  private readonly onDown = (e: PointerEvent): void => {
    try {
      this.canvas.setPointerCapture(e.pointerId)
    } catch {
      // Pointer capture can fail for synthetic/mouse events — non-fatal.
    }
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, moved: false })
    this.ensureAudio()
  }
  private readonly onMove = (e: PointerEvent): void => {
    const p = this.pointers.get(e.pointerId)
    if (!p) return
    const dx = e.clientX - p.x
    const dy = e.clientY - p.y
    if (dx * dx + dy * dy > 36) p.moved = true
    p.x = e.clientX
    p.y = e.clientY
  }
  private readonly onUp = (e: PointerEvent): void => {
    this.pointers.delete(e.pointerId)
    try {
      this.canvas.releasePointerCapture(e.pointerId)
    } catch {
      // Ignore release errors for pointers that were never captured.
    }
  }

  constructor(
    canvas: HTMLCanvasElement,
    engine: StringCreationEngine,
    hud: HUD,
    scaleStrip: ScaleStrip,
    callbacks: DemoModeCallbacks,
  ) {
    this.canvas = canvas
    this.engine = engine
    this.hud = hud
    this.scaleStrip = scaleStrip
    this.callbacks = callbacks
  }

  /** Enable demo mode: attach pointer listeners. Frame pumping comes from main.ts. */
  enable(): void {
    if (this.enabled) return
    this.enabled = true
    this.canvas.style.cursor = 'crosshair'
    this.attachPointerListeners()
    this.callbacks.onEnabled()
  }

  /** Disable demo mode: remove listeners and clear pointer state. */
  disable(): void {
    if (!this.enabled) return
    this.enabled = false
    this.canvas.style.cursor = ''
    this.detachPointerListeners()
    this.pointers.clear()
    this.callbacks.onDisabled()
  }

  getEnabled(): boolean {
    return this.enabled
  }

  private attachPointerListeners(): void {
    this.canvas.addEventListener('pointerdown', this.onDown)
    this.canvas.addEventListener('pointermove', this.onMove, { passive: true })
    this.canvas.addEventListener('pointerup', this.onUp)
    this.canvas.addEventListener('pointercancel', this.onUp)
    this.canvas.addEventListener('pointerleave', this.onUp)
  }

  private detachPointerListeners(): void {
    this.canvas.removeEventListener('pointerdown', this.onDown)
    this.canvas.removeEventListener('pointermove', this.onMove)
    this.canvas.removeEventListener('pointerup', this.onUp)
    this.canvas.removeEventListener('pointercancel', this.onUp)
    this.canvas.removeEventListener('pointerleave', this.onUp)
  }

  /** Convert pointer coords to normalized display coords (0..1 of canvas). */
  private toNormalized(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect()
    const width = rect.width > 0 ? rect.width : 1
    const height = rect.height > 0 ? rect.height : 1
    return { x: (clientX - rect.left) / width, y: (clientY - rect.top) / height }
  }

  /** Synthesize hand data from active pointers and run the gesture engine.
   *  Called once per frame by the main render loop. */
  tick(now: number): void {
    const hands = []
    const fingertips = []
    // Pinch requires at least two pointers AND a deliberate drag, so resting
    // touches arm the engine (non-pinching) instead of pinching immediately.
    // A single pointer can therefore never pinch — it plucks strings freely.
    const canPinch = this.pointers.size >= 2
    for (const [id, p] of this.pointers) {
      const pt = this.toNormalized(p.x, p.y)
      hands.push({ id, pinch: canPinch && p.moved, pinchPoint: { x: pt.x, y: pt.y } })
      for (const tipId of [8, 12, 16]) {
        fingertips.push({ id, tip: tipId, x: pt.x, y: pt.y, now })
      }
    }
    this.engine.update(hands, fingertips, now)
  }

  private ensureAudio(): void {
    if (this.audioStarted) return
    try {
      const eng = getAudioEngine()
      if (eng.isSuspended) {
        void eng.resume()
      }
    } catch {
      // Audio may be unavailable; it retries on later gestures anyway.
    }
    this.audioStarted = true
  }
}
