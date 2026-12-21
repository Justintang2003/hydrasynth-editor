import { describe, expect, it } from 'vitest'
import { choicesOf } from '../src/params/display'
import { Patch, param } from '../src/params/patch'
import { cutoffHz, filter1Gain, filter2Gain } from '../src/ui/filterResponse'
import { liveParamValue } from '../src/app/liveMod'
import { fixtureBytes } from './fakeSynth'

const db = (g: number) => 20 * Math.log10(g)

describe('filter response pictures', () => {
  const at = (type: number, reso = 0) => {
    const p = new Patch(fixtureBytes())
    p.set('filter1type', type)
    p.set('filter1cutoff', 512)
    p.set('filter1resonance', reso)
    return { p, fc: cutoffHz(512) }
  }

  it('passes the lows and falls 12 / 24 dB per octave above the cutoff for 2 and 4 poles', () => {
    for (const [type, slope] of [[0, 12], [1, 24]]) {
      const { p, fc } = at(type)
      expect(db(filter1Gain(p, fc / 16))).toBeCloseTo(0, 0)
      const drop = db(filter1Gain(p, fc * 8)) - db(filter1Gain(p, fc * 16))
      expect(drop).toBeCloseTo(slope, 0)
    }
  })

  it('peaks at the cutoff with resonance, and the high-pass types cut the lows', () => {
    const { p, fc } = at(0, 1024)
    expect(db(filter1Gain(p, fc))).toBeGreaterThan(18)
    const hp = at(6)
    expect(db(filter1Gain(hp.p, hp.fc / 16))).toBeLessThan(-40)
  })

  it('draws three formant peaks for Vowel, in the synth’s vowel orders', () => {
    expect(choicesOf(param('filter1vowelorder')).map(([, l]) => l)).toEqual(['AEIOU', 'AIUEO', 'AUIOE', 'AOUIE', 'IOUAE', 'UEAOI', 'IOEAU', 'UIEAO'])
    const { p } = at(10, 512)
    p.set('filter1vowelorder', 0)
    p.set('filter1special', 0)
    expect(filter1Gain(p, 730)).toBeGreaterThan(filter1Gain(p, 450) * 2)
  })

  it('morphs Filter 2 from low-pass through band-pass (or notch) to high-pass', () => {
    const p = new Patch(fixtureBytes())
    p.set('filter2cutoff', 512)
    p.set('filter2resonance', 300)
    p.set('filter2type', 0)
    const fc = cutoffHz(512)
    p.set('filter2morph', 0)
    expect(db(filter2Gain(p, fc / 16))).toBeCloseTo(0, 0)
    p.set('filter2morph', 1024)
    expect(db(filter2Gain(p, fc / 16))).toBeLessThan(-40)
    p.set('filter2type', 1)
    p.set('filter2morph', 512)
    expect(db(filter2Gain(p, fc))).toBeLessThan(-30)
  })

  it('computes clamped effective values from normalized live modulation', () => {
    expect(liveParamValue('filter1cutoff', 512, 0)).toBe(512)
    expect(liveParamValue('filter1cutoff', 512, 0.25)).toBe(768)
    expect(liveParamValue('filter1cutoff', 900, 0.5)).toBe(1024)
    expect(liveParamValue('filter2resonance', 300, -0.75)).toBe(0)
    expect(liveParamValue('filter2morph', 512, 0.125)).toBe(640)
  })

  it('evaluates Filter 1 with cutoff / resonance / formant overrides without mutating the patch', () => {
    const { p, fc } = at(0, 0)
    const base = filter1Gain(p, fc)
    expect(filter1Gain(p, fc, { cutoff: 768 })).toBeGreaterThan(base)
    expect(filter1Gain(p, fc, { resonance: 1024 })).toBeGreaterThan(filter1Gain(p, fc, { resonance: 0 }) * 10)
    expect(p.get('filter1cutoff')).toBe(512)
    expect(p.get('filter1resonance')).toBe(0)

    const { p: vowel } = at(10, 512)
    vowel.set('filter1vowelorder', 0)
    vowel.set('filter1special', 0)
    expect(filter1Gain(vowel, 730, { special: 1024 })).not.toBeCloseTo(filter1Gain(vowel, 730, { special: 0 }), 2)
    expect(filter1Gain(vowel, 2300, { cutoff: 900 })).toBeGreaterThan(filter1Gain(vowel, 2300, { cutoff: 100 }))
    expect(vowel.get('filter1special')).toBe(0)
  })

  it('evaluates Filter 2 with cutoff / resonance / morph overrides', () => {
    const p = new Patch(fixtureBytes())
    p.set('filter2cutoff', 512)
    p.set('filter2resonance', 300)
    p.set('filter2type', 0)
    p.set('filter2morph', 0)
    const fc = cutoffHz(512)
    expect(db(filter2Gain(p, fc / 16, { morph: 1024 }))).toBeLessThan(-40)
    expect(filter2Gain(p, fc, { resonance: 1024 })).toBeGreaterThan(filter2Gain(p, fc, { resonance: 0 }) * 10)
    expect(db(filter2Gain(p, fc * 8, { cutoff: 900 }))).toBeGreaterThan(db(filter2Gain(p, fc * 8, { cutoff: 0 })))
    expect(p.get('filter2morph')).toBe(0)
    expect(p.get('filter2cutoff')).toBe(512)
  })
})
