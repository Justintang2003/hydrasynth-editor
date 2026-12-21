import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  MOD_HOVER_DELAY_MS,
  clearModHover,
  clearModHoverDestination,
  clearModHoverSource,
  getModHover,
  setModHoverDestination,
  setModHoverSource,
  subscribeModHover,
} from '../src/app/modHover'

afterEach(() => {
  clearModHover()
  vi.useRealTimers()
})

describe('modulation hover delay', () => {
  it('waits 550 ms before highlighting, then clears on leave', () => {
    vi.useFakeTimers()
    const changes: number[] = []
    const off = subscribeModHover(() => changes.push(1))
    setModHoverSource('matrix:1')
    expect(getModHover().source).toBeNull()
    vi.advanceTimersByTime(MOD_HOVER_DELAY_MS - 1)
    expect(getModHover().source).toBeNull()
    vi.advanceTimersByTime(1)
    expect(getModHover().source).toBe('matrix:1')
    clearModHoverSource('matrix:1')
    expect(getModHover().source).toBeNull()
    expect(changes).toHaveLength(2)
    off()
  })

  it('cancels a pending highlight when the pointer leaves early, and delays destinations too', () => {
    vi.useFakeTimers()
    setModHoverSource('macro:2')
    vi.advanceTimersByTime(400)
    clearModHoverSource('macro:2')
    vi.advanceTimersByTime(300)
    expect(getModHover().source).toBeNull()

    setModHoverDestination('filter1cutoff')
    vi.advanceTimersByTime(500)
    expect(getModHover().destination).toBeNull()
    vi.advanceTimersByTime(50)
    expect(getModHover().destination).toBe('filter1cutoff')
    clearModHoverDestination('filter1cutoff')
    expect(getModHover().destination).toBeNull()
  })
})
