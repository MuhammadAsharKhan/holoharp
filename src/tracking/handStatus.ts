import { HAND_EDGE_MARGIN_FRACTION, HAND_TOO_CLOSE_SHORT_SIDES } from '../config/feel'

export type HandTrackingStatusKind = 'no-hands' | 'too-close' | 'cut-off'

export interface HandTrackingStatus {
  readonly kind: HandTrackingStatusKind
  readonly message: string
}

export interface HandStatusHand {
  readonly normalizedLandmarks: ReadonlyArray<{ readonly x: number; readonly y: number }>
}

export const HAND_STATUS_MESSAGES = {
  noHands: 'No hands in view.',
  tooClose: 'Move your hand farther from the camera.',
  cutOff: 'Keep your whole hand in view.',
} as const

/**
 * Plain player-facing status from raw video landmarks.
 * Returns null when every visible hand is usable.
 */
export function handTrackingStatus(
  hands: ReadonlyArray<HandStatusHand>,
  aspect = 1,
): HandTrackingStatus | null {
  if (hands.length === 0) {
    return { kind: 'no-hands', message: HAND_STATUS_MESSAGES.noHands }
  }

  let sawLandmarks = false
  let cutOff = false
  let tooClose = false
  const safeAspect = aspect > 0 ? aspect : 1

  for (const hand of hands) {
    const landmarks = hand.normalizedLandmarks
    if (landmarks.length === 0) continue
    sawLandmarks = true

    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity
    for (const p of landmarks) {
      if (p.x < minX) minX = p.x
      if (p.x > maxX) maxX = p.x
      if (p.y < minY) minY = p.y
      if (p.y > maxY) maxY = p.y
    }

    if (
      minX <= HAND_EDGE_MARGIN_FRACTION ||
      maxX >= 1 - HAND_EDGE_MARGIN_FRACTION ||
      minY <= HAND_EDGE_MARGIN_FRACTION ||
      maxY >= 1 - HAND_EDGE_MARGIN_FRACTION
    ) {
      cutOff = true
    }

    const spanX = maxX - minX
    const spanY = maxY - minY
    // Express both spans as fractions of the frame short side.
    const shortSideX = spanX * (safeAspect >= 1 ? safeAspect : 1)
    const shortSideY = spanY * (safeAspect >= 1 ? 1 : 1 / safeAspect)
    if (Math.max(shortSideX, shortSideY) >= HAND_TOO_CLOSE_SHORT_SIDES) {
      tooClose = true
    }
  }

  if (!sawLandmarks) {
    return { kind: 'no-hands', message: HAND_STATUS_MESSAGES.noHands }
  }
  if (cutOff) {
    return { kind: 'cut-off', message: HAND_STATUS_MESSAGES.cutOff }
  }
  if (tooClose) {
    return { kind: 'too-close', message: HAND_STATUS_MESSAGES.tooClose }
  }
  return null
}
