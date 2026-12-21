import { afterEach, describe, expect, it, vi } from 'vitest'
import { CHOICE_TABLES } from '../src/params/generated'
import { PATCHES_PER_BANK, PATCH_CATEGORY_NAMES } from '../src/sysex/protocol'
import {
  PATCH_META_CACHE_KEY,
  decodeCategoryRow,
  emptyCategoryRow,
  encodeCategoryRow,
  loadPatchMetaCache,
  savePatchMetaCache,
  validCategory,
} from '../src/sysex/patchMetaCache'

describe('patch category metadata cache', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('matches the Hydrasynth category choices (CHOICE_TABLES[3])', () => {
    expect(PATCH_CATEGORY_NAMES).toEqual(CHOICE_TABLES[3].map(([, name]) => name))
    expect(PATCH_CATEGORY_NAMES).toHaveLength(19)
  })

  it('round-trips categories and rejects out-of-range values', () => {
    const row = emptyCategoryRow()
    expect(row).toHaveLength(PATCHES_PER_BANK)
    expect(decodeCategoryRow(encodeCategoryRow(row)).every((c) => c === -1)).toBe(true)

    row[0] = 0
    row[1] = 13
    row[127] = 18
    const encoded = encodeCategoryRow(row)
    expect(encoded).toHaveLength(PATCHES_PER_BANK)
    const back = decodeCategoryRow(encoded)
    expect(back[0]).toBe(0)
    expect(back[1]).toBe(13)
    expect(back[127]).toBe(18)
    expect(back[2]).toBe(-1)
    expect(validCategory(19)).toBe(-1)
    expect(validCategory(-1)).toBe(-1)
    expect(validCategory(5)).toBe(5)
  })

  it('saves and restores names + categories via localStorage', () => {
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => { store.set(key, value) },
    } as unknown as Storage)

    const names = { 2: Array.from({ length: PATCHES_PER_BANK }, (_, i) => (i === 0 ? 'Reese Bass' : '')) }
    const cats = { 2: emptyCategoryRow() }
    cats[2][0] = 2
    savePatchMetaCache(names, cats)

    expect(store.has(PATCH_META_CACHE_KEY)).toBe(true)
    const loaded = loadPatchMetaCache()
    expect(loaded.names[2]?.[0]).toBe('Reese Bass')
    expect(loaded.categories[2]?.[0]).toBe(2)
    expect(loaded.categories[2]?.[1]).toBe(-1)
  })

  it('ignores corrupt cache data', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => 'not json{',
      setItem: () => undefined,
    } as unknown as Storage)
    expect(loadPatchMetaCache()).toEqual({ names: {}, categories: {} })
  })
})
