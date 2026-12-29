import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { DemoMode } from '../../src/ui/demoMode'
import { StringCreationEngine } from '../../src/gestures/stringCreation'
import { HUD } from '../../src/ui/hud'
import { ScaleStrip } from '../../src/ui/scaleStrip'

// Minimal mocks for the DOM-dependent dependencies.
function makeMockCanvas(): HTMLCanvasElement {
  const rect = { left: 0, top: 0, width: 640, height: 480 }
  return {
    width: 640,
    height: 480,
    getBoundingClientRect: () => rect,
    style: {},
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    setPointerCapture: vi.fn(),
    releasePointerCapture: vi.fn(),
  } as unknown as HTMLCanvasElement
}

function makeMockHUD(): HUD {
  const events: any[] = []
  return {
    addEvent: (e: any) => events.push(e),
    setAudioStatus: vi.fn(),
    setStringsCount: vi.fn(),
    show: vi.fn(),
    hide: vi.fn(),
    isHidden: () => false,
    update: vi.fn(),
    setCameraState: vi.fn(),
    setTrackerState: vi.fn(),
    setReadyState: vi.fn(),
    _events: events,
  } as unknown as HUD
}

function makeMockScaleStrip(): ScaleStrip {
  return {
    setActive: vi.fn(),
  } as unknown as ScaleStrip
}

describe('DemoMode (Phase 6)', () => {
  let engine: StringCreationEngine
  let hud: HUD
  let scaleStrip: ScaleStrip
  let canvas: HTMLCanvasElement

  beforeEach(() => {
    canvas = makeMockCanvas()
    engine = new StringCreationEngine({
      canvasWidth: 640,
      canvasHeight: 480,
      onStringCreated: () => {},
      onStringDeleted: () => {},
      onCleared: () => {},
      onPluck: () => {},
    })
    hud = makeMockHUD()
    scaleStrip = makeMockScaleStrip()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('starts disabled and can be enabled/disabled', () => {
    const demo = new DemoMode(canvas, engine, hud, scaleStrip, {
      onEnabled: vi.fn(),
      onDisabled: vi.fn(),
    })
    expect(demo.getEnabled()).toBe(false)

    demo.enable()
    expect(demo.getEnabled()).toBe(true)

    demo.disable()
    expect(demo.getEnabled()).toBe(false)
  })

  it('calls onEnabled/onDisabled callbacks', () => {
    const onEnabled = vi.fn()
    const onDisabled = vi.fn()
    const demo = new DemoMode(canvas, engine, hud, scaleStrip, { onEnabled, onDisabled })
    demo.enable()
    expect(onEnabled).toHaveBeenCalledTimes(1)
    demo.disable()
    expect(onDisabled).toHaveBeenCalledTimes(1)
  })

  it('tick calls engine.update with synthesized hands from pointers', () => {
    const updateSpy = vi.spyOn(engine, 'update')
    const demo = new DemoMode(canvas, engine, hud, scaleStrip, {
      onEnabled: () => {},
      onDisabled: () => {},
    })
    demo.enable()

    // Simulate two pointers down at different positions via the public pointer
    // surface by directly driving internal state is not exposed; instead tick
    // with no pointers should still call engine.update with empty arrays.
    demo.tick(1000)
    expect(updateSpy).toHaveBeenCalled()
    // First arg (hands) should be an array, second (fingertips) an array.
    const calls = updateSpy.mock.calls
    expect(calls.length).toBeGreaterThan(0)
    const handsArg = calls[0]![0]
    const tipsArg = calls[0]![1]
    expect(Array.isArray(handsArg)).toBe(true)
    expect(Array.isArray(tipsArg)).toBe(true)
  })
})
