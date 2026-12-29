import { describe, expect, it } from 'vitest'
import {
  clampLabelPosition,
  pointOnQuadraticBezier,
  sagControlPoint,
  wobbleDisplacement,
} from '../../src/render/stringRenderer'

describe('wobbleDisplacement (plucked-string wobble)', () => {
  it('is zero before the pluck and after the window', () => {
    expect(wobbleDisplacement(0, 100, 300, 9, 14)).toBe(0) // t < 0
    expect(wobbleDisplacement(100, 100, 300, 9, 14)).toBe(0) // t = 0
    expect(wobbleDisplacement(400, 100, 300, 9, 14)).toBe(0) // t = 1
    expect(wobbleDisplacement(500, 100, 300, 9, 14)).toBe(0) // t > 1
  })

  it('stays within the amplitude for the whole 250-350 ms window', () => {
    let max = 0
    for (let now = 100; now <= 400; now += 1) {
      max = Math.max(max, Math.abs(wobbleDisplacement(now, 100, 300, 9, 14)))
    }
    expect(max).toBeLessThanOrEqual(9)
  })

  it('decays to zero at the end of the window (linear envelope)', () => {
    // Near the end the envelope (1 - t) makes displacement arbitrarily small.
    expect(Math.abs(wobbleDisplacement(399, 100, 300, 9, 14))).toBeLessThan(0.3)
  })

  it('scales linearly with amplitude', () => {
    const a = Math.abs(wobbleDisplacement(200, 100, 300, 9, 14))
    const b = Math.abs(wobbleDisplacement(200, 100, 300, 4.5, 14))
    expect(b).toBeCloseTo(a / 2, 4)
  })
})

describe('sagControlPoint (elastic sag for the active string)', () => {
  it('pulls the midpoint to the left of a horizontal chord', () => {
    const cp = sagControlPoint({ x: 0, y: 100 }, { x: 100, y: 100 }, 10)
    expect(cp.x).toBe(50)
    expect(cp.y).toBe(110) // normal points downward for a left-to-right chord
  })

  it('scales linearly with sag', () => {
    const cp1 = sagControlPoint({ x: 0, y: 0 }, { x: 100, y: 0 }, 10)
    const cp2 = sagControlPoint({ x: 0, y: 0 }, { x: 100, y: 0 }, 20)
    expect(cp2.y).toBeCloseTo(cp1.y * 2, 4)
  })

  it('degenerates to the midpoint for a zero-length chord', () => {
    const cp = sagControlPoint({ x: 7, y: 3 }, { x: 7, y: 3 }, 50)
    expect(cp).toEqual({ x: 7, y: 3 })
  })
})

describe('pointOnQuadraticBezier', () => {
  it('starts at p0 for t=0 and ends at p1 for t=1', () => {
    const p0 = { x: 10, y: 20 }
    const cp = { x: 50, y: 80 }
    const p1 = { x: 90, y: 30 }
    expect(pointOnQuadraticBezier(0, p0, cp, p1)).toEqual(p0)
    expect(pointOnQuadraticBezier(1, p0, cp, p1)).toEqual(p1)
  })

  it('midpoint t=0.5 is the quadratic average', () => {
    const p0 = { x: 0, y: 0 }
    const cp = { x: 100, y: 0 }
    const p1 = { x: 200, y: 0 }
    expect(pointOnQuadraticBezier(0.5, p0, cp, p1)).toEqual({ x: 100, y: 0 })
  })
})

describe('clampLabelPosition (note label stays on canvas)', () => {
  it('leaves a centered, on-screen label unchanged', () => {
    expect(clampLabelPosition(500, 300, 60, 14, 1024, 768)).toEqual({ x: 500, y: 300 })
  })

  it('clamps to the canvas edges with margin', () => {
    expect(clampLabelPosition(-100, 300, 60, 14, 1024, 768)).toEqual({ x: 8, y: 300 })
    expect(clampLabelPosition(2000, 300, 60, 14, 1024, 768)).toEqual({
      x: 1024 - 60 - 8,
      y: 300,
    })
    expect(clampLabelPosition(500, -1000, 60, 14, 1024, 768)).toEqual({ x: 500, y: 8 })
    expect(clampLabelPosition(500, 2000, 60, 14, 1024, 768)).toEqual({
      x: 500,
      y: 768 - 14 - 8,
    })
  })

  it('never returns negative coordinates even if the label exceeds the canvas', () => {
    const clamped = clampLabelPosition(500, 500, 2000, 2000, 1024, 768)
    expect(clamped.x).toBeGreaterThanOrEqual(0)
    expect(clamped.y).toBeGreaterThanOrEqual(0)
    expect(clamped.x).toBeLessThanOrEqual(1024)
    expect(clamped.y).toBeLessThanOrEqual(768)
  })
})
