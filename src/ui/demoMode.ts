// HoloHarp Phase 6 — demo / pointer fallback mode.
//
// When camera access is denied or unavailable, demo mode lets the user play the
// harp with mouse/touch on the canvas:
//   - Drag two pointers apart to stretch and create a string (same state machine
//     as the hand tracker: IDLE → ARMED → STRETCHING → FROZEN).
//   - Drag one pointer across strings to pluck them.
//   - Keys 1–8 play scale notes directly.
//
// The demo reuses StringCreationEngine.update() with synthetic hand data, so no
// gesture logic is duplicated. The audio engine is driven directly for key
// presses and for pluck events emitted by the engine.

import { NOTES } from '../audio/scale'
import { getAudioEngine } from '../audio/audioEngine'
import { StringCreationEngine } from '../gestures/stringCreation'
import { HUD } from './hud'
import { ScaleStrip } from './scaleStrip'

export interface DemoModeCallbacks {
  onEnabled: () => void
  onDisabled: () => void
}

export class DemoMode {
  private readonly canvas: HTMLCanvasElement
  private readonly callbacks: DemoModeCallbacks
  private readonly engine: StringCreationEngine
  private readonly hud: HUD
  private readonly scaleStrip: ScaleStrip

  private enabled = false
  private rafId = 0
  private pointers = new Map<number, { x: number; y: number; down: boolean }>()
  private audioStarted = false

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

  /** Enable demo mode: attach pointer listeners and start the frame pump. */
  enable(): void {
    if (this.enabled) return
    this.enabled = true
    this.canvas.style.cursor = 'crosshair'
    this.attachPointerListeners()
    this.startFramePump()
    this.callbacks.onEnabled()
  }

  /** Disable demo mode: remove listeners and stop the frame pump. */
  disable(): void {
    if (!this.enabled) return
    this.enabled = false
    this.canvas.style.cursor = ''
    this.detachPointerListeners()
    this.stopFramePump()
    this.pointers.clear()
    this.callbacks.onDisabled()
  }

  getEnabled(): boolean {
    return this.enabled
  }

  private attachPointerListeners(): void {
    const onDown = (e: PointerEvent) => {
      this.canvas.setPointerCapture(e.pointerId)
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, down: true })
      this.ensureAudio()
    }
    const onMove = (e: PointerEvent) => {
      const p = this.pointers.get(e.pointerId)
      if (!p) return
      p.x = e.clientX
      p.y = e.clientY
    }
    const onUp = (e: PointerEvent) => {
      this.pointers.get(e.pointerId) && (this.pointers.get(e.pointerId)!.down = false)
      this.pointers.delete(e.pointerId)
      try { this.canvas.releasePointerCapture(e.pointerId) } catch { /* ignore */ }
    }

    this.canvas.addEventListener('pointerdown', onDown)
    this.canvas.addEventListener('pointermove', onMove, { passive: true })
    this.canvas.addEventListener('pointerup', onUp)
    this.canvas.addEventListener('pointercancel', onUp)
    this.canvas.addEventListener('pointerleave', onUp)

    // Keys 1-8 play scale notes directly.
    const onKey = (e: KeyboardEvent) => {
      if (!this.enabled) return
      const key = e.key
      if (key >= '1' && key <= '8') {
        e.preventDefault()
        this.playNote(parseInt(key, 10) - 1)
      }
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', onKey)
    }
    ;(this as any)._keyHandler = onKey
  }

  private detachPointerListeners(): void {
    if (typeof window === 'undefined') return
    window.removeEventListener('keydown', (this as any)._keyHandler)
    ;(this as any)._keyHandler = undefined
  }

  private startFramePump(): void {
    if (typeof requestAnimationFrame === 'undefined') return
    const pump = (now: number): void => {
      if (!this.enabled) return
      this.tick(now)
      this.rafId = requestAnimationFrame(pump)
    }
    this.rafId = requestAnimationFrame(pump)
  }

  private stopFramePump(): void {
    if (typeof cancelAnimationFrame === 'undefined' || this.rafId === 0) return
    cancelAnimationFrame(this.rafId)
    this.rafId = 0
  }

  /** Convert pointer coords to canvas backing-space coords. */
  private toCanvas(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect()
    const scaleX = this.canvas.width / rect.width
    const scaleY = this.canvas.height / rect.height
    return { x: (clientX - rect.left) * scaleX, y: (clientY - rect.top) * scaleY }
  }

  /** Synthesize hand data from active pointers and run the gesture engine (called each frame). */
  tick(now: number): void {
    const hands = []
    const fingertips = []
    for (const [id, p] of this.pointers) {
      const pt = this.toCanvas(p.x, p.y)
      hands.push({ id, pinch: p.down, indexTip: { x: pt.x, y: pt.y } })
      for (const tipId of [8, 12, 16]) {
        fingertips.push({ id, tip: tipId, x: pt.x, y: pt.y, now })
      }
    }
    this.engine.update(hands, fingertips, now)
  }

  private playNote(noteIndex: number): void {
    try {
      const eng = getAudioEngine()
      if (eng.isSuspended) {
        void eng.resume()
      }
      eng.playNote(noteIndex, 1.0, 1.0, 0)
      this.scaleStrip?.setActive(noteIndex)
      this.hud?.addEvent({
        type: 'pluck',
        text: `key  →  play ${NOTES[noteIndex]!.name}`,
        now: performance.now(),
      })
    } catch {
      // Audio not ready yet
    }
  }

  private ensureAudio(): void {
    if (this.audioStarted) return
    const eng = getAudioEngine()
    if (eng.isSuspended) {
      void eng.resume()
    }
    this.audioStarted = true
  }
}
