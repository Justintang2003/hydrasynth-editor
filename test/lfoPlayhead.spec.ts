import { describe, expect, it } from 'vitest'
import { interpYAtX, lfoCursorX } from '../src/app/ModuleDisplay'
import { Patch } from '../src/params/patch'
import { LFO_MAX_CYCLES, lfoRateHz, lfoShape, type Point } from '../src/ui/shapes'
import { fixtureBytes } from './fakeSynth'

// The free Rate dial stores a 0..1024 value; these are the closest raw values to 2, 10 and 40 Hz.
const SPEEDS = [
  { hz: 2, raw: 529 },
  { hz: 10, raw: 713 },
  { hz: 40, raw: 872 },
]

// Hydrasynth wave indices: Sine, Triangle, Saw Up, Step.
const WAVES = [
  { name: 'Saw', value: 2 },
  { name: 'Triangle', value: 1 },
  { name: 'Sine', value: 0 },
  { name: 'Step', value: 10 },
]

function makeLfo(rawRate: number, wave: number): Patch {
  const p = new Patch(fixtureBytes())
  p.set('lfo1bpmsync', 0)
  p.set('lfo1ratesyncoff', rawRate)
  p.set('lfo1phase', 0)
  p.set('lfo1level', 1024)
  p.set('lfo1oneshot', 0)
  p.set('lfo1delaysyncoff', 0)
  p.set('lfo1fadeinsyncoff', 0)
  p.set('lfo1wave', wave)
  p.set('lfo1steps', 4)
  p.set('lfo1smooth', 0)
  return p
}

/** Every midpoint between two consecutive samples must sit exactly on that segment. */
function expectMidpointsOnSegments(pts: Point[]) {
  let checked = 0
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]
    const b = pts[i]
    const dx = b.x - a.x
    if (dx < 1e-9) continue
    const x = (a.x + b.x) / 2
    const expected = a.y + (b.y - a.y) * ((x - a.x) / dx)
    const actual = interpYAtX(pts, x)
    expect(Math.abs(actual - expected)).toBeLessThan(1e-9)
    checked++
  }
  expect(checked).toBeGreaterThan(20)
}

describe('LFO playhead interpolation', () => {
  it('sits exactly on the polyline between samples at 2, 10 and 40 Hz for all waves', () => {
    for (const speed of SPEEDS) {
      for (const wave of WAVES) {
        const p = makeLfo(speed.raw, wave.value)
        expect(Math.abs(lfoRateHz(p, 1) - speed.hz)).toBeLessThan(0.2)
        const shape = lfoShape(p, 1)
        expect(shape.points.length).toBeGreaterThan(10)
        expect(shape.points.every((q) => Number.isFinite(q.x) && Number.isFinite(q.y))).toBe(true)
        expectMidpointsOnSegments(shape.points)
      }
    }
  })

  it('keeps at least 48 samples per cycle for the 16-cycle fast case without NaN', () => {
    for (const wave of WAVES) {
      const shape = lfoShape(makeLfo(872, wave.value), 1)
      expect(shape.cycles).toBe(LFO_MAX_CYCLES)
      expect((shape.points.length - 1) / shape.cycles).toBeGreaterThanOrEqual(48)
      expect(shape.points.length).toBeGreaterThanOrEqual(769)
      expect(shape.points.every((q) => Number.isFinite(q.x) && Number.isFinite(q.y))).toBe(true)
      expectMidpointsOnSegments(shape.points)
    }
  })

  it('maps raw cycles across every drawn cycle at 0.5, 2, 8, 16 and 60 Hz', () => {
    const rates = [
      { hz: 0.5, raw: 369 },
      { hz: 2, raw: 529 },
      { hz: 8, raw: 688 },
      { hz: 16, raw: 767 },
      { hz: 60, raw: 919 },
    ]
    for (const rate of rates) {
      const p = makeLfo(rate.raw, 0) // Sine
      const hz = lfoRateHz(p, 1)
      expect(Math.abs(hz - rate.hz)).toBeLessThan(0.2)
      const shape = lfoShape(p, 1)
      expect(shape.window).toBeCloseTo(2)
      expect(shape.cycles).toBeCloseTo(Math.min(2 * hz, LFO_MAX_CYCLES), 6)
      for (const t of [0.137, 0.731, 1.9, 3.33]) {
        const rawCycles = t * hz
        const cursorX = lfoCursorX(shape, { oneShot: false, running: true, elapsed: t, delay: 0, rawCycles })
        const wrapped = ((rawCycles % shape.cycles) + shape.cycles) % shape.cycles
        expect(cursorX).toBeCloseTo(shape.delayX + (wrapped / shape.cycles) * (1 - shape.delayX), 12)
        const cursorY = interpYAtX(shape.points, cursorX)
        const expectedY = 0.5 + 0.5 * Math.sin(2 * Math.PI * wrapped)
        expect(Math.abs(cursorY - expectedY)).toBeLessThan(0.0025)
      }
    }
  })

  it('advances one drawn cycle per real cycle instead of sweeping every cycle in 0..1 phase', () => {
    const p = makeLfo(529, 0) // ~2 Hz: 4 cycles drawn in the 2 s picture
    const hz = lfoRateHz(p, 1)
    const shape = lfoShape(p, 1)
    const rawCycles = 1.25
    const x = lfoCursorX(shape, { oneShot: false, running: true, elapsed: rawCycles / hz, delay: 0, rawCycles })
    expect(x).toBeCloseTo((1.25 % shape.cycles) / shape.cycles, 12)
    expect(x).not.toBeCloseTo(0.25 / shape.cycles, 3)
  })

  it('keeps cycle mapping stable for huge continuous cycle counts (Float64 path)', () => {
    const shape = lfoShape(makeLfo(688, 0), 1)
    const base = 1e9
    const xa = lfoCursorX(shape, { oneShot: false, running: true, elapsed: 0, delay: 0, rawCycles: base + 0.25 })
    const xb = lfoCursorX(shape, {
      oneShot: false,
      running: true,
      elapsed: 0,
      delay: 0,
      rawCycles: base + shape.cycles + 0.25,
    })
    expect(xa).toBeCloseTo(0.25 / shape.cycles, 5)
    expect(Math.abs(xa - xb)).toBeLessThan(1e-6)
  })

  it('keeps Delay and One-Shot cursor boundaries continuous', () => {
    const p = makeLfo(449, 0)
    p.set('lfo1bpmsync', 1)
    p.set('lfo1ratesyncon', 10) // 1/2 = 1 s
    p.set('lfo1delaysyncon', 17) // 1/2 = 1 s delay
    p.set('lfo1fadeinsyncon', 14) // 1/4 = 0.5 s fade in
    const shape = lfoShape(p, 1)
    expect(shape.delayX).toBeCloseTo(0.4)
    expect(shape.cycles).toBeCloseTo(1.5)
    const live = { oneShot: false, running: true, elapsed: 0, delay: 1, rawCycles: 0 }
    expect(lfoCursorX(shape, { ...live, running: false, elapsed: 0.5 })).toBe(0)
    expect(lfoCursorX(shape, { ...live, elapsed: 0.5 })).toBeCloseTo((0.5 / 1) * shape.delayX, 12)
    expect(lfoCursorX(shape, { ...live, elapsed: 1 })).toBeCloseTo(shape.delayX, 12)
    expect(lfoCursorX(shape, { ...live, elapsed: 1.25, rawCycles: 0.25 })).toBeCloseTo(
      shape.delayX + (0.25 / shape.cycles) * (1 - shape.delayX),
      12,
    )

    p.set('lfo1oneshot', 1)
    const once = lfoShape(p, 1)
    expect(lfoCursorX(once, { oneShot: true, running: true, elapsed: 0, delay: 1, rawCycles: 0 })).toBe(0)
    expect(lfoCursorX(once, { oneShot: true, running: true, elapsed: once.window / 2, delay: 1, rawCycles: 0 })).toBeCloseTo(0.5, 12)
    expect(lfoCursorX(once, { oneShot: true, running: true, elapsed: once.window, delay: 1, rawCycles: 0 })).toBe(1)
    expect(lfoCursorX(once, { oneShot: true, running: true, elapsed: once.window * 2, delay: 1, rawCycles: 0 })).toBe(1)
  })

  it('clamps outside the curve and takes the right-hand point on a vertical segment', () => {
    const pts: Point[] = [
      { x: 0, y: 0 },
      { x: 0.5, y: 1 },
      { x: 0.5, y: 0 },
      { x: 1, y: 1 },
    ]
    expect(interpYAtX(pts, -1)).toBe(0)
    expect(interpYAtX(pts, 2)).toBe(1)
    expect(interpYAtX(pts, 0.25)).toBeCloseTo(0.5, 12)
    expect(interpYAtX(pts, 0.75)).toBeCloseTo(0.5, 12)
    expect(interpYAtX(pts, 0.5)).toBe(0)
    expect(interpYAtX([], 0.5)).toBe(0)
    expect(interpYAtX([{ x: 0.5, y: 0.25 }], 0)).toBe(0.25)
  })
})
