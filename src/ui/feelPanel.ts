/**
 * HoloHarp feel debug panel (?debug=1).
 *
 * Renders one live slider + numeric input per tunable in src/config/feel.ts
 * (via the FEEL_VALUE_KEYS registry), a telemetry block with end-to-end
 * latency figures, and a "copy as JSON" button that exports the full snapshot.
 * All edits go through setFeelValue so every subscriber (audio engine, pinch
 * thresholds, detection interval) sees the change immediately.
 */

import {
  FEEL_VALUE_KEYS,
  getFeelSnapshot,
  getFeelValue,
  setFeelValue,
} from '../config/feel'

export interface FeelSliderRange {
  readonly min: number
  readonly max: number
  readonly step: number
}

/** 1 / 2 / 5 × 10^n step nearest to `raw`. */
function niceStep(raw: number): number {
  if (!(raw > 0) || !Number.isFinite(raw)) return 0.01
  const power = Math.floor(Math.log10(raw))
  const base = Math.pow(10, power)
  const fraction = raw / base
  const nice = fraction <= 1.5 ? 1 : fraction <= 3.5 ? 2 : fraction <= 7.5 ? 5 : 10
  return nice * base
}

/** Slider range for a feel key. Explicit overrides cover the few keys whose
 *  sane range is not "a couple of decades around the default". */
export function feelSliderRange(key: string, value: number): FeelSliderRange {
  if (key.endsWith('.pan') || key === 'AUDIO_LIMITER_THRESHOLD_DB') {
    return key.endsWith('.pan')
      ? { min: -1, max: 1, step: 0.05 }
      : { min: -60, max: 0, step: 1 }
  }
  if (key.endsWith('.gainDb')) return { min: 0, max: 12, step: 0.5 }
  if (key.endsWith('.q')) return { min: 0.3, max: 10, step: 0.1 }
  if (key.endsWith('.midi') || key.endsWith('MIDI')) {
    return { min: 0, max: 127, step: 1 }
  }
  if (value === 0) return { min: -1, max: 1, step: 0.01 }
  const min = value > 0 ? value * 0.1 : value * 10
  const max = value > 0 ? value * 10 : value * 0.1
  let step = niceStep((max - min) / 200)
  if (Number.isInteger(value) && Math.abs(value) >= 1) {
    step = Math.max(1, Math.ceil(step))
  }
  return { min, max, step }
}

/** End-to-end figures polled by the panel's telemetry block. Return null for
 *  "not available yet" (e.g. audio context not created). */
export interface FeelPanelTelemetry {
  readonly detectionMs: () => number
  readonly frameAgeMs: () => number
  readonly audioBaseLatencyMs: () => number | null
  readonly audioOutputLatencyMs: () => number | null
}

const TELEMETRY_INTERVAL_MS = 200

function formatMs(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—'
  return `${value.toFixed(1)} ms`
}

export class FeelPanel {
  private readonly root: HTMLElement
  private readonly telemetry: FeelPanelTelemetry
  private readonly onFeelChange:
    | ((key: string, value: number) => void)
    | undefined
  private readonly numberInputs = new Map<string, HTMLInputElement>()
  private readonly sliderInputs = new Map<string, HTMLInputElement>()
  private readonly telemetryNodes: Record<string, HTMLElement>
  private timer: ReturnType<typeof setInterval> | null = null
  private collapsed = false
  private collapseBtn: HTMLButtonElement | null = null

  constructor(
    container: HTMLElement,
    telemetry: FeelPanelTelemetry,
    onFeelChange?: (key: string, value: number) => void,
  ) {
    this.telemetry = telemetry
    this.onFeelChange = onFeelChange

    this.root = document.createElement('div')
    this.root.className = 'feel-panel'
    this.root.setAttribute('role', 'dialog')
    this.root.setAttribute('aria-label', 'Feel debug panel')

    const header = document.createElement('div')
    header.className = 'feel-panel-header'

    const title = document.createElement('span')
    title.className = 'feel-panel-title'
    title.textContent = 'feel debug'
    header.appendChild(title)

    const collapseBtn = document.createElement('button')
    collapseBtn.type = 'button'
    collapseBtn.className = 'feel-panel-btn'
    collapseBtn.textContent = '–'
    collapseBtn.setAttribute('aria-label', 'Collapse feel panel')
    collapseBtn.addEventListener('click', () => this.toggleCollapsed())
    this.collapseBtn = collapseBtn
    header.appendChild(collapseBtn)

    const copyBtn = document.createElement('button')
    copyBtn.type = 'button'
    copyBtn.className = 'feel-panel-btn'
    copyBtn.textContent = 'copy as JSON'
    copyBtn.addEventListener('click', () => void this.copySnapshot(copyBtn))
    header.appendChild(copyBtn)

    this.root.appendChild(header)

    const telemetryBox = document.createElement('div')
    telemetryBox.className = 'feel-panel-telemetry'
    this.telemetryNodes = {}
    const rows: Array<[string, string]> = [
      ['det', 'detection'],
      ['frame', 'camera frame age'],
      ['base', 'audio baseLatency'],
      ['out', 'audio outputLatency'],
    ]
    for (const [id, label] of rows) {
      const row = document.createElement('div')
      row.className = 'feel-panel-telemetry-row'
      const name = document.createElement('span')
      name.className = 'feel-panel-telemetry-label'
      name.textContent = label
      const value = document.createElement('span')
      value.className = 'feel-panel-telemetry-value'
      value.dataset.telemetry = id
      row.append(name, value)
      telemetryBox.appendChild(row)
      this.telemetryNodes[id] = value
    }
    this.root.appendChild(telemetryBox)

    const list = document.createElement('div')
    list.className = 'feel-panel-list'
    for (const key of FEEL_VALUE_KEYS) {
      list.appendChild(this.buildRow(key))
    }
    this.root.appendChild(list)

    container.appendChild(this.root)
    this.refreshTelemetry()
    this.timer = setInterval(() => this.refreshTelemetry(), TELEMETRY_INTERVAL_MS)
  }

  private buildRow(key: string): HTMLElement {
    const row = document.createElement('div')
    row.className = 'feel-panel-row'

    const label = document.createElement('label')
    label.className = 'feel-panel-key'
    label.textContent = key
    label.htmlFor = `feel-${key}`
    row.appendChild(label)

    const value = getFeelValue(key) ?? 0
    const range = feelSliderRange(key, value)

    const slider = document.createElement('input')
    slider.type = 'range'
    slider.id = `feel-${key}`
    slider.className = 'feel-panel-slider'
    slider.min = String(range.min)
    slider.max = String(range.max)
    slider.step = String(range.step)
    slider.value = String(value)
    slider.addEventListener('input', () => {
      const next = parseFloat(slider.value)
      if (!Number.isFinite(next)) return
      setFeelValue(key, next)
      this.onFeelChange?.(key, next)
      const numberInput = this.numberInputs.get(key)
      if (numberInput) numberInput.value = formatFeelValue(next)
    })
    row.appendChild(slider)
    this.sliderInputs.set(key, slider)

    const numberInput = document.createElement('input')
    numberInput.type = 'number'
    numberInput.className = 'feel-panel-number'
    numberInput.step = 'any'
    numberInput.value = formatFeelValue(value)
    numberInput.setAttribute('aria-label', `${key} exact value`)
    numberInput.addEventListener('change', () => {
      const next = parseFloat(numberInput.value)
      if (!Number.isFinite(next)) return
      if (!setFeelValue(key, next)) return
      this.onFeelChange?.(key, next)
      const range = feelSliderRange(key, next)
      const sliderInput = this.sliderInputs.get(key)
      if (sliderInput) {
        sliderInput.min = String(range.min)
        sliderInput.max = String(range.max)
        sliderInput.step = String(range.step)
        sliderInput.value = String(
          Math.max(range.min, Math.min(range.max, next)),
        )
      }
    })
    row.appendChild(numberInput)
    this.numberInputs.set(key, numberInput)

    return row
  }

  private refreshTelemetry(): void {
    const t = this.telemetry
    const detection = t.detectionMs()
    const frameAge = t.frameAgeMs()
    this.telemetryNodes.det!.textContent = formatMs(
      Number.isFinite(detection) ? detection : null,
    )
    this.telemetryNodes.frame!.textContent = formatMs(
      Number.isFinite(frameAge) ? frameAge : null,
    )
    this.telemetryNodes.base!.textContent = formatMs(t.audioBaseLatencyMs())
    this.telemetryNodes.out!.textContent = formatMs(t.audioOutputLatencyMs())
  }

  private async copySnapshot(button: HTMLButtonElement): Promise<void> {
    const json = JSON.stringify(getFeelSnapshot(), null, 2)
    try {
      await navigator.clipboard.writeText(json)
      button.textContent = 'copied!'
    } catch {
      button.textContent = 'copy failed'
    }
    setTimeout(() => {
      button.textContent = 'copy as JSON'
    }, 1200)
  }

  private toggleCollapsed(): void {
    this.collapsed = !this.collapsed
    this.root.classList.toggle('collapsed', this.collapsed)
    if (this.collapseBtn) {
      this.collapseBtn.textContent = this.collapsed ? '+' : '–'
      this.collapseBtn.setAttribute(
        'aria-label',
        this.collapsed ? 'Expand feel panel' : 'Collapse feel panel',
      )
    }
  }

  /** Remove the panel element and stop the telemetry timer. The container's
   *  innerHTML wipe on view teardown removes the DOM; this clears the timer. */
  dispose(): void {
    if (this.timer !== null) {
      clearInterval(this.timer)
      this.timer = null
    }
    this.root.remove()
  }
}

/** Compact number formatting for the numeric inputs (avoids "0.1800000001"). */
function formatFeelValue(value: number): string {
  if (!Number.isFinite(value)) return '0'
  return String(Number(value.toPrecision(6)))
}
