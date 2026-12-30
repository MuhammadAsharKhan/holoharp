/**
 * HoloHarp Phase 5 — Control dock (bottom-center).
 *
 * Glassmorphic dock with buttons/sliders:
 *   Mute / Unmute (Space), Reverb slider, Scale selector, Clear (R),
 *   Reset to harp, Undo (U), Toggle HUD (H), Theme (1/2/3), Fullscreen (F),
 *   Record clip (Phase 6).
 *
 * All buttons have aria-labels, focus-visible styles, and >= 44px touch
 * targets on mobile.
 */

import { DEFAULT_SCALE_ID, SCALES, type ScaleId } from '../audio/scale'

export interface ControlsCallbacks {
  readonly onMuteToggle: () => void
  readonly onReverbChange: (value: number) => void
  readonly onBrightnessChange: (value: number) => void
  readonly onPinchChange: (value: number) => void
  readonly onClear: () => void
  readonly onResetHarp: () => void
  readonly onUndo: () => void
  readonly onToggleHUD: () => void
  readonly onThemeChange: (theme: string) => void
  readonly onFullscreen: () => void
  readonly onRecord: () => void
  readonly onHelp: () => void
  readonly onScaleChange: (scaleId: ScaleId) => void
}

const isMobile = () => window.innerWidth < 768

export class Controls {
  private readonly container: HTMLElement
  private readonly callbacks: ControlsCallbacks

  private muteBtn!: HTMLButtonElement
  private reverbSlider!: HTMLInputElement
  private brightnessSlider!: HTMLInputElement
  private pinchSlider!: HTMLInputElement
  private themeBtn!: HTMLButtonElement
  private scaleSelect!: HTMLSelectElement
  private recordBtn: HTMLButtonElement | null = null

  constructor(container: HTMLElement, callbacks: ControlsCallbacks) {
    this.container = container
    this.callbacks = callbacks
    this.render()
  }

  /** Update mute button visual state. */
  setMuted(muted: boolean): void {
    if (muted) {
      this.muteBtn.textContent = isMobile() ? 'Unmute' : 'Unmute (Space)'
      this.muteBtn.classList.add('muted')
      this.muteBtn.setAttribute('aria-pressed', 'true')
    } else {
      this.muteBtn.textContent = isMobile() ? 'Mute' : 'Mute (Space)'
      this.muteBtn.classList.remove('muted')
      this.muteBtn.setAttribute('aria-pressed', 'false')
    }
  }

  /** Show/hide the record button (Phase 6 gating). */
  setRecordVisible(visible: boolean): void {
    if (!this.recordBtn) return
    this.recordBtn.style.display = visible ? '' : 'none'
  }

  /** Set the record button active (recording) visual state. */
  setRecordActive(active: boolean): void {
    if (!this.recordBtn) return
    if (active) {
      this.recordBtn.classList.add('recording')
      this.recordBtn.setAttribute('aria-pressed', 'true')
      this.recordBtn.textContent = 'Stop'
    } else {
      this.recordBtn.classList.remove('recording')
      this.recordBtn.setAttribute('aria-pressed', 'false')
      this.recordBtn.textContent = 'Record'
    }
  }

  private render(): void {
    this.container.innerHTML = ''

    // Mute
    this.muteBtn = document.createElement('button')
    this.muteBtn.type = 'button'
    this.muteBtn.className = 'dock-btn'
    this.muteBtn.textContent = isMobile() ? 'Mute' : 'Mute (Space)'
    this.muteBtn.setAttribute('aria-label', 'Mute or unmute audio')
    this.muteBtn.setAttribute('aria-pressed', 'false')
    this.muteBtn.addEventListener('click', () => this.callbacks.onMuteToggle())
    this.container.appendChild(this.muteBtn)

    // Reverb slider
    const reverbLabel = document.createElement('span')
    reverbLabel.className = 'label'
    reverbLabel.textContent = 'Reverb'
    this.container.appendChild(reverbLabel)

    this.reverbSlider = document.createElement('input')
    this.reverbSlider.type = 'range'
    this.reverbSlider.min = '0'
    this.reverbSlider.max = '1'
    this.reverbSlider.step = '0.05'
    this.reverbSlider.value = '0.5'
    this.reverbSlider.className = 'dock-slider'
    this.reverbSlider.setAttribute('aria-label', 'Reverb amount')
    this.reverbSlider.addEventListener('input', (e) => {
      const value = parseFloat((e.target as HTMLInputElement).value)
      this.callbacks.onReverbChange(value)
    })
    this.container.appendChild(this.reverbSlider)

    // Brightness slider
    const brightnessLabel = document.createElement('span')
    brightnessLabel.className = 'label'
    brightnessLabel.textContent = 'Brightness'
    this.container.appendChild(brightnessLabel)

    this.brightnessSlider = document.createElement('input')
    this.brightnessSlider.type = 'range'
    this.brightnessSlider.min = '0.7'
    this.brightnessSlider.max = '1.3'
    this.brightnessSlider.step = '0.05'
    this.brightnessSlider.value = '1.0'
    this.brightnessSlider.className = 'dock-slider'
    this.brightnessSlider.setAttribute('aria-label', 'Camera brightness')
    this.brightnessSlider.addEventListener('input', (e) => {
      const value = parseFloat((e.target as HTMLInputElement).value)
      this.callbacks.onBrightnessChange(value)
    })
    this.container.appendChild(this.brightnessSlider)

    // Pinch sensitivity (landing page promises this control — it was missing).
    const pinchLabel = document.createElement('span')
    pinchLabel.className = 'label'
    pinchLabel.textContent = 'Pinch'
    this.container.appendChild(pinchLabel)

    this.pinchSlider = document.createElement('input')
    this.pinchSlider.type = 'range'
    this.pinchSlider.min = '0'
    this.pinchSlider.max = '1'
    this.pinchSlider.step = '0.05'
    this.pinchSlider.value = '0.5'
    this.pinchSlider.className = 'dock-slider'
    this.pinchSlider.setAttribute('aria-label', 'Pinch sensitivity')
    this.pinchSlider.addEventListener('input', (e) => {
      const value = parseFloat((e.target as HTMLInputElement).value)
      this.callbacks.onPinchChange(value)
    })
    this.container.appendChild(this.pinchSlider)

    // Scale selector
    const scaleLabel = document.createElement('span')
    scaleLabel.className = 'label'
    scaleLabel.textContent = 'Scale'
    this.container.appendChild(scaleLabel)

    this.scaleSelect = document.createElement('select')
    this.scaleSelect.className = 'dock-select'
    this.scaleSelect.value = DEFAULT_SCALE_ID
    this.scaleSelect.setAttribute('aria-label', 'Musical scale')
    for (const scale of SCALES) {
      const option = document.createElement('option')
      option.value = scale.id
      option.textContent = scale.label
      this.scaleSelect.appendChild(option)
    }
    this.scaleSelect.addEventListener('change', () => {
      this.callbacks.onScaleChange(this.scaleSelect.value as ScaleId)
    })
    this.container.appendChild(this.scaleSelect)

    // Clear
    const clearBtn = document.createElement('button')
    clearBtn.type = 'button'
    clearBtn.className = 'dock-btn'
    clearBtn.textContent = isMobile() ? 'Clear' : 'Clear (R)'
    clearBtn.setAttribute('aria-label', 'Clear all strings')
    clearBtn.addEventListener('click', () => this.callbacks.onClear())
    this.container.appendChild(clearBtn)

    // Reset to the ready-tuned harp
    const resetHarpBtn = document.createElement('button')
    resetHarpBtn.type = 'button'
    resetHarpBtn.className = 'dock-btn'
    resetHarpBtn.textContent = 'Reset to harp'
    resetHarpBtn.setAttribute('aria-label', 'Reset to harp')
    resetHarpBtn.addEventListener('click', () => this.callbacks.onResetHarp())
    this.container.appendChild(resetHarpBtn)

    // Undo
    const undoBtn = document.createElement('button')
    undoBtn.type = 'button'
    undoBtn.className = 'dock-btn'
    undoBtn.textContent = isMobile() ? 'Undo' : 'Undo (U)'
    undoBtn.setAttribute('aria-label', 'Undo last string')
    undoBtn.addEventListener('click', () => this.callbacks.onUndo())
    this.container.appendChild(undoBtn)

    // Toggle HUD
    const hudBtn = document.createElement('button')
    hudBtn.type = 'button'
    hudBtn.className = 'dock-btn'
    hudBtn.textContent = isMobile() ? 'HUD' : 'HUD (H)'
    hudBtn.setAttribute('aria-label', 'Toggle HUD visibility')
    hudBtn.addEventListener('click', () => this.callbacks.onToggleHUD())
    this.container.appendChild(hudBtn)

    // Theme
    this.themeBtn = document.createElement('button')
    this.themeBtn.type = 'button'
    this.themeBtn.className = 'dock-btn'
    this.themeBtn.textContent = isMobile() ? 'Theme' : 'Theme: Cyan (1)'
    this.themeBtn.setAttribute('aria-label', 'Cycle theme: Cyan, Amber, Violet')
    this.themeBtn.addEventListener('click', () => this.callbacks.onThemeChange('next'))
    this.container.appendChild(this.themeBtn)

    // Fullscreen
    const fsBtn = document.createElement('button')
    fsBtn.type = 'button'
    fsBtn.className = 'dock-btn'
    fsBtn.textContent = isMobile() ? 'Full' : 'Fullscreen (F)'
    fsBtn.setAttribute('aria-label', 'Toggle fullscreen')
    fsBtn.addEventListener('click', () => this.callbacks.onFullscreen())
    this.container.appendChild(fsBtn)

    // Record (Phase 6 — starts hidden, enabled later)
    this.recordBtn = document.createElement('button')
    this.recordBtn.type = 'button'
    this.recordBtn.className = 'dock-btn'
    this.recordBtn.textContent = 'Record'
    this.recordBtn.setAttribute('aria-label', 'Record clip')
    this.recordBtn.style.display = 'none'
    this.recordBtn.addEventListener('click', () => this.callbacks.onRecord())
    this.container.appendChild(this.recordBtn)

    // Help
    const helpBtn = document.createElement('button')
    helpBtn.type = 'button'
    helpBtn.className = 'dock-btn'
    helpBtn.textContent = isMobile() ? 'Help' : 'Help'
    helpBtn.setAttribute('aria-label', 'Reopen onboarding')
    helpBtn.addEventListener('click', () => this.callbacks.onHelp())
    this.container.appendChild(helpBtn)
  }

  /** Sync the scale selector without firing the change callback. */
  setScale(scaleId: ScaleId): void {
    this.scaleSelect.value = scaleId
  }

  setThemeLabel(theme: string): void {
    const labels: Record<string, string> = {
      cyan: isMobile() ? 'Theme' : 'Theme: Cyan (1)',
      amber: isMobile() ? 'Theme' : 'Theme: Amber (2)',
      violet: isMobile() ? 'Theme' : 'Theme: Violet (3)',
    }
    this.themeBtn.textContent = labels[theme] ?? `Theme: ${theme}`
  }
}