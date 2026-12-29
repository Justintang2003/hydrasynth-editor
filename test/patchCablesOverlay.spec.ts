import { describe, expect, it } from 'vitest'
import { Patch } from '../src/params/patch'
import { destinationOf } from '../src/ui/modDestinations'
import { cableCurve, cableLayoutsEqual, cablePath, computeCables, type CableLayout } from '../src/app/PatchCablesOverlay'
import { fixtureBytes } from './fakeSynth'

function fixturePatch(): Patch {
  const p = new Patch(fixtureBytes())
  for (let r = 1; r <= 32; r++) {
    p.set(`modmatrix${r}modsource`, 0)
    p.set(`modmatrix${r}modtarget`, 0)
    p.set(`modmatrix${r}depth`, 512)
  }
  for (let m = 1; m <= 8; m++) for (let s = 1; s <= 8; s++) p.set(`macro${m}target${s}`, 0)
  p.set('modmatrix1modsource', 6) // LFO 1
  p.set('modmatrix1modtarget', destinationOf('osc1semi')!)
  p.set('modmatrix1depth', 1024) // +1.0 normalized
  return p
}

function fixtureRoot() {
  const srcEl = {
    dataset: { modSource: 'matrix:6' },
    getBoundingClientRect: () => ({ left: 40, top: 40, width: 80, height: 40 }),
    closest: () => null,
  }
  const dstEl = {
    dataset: { param: 'osc1semi' },
    getBoundingClientRect: () => ({ left: 300, top: 120, width: 40, height: 40 }),
    querySelector: () => null,
  }
  return {
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1440, height: 962 }),
    querySelectorAll: (sel: string) => (sel.includes('data-mod-source') ? [srcEl] : [dstEl]),
  } as unknown as HTMLElement
}

function pathNumbers(d: string): number[] {
  return [...d.matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]))
}

describe('PatchCablesOverlay geometry', () => {
  it('computes one finite bounded cable from the fixture patch', () => {
    const layout = computeCables(fixtureRoot(), fixturePatch(), new Set(['modulation', 'macros', 'expression']))
    expect(layout.width).toBe(1440)
    expect(layout.height).toBe(962)
    expect(layout.cables.map((c) => c.id)).toEqual(['mx:1:osc1semi'])
    const c = layout.cables[0]
    expect(c.kind).toBe('matrix')
    expect(c.sourceToken).toBe('matrix:6')
    expect(c.destKey).toBe('osc1semi')
    expect(c.norm).toBe(1)
    for (const v of [c.x1, c.y1, c.x2, c.y2, c.spread]) expect(Number.isFinite(v)).toBe(true)
    expect(c.x1).toBeGreaterThanOrEqual(0)
    expect(c.x1).toBeLessThanOrEqual(layout.width)
    expect(c.y1).toBeGreaterThanOrEqual(0)
    expect(c.y1).toBeLessThanOrEqual(layout.height)
    expect(c.x2).toBeGreaterThanOrEqual(0)
    expect(c.x2).toBeLessThanOrEqual(layout.width)
    expect(c.y2).toBeGreaterThanOrEqual(0)
    expect(c.y2).toBeLessThanOrEqual(layout.height)
    const d = cablePath(c, layout.width, layout.height)
    expect(d).toMatch(/^M /)
    const nums = pathNumbers(d)
    expect(nums).toHaveLength(8)
    expect(nums.every(Number.isFinite)).toBe(true)
    nums.forEach((n, i) => {
      if (i % 2 === 0) expect(n).toBeGreaterThanOrEqual(0), expect(n).toBeLessThanOrEqual(layout.width)
      else expect(n).toBeGreaterThanOrEqual(0), expect(n).toBeLessThanOrEqual(layout.height)
    })
  })

  it('clamps endpoints and droop/control points inside the Overview box', () => {
    const curve = cableCurve({ x1: -20, y1: 955, x2: 1435, y2: 1000, spread: 6 }, 1440, 962)
    for (const v of [curve.x1, curve.c1x, curve.c2x, curve.x2]) {
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThanOrEqual(1440)
    }
    for (const v of [curve.y1, curve.c1y, curve.c2y, curve.y2]) {
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThanOrEqual(962)
    }
    expect(curve.x1).toBe(0)
    expect(curve.y2).toBe(962)
    const d = cablePath({ x1: 5, y1: 955, x2: 1435, y2: 950, spread: 6 }, 1440, 962)
    const nums = pathNumbers(d)
    expect(nums).toHaveLength(8)
    nums.forEach((n, i) => {
      if (i % 2 === 0) expect(n).toBeGreaterThanOrEqual(0), expect(n).toBeLessThanOrEqual(1440)
      else expect(n).toBeGreaterThanOrEqual(0), expect(n).toBeLessThanOrEqual(962)
    })
  })

  it('ignores sub-pixel remeasure jitter but detects real layout changes', () => {
    const base = computeCables(fixtureRoot(), fixturePatch(), new Set(['modulation', 'macros', 'expression']))
    const clone: CableLayout = { ...base, cables: base.cables.map((c) => ({ ...c })) }
    expect(cableLayoutsEqual(base, clone)).toBe(true)
    clone.cables[0].x1 += 0.3
    clone.cables[0].y2 -= 0.4
    clone.width += 0.4
    expect(cableLayoutsEqual(base, clone)).toBe(true)
    clone.cables[0].x1 += 0.4 // total 0.7px
    expect(cableLayoutsEqual(base, clone)).toBe(false)
    const colorChanged = { ...base, cables: base.cables.map((c, i) => (i === 0 ? { ...c, color: '#fff' } : c)) }
    expect(cableLayoutsEqual(base, colorChanged)).toBe(false)
    const normChanged = { ...base, cables: base.cables.map((c, i) => (i === 0 ? { ...c, norm: c.norm - 0.01 } : c)) }
    expect(cableLayoutsEqual(base, normChanged)).toBe(false)
    const dropped = { ...base, cables: base.cables.slice(1) }
    expect(cableLayoutsEqual(base, dropped)).toBe(false)
  })
})
