import { describe, expect, it, afterEach, vi } from 'vitest'
import {
  LIVE_HINT_STORAGE_KEY,
  LIVE_HINT_TEXT,
  LiveHint,
} from '../../src/ui/liveHint'

function fakeStorage(initial: Record<string, string> = {}): Storage {
  const store: Record<string, string> = { ...initial }
  return {
    getItem: (k: string): string | null => (k in store ? store[k]! : null),
    setItem: (k: string, v: string): void => {
      store[k] = v
    },
    removeItem: (k: string): void => {
      delete store[k]
    },
    clear: (): void => {
      Object.keys(store).forEach((k) => delete store[k])
    },
    get length(): number {
      return Object.keys(store).length
    },
    key: (): string | null => null,
  }
}

function fakeEl(): HTMLElement {
  return { hidden: true, textContent: '' } as unknown as HTMLElement
}

describe('live first-time hint', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('shows the one-line hint for a first-time player', () => {
    vi.stubGlobal('localStorage', fakeStorage())
    const el = fakeEl()
    const hint = new LiveHint(el)
    hint.showIfNeeded()
    expect(hint.isVisible()).toBe(true)
    expect(el.textContent).toBe(LIVE_HINT_TEXT)
    expect(el.textContent).toBe('Sweep your hand across a string')
  })

  it('hides after the first pluck and stays hidden on the next visit', () => {
    const storage = fakeStorage()
    vi.stubGlobal('localStorage', storage)
    const el = fakeEl()
    const hint = new LiveHint(el)
    hint.showIfNeeded()
    hint.dismiss()
    expect(hint.isVisible()).toBe(false)
    expect(storage.getItem(LIVE_HINT_STORAGE_KEY)).toBe('1')

    const againEl = fakeEl()
    const again = new LiveHint(againEl)
    again.showIfNeeded()
    expect(again.isVisible()).toBe(false)
  })

  it('still works when localStorage throws', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    })
    const el = fakeEl()
    const hint = new LiveHint(el)
    hint.showIfNeeded()
    expect(hint.isVisible()).toBe(true)
    expect(() => hint.dismiss()).not.toThrow()
    expect(hint.isVisible()).toBe(false)
  })
})
