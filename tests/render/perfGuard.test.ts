import { describe, it, expect } from 'vitest'
import { PerfGuard } from '../../src/render/perfGuard'

describe('PerfGuard (Phase 6)', () => {
  it('starts at high quality with high particle cap and full bloom DPR', () => {
    const g = new PerfGuard()
    expect(g.getQuality()).toBe('high')
    expect(g.getParticleCap()).toBe(600)
    expect(g.getBloomDprFactor()).toBe(1)
    expect(g.getTrailLength()).toBe(1)
  })

  it('downgrades to medium then low only after sustained low FPS', () => {
    const g = new PerfGuard()
    // 30 fps for well under 2 seconds -> stays high
    for (let now = 100; now <= 1500; now += 100) g.tick(30, now)
    expect(g.getQuality()).toBe('high')

    // Cross the 2 second hysteresis -> steps down one tier to medium
    for (let now = 1600; now <= 2200; now += 100) g.tick(30, now)
    expect(g.getQuality()).toBe('medium')
    expect(g.getParticleCap()).toBe(300)
    expect(g.getBloomDprFactor()).toBe(0.5)

    // Another sustained 2 seconds of low FPS -> low
    for (let now = 2300; now <= 4300; now += 100) g.tick(30, now)
    expect(g.getQuality()).toBe('low')
    expect(g.getParticleCap()).toBe(150)
    expect(g.getBloomDprFactor()).toBe(0.35)
    expect(g.getTrailLength()).toBe(0.35)
  })

  it('does not downgrade on a single low-FPS frame', () => {
    const g = new PerfGuard()
    g.tick(10, 100)
    g.tick(60, 200)
    g.tick(10, 300)
    expect(g.getQuality()).toBe('high')
  })

  it('upgrades back to high after sustained high FPS', () => {
    const g = new PerfGuard()
    // Force into low (two step-downs, ~4 s of sustained low FPS)
    for (let now = 100; now <= 4300; now += 100) g.tick(20, now)
    expect(g.getQuality()).toBe('low')

    // 60 fps steps back up one tier per hysteresis window -> high
    for (let now = 4400; now <= 8400; now += 100) g.tick(60, now)
    expect(g.getQuality()).toBe('high')
    expect(g.getParticleCap()).toBe(600)
    expect(g.getBloomDprFactor()).toBe(1)
  })

  it('holds the current quality in the hysteresis band (45-55 fps)', () => {
    const g = new PerfGuard()
    for (let now = 100; now <= 4300; now += 100) g.tick(20, now)
    expect(g.getQuality()).toBe('low')

    // 50 fps is in the band, should hold low indefinitely
    for (let now = 4400; now <= 8000; now += 100) g.tick(50, now)
    expect(g.getQuality()).toBe('low')
  })

  it('medium quality profile values', () => {
    const g = new PerfGuard()
    g.setQualityForced('medium')
    expect(g.getParticleCap()).toBe(300)
    expect(g.getBloomDprFactor()).toBe(0.5)
    expect(g.getTrailLength()).toBe(0.6)
  })
})
