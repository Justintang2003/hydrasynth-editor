import { describe, expect, it } from 'vitest'
import { choicesOf } from '../src/params/display'
import { PARAMS } from '../src/params/generated'
import { Patch, param } from '../src/params/patch'
import { DESTINATION_KEYS, destinationOf, destinationKeysForSourceTokens, freeMacroSlot, freeRoute, modulations, sourceTokensForDestination } from '../src/ui/modDestinations'
import { fixtureBytes } from './fakeSynth'

const names = choicesOf(param('modmatrix1modtarget')).map(([, l]) => l)

describe('mod destinations', () => {
  it('has one entry per destination, and every key it names exists', () => {
    expect(DESTINATION_KEYS).toHaveLength(names.length)
    const known = new Set(PARAMS.map((p) => p.key))
    for (const keys of DESTINATION_KEYS) for (const k of keys ?? []) expect(known.has(k), k).toBe(true)
  })

  it('lines up with the synth’s destination names', () => {
    const check = (key: string, name: string) => expect(names[destinationOf(key)!], key).toBe(name)
    check('arpchance', 'Arp Chance')
    check('osc2cent', 'Osc 2 Pitch')
    check('mutant3warp8', 'Mut 3 Warp 8')
    check('mixernoisefilterratio', 'Noise F1/2')
    check('filter1special', 'Filt 1 Control')
    check('filter2keytrack', 'Filt 2 Keytrack')
    check('prefx7param2', 'Pre-FX Param2')
    check('delaytimesyncon', 'Delay Time')
    check('postfxwet', 'Post-FX Dry/Wet')
    check('env5releasesyncoff', 'Env 5 Release')
    check('lfo5level', 'LFO 5 Level')
    check('modmatrix32depth', 'Matrix 32 Depth')
    check('macro8panelvalue', 'Macro 8')
    check('voiceglidetime', 'Glide Time')
    expect(names[DESTINATION_KEYS.indexOf(null, 200)]).toBe('CV Mod Out 1')
  })

  it('finds what modulates a param, and free routes and macro slots', () => {
    const p = new Patch(fixtureBytes())
    for (let r = 1; r <= 32; r++) {
      p.set(`modmatrix${r}modtarget`, 0)
      p.set(`modmatrix${r}modsource`, 0)
    }
    for (let m = 1; m <= 8; m++) for (let s = 1; s <= 8; s++) p.set(`macro${m}target${s}`, 0)
    expect(freeRoute(p)).toBe(1)
    p.set('modmatrix1modtarget', destinationOf('filter1cutoff')!)
    expect(modulations(p).get('filter1cutoff')).toBeUndefined() // no source yet
    p.set('modmatrix1modsource', 3)
    p.set('macro2target1', destinationOf('filter1cutoff')!)
    expect(modulations(p).get('filter1cutoff')).toEqual([
      { kind: 'matrix', route: 1 },
      { kind: 'macro', macro: 2, slot: 1 },
    ])
    expect(freeRoute(p)).toBe(2)
    expect(freeMacroSlot(p, 2)).toBe(2)
  })

  it('resolves bidirectional hover relations between sources and destinations', () => {
    const p = new Patch(fixtureBytes())
    for (let r = 1; r <= 32; r++) {
      p.set(`modmatrix${r}modtarget`, 0)
      p.set(`modmatrix${r}modsource`, 0)
    }
    for (let m = 1; m <= 8; m++) {
      for (let s = 1; s <= 8; s++) p.set(`macro${m}target${s}`, 0)
      p.set(`filter1env1amount`, 512)
      p.set(`filter2env1amount`, 512)
      p.set(`filter1lfo1amount`, 512)
      p.set(`filter2lfo1amount`, 512)
      p.set(`filter1keytrack`, 512)
      p.set(`filter2keytrack`, 512)
    }
    p.set('modmatrix1modsource', 3) // Env 3
    p.set('modmatrix1modtarget', destinationOf('filter1cutoff')!)
    p.set('modmatrix2modsource', 11) // LFO 1 Unipolar
    p.set('modmatrix2modtarget', destinationOf('osc1wavscan')!)
    p.set('macro2target1', destinationOf('filter2cutoff')!)

    expect([...destinationKeysForSourceTokens(p, ['matrix:3'])]).toEqual(['filter1cutoff'])
    expect([...destinationKeysForSourceTokens(p, ['matrix:6', 'matrix:11'])]).toEqual(['osc1wavscan'])
    expect([...destinationKeysForSourceTokens(p, ['macro:2'])]).toEqual(['filter2cutoff'])
    expect([...sourceTokensForDestination(p, 'filter1cutoff')]).toEqual(['matrix:3'])
    expect([...sourceTokensForDestination(p, 'filter2cutoff')]).toEqual(['macro:2'])
    expect([...sourceTokensForDestination(p, 'osc1wavscan')]).toEqual(['matrix:11'])
    // Built-in filter Env 1 / LFO 1 / Keytrack amounts participate too.
    p.set('filter1env1amount', 700)
    expect(sourceTokensForDestination(p, 'filter1cutoff').has('matrix:1')).toBe(true)
    expect(destinationKeysForSourceTokens(p, ['matrix:1']).has('filter1cutoff')).toBe(true)
  })
})
