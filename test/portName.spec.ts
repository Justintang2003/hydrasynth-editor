import { describe, expect, it } from 'vitest'
import { DEFAULT_PORT_NAME, isDeluxePort, isHydrasynthPortName, portDisplayName } from '../src/midi/portName'
import { findHydrasynth } from '../src/midi/transport'

/** Just enough of a MIDIPort for findHydrasynth. */
const port = (name: string) => ({ name }) as MIDIPort
const access = (inputs: string[], outputs: string[]) =>
  ({
    inputs: new Map(inputs.map((n, i) => [`in${i}`, port(n)])),
    outputs: new Map(outputs.map((n, i) => [`out${i}`, port(n)])),
  }) as unknown as MIDIAccess

describe('Hydrasynth port names', () => {
  it('recognises every model, whatever the case', () => {
    for (const name of [
      'Hydrasynth DR',
      'Hydrasynth Deluxe',
      'Hydrasynth Explorer',
      'Hydrasynth Keyboard',
      'hydrasynth deluxe',
      'HYDRASYNTH DR Port 1',
    ]) {
      expect(isHydrasynthPortName(name)).toBe(true)
    }
    for (const name of ['', undefined, null, 'IAC Driver Bus 1', 'Arturia KeyStep', 'Hydra Scope']) {
      expect(isHydrasynthPortName(name)).toBe(false)
    }
  })

  it('shows the connected port, or a generic Hydrasynth when its name is unknown', () => {
    expect(portDisplayName('Hydrasynth DR')).toBe('Hydrasynth DR')
    expect(portDisplayName('Hydrasynth Deluxe')).toBe('Hydrasynth Deluxe')
    expect(portDisplayName('  Hydrasynth Deluxe  ')).toBe('Hydrasynth Deluxe')
    expect(portDisplayName('')).toBe('Hydrasynth')
    expect(portDisplayName('   ')).toBe('Hydrasynth')
    expect(portDisplayName(undefined)).toBe('Hydrasynth')
    expect(portDisplayName(null)).toBe('Hydrasynth')
    expect(DEFAULT_PORT_NAME).toBe('Hydrasynth')
  })

  it('knows a Deluxe port from the Desktop one', () => {
    expect(isDeluxePort('Hydrasynth Deluxe')).toBe(true)
    expect(isDeluxePort('Hydrasynth Deluxe IN')).toBe(true)
    expect(isDeluxePort('Hydrasynth DR')).toBe(false)
    expect(isDeluxePort('Hydrasynth')).toBe(false)
    expect(isDeluxePort('')).toBe(false)
  })
})

describe('Web MIDI port lookup', () => {
  it('finds a Hydrasynth Deluxe, or a Desktop ("DR")', () => {
    const deluxe = findHydrasynth(access(['IAC Driver Bus 1', 'Hydrasynth Deluxe'], ['Hydrasynth Deluxe']))
    expect(deluxe?.input.name).toBe('Hydrasynth Deluxe')
    expect(deluxe?.output.name).toBe('Hydrasynth Deluxe')

    const dr = findHydrasynth(access(['Hydrasynth DR'], ['Hydrasynth DR']))
    expect(dr?.input.name).toBe('Hydrasynth DR')
    expect(dr?.output.name).toBe('Hydrasynth DR')
  })

  it('pairs the output of the same synth when two Hydrasynths are connected', () => {
    // Outputs listed in the other order: the Deluxe input still gets the Deluxe output.
    const both = findHydrasynth(access(['Hydrasynth Deluxe', 'Hydrasynth DR'], ['Hydrasynth DR', 'Hydrasynth Deluxe']))
    expect(both?.input.name).toBe('Hydrasynth Deluxe')
    expect(both?.output.name).toBe('Hydrasynth Deluxe')

    const dr = findHydrasynth(access(['Hydrasynth DR'], ['Hydrasynth DR', 'Hydrasynth Deluxe']))
    expect(dr?.output.name).toBe('Hydrasynth DR')
  })

  it('needs both an input and an output, and ignores other devices', () => {
    expect(findHydrasynth(access([], ['Hydrasynth Deluxe']))).toBeNull()
    expect(findHydrasynth(access(['Hydrasynth Deluxe'], []))).toBeNull()
    expect(findHydrasynth(access(['IAC Driver Bus 1'], ['IAC Driver Bus 1']))).toBeNull()
  })
})
