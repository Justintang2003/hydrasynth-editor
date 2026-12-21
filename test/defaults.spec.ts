import { describe, expect, it } from 'vitest'
import { centerValue, formatValue, parseDisplayValue } from '../src/params/display'
import { defaultValue } from '../src/params/defaults'
import { initPatchBytes } from '../src/params/initPatch'
import { Patch, param } from '../src/params/patch'

describe('dial default values and value text parsing', () => {
  it('double-click reset: Init patch value, or centre for bipolar params', () => {
    const init = new Patch(initPatchBytes())
    const cutoff = param('filter1cutoff')
    expect(defaultValue(cutoff)).toBe(init.get('filter1cutoff'))
    expect(defaultValue(param('delayfeedback'))).toBe(init.get('delayfeedback'))
    const pan = param('mixerosc1pan')
    expect(centerValue(pan)).toBeDefined()
    expect(defaultValue(pan)).toBe(centerValue(pan))
    expect(defaultValue(param('osc1semi'))).toBe(0)
  })

  it('parses typed values from exact labels and numeric text', () => {
    const cutoff = param('filter1cutoff')
    const exactRaw = 376
    const label = formatValue(cutoff, exactRaw)
    expect(parseDisplayValue(cutoff, label, 0)).toBe(exactRaw)
    expect(parseDisplayValue(cutoff, label.replace(/\.0$/, ''), 0)).not.toBeNull()
    expect(parseDisplayValue(param('osc1semi'), '-12')).toBe(-12)
    expect(parseDisplayValue(param('osc1semi'), '12')).toBe(12)
    const wet = param('prefxwet')
    expect(formatValue(wet, parseDisplayValue(wet, '50.0%', 0)!)).toBe('50.0%')
    expect(formatValue(wet, parseDisplayValue(wet, '50', 0)!)).toBe('50.0%')
    expect(parseDisplayValue(param('filter1cutoff'), 'not a number', 0)).toBeNull()
  })

  it('clamps typed values to the parameter range', () => {
    expect(parseDisplayValue(param('osc1semi'), '999')).toBe(36)
    expect(parseDisplayValue(param('osc1semi'), '-999')).toBe(-36)
  })
})
