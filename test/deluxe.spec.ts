import { describe, expect, it } from 'vitest'
import { decodeBackup, encodeBackup } from '../src/library/backupFile'
import { Patch } from '../src/params/patch'
import { decodeMessage, encodeMessage, isHydrasynthSysex, SYSEX_HEADER } from '../src/sysex/codec'
import { BANK_COUNT, BANK_LETTERS, namesRequest, PATCH_BYTES, PATCHES_PER_BANK, patchRequest, slotLabel } from '../src/sysex/protocol'
import { HydrasynthSession } from '../src/sysex/session'
import { FakeHydrasynth, fixtureBytes } from './fakeSynth'

// The Hydrasynth Deluxe uses the same Single-patch SysEx as the Desktop (its manual 2.2.0 keeps
// Single patches in banks A-H of 128; only Multi patches M1-M5 are extra and this editor leaves
// them alone). These tests pin the shared envelope, layout and slot range.

describe('shared Hydrasynth SysEx envelope and Single-patch layout', () => {
  it('uses the ASM manufacturer ID 00 20 2B and the Hydrasynth ID 00 6F', () => {
    expect([...SYSEX_HEADER]).toEqual([0xf0, 0x00, 0x20, 0x2b, 0x00, 0x6f])
    const msg = encodeMessage(patchRequest(7, 127))
    expect([...msg.subarray(0, 6)]).toEqual([0xf0, 0x00, 0x20, 0x2b, 0x00, 0x6f])
    expect(decodeMessage(msg).info).toEqual(Uint8Array.from([0x04, 0x00, 7, 127]))
    expect(isHydrasynthSysex(msg)).toBe(true)
  })

  it('keeps 8 banks A-H of 128 Single patches, as the Deluxe Single mode has', () => {
    expect(BANK_COUNT).toBe(8)
    expect(PATCHES_PER_BANK).toBe(128)
    expect(BANK_LETTERS).toBe('ABCDEFGH')
    expect(slotLabel(0, 0)).toBe('A1')
    expect(slotLabel(7, 127)).toBe('H128')
    expect(PATCH_BYTES).toBe(2790)
    expect([...namesRequest(7)]).toEqual([0x02, 0x00, 7])
  })

  it('selects bank 7 (H) with Bank Select MSB 0 and LSB 7, as the Deluxe manual maps Single banks A-H', async () => {
    const synth = new FakeHydrasynth([])
    await new HydrasynthSession(synth).reloadSlot(2, 7, 0)
    expect(synth.channelMessages).toEqual([
      [0xb1, 0, 0],
      [0xb1, 32, 7],
      [0xc1, 1],
      [0xc1, 0],
    ])
  })

  it('reads a backup patch at H128 and refuses banks beyond A-H', () => {
    const bytes = fixtureBytes()
    bytes[2] = 7
    bytes[3] = 127
    const [p] = decodeBackup(encodeBackup([{ bank: 7, patch: 127, bytes }]))
    expect([p.bank, p.patch]).toEqual([7, 127])
    bytes[2] = 8 // a Multi-bank number, or simply no Single slot
    expect(() => decodeBackup(encodeBackup([{ bank: 7, patch: 127, bytes }]))).toThrow(/slot the synth/)
  })
})

describe('a Deluxe Single patch through the editor', () => {
  it('keeps values beyond the Desktop ranges and undecoded bytes when edited and sent', async () => {
    const bytes = fixtureBytes()
    // Not in the Desktop tables: Unison Density 12 (Desktop allows 1-8 here) and non-zero bytes
    // 2416-2431, right after VoiceMod 1-8 (the Deluxe has 16 voices).
    bytes[32] = 12
    for (let i = 2416; i < 2432; i++) bytes[i] = i - 2416 + 1

    const patch = new Patch(bytes)
    expect(patch.get('voicedensity')).toBe(12)
    // Editing another parameter and the name leaves both untouched: no shift, no loss.
    const cutoff = patch.get('filter1cutoff')
    patch.set('filter1cutoff', cutoff === 700 ? 701 : 700)
    patch.name = 'Deluxe Test'
    expect(patch.bytes[32]).toBe(12)
    expect([...patch.bytes.subarray(2416, 2432)]).toEqual([...Array(16).keys()].map((i) => i + 1))
    expect(patch.bytes[2410]).toBe(bytes[2410]) // inside VoiceMod 6 (2408-2415), untouched too

    // Sent to the scratch slot H128 as 22 chunks: only the header and the extended-block
    // canonical bytes (1766-1769, 2390-2399) are written; the rest goes out as it came in.
    const synth = new FakeHydrasynth([])
    const { savedAck } = await new HydrasynthSession(synth).uploadToRam(7, 127, patch.bytes)
    expect(savedAck).toBe(true)
    const sent = Uint8Array.from(synth.uploaded.flatMap((c) => [...c]))
    expect(sent.length).toBe(PATCH_BYTES)
    expect([...sent.subarray(0, 4)]).toEqual([0x06, 0x00, 7, 127])
    expect(sent[32]).toBe(12)
    expect([...sent.subarray(2416, 2432)]).toEqual([...Array(16).keys()].map((i) => i + 1))
    expect(String.fromCharCode(...sent.subarray(9, 25)).split('\0')[0]).toBe('Deluxe Test')
  })
})
