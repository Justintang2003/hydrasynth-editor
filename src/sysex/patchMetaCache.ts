// Local cache of bank slot names + patch categories (patch byte 8), so the inline strip's
// category menu can open instantly on later sessions while the synth is scanned once.
// 1024 patch downloads are slow; the scan runs in the background and fills this cache
// incrementally. Categories are stored as one character per slot: 'A'+0..18 or '.' unknown.
import { BANK_COUNT, PATCH_CATEGORY_COUNT, PATCHES_PER_BANK } from './protocol'

export const PATCH_META_CACHE_KEY = 'hydrasynth-editor.patch-meta.v1'

export interface PatchMetaCacheData {
  names: Record<number, string[]>
  categories: Record<number, number[]>
}

/** JSON-safe shape shared with the Node bridge's on-disk copy (and localStorage v1). */
export interface PatchMetaCacheWire {
  v: 1
  banks: Record<string, { names: string[]; cats: string }>
}

const UNKNOWN_CATEGORY = -1

export function emptyCategoryRow(): number[] {
  return Array.from({ length: PATCHES_PER_BANK }, () => UNKNOWN_CATEGORY)
}

export function emptyNameRow(): string[] {
  return Array.from({ length: PATCHES_PER_BANK }, () => '')
}

export function validCategory(value: unknown): number {
  const n = Number(value)
  return Number.isInteger(n) && n >= 0 && n < PATCH_CATEGORY_COUNT ? n : UNKNOWN_CATEGORY
}

export function encodeCategoryRow(cats: readonly number[]): string {
  let out = ''
  for (let i = 0; i < PATCHES_PER_BANK; i++) {
    const c = validCategory(cats[i])
    out += c >= 0 ? String.fromCharCode(65 + c) : '.'
  }
  return out
}

export function decodeCategoryRow(encoded: unknown): number[] {
  const out = emptyCategoryRow()
  if (typeof encoded !== 'string') return out
  for (let i = 0; i < PATCHES_PER_BANK && i < encoded.length; i++) {
    const code = encoded.charCodeAt(i)
    if (code >= 65 && code < 65 + PATCH_CATEGORY_COUNT) out[i] = code - 65
  }
  return out
}

export function normalizeNameRow(names: unknown): string[] | null {
  if (!Array.isArray(names)) return null
  const out = emptyNameRow()
  for (let i = 0; i < PATCHES_PER_BANK; i++) {
    const v = names[i]
    if (typeof v === 'string') out[i] = v
  }
  return out
}

export function normalizeCategoryRow(cats: unknown): number[] | null {
  if (!Array.isArray(cats)) return null
  const out = emptyCategoryRow()
  for (let i = 0; i < PATCHES_PER_BANK; i++) out[i] = validCategory(cats[i])
  return out
}

function storage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null
  } catch {
    return null
  }
}

/** Parse the v1 JSON cache shape (from localStorage, the Node disk cache, or a WS frame). */
export function parsePatchMetaCache(data: unknown): PatchMetaCacheData {
  const names: Record<number, string[]> = {}
  const categories: Record<number, number[]> = {}
  if (!data || typeof data !== 'object') return { names, categories }
  const rec0 = data as { v?: unknown; banks?: unknown }
  if (rec0.v !== 1 || !rec0.banks || typeof rec0.banks !== 'object') return { names, categories }
  const banks = rec0.banks as Record<string, unknown>
  for (let bank = 0; bank < BANK_COUNT; bank++) {
    const entry = banks[String(bank)]
    if (!entry || typeof entry !== 'object') continue
    const rec = entry as { names?: unknown; cats?: unknown }
    const row = normalizeNameRow(rec.names)
    if (row) names[bank] = row
    if (typeof rec.cats === 'string') categories[bank] = decodeCategoryRow(rec.cats)
  }
  return { names, categories }
}

/** Encode names + categories in the JSON-safe shape stored on disk / sent over the bridge. */
export function encodePatchMetaCache(
  names: Record<number, string[]>,
  categories: Record<number, number[]>,
): PatchMetaCacheWire {
  const banks: Record<string, { names: string[]; cats: string }> = {}
  for (let bank = 0; bank < BANK_COUNT; bank++) {
    const nameRow = names[bank]
    const catRow = categories[bank]
    const hasNames = Array.isArray(nameRow) && nameRow.some((s) => s)
    const hasCats = Array.isArray(catRow) && catRow.some((c) => c >= 0)
    if (!hasNames && !hasCats) continue
    banks[String(bank)] = {
      names: nameRow && nameRow.length === PATCHES_PER_BANK ? nameRow : emptyNameRow(),
      cats: encodeCategoryRow(catRow ?? emptyCategoryRow()),
    }
  }
  return { v: 1, banks }
}

export function loadPatchMetaCache(): PatchMetaCacheData {
  try {
    const raw = storage()?.getItem(PATCH_META_CACHE_KEY)
    if (!raw) return { names: {}, categories: {} }
    return parsePatchMetaCache(JSON.parse(raw))
  } catch {
    // corrupt/unavailable storage: start with an empty cache
    return { names: {}, categories: {} }
  }
}

export function savePatchMetaCache(names: Record<number, string[]>, categories: Record<number, number[]>): void {
  try {
    const wire = encodePatchMetaCache(names, categories)
    storage()?.setItem(PATCH_META_CACHE_KEY, JSON.stringify(wire))
  } catch {
    // cache is best-effort only
  }
}
