import { describe, expect, it } from 'vitest'
import {
  VOICE_PITCH_BEND_MAX,
  VOICE_PITCH_BEND_MIN,
  VOICE_PITCH_BEND_FINE_PX_PER_ST,
  VOICE_PITCH_BEND_PX_PER_ST,
  VOICE_VIBRATO_MAX,
  VOICE_VIBRATO_MIN,
  clampPitchBendRaw,
  clampVibratoAmountRaw,
  dragPitchBend,
  dragVibratoAmount,
  formatPitchBend,
  formatVibratoAmount,
  nudgePitchBend,
  nudgeVibratoAmount,
  parsePitchBendInput,
  parseVibratoAmountInput,
} from '../src/ui/voiceHeader'

describe('VOICES header Pitch Bend Range helpers', () => {
  it('clamps and rounds raw semitones to 0..24 and formats as an integer', () => {
    expect([VOICE_PITCH_BEND_MIN, VOICE_PITCH_BEND_MAX]).toEqual([0, 24])
    expect(clampPitchBendRaw(-5)).toBe(0)
    expect(clampPitchBendRaw(99)).toBe(24)
    expect(clampPitchBendRaw(2.4)).toBe(2)
    expect(clampPitchBendRaw(2.5)).toBe(3)
    expect(formatPitchBend(0)).toBe('0')
    expect(formatPitchBend(2)).toBe('2')
    expect(formatPitchBend(24)).toBe('24')
    expect(formatPitchBend(99)).toBe('24')
  })

  it('parses plain/signed/unit/comma inputs, rounds and clamps; rejects garbage', () => {
    expect(parsePitchBendInput('2')).toBe(2)
    expect(parsePitchBendInput('2 st')).toBe(2)
    expect(parsePitchBendInput('±2')).toBe(2)
    expect(parsePitchBendInput('+12 ST')).toBe(12)
    expect(parsePitchBendInput(' 2.4 st ')).toBe(2)
    expect(parsePitchBendInput('2.5')).toBe(3)
    expect(parsePitchBendInput('2,6')).toBe(3)
    expect(parsePitchBendInput('12')).toBe(12)
    expect(parsePitchBendInput('99')).toBe(24)
    expect(parsePitchBendInput('-3')).toBe(0)
    expect(parsePitchBendInput('')).toBeNull()
    expect(parsePitchBendInput('abc')).toBeNull()
    expect(parsePitchBendInput('2 stx')).toBeNull()
    expect(parsePitchBendInput('st')).toBeNull()
  })

  it('drags up to increase (6 px/st normal, 18 px/st fine) and clamps at both ends', () => {
    expect(VOICE_PITCH_BEND_PX_PER_ST).toBe(6)
    expect(VOICE_PITCH_BEND_FINE_PX_PER_ST).toBe(18)
    expect(dragPitchBend(2, 6, false)).toBe(3)
    expect(dragPitchBend(2, 18, true)).toBe(3)
    expect(dragPitchBend(2, -12, false)).toBe(0)
    expect(dragPitchBend(20, 60, false)).toBe(24)
    expect(dragPitchBend(0, 1, false)).toBe(0)
    expect(dragPitchBend(24, 100, true)).toBe(24)
    expect(dragPitchBend(2, Number.NaN, false)).toBe(2)
  })

  it('nudges ±1 semitone with arrows and ±6 with Shift, clamped', () => {
    expect(nudgePitchBend(2, 1, false)).toBe(3)
    expect(nudgePitchBend(2, -1, false)).toBe(1)
    expect(nudgePitchBend(2, 1, true)).toBe(8)
    expect(nudgePitchBend(2, -1, true)).toBe(0)
    expect(nudgePitchBend(0, -1, false)).toBe(0)
    expect(nudgePitchBend(24, 1, true)).toBe(24)
  })
})

describe('VOICES header Vibrato Amount helpers', () => {
  it('clamps and rounds raw 0..120 and formats fixed one decimal', () => {
    expect([VOICE_VIBRATO_MIN, VOICE_VIBRATO_MAX]).toEqual([0, 120])
    expect(clampVibratoAmountRaw(-1)).toBe(0)
    expect(clampVibratoAmountRaw(999)).toBe(120)
    expect(clampVibratoAmountRaw(15.4)).toBe(15)
    expect(clampVibratoAmountRaw(15.5)).toBe(16)
    expect(formatVibratoAmount(0)).toBe('0.0')
    expect(formatVibratoAmount(15)).toBe('1.5')
    expect(formatVibratoAmount(120)).toBe('12.0')
    expect(formatVibratoAmount(999)).toBe('12.0')
  })

  it('parses decimals/units/comma, rounds to 0.1 and clamps; rejects garbage', () => {
    expect(parseVibratoAmountInput('1.5')).toBe(15)
    expect(parseVibratoAmountInput('1,5')).toBe(15)
    expect(parseVibratoAmountInput('1.5 st')).toBe(15)
    expect(parseVibratoAmountInput(' 12 ')).toBe(120)
    expect(parseVibratoAmountInput('12.0 st')).toBe(120)
    expect(parseVibratoAmountInput('0.04')).toBe(0)
    expect(parseVibratoAmountInput('0.05')).toBe(1)
    expect(parseVibratoAmountInput('1.55')).toBe(16)
    expect(parseVibratoAmountInput('99')).toBe(120)
    expect(parseVibratoAmountInput('-1.5')).toBe(0)
    expect(parseVibratoAmountInput('')).toBeNull()
    expect(parseVibratoAmountInput('abc')).toBeNull()
    expect(parseVibratoAmountInput('1.5 stx')).toBeNull()
    expect(parseVibratoAmountInput('st')).toBeNull()
  })

  it('drags up to increase (0.5 raw/px normal, 0.125 raw/px fine) and clamps', () => {
    expect(dragVibratoAmount(0, 2, false)).toBe(1)
    expect(dragVibratoAmount(10, 10, false)).toBe(15)
    expect(dragVibratoAmount(10, 8, true)).toBe(11)
    expect(dragVibratoAmount(10, -20, false)).toBe(0)
    expect(dragVibratoAmount(110, 100, false)).toBe(120)
    expect(dragVibratoAmount(120, 100, true)).toBe(120)
    expect(dragVibratoAmount(15, Number.NaN, false)).toBe(15)
  })

  it('nudges ±1 raw (0.1) with arrows and ±10 raw (1.0) with Shift, clamped', () => {
    expect(nudgeVibratoAmount(15, 1, false)).toBe(16)
    expect(nudgeVibratoAmount(15, -1, false)).toBe(14)
    expect(nudgeVibratoAmount(15, 1, true)).toBe(25)
    expect(nudgeVibratoAmount(15, -1, true)).toBe(5)
    expect(nudgeVibratoAmount(0, -1, false)).toBe(0)
    expect(nudgeVibratoAmount(120, 1, true)).toBe(120)
  })
})
