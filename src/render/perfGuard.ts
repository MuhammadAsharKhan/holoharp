// HoloHarp Phase 6 — performance guards.
//
// PerfGuard judges FRAME WORK TIME (the main-thread time spent doing frame
// work), not frame rate. A 30 fps webcam on a desktop renders on rAF at display
// rate; its frame work time stays low, so quality stays high. Quality degrades
// one tier when smoothed work time stays above the low threshold for the
// hysteresis window, and recovers one tier when it stays below the high
// threshold for the same window. Also pauses the render loop when the tab is
// hidden (visibilitychange) and resumes when visible.

import {
  PERF_HIGH_WORK_MS_DESKTOP,
  PERF_HIGH_WORK_MS_MOBILE,
  PERF_HYSTERESIS_MS_DESKTOP,
  PERF_HYSTERESIS_MS_MOBILE,
  PERF_LOW_WORK_MS_DESKTOP,
  PERF_LOW_WORK_MS_MOBILE,
  PERF_QUALITY_PROFILES,
  PERF_WORK_SMOOTHING,
  type PerfQuality,
} from '../config/feel'

export type Quality = PerfQuality

export class PerfGuard {
  private readonly mobile: boolean
  private quality: Quality = 'high'
  private smoothedWorkMs: number | null = null
  private highWorkSince = 0
  private lowWorkSince = 0
  private onChange?: (q: Quality) => void

  /** `mobile` uses tighter thresholds tuned for phone GPUs. */
  constructor(mobile = false) {
    this.mobile = mobile
  }

  // Read live feel.ts values so debug sliders take effect on the next tick.
  private get lowWorkMs(): number {
    return this.mobile ? PERF_LOW_WORK_MS_MOBILE : PERF_LOW_WORK_MS_DESKTOP
  }

  private get highWorkMs(): number {
    return this.mobile ? PERF_HIGH_WORK_MS_MOBILE : PERF_HIGH_WORK_MS_DESKTOP
  }

  private get hysteresisMs(): number {
    return this.mobile ? PERF_HYSTERESIS_MS_MOBILE : PERF_HYSTERESIS_MS_DESKTOP
  }

  /** Current quality level. */
  getQuality(): Quality {
    return this.quality
  }

  /** Particle cap for the current quality. */
  getParticleCap(): number {
    return PERF_QUALITY_PROFILES[this.quality].particleCap
  }

  /** Bloom DPR multiplier for the current quality. */
  getBloomDprFactor(): number {
    return PERF_QUALITY_PROFILES[this.quality].bloomDprFactor
  }

  /** Trail length multiplier for the current quality. */
  getTrailLength(): number {
    return PERF_QUALITY_PROFILES[this.quality].trailLength
  }

  /** Optional listener called whenever the quality level changes. */
  setOnChange(onChange: (q: Quality) => void): void {
    this.onChange = onChange
  }

  /**
   * Call once per rendered frame with the measured frame work time (ms) and
   * timestamp (ms). Work time is smoothed with an EMA before thresholding.
   */
  tick(workMs: number, now: number): void {
    if (!Number.isFinite(workMs) || workMs < 0) return

    const previous = this.smoothedWorkMs
    this.smoothedWorkMs =
      previous === null ? workMs : previous + (workMs - previous) * PERF_WORK_SMOOTHING
    const work = this.smoothedWorkMs

    if (work > this.lowWorkMs) {
      if (this.lowWorkSince === 0) this.lowWorkSince = now
      this.highWorkSince = 0
      if (now - this.lowWorkSince >= this.hysteresisMs) {
        // Step down one quality level at a time: high -> medium -> low.
        const order: Quality[] = ['high', 'medium', 'low']
        const next = order[Math.min(order.indexOf(this.quality) + 1, 2)]!
        this.setQuality(next)
        this.lowWorkSince = now
      }
    } else if (work < this.highWorkMs) {
      if (this.highWorkSince === 0) this.highWorkSince = now
      this.lowWorkSince = 0
      if (now - this.highWorkSince >= this.hysteresisMs) {
        // Step up one quality level at a time: low -> medium -> high.
        const order: Quality[] = ['high', 'medium', 'low']
        const next = order[Math.max(order.indexOf(this.quality) - 1, 0)]!
        this.setQuality(next)
        this.highWorkSince = now
      }
    } else {
      // In the hysteresis band: hold current quality, reset timers.
      this.lowWorkSince = 0
      this.highWorkSince = 0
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
