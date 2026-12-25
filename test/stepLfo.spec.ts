import { describe, expect, it } from 'vitest'
import { interpYAtX } from '../src/app/ModuleDisplay'
import { Patch } from '../src/params/patch'
import { lfoShape } from '../src/ui/shapes'
import { fixtureBytes } from './fakeSynth'

/** Step wave, 1 Hz per step, 4 steps: -1, +1, 0, +1 (y = 0, 1, 0.5, 1). */
function stepPatch(): Patch {
  const p = new Patch(fixtureBytes())
  p.set('lfo1bpmsync', 0)
  p.set('lfo1ratesyncoff', 449) // 1.00 Hz per step
  p.set('lfo1wave', 10) // Step
  p.set('lfo1steps', 4)
  p.set('lfo1step1', 0)
  p.set('lfo1step2', 1024)
  p.set('lfo1step3', 512)
  p.set('lfo1step4', 1024)
  p.set('lfo1phase', 0)
  p.set('lfo1level', 1024)
  p.set('lfo1oneshot', 0)
  p.set('lfo1delaysyncoff', 0)
  p.set('lfo1fadeinsyncoff', 0)
  p.set('lfo1smooth', 0)
  p.set('lfo1quantize', 0)
  return p
}

describe('Step LFO timing', () => {
  it('draws one Rate cycle per step in the Overview graph', () => {
    const shape = lfoShape(stepPatch(), 1)
    expect(shape.window).toBeCloseTo(4) // one full 4-step pass at 1 s per step
    expect(shape.cycles).toBeCloseTo(1, 6)
    // 0.5 s -> step 1 (y 0); 1.5 s -> step 2 (y 1); 2.5 s -> step 3 (y 0.5); 3.5 s -> step 4 (y 1).
    expect(interpYAtX(shape.points, 0.5 / 4)).toBeCloseTo(0)
    expect(interpYAtX(shape.points, 1.5 / 4)).toBeCloseTo(1)
    expect(interpYAtX(shape.points, 2.5 / 4)).toBeCloseTo(0.5)
    expect(interpYAtX(shape.points, 3.5 / 4)).toBeCloseTo(1)
    expect(shape.points.every((q) => Number.isFinite(q.x) && Number.isFinite(q.y))).toBe(true)
  })

  it('runs a Step One-Shot over all steps at one Rate cycle per step', () => {
    const p = stepPatch()
    p.set('lfo1oneshot', 1)
    const shape = lfoShape(p, 1)
    expect(shape.window).toBeCloseTo(8) // 4 steps * 1 s + equal hold
    // 0.5 s -> step 1 (y 0), 1.5 s -> step 2 (y 1), 3.5 s -> step 4 (y 1), 5 s -> returns to step 1.
    expect(lfoShape(p, 1).points.length).toBeGreaterThan(20)
    expect(interpYAtX(shape.points, 0.5 / 8)).toBeCloseTo(0)
    expect(interpYAtX(shape.points, 1.5 / 8)).toBeCloseTo(1)
    expect(interpYAtX(shape.points, 3.5 / 8)).toBeCloseTo(1)
    expect(interpYAtX(shape.points, 5 / 8)).toBeCloseTo(0)
  })
})
