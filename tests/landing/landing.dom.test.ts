// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const engine = {
  isSuspended: true,
  setNotes: vi.fn(),
  resume: vi.fn().mockResolvedValue(undefined),
  playNote: vi.fn(),
}

vi.mock('../../src/audio/audioEngine', () => ({
  getAudioEngine: vi.fn(() => engine),
}))

import { Landing } from '../../src/landing/landing'
import { getAudioEngine } from '../../src/audio/audioEngine'

function pointer(type: string, clientX: number, pointerId = 1): Event {
  const event = new MouseEvent(type, { bubbles: true, clientX })
  Object.defineProperty(event, 'pointerId', { value: pointerId })
  return event
}

function setup(): {
  root: HTMLElement
  landing: Landing
  onLaunch: ReturnType<typeof vi.fn>
  onDemoMode: ReturnType<typeof vi.fn>
} {
  document.body.innerHTML = '<div id="app" data-view="landing"></div>'
  const root = document.getElementById('app')!
  root.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600, x: 0, y: 0, toJSON() {} }) as DOMRect
  const onLaunch = vi.fn()
  const onDemoMode = vi.fn()
  const landing = new Landing(root, { onLaunch, onDemoMode })
  landing.mount()
  return { root, landing, onLaunch, onDemoMode }
}

beforeEach(() => {
  vi.clearAllMocks()
  engine.isSuspended = true
  engine.resume.mockResolvedValue(undefined)
})

afterEach(() => {
  document.body.innerHTML = ''
})

describe('Landing page in a real DOM', () => {
  it('shows the exact copy, 7 strings and both buttons', () => {
    const { root } = setup()
    expect(root.querySelector('h1')?.textContent).toBe('Play strings in the air.')
    expect(root.querySelector('.landing-lede')?.textContent).toBe(
      'HoloHarp uses your camera to follow your hands. Sweep a finger across a string to hear it, or pinch with both hands and pull to make a new one.',
    )
    const buttons = Array.from(root.querySelectorAll('button')).map((b) => b.textContent?.trim())
    expect(buttons).toContain('Open camera')
    expect(buttons).toContain('Play with mouse')
    expect(buttons).toContain('How to play')
    expect(root.querySelectorAll('.landing-string')).toHaveLength(7)
    expect(root.textContent).toContain('Your video stays on your device.')
  })

  it('opens How to play and closes by button, Escape and outside click', () => {
    const { root, landing } = setup()
    const overlay = root.querySelector<HTMLElement>('[data-howto-overlay]')!
    const openBtn = root.querySelector<HTMLElement>('[data-action="how-to"]')!
    const closeBtn = root.querySelector<HTMLElement>('[data-howto-close]')!
    expect(overlay.hidden).toBe(true)

    openBtn.click()
    expect(overlay.hidden).toBe(false)
    expect(landing.isHowToOpen()).toBe(true)
    expect(overlay.textContent).toContain('Pinch thumb and index on both hands and pull apart to make a string.')
    expect(overlay.textContent).toContain('Let go to keep it in place.')
    expect(overlay.textContent).toContain('Sweep a finger across a string to hear it.')

    closeBtn.click()
    expect(overlay.hidden).toBe(true)

    openBtn.click()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(overlay.hidden).toBe(true)
    expect(landing.isHowToOpen()).toBe(false)

    openBtn.click()
    const panel = root.querySelector<HTMLElement>('.howto-panel')!
    panel.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(overlay.hidden).toBe(false)
    overlay.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(overlay.hidden).toBe(true)
  })

  it('does not start audio on mount; first tap unlocks and a crossing plays a note', () => {
    const { root } = setup()
    expect(getAudioEngine).not.toHaveBeenCalled()

    const landingEl = root.querySelector<HTMLElement>('[data-landing]')!
    landingEl.dispatchEvent(pointer('pointerdown', 10))
    expect(getAudioEngine).toHaveBeenCalled()
    expect(engine.setNotes).toHaveBeenCalled()

    // First move seeds the pointer; second crosses the first line (x=100).
    landingEl.dispatchEvent(pointer('pointermove', 90))
    landingEl.dispatchEvent(pointer('pointermove', 110))
    const firstString = root.querySelector<HTMLElement>('[data-string-index="0"]')!
    expect(firstString.classList.contains('is-plucked')).toBe(true)
    expect(engine.playNote).toHaveBeenCalledTimes(1)
  })

  it('uses Play with touch on coarse-pointer screens', () => {
    const prev = window.matchMedia
    window.matchMedia = ((query: string) => ({
      matches: query === '(pointer: coarse)',
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
      onchange: null,
    })) as unknown as typeof window.matchMedia
    const { root } = setup()
    const demoLabel = root.querySelector<HTMLElement>('[data-action="demo"]')!.textContent
    expect(demoLabel).toBe('Play with touch')
    window.matchMedia = prev
  })
})
