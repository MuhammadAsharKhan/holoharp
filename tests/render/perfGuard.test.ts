import { describe, it, expect } from 'vitest'
import { PerfGuard } from '../../src/render/perfGuard'

describe('PerfGuard (frame work time)', () => {
  it('starts at high quality with high particle cap and full bloom DPR', () => {
    const g = new PerfGuard()
    expect(g.getQuality()).toBe('high')
    expect(g.getParticleCap()).toBe(600)
    expect(g.getBloomDprFactor()).toBe(1)
    expect(g.getTrailLength()).toBe(1)
  })

  it('stays high for a 30 fps webcam on desktop when frame work time is low', () => {
    const g = new PerfGuard()
    // Frames arrive every 33 ms (30 fps) but each frame only costs 3 ms.
    for (let i = 0; i < 300; i += 1) g.tick(3, 100 + i * 33.333)
    expect(g.getQuality()).toBe('high')
  })

  it('downgrades to medium then low only after sustained high work time', () => {
    const g = new PerfGuard()
    // 10 ms work is inside the 7..12 ms hysteresis band -> holds high.
    for (let now = 100; now <= 5000; now += 100) g.tick(10, now)
    expect(g.getQuality()).toBe('high')

    // Sustained 20 ms work for > 2 s -> steps down one tier to medium.
    for (let now = 5100; now <= 7600; now += 100) g.tick(20, now)
    expect(g.getQuality()).toBe('medium')
    expect(g.getParticleCap()).toBe(300)
    expect(g.getBloomDprFactor()).toBe(0.5)

    // Another sustained 2 s of high work -> low.
    for (let now = 7700; now <= 9800; now += 100) g.tick(20, now)
    expect(g.getQuality()).toBe('low')
    expect(g.getParticleCap()).toBe(150)
    expect(g.getBloomDprFactor()).toBe(0.35)
    expect(g.getTrailLength()).toBe(0.35)
  })

  it('does not downgrade on a single high-work frame', () => {
    const g = new PerfGuard()
    g.tick(100, 100)
    g.tick(2, 200)
    g.tick(2, 300)
    g.tick(2, 400)
    g.tick(2, 500)
    g.tick(2, 600)
    for (let now = 700; now <= 5000; now += 100) g.tick(2, now)
    expect(g.getQuality()).toBe('high')
  })

  it('upgrades back to high after sustained low work time', () => {
    const g = new PerfGuard()
    // Force into low (two step-downs, ~4 s of sustained high work).
    for (let now = 100; now <= 4300; now += 100) g.tick(20, now)
    expect(g.getQuality()).toBe('low')

    // 2 ms work steps back up one tier per hysteresis window -> high.
    for (let now = 4400; now <= 11000; now += 100) g.tick(2, now)
    expect(g.getQuality()).toBe('high')
    expect(g.getParticleCap()).toBe(600)
    expect(g.getBloomDprFactor()).toBe(1)
  })

  it('holds the current quality in the hysteresis band (7-12 ms)', () => {
    const g = new PerfGuard()
    for (let now = 100; now <= 4300; now += 100) g.tick(20, now)
    expect(g.getQuality()).toBe('low')

    // 10 ms is in the band, should hold low indefinitely.
    for (let now = 4400; now <= 12000; now += 100) g.tick(10, now)
    expect(g.getQuality()).toBe('low')
  })

  it('medium quality profile values', () => {
    const g = new PerfGuard()
    g.setQualityForced('medium')
    expect(g.getParticleCap()).toBe(300)
    expect(g.getBloomDprFactor()).toBe(0.5)
    expect(g.getTrailLength()).toBe(0.6)
  })

  it('notifies onChange once per quality step', () => {
    const g = new PerfGuard()
    const changes: string[] = []
    g.setOnChange((q) => changes.push(q))
    for (let now = 100; now <= 4300; now += 100) g.tick(20, now)
    expect(changes).toEqual(['medium', 'low'])
  })
})
