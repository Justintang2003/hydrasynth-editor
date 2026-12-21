// The Hydrasynth family's USB MIDI port names: "Hydrasynth DR" (Desktop), "Hydrasynth Deluxe",
// "Hydrasynth Explorer", "Hydrasynth Keyboard". They all carry "Hydrasynth" in their name.

const HYDRA = /hydrasynth/i
const DELUXE = /deluxe/i

/** Shown for the connected synth when its port name isn't known. */
export const DEFAULT_PORT_NAME = 'Hydrasynth'

/** Whether a MIDI port name belongs to a Hydrasynth (any model, whatever the case). */
export function isHydrasynthPortName(name?: string | null): boolean {
  return HYDRA.test(name ?? '')
}

/** The port's own name (e.g. "Hydrasynth DR", "Hydrasynth Deluxe"), or the generic fallback. */
export function portDisplayName(port?: string | null): string {
  const name = (port ?? '').trim()
  return name || DEFAULT_PORT_NAME
}

/**
 * Whether the connected port is a Hydrasynth Deluxe. Its Single-mode patches live in the same
 * banks A-H as the Desktop's; it adds Multi mode and banks M1-M5, which this editor doesn't touch.
 */
export function isDeluxePort(port?: string | null): boolean {
  return DELUXE.test(port ?? '')
}
