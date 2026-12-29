import { describe, expect, it } from 'vitest'
import {
  ARP_PHRASES,
  ARP_PHRASE_BIG_KEY_STEP,
  ARP_PHRASE_DRAG_PX_PER_STEP,
  ARP_PHRASE_FINE_DRAG_PX_PER_STEP,
  ARP_PHRASE_KEY_STEP,
  ARP_PHRASE_MAX,
  ARP_PHRASE_MIN,
  buildPhraseDiagramBars,
  clampArpPhrase,
  dragArpPhrase,
  formatArpPhraseLabel,
  getArpPhrase,
  nudgeArpPhrase,
  parseArpPhraseInput,
  stepArpPhrase,
} from '../src/ui/arpPhrases'

describe('ARP Phrase helpers (self-contained, no scripts dependency)', () => {
  it('contains all 64 valid phrases with 51 × 16-step and 13 × 32-step patterns', () => {
    expect(ARP_PHRASES).toHaveLength(64)
    let c16 = 0
    let c32 = 0
    for (let i = 0; i < ARP_PHRASES.length; i++) {
      const p = ARP_PHRASES[i]
      expect(p.steps === 16 || p.steps === 32).toBe(true)
      if (p.steps === 16) c16++
      else c32++
      expect(p.events.length).toBeGreaterThan(0)
      let prevEnd = 0
      for (const [start, len, semi] of p.events) {
        expect(Number.isFinite(start)).toBe(true)
        expect(Number.isFinite(len)).toBe(true)
        expect(Number.isFinite(semi)).toBe(true)
        expect(start).toBeGreaterThanOrEqual(prevEnd)
        expect(len).toBeGreaterThan(0)
        expect(start + len).toBeLessThanOrEqual(p.steps)
        prevEnd = start + len
      }
    }
    expect(c16).toBe(51)
    expect(c32).toBe(13)
  })

  it('clamps, formats, and parses phrase selectors', () => {
    expect(ARP_PHRASE_MIN).toBe(1)
    expect(ARP_PHRASE_MAX).toBe(64)
    expect(clampArpPhrase(0)).toBe(1)
    expect(clampArpPhrase(-10)).toBe(1)
    expect(clampArpPhrase(99)).toBe(64)
    expect(clampArpPhrase(14.4)).toBe(14)
    expect(clampArpPhrase(14.6)).toBe(15)
    expect(clampArpPhrase(Number.NaN)).toBe(1)

    expect(formatArpPhraseLabel(1)).toBe('P01 · 32s')
    expect(formatArpPhraseLabel(14)).toBe('P14 · 32s')
    expect(formatArpPhraseLabel(24)).toBe('P24 · 16s')
    expect(formatArpPhraseLabel(25)).toBe('P25 · 16s')
    expect(formatArpPhraseLabel(64)).toBe('P64 · 16s')

    expect(parseArpPhraseInput('14')).toBe(14)
    expect(parseArpPhraseInput('P14')).toBe(14)
    expect(parseArpPhraseInput('p7')).toBe(7)
    expect(parseArpPhraseInput('#25')).toBe(25)
    expect(parseArpPhraseInput(' P14 · 32s ')).toBe(14)
    expect(parseArpPhraseInput('0')).toBe(1)
    expect(parseArpPhraseInput('999')).toBe(64)
    expect(parseArpPhraseInput('')).toBeNull()
    expect(parseArpPhraseInput('abc')).toBeNull()
    expect(parseArpPhraseInput('P')).toBeNull()
    expect(parseArpPhraseInput('14x')).toBeNull()
  })

  it('handles vertical drag, keyboard nudge, and prev/next buttons with clamping', () => {
    expect(ARP_PHRASE_DRAG_PX_PER_STEP).toBe(6)
    expect(ARP_PHRASE_FINE_DRAG_PX_PER_STEP).toBe(18)
    expect(ARP_PHRASE_KEY_STEP).toBe(1)
    expect(ARP_PHRASE_BIG_KEY_STEP).toBe(8)

    expect(dragArpPhrase(10, 12, false)).toBe(12)
    expect(dragArpPhrase(10, -12, false)).toBe(8)
    expect(dragArpPhrase(10, 18, true)).toBe(11)
    expect(dragArpPhrase(1, -30, false)).toBe(1)
    expect(dragArpPhrase(64, 30, false)).toBe(64)

    expect(nudgeArpPhrase(14, 1, false)).toBe(15)
    expect(nudgeArpPhrase(14, -1, false)).toBe(13)
    expect(nudgeArpPhrase(14, 1, true)).toBe(22)
    expect(nudgeArpPhrase(2, -1, true)).toBe(1)
    expect(nudgeArpPhrase(60, 1, true)).toBe(64)

    expect(stepArpPhrase(14, 1)).toBe(15)
    expect(stepArpPhrase(14, -1)).toBe(13)
    expect(stepArpPhrase(1, -1)).toBe(1)
    expect(stepArpPhrase(64, 1)).toBe(64)
  })

  it('matches key real phrases (1, 14, 24, 25, 64) including 0.5-step notes', () => {
    const p1 = getArpPhrase(1)
    expect(p1.steps).toBe(32)
    expect(p1.events.find(([s]) => s === 8)).toEqual([8, 5.5, 0])

    const p14 = getArpPhrase(14)
    expect(p14.steps).toBe(32)
    expect(p14.events).toHaveLength(24)

    const p24 = getArpPhrase(24)
    expect(p24.steps).toBe(16)
    expect(p24.events.filter(([, l]) => l === 0.5)).toHaveLength(8)

    const p25 = getArpPhrase(25)
    expect(p25.steps).toBe(16)
    expect(p25.events[0]).toEqual([0, 2, 0])
    expect(p25.events[p25.events.length - 1]).toEqual([14, 2, 0])

    const p64 = getArpPhrase(64)
    expect(p64.steps).toBe(16)
    expect(p64.events).toHaveLength(16)
  })

  it('builds diagram bars for P01 (len=5.5 & gate scaling), P24 (0.5 steps), P14 (length/offset), and P64', () => {
    const box = { x0: 4, x1: 116, yTop: 4, yBot: 27 }

    // P01: step 8 has len=5.5; gate=50% should be narrower than gate=100%
    const p1Full = buildPhraseDiagramBars({ phrase: 1, arpgate: 100, ...box })
    const p1Half = buildPhraseDiagramBars({ phrase: 1, arpgate: 50, ...box })
    expect(p1Full).toHaveLength(11)
    const tieFull = p1Full.find((b) => b.step === 8)!
    const tieHalf = p1Half.find((b) => b.step === 8)!
    expect(tieFull.lenSteps).toBe(5.5)
    expect(tieHalf.width).toBeCloseTo((5.5 * 0.5 * (112 / 32)) - 0.5, 4)
    expect(tieFull.width).toBeCloseTo((5.5 * 1.0 * (112 / 32)) - 0.5, 4)
    expect(tieHalf.width).toBeLessThan(tieFull.width)

    // P24: 8 × 0.5-step events remain distinct and strictly inside bounds
    const p24Bars = buildPhraseDiagramBars({ phrase: 24, arpgate: 100, ...box })
    expect(p24Bars).toHaveLength(9)
    expect(p24Bars[0].lenSteps).toBe(1)
    expect(p24Bars[1].lenSteps).toBe(0.5)
    expect(p24Bars[1].width).toBeLessThan(p24Bars[0].width)
    for (const b of p24Bars) {
      expect(b.x).toBeGreaterThanOrEqual(box.x0)
      expect(b.x + b.width).toBeLessThanOrEqual(box.x1 + 1e-9)
    }

    // P14: full 24 bars; arplength=16 + arpstepoffset=40 (+8) rotates steps inside 0..15
    const p14Full = buildPhraseDiagramBars({ phrase: 14, arpgate: 100, ...box })
    expect(p14Full).toHaveLength(24)
    const p14Slice = buildPhraseDiagramBars({
      phrase: 14,
      arplength: 16,
      arpstepoffset: 40, // +8
      arpgate: 100,
      ...box,
    })
    expect(p14Slice[0].step).toBe(0) // curIdx=8 -> P14 event [8,1,0]
    expect(p14Slice.some((b) => b.step === 7)).toBe(false) // curIdx=15 -> rest
    expect(p14Slice.some((b) => b.step === 8)).toBe(true) // curIdx=0 -> P14 event [0,1,0]
    expect(p14Slice).toHaveLength(12)

    // P64: 16 bars, all bounded and chance=0 dims bars
    const p64Bars = buildPhraseDiagramBars({ phrase: 64, arpgate: 80, chance: 0, ...box })
    expect(p64Bars).toHaveLength(16)
    for (const b of p64Bars) {
      expect(b.opacity).toBeCloseTo(0.24, 6)
      expect(b.x + b.width).toBeLessThanOrEqual(box.x1 + 1e-9)
    }
  })

  it('caps multi-step bar widths at loop boundary and diagram right edge', () => {
    const box = { x0: 4, x1: 116, yTop: 4, yBot: 27 }
    // P01 event [8, 5.5, 0] with arplength=10 -> capped to 10 - 8 = 2 steps
    const bars = buildPhraseDiagramBars({ phrase: 1, arplength: 10, arpgate: 100, ...box })
    const b8 = bars.find((b) => b.step === 8)!
    const stepW = (box.x1 - box.x0) / 10
    expect(b8.width).toBeLessThanOrEqual(2 * stepW)
    expect(b8.x + b8.width).toBeLessThanOrEqual(box.x1 + 1e-9)
  })
})
