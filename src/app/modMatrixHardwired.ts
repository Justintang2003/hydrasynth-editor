// Built-in module hardwired modulation routes shown in the Mod Matrix cross-grid.
// The route list is derived from BUILTIN_MOD_SOURCES (single source of truth); source IDs
// match PatchCablesOverlay's built-in source tokens (Env 1→1, LFO 1→6, LFO 2→7, Keytrack→18, Vel Env→19).
import { param } from '../params/patch'
import { destinationOf } from '../ui/modDestinations'

export interface HardwiredSourceDef {
  key: string
  label: string
}

export const HARDWIRED_SOURCE_IDS: Readonly<Record<string, number>> = {
  'Env 1': 1,
  'LFO 1': 6,
  'LFO 2': 7,
  Keytrack: 18,
  'Vel Env': 19,
}

export const HARDWIRED_SOURCE_LABELS: Readonly<Record<number, string>> = {
  1: 'Env 1',
  6: 'LFO 1',
  7: 'LFO 2',
  18: 'Keytrack',
  19: 'Vel Env',
}

export const HARDWIRED_TARGET_LABELS: Readonly<Record<string, string>> = {
  filter1cutoff: 'Filter 1 Cutoff',
  filter2cutoff: 'Filter 2 Cutoff',
  amplevel: 'Amp Level',
}

export interface HardwiredRoute {
  /** Patch parameter key, e.g. filter1env1amount. */
  key: string
  /** Destination key in BUILTIN_MOD_SOURCES, e.g. filter1cutoff. */
  destKey: string
  targetId: number
  sourceId: number
  sourceLabel: string
  targetLabel: string
  /** True for the three Vel Env → envelope-amount routes. */
  velEnv: boolean
  min: number
  max: number
  center: number
}

/**
 * Builds the 10 hardwired routes from BUILTIN_MOD_SOURCES. Throws when a label has no
 * source ID, a destination key is not in the synth destination table, or two routes collide.
 */
export function buildHardwiredRoutes(sources: Record<string, HardwiredSourceDef[]>): HardwiredRoute[] {
  const routes: HardwiredRoute[] = []
  const seen = new Set<string>()
  for (const [destKey, entries] of Object.entries(sources)) {
    const targetId = destinationOf(destKey)
    if (targetId === undefined) throw new Error(`Unknown hardwired destination key: ${destKey}`)
    const targetLabel = HARDWIRED_TARGET_LABELS[destKey] ?? destKey
    for (const entry of entries) {
      const sourceId = HARDWIRED_SOURCE_IDS[entry.label]
      if (sourceId === undefined) throw new Error(`Unknown hardwired source label: ${entry.label}`)
      const def = param(entry.key)
      const center = Math.round((def.min + def.max) * 0.5)
      const pair = `${targetId}:${sourceId}`
      if (seen.has(pair)) throw new Error(`Duplicate hardwired route at target ${targetId}, source ${sourceId}`)
      seen.add(pair)
      routes.push({
        key: entry.key,
        destKey,
        targetId,
        sourceId,
        sourceLabel: entry.label,
        targetLabel,
        velEnv: entry.label === 'Vel Env',
        min: def.min,
        max: def.max,
        center,
      })
    }
  }
  return routes
}

export function hardwiredSourceLabel(id: number): string | undefined {
  return HARDWIRED_SOURCE_LABELS[id]
}

/** Signed normalized value: -1 at min, 0 at center (512), +1 at max. */
export function hardwiredNorm(route: HardwiredRoute, value: number): number {
  const half = route.max - route.center || 1
  return Math.max(-1, Math.min(1, (value - route.center) / half))
}

export function hardwiredPercent(route: HardwiredRoute, value: number): number {
  return Math.round(hardwiredNorm(route, value) * 100)
}

/** Compact cell label: "0" at center, otherwise "+50%", "−100%" etc. */
export function formatHardwiredShort(route: HardwiredRoute, value: number): string {
  const pct = hardwiredPercent(route, value)
  if (pct === 0) return '0'
  return `${pct > 0 ? '+' : '−'}${Math.abs(pct)}%`
}

/** Full route title used on both standalone hardwired cells and collision badges. */
export function hardwiredRouteTitle(route: HardwiredRoute, value: number): string {
  const amount = formatHardwiredShort(route, value)
  if (route.velEnv) {
    return `Hardwired: Vel Env (scales Env 1 velocity response) → ${route.targetLabel} (${route.key}): ${amount}`
  }
  return `Hardwired: ${route.sourceLabel} → ${route.targetLabel} (${route.key}): ${amount}`
}
