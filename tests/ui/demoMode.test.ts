import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { DemoMode } from '../../src/ui/demoMode'
import { StringCreationEngine } from '../../src/gestures/stringCreation'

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

describe('DemoMode (Phase 6)', () => {
  let engine: StringCreationEngine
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
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('starts disabled and can be enabled/disabled', () => {
    const demo = new DemoMode(canvas, engine, {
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
    const demo = new DemoMode(canvas, engine, { onEnabled, onDisabled })
    demo.enable()
    expect(onEnabled).toHaveBeenCalledTimes(1)
    demo.disable()
    expect(onDisabled).toHaveBeenCalledTimes(1)
  })

  it('tick calls engine.update with synthesized hands and fingertips', () => {
    const updateSpy = vi.spyOn(engine, 'update')
    const demo = new DemoMode(canvas, engine, {
      onEnabled: () => {},
      onDisabled: () => {},
    })
    demo.enable()

    demo.tick(1000)
    expect(updateSpy).toHaveBeenCalled()
    const calls = updateSpy.mock.calls
    expect(calls.length).toBeGreaterThan(0)
    const handsArg = calls[0]![0]
    const tipsArg = calls[0]![1]
    expect(Array.isArray(handsArg)).toBe(true)
    expect(Array.isArray(tipsArg)).toBe(true)
  })
})
