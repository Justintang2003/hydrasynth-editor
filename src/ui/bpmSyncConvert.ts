// BPM-sync parameter conversion helpers.
//
// Every *bpmsync switch shares its byte offsets with the paired syncoff/syncon params, whose
// raw ranges differ (e.g. LFO rate off 0..1024 vs synced 0..26). Switching the mode in the UI
// converts every pair to the closest legal value in the target mode at the current BPM, so
// shared bytes never show "? (raw)" after a toggle. Pure functions only (no DOM/store/WebSynth).
import { formatValue } from '../params/display'
import { param, type Patch } from '../params/patch'
import { getDrawBpm } from './shapes'

export interface BpmSyncEdit {
  key: string
  value: number
}

/** `*bpmsync` switch -> base prefixes of its `*syncoff` / `*syncon` pairs (42 pairs total). */
export const BPM_SYNC_PAIRS: Record<string, readonly string[]> = {
  delaybpmsync: ['delaytime'],
  env1bpmsync: ['env1delay', 'env1attack', 'env1hold', 'env1decay', 'env1release'],
  env2bpmsync: ['env2delay', 'env2attack', 'env2hold', 'env2decay', 'env2release'],
  env3bpmsync: ['env3delay', 'env3attack', 'env3hold', 'env3decay', 'env3release'],
  env4bpmsync: ['env4delay', 'env4attack', 'env4hold', 'env4decay', 'env4release'],
  env5bpmsync: ['env5delay', 'env5attack', 'env5hold', 'env5decay', 'env5release'],
  lfo1bpmsync: ['lfo1rate', 'lfo1delay', 'lfo1fadein'],
  lfo2bpmsync: ['lfo2rate', 'lfo2delay', 'lfo2fadein'],
  lfo3bpmsync: ['lfo3rate', 'lfo3delay', 'lfo3fadein'],
  lfo4bpmsync: ['lfo4rate', 'lfo4delay', 'lfo4fadein'],
  lfo5bpmsync: ['lfo5rate', 'lfo5delay', 'lfo5fadein'],
  voicevibratobpmsync: ['voicevibratorate'],
}

type BpmSyncKind = 'time' | 'rate'

function pairKind(base: string): BpmSyncKind {
  return base.includes('rate') ? 'rate' : 'time'
}

function clampRaw(raw: number, min: number, max: number): number {
  if (!Number.isFinite(raw)) return min
  return Math.max(min, Math.min(max, Math.round(raw)))
}

/** Parse a displayed tempo-division label ("1/4", "1/8 T", "1/4 D") into seconds. */
function divisionSeconds(text: string, bpm: number): number | null {
  const m = /^(\d+)\/(\d+)\s*([DT])?$/i.exec(text.trim())
  if (!m) return null
  const wholeNotes = Number(m[1]) / Number(m[2])
  const dotted = m[3]?.toUpperCase() === 'D' ? 1.5 : m[3]?.toUpperCase() === 'T' ? 2 / 3 : 1
  return wholeNotes * 4 * (60 / bpm) * dotted
}

/** Time label -> seconds: ms/s, divisions, or plain bars/notes (except LFO Fade In off = ms). */
function parseTimeLabel(defKey: string, display: number | undefined, label: string, bpm: number): number | null {
  const t = label.trim()
  if (!t) return null
  if (/^(off|freeze)$/i.test(t)) return 0
  if (t.startsWith('?')) return null
  const msS = /^([+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+))\s*(ms|s)$/i.exec(t)
  if (msS) {
    const n = Number(msS[1].replace(',', '.'))
    if (!Number.isFinite(n)) return null
    return msS[2].toLowerCase() === 'ms' ? n / 1000 : n
  }
  const div = divisionSeconds(t, bpm)
  if (div !== null) return Math.max(0, div)
  const plain = /^(\d+)$/.exec(t)
  if (plain) {
    const n = Number(plain[1])
    // Un-synced LFO Fade In shows whole milliseconds with no unit ("5943" = 5.943 s).
    if (defKey.endsWith('syncoff') && (display === 16 || /lfo\d+fadeinsyncoff$/.test(defKey))) return n / 1000
    // Synced envelope / Delay / Fade In tables list plain numbers at the slow end (bars/whole notes).
    return n * 4 * (60 / bpm)
  }
  return null
}

/** Rate label -> Hz: free-rate numeric labels, synced LFO rate cycles/notes, or vibrato divisions. */
function parseRateLabel(defKey: string, label: string, bpm: number): number | null {
  const t = label.trim()
  if (!t) return null
  if (/^(off|freeze)$/i.test(t)) return 0
  if (t.startsWith('?')) return null
  if (defKey.endsWith('syncon')) {
    if (defKey.startsWith('lfo')) {
      const div = divisionSeconds(t, bpm)
      if (div !== null) return div > 0 ? 1 / div : 0
      const plain = /^(\d+)$/.exec(t)
      if (plain) {
        const n = Number(plain[1])
        if (!(n > 0)) return 0
        // Synced LFO Rate plain numbers are cycles per whole note (64, 32, ..., 8).
        return n / (4 * (60 / bpm))
      }
      return null
    }
    // Voice vibrato synced Rate uses the same beat divisions as SYNC_VIB_BEATS.
    const sec = divisionSeconds(t, bpm)
    return sec !== null ? (sec > 0 ? 1 / sec : 0) : null
  }
  const hz = /^([+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+))\s*(?:hz)?$/i.exec(t)
  if (hz) {
    const n = Number(hz[1].replace(',', '.'))
    return Number.isFinite(n) ? Math.max(0, n) : null
  }
  return null
}

/** Physical value of a single paired raw field (seconds for time fields, Hz for rate fields). */
export function bpmSyncPhysicalValue(key: string, raw: number, bpm = getDrawBpm()): number | null {
  const def = param(key)
  const tempo = Number.isFinite(bpm) && bpm > 0 ? bpm : getDrawBpm()
  const clamped = clampRaw(raw, def.min, def.max)
  const label = formatValue(def, clamped).trim()
  const base = key.replace(/(syncoff|syncon)$/, '')
  const value = pairKind(base) === 'rate'
    ? parseRateLabel(key, label, tempo)
    : parseTimeLabel(key, def.display, label, tempo)
  return value !== null && Number.isFinite(value) ? Math.max(0, value) : null
}

function closestRaw(targetKey: string, targetPhys: number, bpm: number): number {
  const def = param(targetKey)
  const candidates: { raw: number; phys: number }[] = []
  for (let raw = def.min; raw <= def.max; raw++) {
    const phys = bpmSyncPhysicalValue(targetKey, raw, bpm)
    if (phys !== null && Number.isFinite(phys)) candidates.push({ raw, phys })
  }
  if (!candidates.length) return clampRaw(def.min, def.min, def.max)
  // Zero / negative / special targets map to the smallest legal physical boundary (never NaN).
  if (!(targetPhys > 0)) {
    let best = candidates[0]
    for (const c of candidates) {
      if (c.phys < best.phys || (c.phys === best.phys && c.raw < best.raw)) best = c
    }
    return best.raw
  }
  let best = candidates[0]
  let bestDist = Infinity
  for (const c of candidates) {
    // A zero candidate is infinitely far from a positive target under log distance.
    const cand = c.phys > 0 ? c.phys : 1e-12
    const dist = Math.abs(Math.log(cand / targetPhys))
    if (dist < bestDist - 1e-12 || (Math.abs(dist - bestDist) <= 1e-12 && c.raw < best.raw)) {
      best = c
      bestDist = dist
    }
  }
  return best.raw
}

/**
 * Edits needed to set `key` to `nextValue`. If `key` is a `*bpmsync` switch and its boolean
 * mode actually flips, every paired field is converted from the outgoing mode to the closest
 * legal raw value in the incoming mode at `bpm` (defaults to getDrawBpm()). The switch edit
 * is first, followed by all paired target edits. Non-switch keys (and same-mode sets) return
 * just the requested edit.
 */
export function bpmSyncEdits(patch: Patch, key: string, nextValue: number, bpm = getDrawBpm()): BpmSyncEdit[] {
  const pairs = BPM_SYNC_PAIRS[key]
  if (!pairs) return [{ key, value: nextValue }]
  const prevBool = patch.get(key) !== 0
  const nextBool = nextValue !== 0
  if (prevBool === nextBool) return [{ key, value: nextValue }]
  const tempo = Number.isFinite(bpm) && bpm > 0 ? bpm : getDrawBpm()
  const edits: BpmSyncEdit[] = [{ key, value: nextBool ? 1 : 0 }]
  for (const base of pairs) {
    const srcKey = `${base}${prevBool ? 'syncon' : 'syncoff'}`
    const dstKey = `${base}${nextBool ? 'syncon' : 'syncoff'}`
    const srcDef = param(srcKey)
    const srcRaw = patch.get(srcKey)
    const label = formatValue(srcDef, clampRaw(srcRaw, srcDef.min, srcDef.max)).trim()
    const kind = pairKind(base)
    const phys = kind === 'rate'
      ? parseRateLabel(srcKey, label, tempo)
      : parseTimeLabel(srcKey, srcDef.display, label, tempo)
    const target = phys !== null && Number.isFinite(phys) ? Math.max(0, phys) : 0
    edits.push({ key: dstKey, value: closestRaw(dstKey, target, tempo) })
  }
  return edits
}
