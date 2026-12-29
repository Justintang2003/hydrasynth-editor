import { describe, expect, it } from 'vitest'
import { computeLayerArcRange, isBipolarMatrixSource } from '../src/ui/modDestinations'

describe('modulation dial outer arc range', () => {
  it('classifies matrix sources: LFO 1–5 bipolar, LFO Unipolar / Env / CC unipolar', () => {
    for (let id = 6; id <= 10; id++) expect(isBipolarMatrixSource(id), `LFO ${id - 5}`).toBe(true)
    for (let id = 11; id <= 15; id++) expect(isBipolarMatrixSource(id), `LFO ${id - 10} Unipolar`).toBe(false)
    for (let id = 1; id <= 5; id++) expect(isBipolarMatrixSource(id), `Env ${id}`).toBe(false)
    expect(isBipolarMatrixSource(0)).toBe(false)
    expect(isBipolarMatrixSource(18)).toBe(true) // Keytrack
    expect(isBipolarMatrixSource(21)).toBe(true) // Pitch Wheel
    expect(isBipolarMatrixSource(22)).toBe(false) // Mod Wheel
    expect(isBipolarMatrixSource(30)).toBe(true) // MPE-X
    expect(isBipolarMatrixSource(32)).toBe(true) // MPE-Y Relative
    expect(isBipolarMatrixSource(35)).toBe(false) // CC 0
  })

  it('bipolar LFO with positive depth extends symmetrically both ways', () => {
    expect(computeLayerArcRange([{ norm: 0.5, bipolar: true }])).toEqual({ posNorm: 0.5, negNorm: -0.5 })
  })

  it('bipolar LFO with negative depth also extends symmetrically both ways', () => {
    expect(computeLayerArcRange([{ norm: -0.4, bipolar: true }])).toEqual({ posNorm: 0.4, negNorm: -0.4 })
  })

  it('unipolar LFO / Env keep the depth sign (one-sided) for positive and negative depth', () => {
    expect(computeLayerArcRange([{ norm: 0.35, bipolar: false }])).toEqual({ posNorm: 0.35, negNorm: 0 })
    expect(computeLayerArcRange([{ norm: -0.35, bipolar: false }])).toEqual({ posNorm: 0, negNorm: -0.35 })
  })

  it('mixes bipolar LFO and positive Env, summing and clamping to [-1, 1]', () => {
    expect(computeLayerArcRange([{ norm: 0.4, bipolar: true }, { norm: 0.3, bipolar: false }])).toEqual({
      posNorm: 0.7,
      negNorm: -0.4,
    })
    expect(computeLayerArcRange([{ norm: 0.8, bipolar: true }, { norm: 0.5, bipolar: false }])).toEqual({
      posNorm: 1,
      negNorm: -0.8,
    })
    expect(computeLayerArcRange([{ norm: -0.6, bipolar: true }, { norm: -0.6, bipolar: false }])).toEqual({
      posNorm: 0.6,
      negNorm: -1,
    })
  })
})
