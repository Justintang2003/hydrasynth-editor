// What the synth sends on its channel when it's played or edited from its panel (Param TX =
// NRPN): every knob as CC 99/98/6/38, the value complete with CC 38; a patch change as bank
// select (CC 0 / 32) and program change (seen 2026-10-08).

export interface IncomingHandlers {
  nrpn(param: number, value: number): void
  program(bank: number, patch: number): void
}

/**
 * Feeds channel messages in, calls back with whole NRPNs and program changes on `channel`.
 *
 * NRPN state handling:
 * - CC 99 / CC 98 select the parameter. Starting a new selection clears any data-entry bytes
 *   left over from the previous parameter, so a partial frame can never complete against the
 *   wrong number.
 * - CC 6 / CC 38 carry the Data Entry MSB / LSB. A callback fires only after both have arrived.
 * - After a complete NRPN, CC 6 and CC 38 are cleared (but CC 99 / CC 98 stay selected). This
 *   allows consecutive updates of the same parameter that omit the NRPN selection bytes, while
 *   a lone CC 6 (or a stale CC 38) can never combine with the previous frame's other byte.
 */
export function incomingParser(channel: () => number, on: IncomingHandlers) {
  const cc: Record<number, number> = {}
  return (m: Uint8Array) => {
    if (!m || m.length < 2) return
    const status = m[0] & 0xf0
    if ((m[0] & 0x0f) !== channel() - 1) return
    if (status === 0xb0) {
      if (m.length < 3) return
      const num = m[1] & 0x7f
      const value = m[2] & 0x7f
      cc[num] = value
      if (num === 99 || num === 98) {
        // A new parameter selection invalidates a half-finished Data Entry frame.
        delete cc[6]
        delete cc[38]
      } else if (num === 38) {
        if (cc[99] !== undefined && cc[98] !== undefined && cc[6] !== undefined) {
          on.nrpn((cc[99] << 7) | cc[98], (cc[6] << 7) | value)
        }
        // Consume the data-entry bytes, keeping the selected NRPN for same-parameter updates.
        delete cc[6]
        delete cc[38]
      }
    } else if (status === 0xc0) {
      on.program(cc[32] ?? 0, m[1] & 0x7f)
    }
  }
}
