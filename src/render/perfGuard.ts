// HoloHarp Phase 6 — performance guards.
//
// Tracks a rolling FPS sample and degrades quality automatically when FPS stays
// below 45 for 2 seconds:
//   - high:   particle cap 600, bloom at full DPR, normal trails
//   - medium: particle cap 300, bloom at 0.5x DPR, shorter trails
//   - low:    particle cap 150, bloom at 0.35x DPR, shortest trails
//
// Quality steps back up when FPS stays above 55 for 2 seconds. Also pauses the
// render loop when the tab is hidden (visibilitychange) and resumes when visible.

export type Quality = 'high' | 'medium' | 'low'

interface QualityProfile {
  readonly particleCap: number
  readonly bloomDprFactor: number
  readonly trailLength: number
}

const PROFILES: Record<Quality, QualityProfile> = {
  high: { particleCap: 600, bloomDprFactor: 1.0, trailLength: 1.0 },
  medium: { particleCap: 300, bloomDprFactor: 0.5, trailLength: 0.6 },
  low: { particleCap: 150, bloomDprFactor: 0.35, trailLength: 0.35 },
}

const LOW_FPS_THRESHOLD = 45
const HIGH_FPS_THRESHOLD = 55
const HYSTERESIS_MS = 2000

// Mobile thresholds: degrade sooner (sustained < 30 fps for 1.5 s) since
// phone GPUs have far less headroom than desktops.
const MOBILE_LOW_FPS_THRESHOLD = 30
const MOBILE_HIGH_FPS_THRESHOLD = 45
const MOBILE_HYSTERESIS_MS = 1500

export class PerfGuard {
  private readonly lowFpsThreshold: number
  private readonly highFpsThreshold: number
  private readonly hysteresisMs: number
  private quality: Quality = 'high'
  private lowFpsSince = 0
  private highFpsSince = 0
  private onChange?: (q: Quality) => void

  /** `mobile` uses tighter thresholds tuned for phone GPUs. */
  constructor(mobile = false) {
    this.lowFpsThreshold = mobile ? MOBILE_LOW_FPS_THRESHOLD : LOW_FPS_THRESHOLD
    this.highFpsThreshold = mobile ? MOBILE_HIGH_FPS_THRESHOLD : HIGH_FPS_THRESHOLD
    this.hysteresisMs = mobile ? MOBILE_HYSTERESIS_MS : HYSTERESIS_MS
  }

  /** Current quality level. */
  getQuality(): Quality {
    return this.quality
  }

  /** Particle cap for the current quality. */
  getParticleCap(): number {
    return PROFILES[this.quality].particleCap
  }

  /** Bloom DPR multiplier for the current quality. */
  getBloomDprFactor(): number {
    return PROFILES[this.quality].bloomDprFactor
  }

  /** Trail length multiplier for the current quality. */
  getTrailLength(): number {
    return PROFILES[this.quality].trailLength
  }

  /** Optional listener called whenever the quality level changes. */
  setOnChange(onChange: (q: Quality) => void): void {
    this.onChange = onChange
  }

  /** Call once per render frame with the measured FPS and timestamp. */
  tick(fps: number, now: number): void {
    if (fps <= 0) return

    if (fps < this.lowFpsThreshold) {
      if (this.lowFpsSince === 0) this.lowFpsSince = now
      this.highFpsSince = 0
      if (now - this.lowFpsSince >= this.hysteresisMs) {
        // Step down one quality level at a time: high -> medium -> low.
        const order: Quality[] = ['high', 'medium', 'low']
        const next = order[Math.min(order.indexOf(this.quality) + 1, 2)]!
        this.setQuality(next)
        this.lowFpsSince = now
      }
    } else if (fps > this.highFpsThreshold) {
      if (this.highFpsSince === 0) this.highFpsSince = now
      this.lowFpsSince = 0
      if (now - this.highFpsSince >= this.hysteresisMs) {
        // Step up one quality level at a time: low -> medium -> high.
        const order: Quality[] = ['high', 'medium', 'low']
        const next = order[Math.max(order.indexOf(this.quality) - 1, 0)]!
        this.setQuality(next)
        this.highFpsSince = now
      }
    } else {
      // In the hysteresis band: hold current quality, reset timers.
      this.lowFpsSince = 0
      this.highFpsSince = 0
    }
  }

  private setQuality(next: Quality): void {
    if (this.quality === next) return
    this.quality = next
    this.onChange?.(next)
  }

  /** Force a specific quality level (used by tests / manual override). */
  setQualityForced(next: Quality): void {
    this.setQuality(next)
  }
}

let visibilityPaused = false
let visibilityResume: (() => void) | null = null

/**
 * Pause/resume a render-loop step callback based on page visibility.
 * Returns a dispose function that removes the visibility listener.
 *
 * Usage:
 *   const step = (now) => { ... }
 *   const dispose = guardVisibility(() => scheduledFrame(step))
 *   // call dispose() on teardown
 */
export function guardVisibility(renderStep: () => void): () => void {
  const onVisibilityChange = (): void => {
    if (document.hidden) {
      visibilityPaused = true
    } else {
      visibilityPaused = false
      if (visibilityResume) {
        const resume = visibilityResume
        visibilityResume = null
        resume()
      }
    }
  }

  document.addEventListener('visibilitychange', onVisibilityChange)

  return () => {
    document.removeEventListener('visibilitychange', onVisibilityChange)
    visibilityPaused = false
    visibilityResume = null
  }
}

export function isVisibilityPaused(): boolean {
  return visibilityPaused
}

export function setVisibilityResume(resume: (() => void) | null): void {
  visibilityResume = resume
}
