import { describe, expect, it } from 'vitest'
import { Patch } from '../src/params/patch'
import {
  LFO_MAX_CYCLES,
  LFO_WINDOW,
  curveAt,
  displayedSeconds,
  envelopeShape,
  lfoAt,
  lfoDelaySeconds,
  lfoFadeSeconds,
  lfoRateHz,
  lfoShape,
  setDrawBpm,
  type Point,
} from '../src/ui/shapes'
import { fixtureBytes } from './fakeSynth'

describe('shapes for the display', () => {
  it('reads displayed times in seconds, synced ones at 120 BPM', () => {
    expect(displayedSeconds('0ms')).toBe(0)
    expect(displayedSeconds('448ms')).toBeCloseTo(0.448)
    expect(displayedSeconds('2.17s')).toBeCloseTo(2.17)
    expect(displayedSeconds('1/4')).toBeCloseTo(0.5)
    expect(displayedSeconds('1/4 D')).toBeCloseTo(0.75)
    expect(displayedSeconds('1/4 T')).toBeCloseTo(1 / 3)
    expect(displayedSeconds('2')).toBeCloseTo(4)
  })

  it('bends curves between a slow and a fast start, linear at 64', () => {
    expect(curveAt(0.5, 64)).toBeCloseTo(0.5)
    for (const c of [0, 128]) {
      expect(curveAt(0, c)).toBeCloseTo(0)
      expect(curveAt(1, c)).toBeCloseTo(1)
    }
    expect(curveAt(0.25, 128)).toBeGreaterThan(0.5)
    expect(curveAt(0.25, 0)).toBeLessThan(0.1)
  })

  it('draws an envelope from 0 up to 1, through the sustain, back to 0', () => {
    const p = new Patch(fixtureBytes())
    p.set('env1bpmsync', 0)
    p.set('env1attacksyncoff', 500)
    p.set('env1sustain', 512)
    const { points, sustain, marks } = envelopeShape(p, 1)
    expect(sustain).toBeCloseTo(0.5)
    expect(points[0]).toEqual({ x: 0, y: 0 })
    expect(points.at(-1)!.y).toBeCloseTo(0)
    expect(points.at(-1)!.x).toBeCloseTo(marks[6])
    expect(marks[6]).toBeLessThanOrEqual(1 + 1e-9)
    expect(Math.max(...points.map((q) => q.y))).toBeCloseTo(1)
    for (let i = 1; i < points.length; i++) expect(points[i].x).toBeGreaterThanOrEqual(points[i - 1].x - 1e-9)
  })

  it('draws 0 ms stages as near-vertical edges, not stretched ramps (the Init patch)', () => {
    const p = new Patch(fixtureBytes())
    p.set('env1bpmsync', 0)
    for (const k of ['delay', 'attack', 'hold', 'decay', 'release']) p.set(`env1${k}syncoff`, 0)
    p.set('env1sustain', 1024)
    const { marks } = envelopeShape(p, 1)
    expect(marks[2] - marks[1]).toBeLessThan(0.05) // attack
    expect(marks[6] - marks[5]).toBeLessThan(0.05) // release
    expect(marks[6]).toBeLessThan(0.35) // the whole envelope is short
  })

  it('compresses a long envelope to fit, keeping short stages visible', () => {
    const p = new Patch(fixtureBytes())
    p.set('env1bpmsync', 0)
    p.set('env1attacksyncoff', 100)
    p.set('env1decaysyncoff', 1024)
    p.set('env1releasesyncoff', 1024)
    const { marks } = envelopeShape(p, 1)
    expect(marks[6]).toBeCloseTo(1)
    expect(marks[2] - marks[1]).toBeGreaterThan(0.03)
  })

  it('draws LFO waves with their phase, and Step waves from the steps', () => {
    const p = new Patch(fixtureBytes())
    p.set('lfo1wave', 0)
    p.set('lfo1phase', 0)
    expect(lfoAt(p, 1, 0.25)).toBeCloseTo(1)
    p.set('lfo1phase', 90)
    expect(lfoAt(p, 1, 0)).toBeCloseTo(1)
    p.set('lfo1wave', 10)
    p.set('lfo1phase', 0)
    p.set('lfo1steps', 4)
    p.set('lfo1smooth', 0)
    p.set('lfo1step2', 1024)
    expect(lfoAt(p, 1, 0.3)).toBeCloseTo(1)
  })

  /** An LFO 1 at 1.00 Hz, sine, phase 0, full level, no delay / fade / one-shot. */
  const lfo = () => {
    const p = new Patch(fixtureBytes())
    p.set('lfo1bpmsync', 0)
    p.set('lfo1wave', 0)
    p.set('lfo1phase', 0)
    p.set('lfo1level', 1024)
    p.set('lfo1oneshot', 0)
    p.set('lfo1delaysyncoff', 0)
    p.set('lfo1delaysyncon', 0)
    p.set('lfo1fadeinsyncoff', 0)
    p.set('lfo1fadeinsyncon', 0)
    p.set('lfo1ratesyncoff', 449) // 1.00 Hz
    return p
  }
  /** Peaks of a full-level sine picture (one per cycle). */
  const peaks = (pts: Point[]) =>
    pts.filter((q, i) => i > 0 && i < pts.length - 1 && q.y > 0.9 && q.y >= pts[i + 1].y && q.y > pts[i - 1].y).length
  // Evaluate the drawn polyline (connected vertices), not the nearest vertex: at 96+ samples
  // the visual curve is accurate even though a single nearest sample can be off by ~0.02.
  const yAt = (pts: Point[], x: number) => {
    if (!pts.length) return 0
    if (x <= pts[0].x) return pts[0].y
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]
      const b = pts[i]
      if (x > b.x) continue
      const dx = b.x - a.x
      if (dx < 1e-9) return b.y
      return a.y + (b.y - a.y) * ((x - a.x) / dx)
    }
    return pts[pts.length - 1].y
  }

  it('reads LFO Rate in Hz from free values and BPM-synced divisions', () => {
    const p = lfo()
    expect(lfoRateHz(p, 1)).toBeCloseTo(1)
    p.set('lfo1ratesyncoff', 0) // 0.02 Hz
    expect(lfoRateHz(p, 1)).toBeCloseTo(0.02)
    p.set('lfo1ratesyncoff', 608) // 4.00 Hz
    expect(lfoRateHz(p, 1)).toBeCloseTo(4)
    p.set('lfo1ratesyncoff', 1024) // 150.00 Hz
    expect(lfoRateHz(p, 1)).toBeCloseTo(150)
    p.set('lfo1bpmsync', 1)
    p.set('lfo1ratesyncon', 13) // 1/4 = 0.5 s at 120 BPM
    expect(lfoRateHz(p, 1)).toBeCloseTo(2)
    p.set('lfo1ratesyncon', 7) // 1/1 = 2 s
    expect(lfoRateHz(p, 1)).toBeCloseTo(0.5)
    p.set('lfo1ratesyncon', 6) // 1/1 D = 3 s
    expect(lfoRateHz(p, 1)).toBeCloseTo(1 / 3)
    p.set('lfo1ratesyncon', 0) // plain numbers at the fast end: 64 cycles per whole note
    expect(lfoRateHz(p, 1)).toBeCloseTo(32)
    p.set('lfo1ratesyncon', 5) // 8 cycles per whole note = 4 Hz
    expect(lfoRateHz(p, 1)).toBeCloseTo(4)
    p.set('lfo1ratesyncon', 26) // 1/64 T
    expect(lfoRateHz(p, 1)).toBeCloseTo(48)
  })

  it('reads LFO Delay and Fade In in seconds, synced or free', () => {
    const p = lfo()
    p.set('lfo1delaysyncoff', 64) // 448 ms
    expect(lfoDelaySeconds(p, 1)).toBeCloseTo(0.448)
    p.set('lfo1delaysyncoff', 127) // 32 s
    expect(lfoDelaySeconds(p, 1)).toBeCloseTo(32)
    p.set('lfo1fadeinsyncoff', 127) // 5943 ms, shown without a unit
    expect(lfoFadeSeconds(p, 1)).toBeCloseTo(5.943)
    p.set('lfo1fadeinsyncoff', 2) // 45 ms
    expect(lfoFadeSeconds(p, 1)).toBeCloseTo(0.045)
    p.set('lfo1bpmsync', 1)
    p.set('lfo1delaysyncon', 14) // 1/4 = 0.5 s
    p.set('lfo1fadeinsyncon', 19) // 1/2 D = 1.5 s
    expect(lfoDelaySeconds(p, 1)).toBeCloseTo(0.5)
    expect(lfoFadeSeconds(p, 1)).toBeCloseTo(1.5)
    p.set('lfo1delaysyncon', 22) // 8 bars = 16 s
    expect(lfoDelaySeconds(p, 1)).toBeCloseTo(16)
  })

  it('draws the LFO over a 2 s window at its Rate, with 1..16 cycles', () => {
    const p = lfo()
    const base = lfoShape(p, 1)
    expect(base.window).toBeCloseTo(LFO_WINDOW)
    expect(base.cycles).toBeCloseTo(2)
    expect(peaks(base.points)).toBe(2)
    p.set('lfo1ratesyncoff', 608) // 4 Hz: 8 cycles in the same window
    const fast = lfoShape(p, 1)
    expect(fast.window).toBeCloseTo(2)
    expect(fast.cycles).toBeCloseTo(8)
    expect(peaks(fast.points)).toBe(8)
    expect(fast.points.length).toBeGreaterThan(base.points.length)
    p.set('lfo1ratesyncoff', 1024) // 150 Hz: capped so it stays readable
    expect(lfoShape(p, 1).cycles).toBe(LFO_MAX_CYCLES)
    p.set('lfo1ratesyncoff', 262) // 0.20 Hz: the window widens to show one whole cycle
    const slow = lfoShape(p, 1)
    expect(slow.window).toBeCloseTo(5)
    expect(slow.cycles).toBeCloseTo(1)
    expect(peaks(slow.points)).toBe(1)
    p.set('lfo1ratesyncoff', 449)
    p.set('lfo1bpmsync', 1)
    p.set('lfo1ratesyncon', 13) // 1/4 = 2 Hz: 4 cycles
    expect(lfoShape(p, 1).cycles).toBeCloseTo(4)
  })

  it('draws LFO Delay flat, Fade In as a ramp, then Level-scaled cycles', () => {
    const p = lfo()
    p.set('lfo1bpmsync', 1)
    p.set('lfo1ratesyncon', 10) // 1/2 = 1 s
    p.set('lfo1delaysyncon', 17) // 1/2 = 1 s delay
    p.set('lfo1fadeinsyncon', 14) // 1/4 = 0.5 s fade in
    const shape = lfoShape(p, 1)
    expect(shape.window).toBeCloseTo(2.5) // delay + fade + one cycle
    expect(shape.delayX).toBeCloseTo(0.4)
    expect(shape.fadeX).toBeCloseTo(0.6)
    expect(shape.cycles).toBeCloseTo(1.5)
    expect(shape.points.filter((q) => q.x < 0.4).every((q) => q.y === 0.5)).toBe(true)
    // Half-way up the fade the wave is at half level: 0.5 + 0.5 * 0.5 * sin(90°) = 0.75.
    expect(yAt(shape.points, 0.5)).toBeCloseTo(0.75, 2)
    // Fully faded in, 0.9 cycles along: a full-amplitude sine.
    expect(yAt(shape.points, 0.76)).toBeCloseTo(0.5 + 0.5 * Math.sin(2 * Math.PI * 0.9), 2)
    p.set('lfo1level', 512) // Level 50%
    expect(yAt(lfoShape(p, 1).points, 0.76)).toBeCloseTo(0.5 + 0.25 * Math.sin(2 * Math.PI * 0.9), 2)
  })

  it('shifts the LFO picture with Phase, marking the starting value', () => {
    const p = lfo()
    expect(lfoShape(p, 1).start).toEqual({ x: 0, y: expect.closeTo(0.5, 3) })
    p.set('lfo1phase', 90)
    expect(lfoShape(p, 1).start.y).toBeCloseTo(1)
    p.set('lfo1phase', 270)
    expect(lfoShape(p, 1).start.y).toBeCloseTo(0)
  })

  it('draws One-Shot as one cycle, then returns to the initial value', () => {
    const p = lfo()
    p.set('lfo1wave', 2) // Saw Up: -1 up to +1 over one cycle
    const loop = lfoShape(p, 1)
    expect(loop.cycles).toBeCloseTo(2)
    expect(Math.min(...loop.points.map((q) => q.y))).toBeLessThan(0.05)
    p.set('lfo1oneshot', 1) // On
    const once = lfoShape(p, 1)
    expect(once.oneShot).toBe(true)
    expect(once.cycles).toBe(1)
    expect(once.window).toBeCloseTo(2)
    expect(once.points.filter((q) => q.x > 0.5001).every((q) => q.y < 0.01)).toBe(true) // returned to initial -1
    expect(once.points.some((q) => q.x <= 0.5 && q.y > 0.95)).toBe(true) // the single cycle reaches +1
    p.set('lfo1ratesyncoff', 608) // 4 Hz: one cycle plus an equal hold, 0.5 s
    expect(lfoShape(p, 1).window).toBeCloseTo(0.5)
    p.set('lfo1oneshot', 2) // Step
    expect(lfoShape(p, 1).oneShot).toBe(true)
  })

  it('quantizes LFO output into discrete staircase levels', () => {
    const p = lfo()
    p.set('lfo1wave', 2) // Saw Up
    p.set('lfo1quantize', 8) // 3 levels: -1, 0, +1 -> y in {0, 0.5, 1}
    const q3 = lfoShape(p, 1)
    const ys3 = q3.points.map((pt) => Number(pt.y.toFixed(2)))
    expect(ys3.every((y) => y === 0 || y === 0.5 || y === 1)).toBe(true)
    expect(new Set(ys3).size).toBe(3)
    p.set('lfo1quantize', 7) // 5 levels: y in {0, 0.25, 0.5, 0.75, 1}
    const q5 = lfoShape(p, 1)
    const ys5 = q5.points.map((pt) => Number(pt.y.toFixed(2)))
    expect(new Set(ys5).size).toBe(5)
  })

  it('uses the live transport BPM for synced times and LFO rate', () => {
    const p = lfo()
    p.set('lfo1bpmsync', 1)
    p.set('lfo1ratesyncon', 13) // 1/4 note
    setDrawBpm(60)
    expect(displayedSeconds('1/4')).toBeCloseTo(1)
    expect(lfoRateHz(p, 1)).toBeCloseTo(1)
    setDrawBpm(120)
    expect(displayedSeconds('1/4')).toBeCloseTo(0.5)
    expect(lfoRateHz(p, 1)).toBeCloseTo(2)
    setDrawBpm(120)
  })
})
