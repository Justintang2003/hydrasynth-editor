import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { incomingParser } from '../src/midi/incoming'
import { decodeNrpn, encodeNrpn, nrpnBytes } from '../src/params/nrpn'
import { PARAM_BY_KEY, param } from '../src/params/patch'
import { HydrasynthSession } from '../src/sysex/session'
import { PatchSync } from '../src/sync/patchSync'
import { FakeHydrasynth } from './fakeSynth'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

async function settle<T>(p: Promise<T>): Promise<T> {
  let done = false
  const out = p.finally(() => (done = true))
  while (!done) await vi.advanceTimersByTimeAsync(20)
  return out
}

/** A knob turned on the synth: its NRPN as the panel sends it (CC 99/98/6/38). */
const knob = (number: number, value: number) => {
  const b = nrpnBytes(1, { param: number, value })
  return [b.slice(0, 3), b.slice(3, 6), b.slice(6, 9), b.slice(9, 12)]
}

describe('decodeNrpn', () => {
  it('reads back what encodeNrpn sends, for every param, with its mode active', () => {
    const wrong: string[] = []
    for (const def of PARAM_BY_KEY.values()) {
      if (!def.nrpn) continue
      for (const v of new Set([def.min, def.max, Math.round((def.min + def.max) / 2), def.min + 1])) {
        if (v > def.max) continue
        const msg = encodeNrpn(def, v)!
        const got = decodeNrpn(msg.param, msg.value, (d) => d === def)
        if (got?.def.key !== def.key || got.value !== v) wrong.push(`${def.key}=${v} -> ${got?.def.key}=${got?.value}`)
      }
    }
    expect(wrong).toEqual([])
  })

  it('reads what the synth sent from its panel (captured 2026-10-08)', () => {
    const none = () => false
    expect(decodeNrpn(8232, 1528, none)).toMatchObject({ def: { key: 'filter1cutoff' }, value: 191 })
    expect(decodeNrpn(7679, 8, none)).toMatchObject({ def: { key: 'prefxtype' }, value: 1 })
    expect(decodeNrpn(8064, 1537, none)).toMatchObject({ def: { key: 'env1bpmsync' }, value: 1 })
    expect(decodeNrpn(8064, 3072, none)).toMatchObject({ def: { key: 'env1delaysyncon' }, value: 0 })
    expect(decodeNrpn(7299, 477, none)).toMatchObject({ def: { key: 'arpgate' }, value: 93 })
    expect(decodeNrpn(8151, 0, none)).toBeNull() // sent with a patch change; not a param
  })
})

function sendNrpn(parser: (m: Uint8Array) => void, channel: number, number: number, value: number) {
  const bytes = nrpnBytes(channel, { param: number, value })
  for (let i = 0; i < bytes.length; i += 3) parser(Uint8Array.from(bytes.slice(i, i + 3)))
}

describe('incomingParser NRPN framing', () => {
  it('fires on a complete CC 99/98/6/38 frame and supports consecutive same-param data updates', () => {
    const events: Array<[number, number]> = []
    const parser = incomingParser(() => 1, { nrpn: (p, v) => events.push([p, v]), program: () => {} })
    sendNrpn(parser, 1, 8232, 1280)
    expect(events).toEqual([[8232, 1280]])
    // Same parameter updated again with only Data Entry MSB/LSB (99/98 omitted).
    const second = nrpnBytes(1, { param: 8232, value: 1528 })
    for (let i = 6; i < second.length; i += 3) parser(Uint8Array.from(second.slice(i, i + 3)))
    expect(events).toEqual([[8232, 1280], [8232, 1528]])
  })

  it('drops stale data bytes after a complete frame, on CC 6 only, and on a new parameter selection without CC 6', () => {
    const events: Array<[number, number]> = []
    const parser = incomingParser(() => 1, { nrpn: (p, v) => events.push([p, v]), program: () => {} })
    sendNrpn(parser, 1, 8232, 1280)
    expect(events).toHaveLength(1)

    // A lone CC 6 must not fire a complete NRPN using a leftover CC 38.
    parser(Uint8Array.from([0xb0, 6, 9]))
    expect(events).toHaveLength(1)

    // New parameter selection, then CC 38 with no fresh CC 6: old data must not leak across.
    parser(Uint8Array.from([0xb0, 99, 0]))
    parser(Uint8Array.from([0xb0, 98, 100]))
    parser(Uint8Array.from([0xb0, 38, 3]))
    expect(events).toHaveLength(1)

    // A complete frame for that new parameter works normally.
    parser(Uint8Array.from([0xb0, 6, 1]))
    parser(Uint8Array.from([0xb0, 38, 3]))
    expect(events).toEqual([[8232, 1280], [100, 131]])
  })

  it('ignores other MIDI channels and truncated messages', () => {
    const events: Array<[number, number]> = []
    const parser = incomingParser(() => 1, { nrpn: (p, v) => events.push([p, v]), program: () => {} })
    sendNrpn(parser, 2, 8232, 1280)
    parser(Uint8Array.from([0xb0, 99]))
    parser(Uint8Array.from([0xb0]))
    parser(Uint8Array.from([]))
    expect(events).toEqual([])
  })
})

describe('PatchSync, from the synth’s panel', () => {
  const setup = async () => {
    const synth = new FakeHydrasynth()
    const sync = new PatchSync({ session: new HydrasynthSession(synth), channel: 1 })
    await settle(sync.open({ bank: 0, patch: 0 }))
    return { synth, sync }
  }

  it('follows a knob without sending it back, as one undo step that does send', async () => {
    const { synth, sync } = await setup()
    const before = sync.get().patch!.get('filter1cutoff')
    synth.panel(...knob(8232, 1280), ...knob(8232, 1528))
    await settle(sync.settled())
    expect(sync.get().patch!.get('filter1cutoff')).toBe(191)
    expect(synth.nrpns()).toEqual([])
    expect(sync.get().dirty).toBe(true)
    sync.undo()
    await settle(sync.settled())
    expect(sync.get().patch!.get('filter1cutoff')).toBe(before)
    expect(synth.nrpns()).toEqual([[8232, encodeNrpn(param('filter1cutoff'), before)!.value]])
  })

  it('sends the new mode’s values after a mode switch on the synth (it sends only the switch)', async () => {
    const { synth, sync } = await setup()
    synth.panel(...knob(7679, 7 * 8)) // Pre-FX type -> EQ
    await settle(sync.settled())
    expect(sync.get().patch!.get('prefxtype')).toBe(7)
    const sent = synth.nrpns().map(([n]) => n)
    expect(sent).not.toContain(7679)
    expect(sent).toEqual(expect.arrayContaining([8431, 8432, 7600, 7616, 7632]))
  })

  it('keeps a value for an inactive mode until the switch, as the synth sends them', async () => {
    const { synth, sync } = await setup()
    sync.set('env1bpmsync', 0)
    synth.panel(...knob(8064, 3072 + 5), ...knob(8064, 1537)) // synced Delay 5, then sync on
    await settle(sync.settled())
    expect(sync.get().patch!.get('env1delaysyncon')).toBe(5)
  })

  it('follows a patch change made on the synth panel directly, discarding local edits', async () => {
    const { synth, sync } = await setup()
    sync.set('filter1cutoff', 900)
    sync.setName('Unsaved edit')
    expect(sync.get().dirty).toBe(true)
    const sentBefore = synth.channelMessages.length
    synth.panel([0xb0, 0, 0], [0xb0, 32, 5], [0xc0, 17])
    await settle(sync.settled())
    const s = sync.get()
    expect(s.origin).toEqual({ bank: 5, patch: 17 })
    expect(s.playing).toEqual({ kind: 'slot', slot: { bank: 5, patch: 17 } })
    expect(s.dirty).toBe(false)
    expect(s.patch?.name).toBe('Sawpressive GD')
    expect(s.undoLabel).toBeNull()
    // The synth is already on that slot: following must not send another program change back.
    expect(synth.channelMessages.slice(sentBefore)).not.toContainEqual([0xc0, 17])
    expect(synth.channelMessages.slice(sentBefore)).not.toContainEqual([0xc0, 0])
    // Knobs now follow the newly loaded patch.
    const cutoff = s.patch!.get('filter1cutoff')
    synth.panel(...knob(8232, 1528))
    await settle(sync.settled())
    expect(sync.get().patch!.get('filter1cutoff')).toBe(191)
    expect(sync.get().patch!.get('filter1cutoff')).not.toBe(cutoff)
  })

  it('ignores other MIDI channels', async () => {
    const { synth, sync } = await setup()
    const cutoff = sync.get().patch!.get('filter1cutoff')
    synth.panel(...knob(8232, 8).map(([s, ...rest]) => [s + 1, ...rest]))
    expect(sync.get().patch!.get('filter1cutoff')).toBe(cutoff)
  })
})
