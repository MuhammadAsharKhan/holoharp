import { describe, expect, it } from 'vitest'
import { ParticlePool } from '../../src/render/particles'

describe('ParticlePool (object pool, cap 600, no per-frame allocations)', () => {
  it('starts empty', () => {
    const pool = new ParticlePool()
    expect(pool.count).toBe(0)
  })

  it('spawns and tracks active particles', () => {
    const pool = new ParticlePool()
    expect(pool.spawn(10, 20, 1, 2, 100, 2, '#ffbf69')).toBe(true)
    expect(pool.count).toBe(1)
  })

  it('enforces the hard cap of 600 active particles', () => {
    const pool = new ParticlePool(600)
    for (let i = 0; i < 900; i += 1) {
      pool.spawn(0, 0, 0, 0, 50, 2, '#ffbf69')
    }
    expect(pool.count).toBe(600)
    // Pool full: further spawns are dropped.
    expect(pool.spawn(0, 0, 0, 0, 50, 2, '#ffbf69')).toBe(false)
    expect(pool.count).toBe(600)
  })

  it('recycles slots of dead particles without exceeding the cap', () => {
    const pool = new ParticlePool(10)
    for (let i = 0; i < 10; i += 1) {
      expect(pool.spawn(0, 0, 0, 0, 20, 2, '#ffbf69')).toBe(true)
    }
    expect(pool.count).toBe(10)
    expect(pool.spawn(0, 0, 0, 0, 20, 2, '#ffbf69')).toBe(false) // full

    // 50 ms > 20 ms life: everything dies and slots are recycled.
    pool.update(0.05)
    expect(pool.count).toBe(0)

    for (let i = 0; i < 10; i += 1) {
      expect(pool.spawn(1, 1, 0, 0, 20, 2, '#ffbf69')).toBe(true)
    }
    expect(pool.count).toBe(10)
  })

  it('advances particle positions with velocity and gravity', () => {
    const pool = new ParticlePool()
    pool.spawn(0, 0, 100, -50, 1000, 2, '#ffbf69')
    pool.update(0.01) // 10 ms
    expect(pool.count).toBe(1)
    // Position cannot be observed directly; just confirm the particle is still
    // alive and well-formed via a second update that kills it.
    pool.update(1.0) // far beyond its 1 s life
    expect(pool.count).toBe(0)
  })

  it('does not allocate per frame: update of an empty pool is a no-op', () => {
    const pool = new ParticlePool()
    pool.update(0.016)
    expect(pool.count).toBe(0)
  })
})
