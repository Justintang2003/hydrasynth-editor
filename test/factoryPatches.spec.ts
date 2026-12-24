import { describe, expect, it } from 'vitest'
import { CHOICE_TABLES } from '../src/params/generated'
import { PATCH_CATEGORY_COUNT } from '../src/sysex/protocol'
import { FACTORY_PATCH_SLOTS, factoryCategoryFor } from '../src/sysex/factoryPatches'

describe('built-in factory patch categories', () => {
  it('covers the factory banks and uses valid Hydrasynth categories', () => {
    expect(PATCH_CATEGORY_COUNT).toBe(CHOICE_TABLES[3].length)
    expect(FACTORY_PATCH_SLOTS).toBe(768)
    expect(factoryCategoryFor(0, 0, 'Sawpressive GD')).toBe(13) // Pad
    expect(factoryCategoryFor(0, 1, 'GX UltraPad PS')).toBe(13)
    expect(factoryCategoryFor(0, 2, 'NobleBell GD')).toBe(14) // Perc
    expect(factoryCategoryFor(0, 10, 'Deluxe Piano  RA')).toBe(7) // E-piano (double space kept)
    expect(factoryCategoryFor(0, 127, 'Etherpad RJ')).toBe(15) // Rhythmic
    expect(factoryCategoryFor(5, 0, 'DeltaStringer RA')).toBe(4) // Brass
  })

  it('recognises Init defaults and moved factory patches, but leaves user patches unknown', () => {
    expect(factoryCategoryFor(6, 3, 'Init')).toBe(0)
    expect(factoryCategoryFor(7, 127, 'Init')).toBe(0)
    expect(factoryCategoryFor(5, 3, 'Init')).toBe(0) // Deluxe bank F default
    // A factory patch copied to another slot/bank keeps its category.
    expect(factoryCategoryFor(7, 4, 'Sawpressive GD')).toBe(13)
    // Additional factory banks (Inhalt, SpacescapesAR, thesungodRA) also resolve by name.
    expect(factoryCategoryFor(0, 0, 'Neural  Scan MS')).toBe(0) // Ambient (Inhalt)
    expect(factoryCategoryFor(2, 10, 'Brass Bars MS')).toBe(8) // FX (Inhalt, "Fx" in sheet)
    expect(factoryCategoryFor(3, 5, 'Landing Pad AR')).toBe(13) // Pad (SpacescapesAR)
    expect(factoryCategoryFor(4, 12, 'Event Horizon AR')).toBe(8) // FX (SpacescapesAR)
    expect(factoryCategoryFor(6, 0, 'Northern Heat RA')).toBe(13) // Pad (thesungodRA)
    // A user patch name (not in the factory table) must be read from the synth.
    expect(factoryCategoryFor(0, 0, 'My Custom Patch')).toBeNull()
    expect(factoryCategoryFor(3, 4, '')).toBeNull()
  })
})
