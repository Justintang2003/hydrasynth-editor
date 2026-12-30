import { describe, expect, it } from 'vitest'
import { formatValue, parseDisplayValue } from '../src/params/display'
import { param } from '../src/params/patch'

const depthDef = param('modmatrix1depth')

describe('Mod Matrix Active Routes depth parsing', () => {
  it('maps center zero and full bipolar range faithfully using DISPLAY_TABLES', () => {
    expect(depthDef.min).toBe(0)
    expect(depthDef.max).toBe(1024)
    expect(formatValue(depthDef, 0)).toBe('-128.0')
    expect(formatValue(depthDef, 512)).toBe('0.0')
    expect(formatValue(depthDef, 1024)).toBe('128.0')
    expect(parseDisplayValue(depthDef, '0', 512)).toBe(512)
    expect(parseDisplayValue(depthDef, '-128', 512)).toBe(0)
    expect(parseDisplayValue(depthDef, '128', 512)).toBe(1024)
  })

  it('parses signed integers and decimals and round-trips through formatValue', () => {
    const neg64 = parseDisplayValue(depthDef, '-64.0', 512)
    expect(neg64).toBe(256)
    expect(formatValue(depthDef, neg64!)).toBe('-64.0')

    const plus40 = parseDisplayValue(depthDef, '+40', 512)
    expect(plus40).not.toBeNull()
    expect(formatValue(depthDef, plus40!)).toBe('40.0')

    const dec = parseDisplayValue(depthDef, '-64.5', 512)
    expect(dec).not.toBeNull()
    expect(dec!).toBeGreaterThanOrEqual(0)
    expect(dec!).toBeLessThanOrEqual(1024)
    expect(Math.abs(parseFloat(formatValue(depthDef, dec!)) - -64.5)).toBeLessThanOrEqual(0.2)
  })

  it('clamps out-of-range numeric inputs to [0, 1024]', () => {
    expect(parseDisplayValue(depthDef, '200', 512)).toBe(1024)
    expect(parseDisplayValue(depthDef, '-200', 512)).toBe(0)
  })

  it('safely ignores empty and non-numeric input', () => {
    expect(parseDisplayValue(depthDef, '', 512)).toBeNull()
    expect(parseDisplayValue(depthDef, '   ', 512)).toBeNull()
    expect(parseDisplayValue(depthDef, 'abc', 512)).toBeNull()
    expect(parseDisplayValue(depthDef, '12x', 512)).toBeNull()
  })
})
