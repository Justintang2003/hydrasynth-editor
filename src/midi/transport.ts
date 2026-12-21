/** What the session needs from MIDI: whole messages out, whole messages in. */
import { isMaxJweb } from './maxBridge'
import { isHydrasynthPortName } from './portName'

export interface MidiTransport {
  send(message: Uint8Array): void
  subscribe(listener: (message: Uint8Array) => void): () => void
}

export interface MidiPortPair {
  input: MIDIInput
  output: MIDIOutput
}

/** Why this page can't use Web MIDI at all, or null when it can (permission is asked later, on Connect). */
export function webMidiUnavailable(): string | null {
  if (isMaxJweb()) return null
  if ('requestMIDIAccess' in navigator) return null
  // Browsers only offer Web MIDI on secure pages: a file opened from disk or a plain-http host has none.
  if (!window.isSecureContext) return 'Web MIDI needs the served page: open the editor with the start script, not from disk.'
  return 'This browser doesn\u2019t support Web MIDI. Use Chrome, Edge or Firefox.'
}

export async function requestWebMidi(): Promise<MIDIAccess> {
  if (!navigator.requestMIDIAccess) throw new Error('This browser has no Web MIDI')
  return navigator.requestMIDIAccess({ sysex: true })
}

/**
 * The synth's ports: the first input named like a Hydrasynth (Desktop "DR", Deluxe, Explorer or
 * Keyboard), with the output of the same device (same port name) when there is one -- so two
 * Hydrasynths connected at once aren't mixed -- else the first matching output.
 */
export function findHydrasynth(access: MIDIAccess): MidiPortPair | null {
  const isHydra = (p: MIDIPort) => isHydrasynthPortName(p.name)
  const input = [...access.inputs.values()].find(isHydra)
  if (!input) return null
  const outputs = [...access.outputs.values()].filter(isHydra)
  const output = outputs.find((p) => p.name === input.name) ?? outputs[0]
  return output ? { input, output } : null
}

export function webMidiTransport({ input, output }: MidiPortPair): MidiTransport {
  const listeners = new Set<(message: Uint8Array) => void>()
  input.onmidimessage = (e) => {
    if (!e.data || e.data[0] >= 0xf8) return
    for (const l of listeners) l(e.data)
  }
  return {
    // A port that has gone throws on send; its replies time out instead (the store says it's gone).
    send: (message) => {
      if (output.state === 'connected') output.send(message)
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
