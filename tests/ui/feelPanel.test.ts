import { describe, it, expect, afterEach } from 'vitest'
import {
  FEEL_VALUE_KEYS,
  getFeelSnapshot,
  getFeelValue,
  setFeelValue,
} from '../../src/config/feel'
import { feelSliderRange } from '../../src/ui/feelPanel'
import { frameAgeMs } from '../../src/render/telemetry'

describe('feelSliderRange', () => {
  it('brackets a fractional ratio value within its range', () => {
    const range = feelSliderRange('PINCH_ON_RATIO', 0.18)
    expect(range.min).toBeLessThan(0.18)
    expect(range.max).toBeGreaterThan(0.18)
  })

  it('uses integer steps for integer-valued tunables', () => {
    const range = feelSliderRange('STRING_MAX_COUNT', 12)
    expect(range.step).toBeGreaterThanOrEqual(1)
    expect(Number.isInteger(range.step)).toBe(true)
  })

  it('uses a fixed -1..1 range for pan fields', () => {
    const range = feelSliderRange('AUDIO_REVERB_EARLY_TAPS.0.pan', -0.6)
    expect(range.min).toBe(-1)
    expect(range.max).toBe(1)
  })

  it('uses a fixed -60..0 dB range for the limiter threshold', () => {
    const range = feelSliderRange('AUDIO_LIMITER_THRESHOLD_DB', -4)
    expect(range.min).toBe(-60)
    expect(range.max).toBe(0)
  })

  it('uses the MIDI range for midi keys', () => {
    const range = feelSliderRange('SCALE_START_MIDI', 48)
    expect(range.min).toBe(0)
    expect(range.max).toBe(127)
    expect(range.step).toBe(1)
  })

  it('handles a zero default', () => {
    const range = feelSliderRange('SOME_ZERO_KEY', 0)
    expect(range.min).toBeLessThan(0)
    expect(range.max).toBeGreaterThan(0)
  })
})

describe('feel registry', () => {
  const original = getFeelSnapshot()

  afterEach(() => {
    for (const [key, value] of Object.entries(original)) {
      setFeelValue(key, value)
    }
  })

  it('exposes a non-empty flat key list covering scalar and nested values', () => {
    expect(FEEL_VALUE_KEYS.length).toBeGreaterThan(100)
    expect(FEEL_VALUE_KEYS).toContain('PINCH_ON_RATIO')
    expect(FEEL_VALUE_KEYS).toContain('AUDIO_REVERB_EARLY_TAPS.0.gain')
    expect(FEEL_VALUE_KEYS).toContain('PERF_QUALITY_PROFILES.high.particleCap')
  })

  it('setFeelValue updates getFeelValue and the snapshot', () => {
    expect(setFeelValue('PLUCK_VOLUME_MIN', 0.3)).toBe(true)
    expect(getFeelValue('PLUCK_VOLUME_MIN')).toBeCloseTo(0.3)
    expect(getFeelSnapshot()['PLUCK_VOLUME_MIN']).toBeCloseTo(0.3)
  })

  it('rejects unknown keys and non-finite values', () => {
    expect(setFeelValue('DOES_NOT_EXIST', 1)).toBe(false)
    expect(setFeelValue('PINCH_ON_RATIO', Number.NaN)).toBe(false)
  })
})

describe('frameAgeMs', () => {
  it('returns NaN before the first frame change', () => {
    expect(frameAgeMs(1000, 0)).toBeNaN()
    expect(frameAgeMs(1000, Number.NaN)).toBeNaN()
  })

  it('returns elapsed time since the last frame change', () => {
    expect(frameAgeMs(1050, 1000)).toBe(50)
  })

  it('clamps negative deltas to zero', () => {
    expect(frameAgeMs(900, 1000)).toBe(0)
  })
})
