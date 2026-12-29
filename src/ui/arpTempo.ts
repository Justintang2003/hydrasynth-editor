// ARPEGGIATOR Tempo control helpers: the patch param is raw 300..2400 = 30.0..240.0 BPM
// in 0.1 BPM steps (DISPLAY_TABLES[4]). The Overview header exposes the same value as a
// compact drag/type field.
export const ARP_TEMPO_MIN_RAW = 300
export const ARP_TEMPO_MAX_RAW = 2400
export const ARP_TEMPO_MIN_BPM = 30
export const ARP_TEMPO_MAX_BPM = 240

/** Normal vertical drag: 4 raw units (0.4 BPM) per layout px; Shift-drag: 1 raw (0.1 BPM). */
export const ARP_TEMPO_DRAG_RAW_PER_PX = 4
export const ARP_TEMPO_FINE_DRAG_RAW_PER_PX = 1
/** Keyboard arrows: 0.1 BPM (1 raw); Shift+arrow: 1.0 BPM (10 raw). */
export const ARP_TEMPO_KEY_STEP_RAW = 1
export const ARP_TEMPO_FINE_KEY_STEP_RAW = 10

export function clampArpTempoRaw(raw: number): number {
  return Math.max(ARP_TEMPO_MIN_RAW, Math.min(ARP_TEMPO_MAX_RAW, Math.round(raw)))
}

/** Numeric BPM text without the unit, e.g. raw 1200 -> "120.0". */
export function formatArpTempoBpm(raw: number): string {
  return (clampArpTempoRaw(raw) / 10).toFixed(1)
}

/**
 * Parse typed BPM ("128", "128.5", "128.5 bpm"; a comma decimal is accepted too) into a
 * clamped raw value rounded to 0.1 BPM. Returns null on invalid text.
 */
export function parseArpTempoInput(text: string): number | null {
  const m = /^\s*([+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+))\s*(?:bpm)?\s*$/i.exec(text)
  if (!m) return null
  const bpm = Number(m[1].replace(',', '.'))
  if (!Number.isFinite(bpm)) return null
  const clamped = Math.max(ARP_TEMPO_MIN_BPM, Math.min(ARP_TEMPO_MAX_BPM, bpm))
  return clampArpTempoRaw(clamped * 10)
}

/** Apply a vertical drag delta (positive = dragged up) from the press-time raw value. */
export function dragArpTempo(startRaw: number, deltaPx: number, fine: boolean): number {
  const perPx = fine ? ARP_TEMPO_FINE_DRAG_RAW_PER_PX : ARP_TEMPO_DRAG_RAW_PER_PX
  if (!Number.isFinite(deltaPx)) return clampArpTempoRaw(startRaw)
  return clampArpTempoRaw(startRaw + deltaPx * perPx)
}

/** Step the tempo from a keyboard arrow (direction +1 up / -1 down). */
export function nudgeArpTempo(raw: number, direction: number, fine: boolean): number {
  const step = fine ? ARP_TEMPO_FINE_KEY_STEP_RAW : ARP_TEMPO_KEY_STEP_RAW
  return clampArpTempoRaw(raw + Math.sign(direction) * step)
}
