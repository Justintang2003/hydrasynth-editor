import { describe, expect, it } from 'vitest'
import { PARAMS } from '../src/params/generated'
import { formatValue } from '../src/params/display'
import { initPatchBytes } from '../src/params/initPatch'
import { Patch, param } from '../src/params/patch'
import { useEditor } from '../src/app/store'
import {
  BPM_SYNC_PAIRS,
  bpmSyncEdits,
  bpmSyncPhysicalValue,
  type BpmSyncEdit,
} from '../src/ui/bpmSyncConvert'
import { setDrawBpm } from '../src/ui/shapes'

const freshPatch = () => new Patch(initPatchBytes())
function applyEdits(patch: Patch, edits: BpmSyncEdit[]) {
  for (const e of edits) patch.set(e.key, e.value)
}
const offKey = (base: string) => `${base}syncoff`
const onKey = (base: string) => `${base}syncon`

describe('bpmSyncConvert coverage', () => {
  it('matches generated.ts: all 12 *bpmsync switches and 42 shared-field pairs (84 fields), no omissions', () => {
    const switches = PARAMS.filter((d) => d.key.endsWith('bpmsync')).map((d) => d.key)
    expect(switches.length).toBe(12)
    expect(switches.sort()).toEqual(Object.keys(BPM_SYNC_PAIRS).sort())
    let baseCount = 0
    let fieldCount = 0
    for (const sw of switches) {
      const deps = PARAMS.filter((d) => d.when?.key === sw).map((d) => d.key).sort()
      const bases = BPM_SYNC_PAIRS[sw]
      const expected = bases.flatMap((b) => [offKey(b), onKey(b)]).sort()
      expect(deps).toEqual(expected)
      for (const b of bases) {
        expect(param(offKey(b)).min).toBeLessThanOrEqual(param(offKey(b)).max)
        expect(param(onKey(b)).min).toBeLessThanOrEqual(param(onKey(b)).max)
        // The pair shares one byte field, which is why stale values can exceed its raw range.
        expect(param(offKey(b)).field?.offset).toBe(param(onKey(b)).field?.offset)
        expect(param(offKey(b)).field?.size).toBe(param(onKey(b)).field?.size)
      }
      baseCount += bases.length
      fieldCount += deps.length
    }
    expect(baseCount).toBe(42)
    expect(fieldCount).toBe(84)
  })

  it('parses every legal display label across all 42 pairs (off/on, all raw values, 120 BPM)', () => {
    let parsed = 0
    for (const bases of Object.values(BPM_SYNC_PAIRS)) {
      for (const base of bases) {
        for (const key of [offKey(base), onKey(base)]) {
          const def = param(key)
          for (let raw = def.min; raw <= def.max; raw++) {
            const v = bpmSyncPhysicalValue(key, raw, 120)
            expect(v, `${key} raw ${raw}`).not.toBeNull()
            expect(Number.isFinite(v!), `${key} raw ${raw}`).toBe(true)
            expect(v!, `${key} raw ${raw}`).toBeGreaterThanOrEqual(0)
            parsed++
          }
        }
      }
    }
    expect(parsed).toBeGreaterThan(20000)
  })

  it('converts the screenshot case: LFO2 rate raw 449 (Off) -> synced raw in 0..26, no "? (449)" at 120 BPM', () => {
    const p = freshPatch()
    p.set('lfo2bpmsync', 0)
    p.set('lfo2ratesyncoff', 449)
    p.set('lfo2delaysyncoff', 0)
    p.set('lfo2fadeinsyncoff', 0)
    // Shared byte makes the inactive synced field read 449 (out of 0..26) before conversion.
    expect(formatValue(param('lfo2ratesyncon'), p.get('lfo2ratesyncon'))).toBe('? (449)')

    const srcPhys = bpmSyncPhysicalValue('lfo2ratesyncoff', 449, 120)!
    expect(srcPhys).toBeCloseTo(1, 2)
    const edits = bpmSyncEdits(p, 'lfo2bpmsync', 1, 120)
    expect(edits[0]).toEqual({ key: 'lfo2bpmsync', value: 1 })
    expect(edits.map((e) => e.key).sort()).toEqual(
      ['lfo2bpmsync', 'lfo2ratesyncon', 'lfo2delaysyncon', 'lfo2fadeinsyncon'].sort(),
    )
    applyEdits(p, edits)
    const rateRaw = p.get('lfo2ratesyncon')
    expect(rateRaw).toBeGreaterThanOrEqual(0)
    expect(rateRaw).toBeLessThanOrEqual(26)
    expect(rateRaw).toBe(10) // '1/2' = 1 s period = 1 Hz at 120 BPM
    expect(formatValue(param('lfo2ratesyncon'), rateRaw)).toBe('1/2')
    expect(formatValue(param('lfo2ratesyncon'), rateRaw)).not.toContain('?')
    expect(bpmSyncPhysicalValue('lfo2ratesyncon', rateRaw, 120)).toBeCloseTo(1, 6)
    for (const key of ['lfo2delaysyncon', 'lfo2fadeinsyncon']) {
      const raw = p.get(key)
      const def = param(key)
      expect(raw).toBeGreaterThanOrEqual(def.min)
      expect(raw).toBeLessThanOrEqual(def.max)
      expect(formatValue(def, raw)).not.toMatch(/^\? \(/)
    }
  })

  it('handles both directions for all 4 module families and every pair with legal finite labels', () => {
    const families = ['delaybpmsync', 'env1bpmsync', 'lfo1bpmsync', 'voicevibratobpmsync']
    for (const sw of families) expect(BPM_SYNC_PAIRS[sw]?.length).toBeGreaterThan(0)
    for (const [sw, bases] of Object.entries(BPM_SYNC_PAIRS)) {
      for (const base of bases) {
        const oKey = offKey(base)
        const nKey = onKey(base)
        const oDef = param(oKey)
        const nDef = param(nKey)
        const offSamples = [oDef.min, Math.round((oDef.min + oDef.max) / 2), oDef.max]
        const onSamples = [nDef.min, Math.round((nDef.min + nDef.max) / 2), nDef.max]
        for (const src of offSamples) {
          const p = freshPatch()
          p.set(sw, 0)
          p.set(oKey, src)
          const edits = bpmSyncEdits(p, sw, 1, 120)
          for (const e of edits) {
            expect(Number.isFinite(e.value)).toBe(true)
            expect(Number.isInteger(e.value)).toBe(true)
          }
          applyEdits(p, edits)
          expect(p.get(sw)).toBe(1)
          const raw = p.get(nKey)
          expect(raw).toBeGreaterThanOrEqual(nDef.min)
          expect(raw).toBeLessThanOrEqual(nDef.max)
          const label = formatValue(nDef, raw)
          expect(label, `${oKey}=${src} -> ${nKey}=${raw}`).not.toMatch(/^\? \(/)
          expect(label).not.toContain('NaN')
          expect(bpmSyncPhysicalValue(nKey, raw, 120)).not.toBeNull()
        }
        for (const src of onSamples) {
          const p = freshPatch()
          p.set(sw, 1)
          p.set(nKey, src)
          const edits = bpmSyncEdits(p, sw, 0, 120)
          applyEdits(p, edits)
          expect(p.get(sw)).toBe(0)
          const raw = p.get(oKey)
          expect(raw).toBeGreaterThanOrEqual(oDef.min)
          expect(raw).toBeLessThanOrEqual(oDef.max)
          const label = formatValue(oDef, raw)
          expect(label, `${nKey}=${src} -> ${oKey}=${raw}`).not.toMatch(/^\? \(/)
          expect(label).not.toContain('NaN')
          expect(bpmSyncPhysicalValue(oKey, raw, 120)).not.toBeNull()
        }
      }
    }
  })

  it('handles zero/maximum targets and out-of-range dirty source bytes safely', () => {
    // Zero time boundary -> legal minimum time in the target table (never raw-typed as synced).
    let p = freshPatch()
    p.set('env1bpmsync', 0)
    p.set('env1attacksyncoff', 0)
    let e = bpmSyncEdits(p, 'env1bpmsync', 1, 120)
    applyEdits(p, e)
    expect(formatValue(param('env1attacksyncon'), p.get('env1attacksyncon'))).not.toMatch(/^\? \(/)

    p = freshPatch()
    p.set('delaybpmsync', 0)
    p.set('delaytimesyncoff', 0)
    e = bpmSyncEdits(p, 'delaybpmsync', 1, 120)
    applyEdits(p, e)
    expect(p.get('delaytimesyncon')).toBe(0) // shortest synced division, legal min raw
    expect(formatValue(param('delaytimesyncon'), p.get('delaytimesyncon'))).not.toMatch(/^\? \(/)

    // Maximum free time maps exactly to the longest legal synced division (3.00 s = 1/1 D).
    p = freshPatch()
    p.set('delaybpmsync', 0)
    p.set('delaytimesyncoff', 1024)
    e = bpmSyncEdits(p, 'delaybpmsync', 1, 120)
    applyEdits(p, e)
    expect(formatValue(param('delaytimesyncon'), p.get('delaytimesyncon'))).toBe('1/1 D')

    // Out-of-range dirty source bytes in either active mode still map to a legal target value.
    p = freshPatch()
    p.set('lfo2bpmsync', 0)
    const field = param('lfo2ratesyncoff').field!
    p.bytes[field.offset] = 0xff
    p.bytes[field.offset + 1] = 0xff // 65535, anomalous stored raw
    e = bpmSyncEdits(p, 'lfo2bpmsync', 1, 120)
    for (const ed of e) expect(Number.isFinite(ed.value)).toBe(true)
    applyEdits(p, e)
    expect(p.get('lfo2ratesyncon')).toBeLessThanOrEqual(26)
    expect(formatValue(param('lfo2ratesyncon'), p.get('lfo2ratesyncon'))).not.toMatch(/^\? \(/)

    p = freshPatch()
    p.set('lfo2bpmsync', 1)
    p.set('lfo2ratesyncon', 10)
    p.bytes[field.offset] = 0xff
    p.bytes[field.offset + 1] = 0x01 // 511, out of 0..26 in synced mode
    e = bpmSyncEdits(p, 'lfo2bpmsync', 0, 120)
    for (const ed of e) expect(Number.isFinite(ed.value)).toBe(true)
    applyEdits(p, e)
    expect(p.get('lfo2ratesyncoff')).toBeGreaterThanOrEqual(0)
    expect(p.get('lfo2ratesyncoff')).toBeLessThanOrEqual(1024)
    expect(formatValue(param('lfo2ratesyncoff'), p.get('lfo2ratesyncoff'))).not.toMatch(/^\? \(/)

    // Non-switch keys and same-mode sets return only the requested edit.
    expect(bpmSyncEdits(freshPatch(), 'osc1semi', 5, 120)).toEqual([{ key: 'osc1semi', value: 5 }])
    p = freshPatch()
    p.set('lfo1bpmsync', 0)
    expect(bpmSyncEdits(p, 'lfo1bpmsync', 0, 120)).toEqual([{ key: 'lfo1bpmsync', value: 0 }])
  })

  it('store.set in demo mode converts all LFO2 pairs atomically and one undo restores the original state', () => {
    setDrawBpm(120)
    try {
      useEditor.getState().startDemo()
      const st = useEditor.getState()
      const patch = st.sync!.patch!
      patch.set('lfo2bpmsync', 0)
      patch.set('lfo2ratesyncoff', 449)
      patch.set('lfo2delaysyncoff', 64)
      patch.set('lfo2fadeinsyncoff', 100)
      const before = {
        rev: st.sync!.revision,
        undo: st.sync!.undoLabel,
        rateOff: patch.get('lfo2ratesyncoff'),
        delayOff: patch.get('lfo2delaysyncoff'),
        fadeOff: patch.get('lfo2fadeinsyncoff'),
      }
      useEditor.getState().set('lfo2bpmsync', 1)
      const after = useEditor.getState().sync!
      expect(after.patch!.get('lfo2bpmsync')).toBe(1)
      expect(after.patch!.get('lfo2ratesyncon')).toBe(10)
      for (const [key, max] of [['lfo2ratesyncon', 26], ['lfo2delaysyncon', 27], ['lfo2fadeinsyncon', 27]] as const) {
        const raw = after.patch!.get(key)
        expect(raw).toBeGreaterThanOrEqual(0)
        expect(raw).toBeLessThanOrEqual(max)
        expect(formatValue(param(key), raw)).not.toMatch(/^\? \(/)
      }
      expect(after.dirty).toBe(true)
      expect(after.revision).toBeGreaterThan(before.rev)
      expect(after.undoLabel).toBe('LFO 2 BPM Sync')

      useEditor.getState().undo()
      const undone = useEditor.getState().sync!
      expect(undone.patch!.get('lfo2bpmsync')).toBe(0)
      expect(undone.patch!.get('lfo2ratesyncoff')).toBe(before.rateOff)
      expect(undone.patch!.get('lfo2delaysyncoff')).toBe(before.delayOff)
      expect(undone.patch!.get('lfo2fadeinsyncoff')).toBe(before.fadeOff)
      expect(undone.redoLabel).toBe('LFO 2 BPM Sync')

      useEditor.getState().redo()
      const redone = useEditor.getState().sync!
      expect(redone.patch!.get('lfo2bpmsync')).toBe(1)
      expect(redone.patch!.get('lfo2ratesyncon')).toBe(10)
    } finally {
      setDrawBpm(120)
    }
  })
})
