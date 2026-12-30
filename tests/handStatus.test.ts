import { describe, expect, it } from 'vitest'
import {
  HAND_STATUS_MESSAGES,
  handTrackingStatus,
} from '../src/tracking/handStatus'

function box(minX: number, maxX: number, minY: number, maxY: number) {
  return {
    normalizedLandmarks: [
      { x: minX, y: minY },
      { x: maxX, y: maxY },
    ],
  }
}

describe('plain hand status', () => {
  it('reports when no hands are visible', () => {
    expect(handTrackingStatus([], 16 / 9)).toEqual({
      kind: 'no-hands',
      message: HAND_STATUS_MESSAGES.noHands,
    })
  })

  it('reports a hand that is too close to the camera', () => {
    const status = handTrackingStatus([box(0.1, 0.7, 0.2, 0.8)], 4 / 3)
    expect(status?.kind).toBe('too-close')
    expect(status?.message).toBe(HAND_STATUS_MESSAGES.tooClose)
  })

  it('reports a hand cut off by the frame edge', () => {
    const status = handTrackingStatus([box(0.005, 0.4, 0.3, 0.5)], 4 / 3)
    expect(status?.kind).toBe('cut-off')
    expect(status?.message).toBe(HAND_STATUS_MESSAGES.cutOff)
  })

  it('shows no warning when a visible hand is usable', () => {
    expect(handTrackingStatus([box(0.3, 0.5, 0.35, 0.65)], 4 / 3)).toBeNull()
  })

  it('handles portrait and landscape aspect ratios for too-close detection', () => {
    // Same normalized box is much wider relative to the short side in landscape.
    const landscape = handTrackingStatus([box(0.1, 0.5, 0.4, 0.7)], 16 / 9)
    const portrait = handTrackingStatus([box(0.1, 0.5, 0.4, 0.7)], 9 / 16)
    expect(landscape?.kind).toBe('too-close')
    expect(portrait).toBeNull()
  })
})
