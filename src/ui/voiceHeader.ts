// VOICES header helper controls: Pitch Bend Range (raw 0..24 st, NRPN 8129) and
// Vibrato Amount (raw 0..120 = DISPLAY_TABLES[43] "0.0".."12.0", NRPN 8131).
// Pure helpers shared with the Editor without DOM / store / WebSynth dependencies.
export const VOICE_PITCH_BEND_MIN = 0
export const VOICE_PITCH_BEND_MAX = 24
export const VOICE_PITCH_BEND_PX_PER_ST = 6
export const VOICE_PITCH_BEND_FINE_PX_PER_ST = 18
export const VOICE_PITCH_BEND_KEY_STEP = 1
export const VOICE_PITCH_BEND_FINE_KEY_STEP = 6

export const VOICE_VIBRATO_MIN = 0
export const VOICE_VIBRATO_MAX = 120
export const VOICE_VIBRATO_DRAG_RAW_PER_PX = 0.5
export const VOICE_VIBRATO_FINE_DRAG_RAW_PER_PX = 0.125
export const VOICE_VIBRATO_KEY_STEP_RAW = 1
export const VOICE_VIBRATO_FINE_KEY_STEP_RAW = 10

export function clampPitchBendRaw(raw: number): number {
  return Math.max(VOICE_PITCH_BEND_MIN, Math.min(VOICE_PITCH_BEND_MAX, Math.round(raw)))
}

/** Integer semitone text without the unit, e.g. raw 2 -> "2". */
export function formatPitchBend(raw: number): string {
  return String(clampPitchBendRaw(raw))
}

/** Parse typed semitones ("2", "2 st", "±2", "2.4", "12") -> clamped integer 0..24. */
export function parsePitchBendInput(text: string): number | null {
  const m = /^\s*([+\-±]?)\s*(\d+(?:[.,]\d*)?|[.,]\d+)\s*(?:st|semitones?)?\s*$/i.exec(text)
  if (!m) return null
  const n = Number(m[2].replace(',', '.'))
  if (!Number.isFinite(n)) return null
  return clampPitchBendRaw(m[1] === '-' ? -n : n)
}

/** Apply a vertical drag delta (positive = dragged up) from the press-time raw value. */
export function dragPitchBend(startRaw: number, deltaPx: number, fine: boolean): number {
  if (!Number.isFinite(deltaPx)) return clampPitchBendRaw(startRaw)
  const pxPerSt = fine ? VOICE_PITCH_BEND_FINE_PX_PER_ST : VOICE_PITCH_BEND_PX_PER_ST
  return clampPitchBendRaw(startRaw + deltaPx / pxPerSt)
}

/** Step semitones from a keyboard arrow (direction +1 up / -1 down). */
export function nudgePitchBend(raw: number, direction: number, fine: boolean): number {
  const step = fine ? VOICE_PITCH_BEND_FINE_KEY_STEP : VOICE_PITCH_BEND_KEY_STEP
  return clampPitchBendRaw(raw + Math.sign(direction) * step)
}

export function clampVibratoAmountRaw(raw: number): number {
  return Math.max(VOICE_VIBRATO_MIN, Math.min(VOICE_VIBRATO_MAX, Math.round(raw)))
}

/** Vibrato amount text with one fixed decimal, e.g. raw 15 -> "1.5". */
export function formatVibratoAmount(raw: number): string {
  return (clampVibratoAmountRaw(raw) / 10).toFixed(1)
}

/** Parse typed vibrato amount ("1.5", "1,5", "1.5 st", "12") -> clamped raw 0..120 rounded to 0.1. */
export function parseVibratoAmountInput(text: string): number | null {
  const m = /^\s*([+\-±]?)\s*(\d+(?:[.,]\d*)?|[.,]\d+)\s*(?:st|semitones?)?\s*$/i.exec(text)
  if (!m) return null
  const n = Number(m[2].replace(',', '.'))
  if (!Number.isFinite(n)) return null
  return clampVibratoAmountRaw((m[1] === '-' ? -n : n) * 10)
}

/** Apply a vertical drag delta (positive = dragged up) from the press-time raw value. */
export function dragVibratoAmount(startRaw: number, deltaPx: number, fine: boolean): number {
  if (!Number.isFinite(deltaPx)) return clampVibratoAmountRaw(startRaw)
  const perPx = fine ? VOICE_VIBRATO_FINE_DRAG_RAW_PER_PX : VOICE_VIBRATO_DRAG_RAW_PER_PX
  return clampVibratoAmountRaw(startRaw + deltaPx * perPx)
}

/** Step vibrato amount from a keyboard arrow (1 raw = 0.1; Shift = 10 raw = 1.0). */
export function nudgeVibratoAmount(raw: number, direction: number, fine: boolean): number {
  const step = fine ? VOICE_VIBRATO_FINE_KEY_STEP_RAW : VOICE_VIBRATO_KEY_STEP_RAW
  return clampVibratoAmountRaw(raw + Math.sign(direction) * step)
}
