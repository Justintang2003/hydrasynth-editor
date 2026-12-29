import { describe, expect, it } from 'vitest'
import { BUILTIN_MOD_SOURCES } from '../src/app/Modulation'
import {
  buildHardwiredRoutes,
  formatHardwiredShort,
  hardwiredNorm,
  hardwiredPercent,
  hardwiredRouteTitle,
  hardwiredSourceLabel,
} from '../src/app/modMatrixHardwired'
import { initPatchBytes } from '../src/params/initPatch'
import { Patch } from '../src/params/patch'
import { destinationOf } from '../src/ui/modDestinations'

const routes = buildHardwiredRoutes(BUILTIN_MOD_SOURCES)

describe('Mod Matrix hardwired routes', () => {
  it('maps every BUILTIN_MOD_SOURCES entry exactly once into 10 unique routes', () => {
    const sourceEntries = Object.entries(BUILTIN_MOD_SOURCES).flatMap(([destKey, list]) =>
      list.map((entry) => ({ destKey, ...entry })),
    )
    expect(sourceEntries).toHaveLength(10)
    expect(routes).toHaveLength(sourceEntries.length)
    expect(new Set(routes.map((r) => `${r.targetId}:${r.sourceId}`)).size).toBe(10)
    for (const entry of sourceEntries) {
      expect(
        routes.some((r) => r.destKey === entry.destKey && r.key === entry.key && r.sourceLabel === entry.label),
        entry.key,
      ).toBe(true)
    }
  })

  it('resolves destination IDs 88/96/102 and source IDs 1/6/7/18/19 without gaps', () => {
    expect(destinationOf('filter1cutoff')).toBe(88)
    expect(destinationOf('filter2cutoff')).toBe(96)
    expect(destinationOf('amplevel')).toBe(102)
    expect([...new Set(routes.map((r) => r.targetId))].sort((a, b) => a - b)).toEqual([88, 96, 102])
    expect([...new Set(routes.map((r) => r.sourceId))].sort((a, b) => a - b)).toEqual([1, 6, 7, 18, 19])
    expect(routes.every((r) => r.targetId === destinationOf(r.destKey))).toBe(true)
    expect(hardwiredSourceLabel(1)).toBe('Env 1')
    expect(hardwiredSourceLabel(6)).toBe('LFO 1')
    expect(hardwiredSourceLabel(7)).toBe('LFO 2')
    expect(hardwiredSourceLabel(18)).toBe('Keytrack')
    expect(hardwiredSourceLabel(19)).toBe('Vel Env')
    expect(routes.find((r) => r.key === 'filter1velenv')).toMatchObject({ targetId: 88, sourceId: 19, velEnv: true })
    expect(routes.find((r) => r.key === 'ampvelenv')).toMatchObject({ targetId: 102, sourceId: 19, velEnv: true })
    expect(routes.find((r) => r.key === 'amplfo2amount')).toMatchObject({ targetId: 102, sourceId: 7, velEnv: false })
    expect(routes.filter((r) => r.velEnv).map((r) => r.key).sort()).toEqual([
      'ampvelenv',
      'filter1velenv',
      'filter2velenv',
    ])
  })

  it('uses center 512 and signed percent/normalization helpers', () => {
    expect(routes.every((r) => r.center === 512 && r.min === 0 && r.max === 1024)).toBe(true)
    const key = routes.find((r) => r.key === 'filter1keytrack')!
    expect(hardwiredNorm(key, 0)).toBe(-1)
    expect(hardwiredNorm(key, 512)).toBe(0)
    expect(hardwiredNorm(key, 768)).toBeCloseTo(0.5)
    expect(hardwiredNorm(key, 1024)).toBe(1)
    expect(hardwiredPercent(key, 768)).toBe(50)
    expect(formatHardwiredShort(key, 512)).toBe('0')
    expect(formatHardwiredShort(key, 768)).toBe('+50%')
    expect(formatHardwiredShort(key, 640)).toBe('+25%')
    expect(formatHardwiredShort(key, 0)).toBe('−100%')
    expect(formatHardwiredShort(key, 1024)).toBe('+100%')
  })

  it('names Vel Env routes explicitly in tooltips', () => {
    const vel = routes.find((r) => r.key === 'filter1velenv')!
    const title = hardwiredRouteTitle(vel, 512)
    expect(title).toContain('Hardwired: Vel Env (scales Env 1 velocity response)')
    expect(title).toContain('Filter 1 Cutoff')
    expect(title).toContain('filter1velenv')
    expect(title).toContain(': 0')
    const lfo = routes.find((r) => r.key === 'amplfo2amount')!
    const lfoTitle = hardwiredRouteTitle(lfo, 768)
    expect(lfoTitle).toContain('Hardwired: LFO 2 → Amp Level')
    expect(lfoTitle).toContain('+50%')
  })

  it('reads the Init patch: filter1keytrack is 768 (+50%), the other nine hardwired amounts are center 512 (0)', () => {
    const patch = new Patch(initPatchBytes())
    const values = routes.map((route) => ({
      key: route.key,
      value: patch.get(route.key),
      short: formatHardwiredShort(route, patch.get(route.key)),
    }))
    expect(values).toHaveLength(10)
    expect(values.find((v) => v.key === 'filter1keytrack')).toMatchObject({ value: 768, short: '+50%' })
    expect(values.filter((v) => v.key !== 'filter1keytrack').every((v) => v.value === 512 && v.short === '0')).toBe(true)
    expect(new Set(routes.map((r) => r.targetId)).size).toBe(3)
    expect(new Set(routes.map((r) => r.sourceId)).size).toBe(5)
  })
})
