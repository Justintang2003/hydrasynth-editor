import { describe, expect, it } from 'vitest'
import {
  ARP_TEMPO_DRAG_RAW_PER_PX,
  ARP_TEMPO_FINE_DRAG_RAW_PER_PX,
  clampArpTempoRaw,
  dragArpTempo,
  formatArpTempoBpm,
  nudgeArpTempo,
  parseArpTempoInput,
} from '../src/ui/arpTempo'

describe('ARP Tempo helpers', () => {
  it('formats raw values as 0.1 BPM text and clamps to 30.0–240.0 BPM', () => {
    expect(formatArpTempoBpm(300)).toBe('30.0')
    expect(formatArpTempoBpm(1200)).toBe('120.0')
    expect(formatArpTempoBpm(2400)).toBe('240.0')
    expect(clampArpTempoRaw(100)).toBe(300)
    expect(clampArpTempoRaw(9999)).toBe(2400)
    expect(clampArpTempoRaw(1200.4)).toBe(1200)
    expect(clampArpTempoRaw(1200.5)).toBe(1201)
  })

  it('parses numbers with optional BPM suffix, rounding to 0.1 BPM and clamping', () => {
    expect(parseArpTempoInput('128')).toBe(1280)
    expect(parseArpTempoInput('128.5')).toBe(1285)
    expect(parseArpTempoInput(' 128.5 bpm ')).toBe(1285)
    expect(parseArpTempoInput('128,5 BPM')).toBe(1285)
    expect(parseArpTempoInput('120.04')).toBe(1200)
    expect(parseArpTempoInput('120.06')).toBe(1201)
    expect(parseArpTempoInput('0')).toBe(300)
    expect(parseArpTempoInput('-12')).toBe(300)
    expect(parseArpTempoInput('999')).toBe(2400)
    expect(parseArpTempoInput('')).toBeNull()
    expect(parseArpTempoInput('abc')).toBeNull()
    expect(parseArpTempoInput('120bpmx')).toBeNull()
    expect(parseArpTempoInput('BPM')).toBeNull()
  })

  it('drags 0.4 BPM per px normally, 0.1 BPM per px with Shift, and clamps at the ends', () => {
    expect(ARP_TEMPO_DRAG_RAW_PER_PX).toBe(4)
    expect(ARP_TEMPO_FINE_DRAG_RAW_PER_PX).toBe(1)
    expect(dragArpTempo(1200, 10, false)).toBe(1240)
    expect(dragArpTempo(1200, 10, true)).toBe(1210)
    expect(dragArpTempo(1200, -10, false)).toBe(1160)
    expect(dragArpTempo(300, -10, false)).toBe(300)
    expect(dragArpTempo(2400, 10, false)).toBe(2400)
  })

  it('nudges by 0.1 BPM with arrows and 1.0 BPM with Shift+arrows', () => {
    expect(nudgeArpTempo(1200, 1, false)).toBe(1201)
    expect(nudgeArpTempo(1200, -1, false)).toBe(1199)
    expect(nudgeArpTempo(1200, 1, true)).toBe(1210)
    expect(nudgeArpTempo(300, -1, false)).toBe(300)
    expect(nudgeArpTempo(2400, 1, true)).toBe(2400)
  })
})
