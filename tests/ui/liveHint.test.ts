import { describe, expect, it, afterEach, vi } from 'vitest'
import {
  LIVE_HINT_STEPS,
  LIVE_HINT_STORAGE_KEY,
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

describe('sequential live hints', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('shows the first hint, then advances when a hand appears', () => {
    vi.stubGlobal('localStorage', fakeStorage())
    const el = fakeEl()
    const hint = new LiveHint(el)
    hint.showIfNeeded()
    expect(hint.isVisible()).toBe(true)
    expect(el.textContent).toBe(LIVE_HINT_STEPS[0])

    hint.notifyHands(0)
    expect(el.textContent).toBe(LIVE_HINT_STEPS[0])
    hint.notifyHands(1)
    expect(el.textContent).toBe(LIVE_HINT_STEPS[1])
    expect(hint.isVisible()).toBe(true)
  })

  it('advances one hint at a time and hides after all steps complete', () => {
    const storage = fakeStorage()
    vi.stubGlobal('localStorage', storage)
    const el = fakeEl()
    const hint = new LiveHint(el)
    hint.showIfNeeded()
    hint.notifyHands(1)
    hint.notifyPluck()
    expect(el.textContent).toBe(LIVE_HINT_STEPS[2])
    hint.notifyStringCreated()
    expect(hint.isVisible()).toBe(false)
    expect(el.hidden).toBe(true)
    expect(storage.getItem(LIVE_HINT_STORAGE_KEY)).toBe('7')

    const againEl = fakeEl()
    const again = new LiveHint(againEl)
    again.showIfNeeded()
    expect(again.isVisible()).toBe(false)
  })

  it('completes steps in any order without sticking on a finished action', () => {
    vi.stubGlobal('localStorage', fakeStorage())
    const el = fakeEl()
    const hint = new LiveHint(el)
    hint.showIfNeeded()
    hint.notifyHands(1)
    hint.notifyStringCreated() // stretch done before any pluck
    expect(el.textContent).toBe(LIVE_HINT_STEPS[1])
    hint.notifyPluck()
    expect(hint.isVisible()).toBe(false)
  })

  it('resumes unfinished steps on the next visit', () => {
    // mask 3 = hands + pluck done, stretch hint still owed.
    vi.stubGlobal('localStorage', fakeStorage({ [LIVE_HINT_STORAGE_KEY]: '3' }))
    const el = fakeEl()
    const hint = new LiveHint(el)
    hint.showIfNeeded()
    expect(hint.isVisible()).toBe(true)
    expect(el.textContent).toBe(LIVE_HINT_STEPS[2])
  })

  it('dismiss() ends the sequence immediately', () => {
    const storage = fakeStorage()
    vi.stubGlobal('localStorage', storage)
    const el = fakeEl()
    const hint = new LiveHint(el)
    hint.showIfNeeded()
    hint.dismiss()
    expect(hint.isVisible()).toBe(false)
    expect(storage.getItem(LIVE_HINT_STORAGE_KEY)).toBe('7')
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
