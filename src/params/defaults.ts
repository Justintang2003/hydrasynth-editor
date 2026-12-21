// Default values for double-click reset on dials: the Init patch's value, or the centre
// zero for bipolar parameters (which is also their Init value).
import { centerValue } from './display'
import { initPatchBytes } from './initPatch'
import { Patch } from './patch'
import type { ParamDef } from './types'

let initPatch: Patch | null = null

/** Raw default value of `def` for double-click reset. */
export function defaultValue(def: ParamDef): number {
  const center = centerValue(def)
  if (center !== undefined) return center
  if (!initPatch) initPatch = new Patch(initPatchBytes())
  try {
    return Math.max(def.min, Math.min(def.max, initPatch.get(def.key)))
  } catch {
    // A param not present in the Init patch (e.g. an FX preset's parameter): use range minimum.
    return def.min
  }
}
