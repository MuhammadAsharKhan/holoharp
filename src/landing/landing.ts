/**
 * Landing page: one centered screen with seven thin white strings behind the
 * copy. Paths are pure HTML/CSS; crossing a string makes it vibrate, turn
 * white and settle in about 600 ms. After the first tap or click it also plays
 * a note with the shared audio engine.
 */

import {
  DEFAULT_SCALE_ID,
  getNotesForScale,
  type NoteInfo,
} from '../audio/scale'
import { getAudioEngine } from '../audio/audioEngine'
import { selectHarpNoteIndices } from '../state/harpLayout'
import {
  LANDING_STRING_COUNT,
  LANDING_STRING_OPACITY,
  LANDING_STRING_PLUCK_MS,
  LANDING_STRING_VIBRATION_CSS_PX,
} from '../config/feel'

export interface LandingCallbacks {
  /** User clicked "Open camera". */
  onLaunch: () => void
  /** User clicked "Play with mouse" / "Play with touch". */
  onDemoMode: () => void
}

export const LANDING_COPY = {
  title: 'Play strings in the air.',
  body:
    'HoloHarp uses your camera to follow your hands. Sweep a finger across a string to hear it, or pinch with both hands and pull to make a new one.',
  launch: 'Open camera',
  demoMouse: 'Play with mouse',
  demoTouch: 'Play with touch',
  privacy: 'Your video stays on your device.',
  howTo: 'How to play',
  howToSteps: [
    'Pinch thumb and index on both hands and pull apart to make a string.',
    'Let go to keep it in place.',
    'Sweep a finger across a string to hear it.',
  ],
  close: 'Close',
} as const

function prefersTouch(): boolean {
  try {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      if (window.matchMedia('(pointer: coarse)').matches) return true
    }
    if (typeof navigator !== 'undefined' && (navigator.maxTouchPoints ?? 0) > 0) {
      return true
    }
  } catch {
    // Fall back to the desktop label.
  }
  return false
}

function buildLandingHTML(touch: boolean): string {
  const lineCount = Math.max(1, Math.round(LANDING_STRING_COUNT))
  let strings = ''
  for (let i = 0; i < lineCount; i += 1) {
    const percent = ((i + 1) / (lineCount + 1)) * 100
    strings += `<span class="landing-string" data-string-index="${i}" style="left:${percent.toFixed(4)}%"></span>`
  }
  const demoLabel = touch ? LANDING_COPY.demoTouch : LANDING_COPY.demoMouse
  const steps = LANDING_COPY.howToSteps.map((sentence) => `<p>${sentence}</p>`).join('')
  return `
  <div class="landing" data-landing>
    <div class="landing-strings" aria-hidden="true">${strings}</div>
    <header class="landing-header">
      <span class="landing-wordmark">HoloHarp</span>
      <button type="button" class="btn-text landing-howto-btn" data-action="how-to">${LANDING_COPY.howTo}</button>
    </header>
    <main class="landing-main">
      <h1>${LANDING_COPY.title}</h1>
      <p class="landing-lede">${LANDING_COPY.body}</p>
      <div class="landing-actions">
        <button type="button" class="btn btn-primary" data-action="launch">${LANDING_COPY.launch}</button>
        <button type="button" class="btn btn-secondary" data-action="demo">${demoLabel}</button>
      </div>
    </main>
    <footer class="landing-footer">
      <p class="small">${LANDING_COPY.privacy}</p>
    </footer>
  </div>
  <div class="howto-overlay" data-howto-overlay hidden>
    <section class="howto-panel panel" role="dialog" aria-modal="true" aria-labelledby="howto-title" tabindex="-1">
      <h2 id="howto-title">${LANDING_COPY.howTo}</h2>
      <div class="howto-steps">${steps}</div>
      <div class="howto-actions">
        <button type="button" class="btn btn-secondary" data-howto-close>${LANDING_COPY.close}</button>
      </div>
    </section>
  </div>`
}

export class Landing {
  private readonly container: HTMLElement
  private readonly callbacks: LandingCallbacks
  private mounted = false

  private stringEls: HTMLElement[] = []
  private howtoOverlay: HTMLElement | null = null
  private howtoPanel: HTMLElement | null = null
  private closeButton: HTMLElement | null = null
  private howtoButton: HTMLElement | null = null
  private howtoOpen = false
  private lastFocus: HTMLElement | null = null

  private readonly notes: ReadonlyArray<NoteInfo>
  private readonly stringNoteIndices: number[]
  private readonly pointerX = new Map<number, number>()
  private audioUnlocked = false

  private readonly onPointerDown = (e: PointerEvent): void => {
    this.pointerX.set(e.pointerId, e.clientX)
    this.unlockAudio()
  }
  private readonly onPointerMove = (e: PointerEvent): void => {
    if (this.howtoOpen) return
    const prev = this.pointerX.get(e.pointerId)
    const x = e.clientX
    this.pointerX.set(e.pointerId, x)
    if (prev === undefined || prev === x) return

    const rect = this.container.getBoundingClientRect()
    if (rect.width <= 0) return
    const count = this.stringEls.length
    const direction = x > prev ? 1 : -1
    const indices: number[] = []
    for (let i = 0; i < count; i += 1) {
      const fraction = (i + 1) / (count + 1)
      const lineX = rect.left + fraction * rect.width
      const crossed =
        (prev < lineX && x >= lineX) || (prev > lineX && x <= lineX)
      if (crossed) indices.push(i)
    }
    if (direction < 0) indices.reverse()
    for (const index of indices) this.pluckString(index)
  }
  private readonly onPointerEnd = (e: PointerEvent): void => {
    this.pointerX.delete(e.pointerId)
  }
  private readonly onRootClick = (): void => {
    this.unlockAudio()
  }
  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && this.howtoOpen) {
      e.preventDefault()
      this.closeHowTo()
    }
  }
  private readonly onOverlayClick = (e: MouseEvent): void => {
    if (e.target === this.howtoOverlay) this.closeHowTo()
  }

  constructor(container: HTMLElement, callbacks: LandingCallbacks) {
    this.container = container
    this.callbacks = callbacks
    this.notes = getNotesForScale(DEFAULT_SCALE_ID)
    this.stringNoteIndices = selectHarpNoteIndices(
      this.notes.length,
      Math.max(1, Math.round(LANDING_STRING_COUNT)),
    )
  }

  mount(): void {
    if (this.mounted) return
    this.container.innerHTML = buildLandingHTML(prefersTouch())
    const style = this.container.style as CSSStyleDeclaration | undefined
    style?.setProperty?.('--landing-string-opacity', String(LANDING_STRING_OPACITY))
    style?.setProperty?.('--landing-pluck-ms', `${LANDING_STRING_PLUCK_MS}ms`)
    style?.setProperty?.(
      '--landing-vibration',
      `${LANDING_STRING_VIBRATION_CSS_PX}px`,
    )

    this.stringEls = Array.from(
      this.container.querySelectorAll<HTMLElement>('[data-string-index]'),
    )
    this.howtoOverlay = this.container.querySelector<HTMLElement>('[data-howto-overlay]')
    this.howtoPanel = this.container.querySelector<HTMLElement>('.howto-panel')
    this.closeButton = this.container.querySelector<HTMLElement>('[data-howto-close]')
    this.howtoButton = this.container.querySelector<HTMLElement>('[data-action="how-to"]')

    this.container
      .querySelectorAll<HTMLElement>('[data-action="launch"]')
      .forEach((control) => {
        control.addEventListener('click', (e) => {
          e.preventDefault()
          this.callbacks.onLaunch()
        })
      })
    this.container
      .querySelectorAll<HTMLElement>('[data-action="demo"]')
      .forEach((control) => {
        control.addEventListener('click', (e) => {
          e.preventDefault()
          this.callbacks.onDemoMode()
        })
      })
    this.howtoButton?.addEventListener('click', (e) => {
      e.preventDefault()
      this.openHowTo()
    })
    this.closeButton?.addEventListener('click', (e) => {
      e.preventDefault()
      this.closeHowTo()
    })
    this.howtoOverlay?.addEventListener('click', this.onOverlayClick)

    const root = this.container.querySelector<HTMLElement>('[data-landing]') ?? this.container
    root.addEventListener('pointerdown', this.onPointerDown, { passive: true })
    root.addEventListener('pointermove', this.onPointerMove, { passive: true })
    root.addEventListener('pointerup', this.onPointerEnd, { passive: true })
    root.addEventListener('pointercancel', this.onPointerEnd, { passive: true })
    root.addEventListener('pointerleave', this.onPointerEnd, { passive: true })
    root.addEventListener('click', this.onRootClick, { passive: true })
    if (typeof document !== 'undefined') {
      document.addEventListener('keydown', this.onKeyDown)
    }

    this.mounted = true
  }

  unmount(): void {
    if (!this.mounted) return
    if (typeof document !== 'undefined') {
      document.removeEventListener('keydown', this.onKeyDown)
    }
    this.container.innerHTML = ''
    this.stringEls = []
    this.howtoOverlay = null
    this.howtoPanel = null
    this.closeButton = null
    this.howtoButton = null
    this.howtoOpen = false
    this.pointerX.clear()
    this.mounted = false
  }

  private unlockAudio(): void {
    if (this.audioUnlocked) return
    this.audioUnlocked = true
    try {
      const engine = getAudioEngine()
      engine.setNotes(this.notes)
      if (engine.isSuspended) {
        void engine.resume().catch(() => {
          // Next gesture retries.
        })
      }
    } catch {
      // Web Audio unavailable — the strings still animate.
    }
  }

  private pluckString(index: number): void {
    const el = this.stringEls[index]
    if (el !== undefined) {
      el.classList.remove('is-plucked')
      // Restart the CSS animation for repeated crossings.
      void el.offsetWidth
      el.classList.add('is-plucked')
    }
    if (!this.audioUnlocked) return
    try {
      const engine = getAudioEngine()
      const noteIndex = this.stringNoteIndices[index] ?? 0
      if (engine.isSuspended) {
        void engine.resume().catch(() => {})
      }
      const pan = Math.max(-1, Math.min(1, ((index + 1) / (this.stringEls.length + 1)) * 2 - 1))
      engine.playNote(noteIndex, 0.75, 1.0, pan, `landing-${index}`)
    } catch {
      // Web Audio unavailable — keep the visual only.
    }
  }

  private openHowTo(): void {
    if (this.howtoOpen || this.howtoOverlay === null) return
    this.howtoOpen = true
    this.lastFocus = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null
    this.howtoOverlay.hidden = false
    this.closeButton?.focus()
  }

  private closeHowTo(): void {
    if (!this.howtoOpen || this.howtoOverlay === null) return
    this.howtoOpen = false
    this.howtoOverlay.hidden = true
    this.lastFocus?.focus?.()
    this.lastFocus = null
  }

  /** Test hook: is the How to play panel open? */
  isHowToOpen(): boolean {
    return this.howtoOpen
  }
}
