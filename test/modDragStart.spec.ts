import { describe, expect, it } from 'vitest'
import { PLAIN_DRAG_THRESHOLD_PX, isPlainDragThresholdPassed, resolveDragSource, type DragSource } from '../src/app/modDrag'

describe('mod-source plain drag helpers', () => {
  const lfo: DragSource = {
    kind: 'matrix',
    id: 6,
    label: 'LFO 1',
    shifted: { id: 11, label: 'LFO 1 Unipolar' },
  }

  it('waits for 5px of pointer movement before starting a plain title drag', () => {
    expect(PLAIN_DRAG_THRESHOLD_PX).toBe(5)
    expect(isPlainDragThresholdPassed(10, 10, 12, 13)).toBe(false) // 3.6px
    expect(isPlainDragThresholdPassed(10, 10, 14, 13)).toBe(true) // exactly 5px (>=)
    expect(isPlainDragThresholdPassed(10, 10, 12, 11)).toBe(false)
  })

  it('resolves Shift+plain drag to the LFO Unipolar source, otherwise the original source', () => {
    expect(resolveDragSource(lfo, true)).toEqual({ kind: 'matrix', id: 11, label: 'LFO 1 Unipolar' })
    expect(resolveDragSource(lfo, false)).toBe(lfo)
    const env: DragSource = { kind: 'matrix', id: 1, label: 'Env 1' }
    expect(resolveDragSource(env, true)).toBe(env)
  })
})
