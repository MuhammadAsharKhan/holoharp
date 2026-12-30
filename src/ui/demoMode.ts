/**
 * Pointer/touch fallback mode: reuses the same gesture engine with synthetic
 * hands. One pointer sweeps and plucks; two dragged pointers pinch and stretch
 * a new string. No HUD or telemetry dependencies.
 */

import { getAudioEngine } from '../audio/audioEngine'
import { StringCreationEngine } from '../gestures/stringCreation'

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

  private enabled = false
  private pointers = new Map<number, DemoPointer>()
  private audioStarted = false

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
    callbacks: DemoModeCallbacks,
  ) {
    this.canvas = canvas
    this.engine = engine
    this.callbacks = callbacks
  }

  enable(): void {
    if (this.enabled) return
    this.enabled = true
    this.canvas.style.cursor = 'crosshair'
    this.attachPointerListeners()
    this.callbacks.onEnabled()
  }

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

  private toNormalized(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect()
    const width = rect.width > 0 ? rect.width : 1
    const height = rect.height > 0 ? rect.height : 1
    return { x: (clientX - rect.left) / width, y: (clientY - rect.top) / height }
  }

  /** Synthesize hand data from active pointers and run the gesture engine. */
  tick(now: number): void {
    const hands = []
    const fingertips = []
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
