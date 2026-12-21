import { CHOICE_TABLES, DISPLAY_TABLES, PARAMS } from './generated'
import { EXTRA_VALUE_LABELS, LABELS_FROM } from './overrides'
import type { ParamDef } from './types'

export function formatValue(def: ParamDef, value: number): string {
  const extra = EXTRA_VALUE_LABELS[def.key]?.[value]
  if (extra !== undefined) return extra
  // Values the tables don't know (FX sidechain 5/6 on an EQ, unset LFO steps): shown, kept.
  if (value < def.min || value > def.max) return `? (${value})`
  const source = LABELS_FROM[def.key]
  if (source) {
    const named = CHOICE_TABLES[PARAMS.find((p) => p.key === source)!.choices!].find(([v]) => v === value)
    if (named) return named[1]
  }
  if (def.options) return def.options.find(([v]) => v === value)?.[1] ?? String(value)
  if (def.display !== undefined) return DISPLAY_TABLES[def.display][value - def.min] ?? String(value)
  if (def.choices !== undefined) return CHOICE_TABLES[def.choices].find(([v]) => v === value)?.[1] ?? String(value)
  if (def.widget === 'check') return value ? 'On' : 'Off'
  return String(value - (def.displayOffset ?? 0))
}

export function choicesOf(def: ParamDef): [number, string][] {
  return def.options ?? (def.choices !== undefined ? CHOICE_TABLES[def.choices] : [])
}

const ZERO_LABEL = /^[-+]?0([.,]0*)?\s*(%|dB)?$/
const isZeroLabel = (s: string) => ZERO_LABEL.test(s.trim()) || s === 'Linear' || s === '--'
const centers = new Map<string, number | undefined>()

/**
 * A bipolar dial's zero (the raw value shown as 0, Linear or a centred pan), or undefined for
 * a dial that starts at its zero. Most bipolar params are stored 0..1024 with a table, so this
 * goes by the display, not by `min < 0`.
 */
export function centerValue(def: ParamDef): number | undefined {
  if (centers.has(def.key)) return centers.get(def.key)
  const zeros: number[] = []
  for (let v = def.min; v <= def.max; v++) if (isZeroLabel(formatValue(def, v))) zeros.push(v)
  const center = zeros.length && zeros[0] > def.min && zeros.at(-1)! < def.max ? zeros[zeros.length >> 1] : undefined
  centers.set(def.key, center)
  return center
}


/** Numeric part of a display label (e.g. "47.0", "50%", "300ms", "1.00s", "<64.0"). */
function labelNumber(text: string): { value: number; unit: string } | null {
  let s = text.trim()
  s = s.replace(/^[<>]+/, '').replace(/[<>]+$/, '')
  const m = /^([+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+))\s*(%|db|ms|s)?$/i.exec(s)
  if (!m) return null
  let value = parseFloat(m[1].replace(',', '.'))
  let unit = (m[3] ?? '').toLowerCase()
  if (unit === 's') {
    value *= 1000
    unit = 'ms'
  }
  return { value, unit }
}

/**
 * Turns text typed into a dial's value editor back into a raw parameter value.
 * Accepts an exact displayed label first, then a numeric value matched against the display
 * table (tie-broken by proximity to `current`), or a plain raw value with displayOffset.
 */
export function parseDisplayValue(def: ParamDef, text: string, current = def.min): number | null {
  const s = text.trim()
  if (!s) return null
  const lower = s.toLowerCase()
  // 1. Exact formatted label anywhere in the range (names, divisions, etc.).
  let exact: number | null = null
  let exactNear = Infinity
  for (let v = def.min; v <= def.max; v++) {
    if (formatValue(def, v).trim().toLowerCase() !== lower) continue
    const near = Math.abs(v - current)
    if (near < exactNear) {
      exact = v
      exactNear = near
    }
  }
  if (exact !== null) return exact
  // 2. Numeric text.
  const parsed = labelNumber(s)
  if (!parsed) return null
  if (def.display !== undefined) {
    const table = DISPLAY_TABLES[def.display] ?? []
    let best: number | null = null
    let bestDiff = Infinity
    let bestNear = Infinity
    for (let i = 0; i < table.length; i++) {
      const lab = labelNumber(table[i])
      if (!lab) continue
      if (parsed.unit && lab.unit && parsed.unit !== lab.unit) continue
      const diff = Math.abs(parsed.value - lab.value)
      const near = Math.abs(def.min + i - current)
      if (diff < bestDiff - 1e-9 || (Math.abs(diff - bestDiff) <= 1e-9 && near < bestNear)) {
        best = def.min + i
        bestDiff = diff
        bestNear = near
      }
    }
    if (best === null) return null
    return Math.max(def.min, Math.min(def.max, best))
  }
  if (def.options || def.choices !== undefined) return null
  if (parsed.unit) return null
  const raw = parsed.value + (def.displayOffset ?? 0)
  return Math.max(def.min, Math.min(def.max, Math.round(raw)))
}
