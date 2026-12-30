import { describe, expect, it } from 'vitest'
import { LIVE_HINT_STEPS, LiveHint } from '../../src/ui/liveHint'

function fakeEl(): HTMLElement {
  return { hidden: true, textContent: '' } as unknown as HTMLElement
}

describe('sequential instrument hints', () => {
  it('uses the exact five sentences in order', () => {
    expect(LIVE_HINT_STEPS).toEqual([
      'Allow camera access to begin',
      'Loading hand tracking',
      'Show your hand to the camera',
      'Sweep your index finger across a string',
      'Pinch with both hands and pull apart to make a string',
    ])
  })

  it('walks the camera sequence one sentence at a time and hides after a string is made', () => {
    const el = fakeEl()
    const hint = new LiveHint(el)
    hint.beginCamera()
    expect(el.hidden).toBe(false)
    expect(el.textContent).toBe(LIVE_HINT_STEPS[0])

    hint.cameraReady()
    expect(el.textContent).toBe(LIVE_HINT_STEPS[1])

    hint.trackerReady()
    expect(el.textContent).toBe(LIVE_HINT_STEPS[2])

    hint.notifyHands(0)
    expect(el.textContent).toBe(LIVE_HINT_STEPS[2])
    hint.notifyHands(1)
    expect(el.textContent).toBe(LIVE_HINT_STEPS[3])

    hint.notifyPluck()
    expect(el.textContent).toBe(LIVE_HINT_STEPS[4])

    hint.notifyStringCreated()
    expect(el.hidden).toBe(true)
    expect(hint.isVisible()).toBe(false)
  })

  it('demo mode starts at the sweep hint and hides after the first pluck', () => {
    const el = fakeEl()
    const hint = new LiveHint(el)
    hint.beginDemo()
    expect(el.textContent).toBe(LIVE_HINT_STEPS[3])
    hint.notifyPluck()
    expect(hint.isVisible()).toBe(false)
    expect(el.hidden).toBe(true)
  })

  it('dismiss hides immediately', () => {
    const el = fakeEl()
    const hint = new LiveHint(el)
    hint.beginCamera()
    hint.dismiss()
    expect(hint.isVisible()).toBe(false)
    expect(el.hidden).toBe(true)
  })
})
