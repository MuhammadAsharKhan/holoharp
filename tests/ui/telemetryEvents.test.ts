import { describe, it, expect } from 'vitest'
import {
  formatPluckEvent,
  formatStringCreatedEvent,
  formatPinchEvent,
} from '../../src/render/telemetry'

describe('formatPluckEvent', () => {
  it('formats a pluck event with rounded speed and note name', () => {
    expect(formatPluckEvent(2951.7, 'B5')).toBe('flick 2952 short-sides/s  →  play B5')
  })

  it('handles zero speed', () => {
    expect(formatPluckEvent(0, 'C2')).toBe('flick 0 short-sides/s  →  play C2')
  })

  it('handles fractional speeds rounding down', () => {
    expect(formatPluckEvent(1892.3, 'Eb5')).toBe('flick 1892 short-sides/s  →  play Eb5')
  })
})

describe('formatStringCreatedEvent', () => {
  it('formats a string created event', () => {
    expect(formatStringCreatedEvent('G4')).toBe('string created  →  G4')
  })

  it('works with any note name', () => {
    expect(formatStringCreatedEvent('Ab3')).toBe('string created  →  Ab3')
  })
})

describe('formatPinchEvent', () => {
  it('formats a pinch event with 2 decimal places', () => {
    expect(formatPinchEvent(0.08)).toBe('pinch gap 0.08')
  })

  it('handles infinite ratio', () => {
    expect(formatPinchEvent(Number.POSITIVE_INFINITY)).toBe('pinch gap Infinity')
  })

  it('handles zero ratio', () => {
    expect(formatPinchEvent(0)).toBe('pinch gap 0.00')
  })
})