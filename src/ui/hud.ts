/**
 * HoloHarp Phase 5 — HUD orchestrator.
 *
 * Manages the perf pill (top-left), live tracking panel (bottom-right),
 * and status dot (top-center badge). All DOM updates go through textContent
 * + CSS classes only — no innerHTML per frame. Perf data is throttled to
 * <= 10 Hz; event log updates are immediate.
 */

import type { TelemetrySnapshot, LiveEvent } from '../render/telemetry'

const PERF_THROTTLE_MS = 100 // 10 Hz
const MAX_EVENTS = 6

export interface HUDAudioStatus {
  readonly muted: boolean
  readonly voiceCount: number
}

export class HUD {
  private readonly perfContainer: HTMLElement
  private readonly liveContainer: HTMLElement

  // Perf pill nodes
  private readonly fpsNode: HTMLElement | null
  private readonly inferenceNode: HTMLElement | null
  private readonly handsNode: HTMLElement | null
  private readonly pointsNode: HTMLElement | null
  private readonly stringsNode: HTMLElement | null
  private readonly cameraNode: HTMLElement | null
  private readonly trackerNode: HTMLElement | null
  private readonly readyStateNode: HTMLElement | null
  private readonly audioNode: HTMLElement | null

  // Compact one-line summary (mobile only; details stay desktop-only).
  private readonly compactFpsNode: HTMLElement | null
  private readonly compactInferenceNode: HTMLElement | null
  private readonly compactHandsNode: HTMLElement | null
  private readonly compactStringsNode: HTMLElement | null
  private readonly compactTrackerNode: HTMLElement | null

  // Live tracking nodes
  private readonly eventsList: HTMLElement | null
  private readonly headerNode: HTMLElement | null
  private readonly statsNode: HTMLElement | null
  private readonly collapseToggle: HTMLElement | null

  private readonly events: LiveEvent[] = []
  private collapsed = typeof window !== 'undefined' && window.screen.width < 768
  private lastPerfUpdate = -Infinity
  private hidden = false
  private trackerStateText = 'unknown'

  constructor(perfContainer: HTMLElement, liveContainer: HTMLElement) {
    this.perfContainer = perfContainer
    this.liveContainer = liveContainer

    this.perfContainer.innerHTML = this.perfPillHTML()
    this.fpsNode = this.perfContainer.querySelector<HTMLElement>('[data-fps]')
    this.inferenceNode = this.perfContainer.querySelector<HTMLElement>(
      '[data-inference]',
    )
    this.handsNode = this.perfContainer.querySelector<HTMLElement>('[data-hands]')
    this.pointsNode = this.perfContainer.querySelector<HTMLElement>(
      '[data-points]',
    )
    this.stringsNode = this.perfContainer.querySelector<HTMLElement>(
      '[data-strings]',
    )
    this.cameraNode = this.perfContainer.querySelector<HTMLElement>(
      '[data-camera]',
    )
    this.trackerNode = this.perfContainer.querySelector<HTMLElement>(
      '[data-tracker]',
    )
    this.readyStateNode = this.perfContainer.querySelector<HTMLElement>(
      '[data-ready-state]',
    )
    this.audioNode = this.perfContainer.querySelector<HTMLElement>('[data-audio]')
    this.compactFpsNode = this.perfContainer.querySelector<HTMLElement>('[data-c-fps]')
    this.compactInferenceNode = this.perfContainer.querySelector<HTMLElement>('[data-c-inference]')
    this.compactHandsNode = this.perfContainer.querySelector<HTMLElement>('[data-c-hands]')
    this.compactStringsNode = this.perfContainer.querySelector<HTMLElement>('[data-c-strings]')
    this.compactTrackerNode = this.perfContainer.querySelector<HTMLElement>('[data-c-tracker]')

    this.liveContainer.innerHTML = this.liveTrackingHTML()
    if (this.collapsed) {
      this.liveContainer.classList.add('collapsed')
    }
    this.eventsList = this.liveContainer.querySelector<HTMLElement>(
      '[data-events-list]',
    )
    this.headerNode = this.liveContainer.querySelector<HTMLElement>(
      '[data-live-header]',
    )
    this.statsNode = this.liveContainer.querySelector<HTMLElement>(
      '[data-live-stats]',
    )
    this.collapseToggle = this.liveContainer.querySelector<HTMLElement>(
      '[data-collapse-toggle]',
    )

    this.headerNode?.addEventListener('click', () => this.toggleCollapse())
    this.headerNode?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        this.toggleCollapse()
      }
    })
    this.collapseToggle?.addEventListener('click', (e) => {
      e.stopPropagation()
      this.toggleCollapse()
    })
  }

  /** Throttled perf/HUD update — called from the render loop each frame. */
  update(snapshot: TelemetrySnapshot, nowMs: number): void {
    if (this.hidden) return
    if (nowMs - this.lastPerfUpdate >= PERF_THROTTLE_MS) {
      this.lastPerfUpdate = nowMs
      this.updatePerf(snapshot)
      this.updateLiveStats(snapshot)
    }
  }

  /** Update the live-tracking header stats line (fps / hands / points / strings). */
  private updateLiveStats(snapshot: TelemetrySnapshot): void {
    if (!this.statsNode) return
    this.statsNode.textContent = `${snapshot.fps.toFixed(0)} fps / hands ${snapshot.hands} / points ${snapshot.hands * 21} / strings ${this.stringsNode?.textContent ?? '0'}`
  }

  /** Add a live-tracking event (updates immediately, not throttled). */
  addEvent(event: LiveEvent): void {
    if (this.hidden) return
    this.events.unshift(event)
    if (this.events.length > MAX_EVENTS) this.events.pop()
    this.renderEvents()
  }

  setStringsCount(count: number): void {
    if (this.stringsNode) this.stringsNode.textContent = String(count)
  }

  setAudioStatus(status: HUDAudioStatus): void {
    if (!this.audioNode) return
    if (status.muted) {
      this.audioNode.textContent = 'muted'
      this.audioNode.classList.add('muted')
      this.audioNode.classList.remove('live')
    } else {
      this.audioNode.textContent = `live (${status.voiceCount} voices)`
      this.audioNode.classList.add('live')
      this.audioNode.classList.remove('muted')
    }
  }

  setCameraState(state: string): void {
    if (this.cameraNode) this.cameraNode.textContent = state
  }

  setTrackerState(state: string): void {
    this.trackerStateText = state
    if (this.trackerNode) this.trackerNode.textContent = state
  }

  setReadyState(state: number): void {
    if (this.readyStateNode) this.readyStateNode.textContent = String(state)
  }

  show(): void {
    this.hidden = false
    this.perfContainer.style.display = ''
    this.liveContainer.style.display = ''
  }

  hide(): void {
    this.hidden = true
    this.perfContainer.style.display = 'none'
    this.liveContainer.style.display = 'none'
  }

  isHidden(): boolean {
    return this.hidden
  }

  // ---- private ----

  private updatePerf(snapshot: TelemetrySnapshot): void {
    if (this.fpsNode) this.fpsNode.textContent = snapshot.fps.toFixed(0)
    if (this.inferenceNode)
      this.inferenceNode.textContent = `${snapshot.inferenceMs.toFixed(1)} ms`
    if (this.handsNode) this.handsNode.textContent = String(snapshot.hands)
    if (this.pointsNode)
      this.pointsNode.textContent = String(snapshot.hands * 21)
    if (this.cameraNode)
      this.cameraNode.textContent = snapshot.cameraState ?? '—'
    if (this.trackerNode)
      this.trackerNode.textContent = snapshot.trackerState ?? '—'
    if (this.readyStateNode)
      this.readyStateNode.textContent = String(snapshot.videoReadyState ?? 0)

    // Compact mobile summary: "60 fps · 9 ms · 2 hands · 1 str · GPU".
    const rawTracker = snapshot.trackerState ?? this.trackerStateText
    const trackerLabel =
      rawTracker === 'gpu'
        ? 'GPU'
        : rawTracker === 'cpu'
          ? 'CPU'
          : rawTracker === 'unknown' || rawTracker === 'not-ready'
            ? '—'
            : rawTracker
    if (this.compactFpsNode) this.compactFpsNode.textContent = snapshot.fps.toFixed(0)
    if (this.compactInferenceNode) this.compactInferenceNode.textContent = snapshot.inferenceMs.toFixed(0)
    if (this.compactHandsNode) this.compactHandsNode.textContent = String(snapshot.hands)
    if (this.compactStringsNode) this.compactStringsNode.textContent = this.stringsNode?.textContent ?? '0'
    if (this.compactTrackerNode) this.compactTrackerNode.textContent = trackerLabel

    let pinchText = ''
    for (let i = 0; i < snapshot.hands; i += 1) {
      if (i > 0) pinchText += ' / '
      const ratio = snapshot.pinchRatios[i] ?? Number.POSITIVE_INFINITY
      pinchText += Number.isFinite(ratio) ? ratio.toFixed(2) : '—'
    }
    // Pinch is shown in the live tracking header as "pinch ratio"
    // (kept minimal here; full pinch detail lives in the event log)
  }

  private renderEvents(): void {
    if (!this.eventsList) return
    this.eventsList.replaceChildren()
    for (const event of this.events) {
      const div = document.createElement('div')
      div.className = 'live-event'
      div.setAttribute('aria-live', 'polite')

      const typeSpan = document.createElement('span')
      typeSpan.className = 'event-type'
      typeSpan.textContent =
        event.type === 'pluck' ? '› pluck' : event.type === 'stringCreated' ? '› string' : '› pinch'

      const detailSpan = document.createElement('span')
      detailSpan.className = 'event-detail'
      detailSpan.textContent = event.text

      div.append(typeSpan, detailSpan)
      this.eventsList!.appendChild(div)
    }
  }

  private toggleCollapse(): void {
    this.collapsed = !this.collapsed
    if (this.collapsed) {
      this.liveContainer.classList.add('collapsed')
      this.collapseToggle?.setAttribute('aria-expanded', 'false')
      this.collapseToggle?.setAttribute('aria-label', 'Expand live tracking')
      if (this.collapseToggle) this.collapseToggle.textContent = '▸'
    } else {
      this.liveContainer.classList.remove('collapsed')
      this.collapseToggle?.setAttribute('aria-expanded', 'true')
      this.collapseToggle?.setAttribute('aria-label', 'Collapse live tracking')
      if (this.collapseToggle) this.collapseToggle.textContent = '▾'
    }
  }

  private perfPillHTML(): string {
    return `
    <span class="perf-compact"><b data-c-fps>0</b> fps · <span data-c-inference>0</span> ms · <span data-c-hands>0</span> hands · <span data-c-strings>0</span> str · <span data-c-tracker>—</span></span>
    <span class="label">telemetry</span>
    <span><b>fps</b> <span data-fps>0</span></span>
    <span><b>inf</b> <span data-inference>0 ms</span></span>
    <span><b>hands</b> <span data-hands>0</span></span>
    <span><b>pts</b> <span data-points>0</span></span>
    <span><b>str</b> <span data-strings>0</span></span>
    <span class="audio-status"><b>audio</b> <span data-audio>off</span></span>
    <span><b>cam</b> <span data-camera>starting</span></span>
    <span><b>trk</b> <span data-tracker>unknown</span></span>
    <span><b>rdy</b> <span data-ready-state>0</span></span>
    `
  }

  private liveTrackingHTML(): string {
    return `
    <div data-live-header role="button" tabindex="0" aria-label="Live tracking events" aria-expanded="${this.collapsed ? 'false' : 'true'}">
      <span><b>live tracking</b></span>
      <span data-live-stats>0 fps / hands 0 / points 0 / strings 0</span>
      <span data-collapse-toggle class="collapse-toggle" aria-label="Collapse live tracking">${this.collapsed ? '▸' : '▾'}</span>
    </div>
    <div data-events-list class="live-tracking-list"></div>
    `
  }
}