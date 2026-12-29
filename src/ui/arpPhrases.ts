// Hardware-captured Hydrasynth DR Arp Phrases 1..64 (zero DOM/Node/store dependencies).
// Verified 1:1 against scripts/ab-bench/out/arp-phrases-hw.json and public/synth-processor.js ARP_PHRASES.
export type ArpPhraseEvent = readonly [startStep: number, lenSteps: number, semi: number]
export interface ArpPhraseEntry {
  readonly steps: 16 | 32
  readonly events: readonly ArpPhraseEvent[]
}

export const ARP_PHRASE_MIN = 1
export const ARP_PHRASE_MAX = 64
/** Normal vertical drag: 6 layout px per phrase step; Shift-drag: 18 px per phrase step (fine). */
export const ARP_PHRASE_DRAG_PX_PER_STEP = 6
export const ARP_PHRASE_FINE_DRAG_PX_PER_STEP = 18
/** Keyboard arrows: 1 phrase step; Shift+arrow: 8 phrase steps. */
export const ARP_PHRASE_KEY_STEP = 1
export const ARP_PHRASE_BIG_KEY_STEP = 8

export const ARP_PHRASES: readonly ArpPhraseEntry[] = [
  { steps: 32, events: [[0,2,0],[3,2,0],[6,1,0],[8,5.5,0],[14,1,0],[16,2,0],[19,2,0],[22,1,0],[24,3,1],[27,3,1],[30,2,-2]] }, // P01
  { steps: 16, events: [[0,3,-12],[3,1,-5],[6,2,-2],[8,3,0],[11,1,-2],[14,2,-5]] }, // P02
  { steps: 16, events: [[0,1,-12],[1,1,-5],[2,1,-2],[3,1,3],[4,1,5],[5,1,10],[6,1,5],[7,1,3],[8,1,-12],[9,1,-5],[10,1,-2],[11,1,3],[12,1,5],[13,1,-2],[14,1,10],[15,1,3]] }, // P03
  { steps: 16, events: [[0,2,0],[2,1,5],[3,1,7],[4,1,12],[5,1,7],[6,1,5],[7,1,0],[8,2,3],[10,1,5],[11,1,7],[12,1,10],[13,1,7],[14,1,5],[15,1,3]] }, // P04
  { steps: 16, events: [[0,2,0],[2,1,12],[4,1,0],[5,1,10],[7,1,0],[8,1,12],[9,1,7],[10,1,0],[11,1,0],[12,1,10],[13,1,0],[14,1,12]] }, // P05
  { steps: 16, events: [[0,2,0],[2,1,-5],[3,1,-5],[4,2,-2],[6,2,0],[8,2,0],[10,1,-5],[11,1,-5],[12,2,-2],[14,2,0]] }, // P06
  { steps: 16, events: [[0,1,-12],[1,1,0],[2,1,0],[3,1,0],[4,2,1],[6,1,0],[7,1,0],[8,1,0],[9,1,0],[10,1,0],[11,1,0],[12,1,1],[13,1,1],[14,1,0],[15,1,0]] }, // P07
  { steps: 16, events: [[0,1,0],[1,1,7],[2,1,8],[3,1,12],[4,1,15],[5,1,12],[6,1,12],[7,1,8],[9,1,8],[10,1,7],[11,1,7],[12,1,3],[13,1,3],[14,1,7],[15,1,7]] }, // P08
  { steps: 32, events: [[0,1,0],[2,1,0],[4,1,0],[6,1,12],[7,1,0],[9,1,0],[10,1,0],[12,1,0],[14,1,8],[15,1,7],[16,1,0],[18,1,0],[20,1,0],[22,1,0],[23,1,12],[25,1,0],[26,1,0],[28,1,0],[30,1,10],[31,1,12]] }, // P09
  { steps: 16, events: [[0,1,0],[1,1,10],[2,1,12],[3,1,0],[4,1,10],[5,1,12],[6,1,0],[7,1,10],[8,1,12],[9,1,0],[10,1,10],[11,1,12],[12,1,0],[13,1,10],[14,1,7],[15,1,0]] }, // P10
  { steps: 16, events: [[0,1,0],[1,1,-12],[2,1,-12],[3,1,-2],[4,1,0],[6,1,-12],[7,1,0],[9,1,1],[11,1,1],[12,1,1],[13,1,-12],[14,1,3]] }, // P11
  { steps: 32, events: [[0,1,0],[1,1,0],[2,1,0],[3,1,0],[5,1,0],[6,1,0],[7,1,0],[8,1,0],[9,1,0],[10,1,0],[12,1,0],[14,1,7],[16,1,1],[17,1,1],[18,1,1],[19,1,1],[21,1,1],[22,1,1],[23,1,1],[24,1,1],[25,1,1],[26,1,1],[28,1,3],[30,1,5]] }, // P12
  { steps: 16, events: [[0,1,0],[2,1,5],[4,1,3],[5,1,0],[7,1,7],[8,1,3],[10,1,10],[12,1,12],[13,1,7],[15,1,-2]] }, // P13
  { steps: 32, events: [[0,1,0],[2,1,0],[3,1,0],[4,1,0],[6,1,0],[7,1,0],[8,1,0],[9,1,0],[10,1,0],[11,1,0],[12,1,7],[14,1,7],[16,1,3],[17,1,3],[18,1,3],[20,1,3],[22,1,3],[23,1,3],[24,1,3],[25,1,3],[26,1,3],[27,1,3],[28,1,10],[30,1,10]] }, // P14
  { steps: 16, events: [[0,1,0],[1,1,7],[2,1,10],[3,1,14],[4,1,15],[5,1,14],[6,1,10],[7,1,7]] }, // P15
  { steps: 16, events: [[0,1,12],[1,1,0],[2,1,4],[3,1,0],[4,1,7],[5,1,0],[6,1,4],[7,1,0]] }, // P16
  { steps: 32, events: [[0,1,0],[1,2,7],[3,1,8],[4,3,7],[9,2,7],[11,1,7],[12,1,19],[14,1,7],[16,1,0],[17,2,7],[19,1,8],[20,3,7],[25,2,7],[27,1,7],[28,1,15],[30,1,12]] }, // P17
  { steps: 16, events: [[0,1,0],[3,1,0],[6,1,0],[10,1,3],[12,1,3],[14,1,1]] }, // P18
  { steps: 16, events: [[0,1,0],[1,1,12],[2,1,15],[3,1,17],[4,1,0],[5,1,12],[6,1,14],[7,1,15],[8,1,0],[9,1,7],[10,1,10],[11,1,12],[12,1,0],[13,1,0],[14,1,7],[15,1,8]] }, // P19
  { steps: 16, events: [[0,1,-12],[1,1,-5],[2,1,3],[3,1,5],[4,1,8],[5,1,7],[6,1,3],[7,1,5],[8,1,2],[9,1,3],[10,1,0],[11,1,2],[12,1,-2],[13,1,-5],[14,1,-2],[15,1,0]] }, // P20
  { steps: 32, events: [[0,1,0],[3,1,12],[5,1,0],[6,1,13],[8,1,0],[10,1,12],[12,1,10],[13,1,12],[14,1,-2],[15,1,0],[16,1,0],[19,1,12],[21,1,0],[22,1,13],[24,1,0],[25,1,0],[26,1,12],[28,1,16],[29,1,0],[30,1,12]] }, // P21
  { steps: 16, events: [[0,1,0],[2,1,12],[4,1,0],[5,1,14],[7,1,0],[8,1,15],[10,1,0],[11,1,14],[13,1,0],[14,1,12]] }, // P22
  { steps: 16, events: [[0,1,0],[1,1,0],[2,1,12],[3,1,0],[4,1,15],[5,1,0],[6,1,14],[7,1,0],[8,1,15],[9,1,0],[10,1,17],[11,1,0],[12,1,15],[13,1,0],[14,1,14],[15,1,0]] }, // P23
  { steps: 16, events: [[0,1,0],[2,0.5,0],[3,0.5,0],[5,0.5,0],[7,0.5,-4],[9,0.5,-4],[11,0.5,-2],[13,0.5,-2],[14,0.5,-2]] }, // P24
  { steps: 16, events: [[0,2,0],[4,1,0],[6,1,0],[7,1,12],[8,1,0],[10,1,0],[11,1,0],[13,1,0],[14,2,0]] }, // P25
  { steps: 16, events: [[0,1,0],[1,1,0],[2,1,12],[3,1,0],[4,1,14],[5,1,0],[6,1,17],[7,1,0],[8,1,16],[9,1,0],[10,1,12],[11,1,0],[12,1,14],[13,1,0],[14,1,7],[15,1,0]] }, // P26
  { steps: 32, events: [[0,1,0],[3,1,3],[6,1,5],[8,1,6],[10,1,5],[12,1,3],[13,1,0],[16,1,0],[19,1,12],[22,1,5],[24,1,6],[25,1,5],[26,1,3],[27,1,0],[28,1,-2],[29,1,0]] }, // P27
  { steps: 32, events: [[0,1,0],[1,1,0],[2,1,0],[4,1,0],[6,1,0],[7,1,0],[8,1,-1],[9,1,-1],[10,1,-1],[12,1,-1],[14,1,-1],[15,1,-1],[16,1,-2],[17,1,-2],[18,1,-2],[19,1,-2],[20,1,-2],[22,1,-2],[23,1,-2],[24,1,-3],[26,1,-3],[28,1,-3],[30,1,-3]] }, // P28
  { steps: 16, events: [[0,1,0],[2,1,4],[4,1,5],[5,1,4],[7,1,0],[9,1,12],[11,1,12],[12,1,12],[14,1,12],[15,1,7]] }, // P29
  { steps: 16, events: [[0,1,0],[1,1,-3],[2,1,-5],[3,1,-8],[4,1,-3],[5,1,-5],[6,1,-8],[7,1,-12]] }, // P30
  { steps: 16, events: [[0,1,0],[1,1,4],[2,1,7],[3,1,0],[4,1,12],[5,1,7],[6,1,4],[7,1,0]] }, // P31
  { steps: 32, events: [[0,1,0],[1,1,-12],[2,1,-12],[3,1,-2],[5,1,-12],[6,1,0],[8,1,-12],[9,1,-12],[10,1,-2],[11,1,-12],[12,1,3],[14,1,4],[16,1,5],[17,1,-7],[18,1,-7],[19,1,3],[21,1,-7],[22,1,5],[24,1,-7],[25,1,-7],[26,1,6],[27,1,-7],[28,1,5],[30,1,3]] }, // P32
  { steps: 32, events: [[0,1,0],[1,1,0],[2,1,12],[3,1,0],[4,1,12],[5,1,0],[6,1,0],[7,1,13],[8,1,0],[9,1,0],[10,1,12],[11,1,10],[12,1,0],[13,1,0],[14,1,7],[15,1,0],[16,1,0],[17,1,0],[18,1,12],[19,1,0],[20,1,12],[21,1,0],[22,1,0],[23,1,13],[24,1,12],[25,1,0],[26,1,24],[27,1,0],[28,1,0],[29,1,7],[30,1,0],[31,1,0]] }, // P33
  { steps: 16, events: [[0,1,0],[1,1,0],[2,1,3],[4,1,5],[7,1,0],[9,1,0],[10,1,3],[12,1,5]] }, // P34
  { steps: 16, events: [[0,1,0],[1,1,0],[2,1,4],[3,1,4],[4,1,7],[5,1,7],[6,1,12],[7,1,12]] }, // P35
  { steps: 16, events: [[0,1,0],[1,1,6],[2,1,11],[3,1,16],[4,1,18],[5,1,16],[6,1,11],[7,1,6]] }, // P36
  { steps: 16, events: [[0,1,0],[2,1,-2],[3,1,0],[5,1,-12],[7,1,-12],[8,1,0],[10,1,-2],[11,1,0],[13,1,3],[14,1,0],[15,1,-2]] }, // P37
  { steps: 16, events: [[0,1,0],[2,1,0],[3,1,0],[4,1,12],[5,1,0],[7,1,0],[9,1,10],[10,1,0],[11,1,10],[12,1,8],[14,1,7],[15,1,0]] }, // P38
  { steps: 16, events: [[0,1,0],[3,1,-5],[6,1,0],[8,1,1],[11,1,-4],[14,1,1]] }, // P39
  { steps: 16, events: [[0,1,0],[1,1,3],[2,1,7],[3,1,8],[4,1,7],[5,1,3],[6,1,0],[7,1,3]] }, // P40
  { steps: 16, events: [[0,1,-12],[1,1,-12],[2,1,0],[3,1,-2],[4,1,0],[5,1,-12],[6,1,-2],[7,1,0],[8,1,-12],[9,1,-12],[10,1,0],[11,1,-2],[12,1,3],[13,1,2],[14,1,-2],[15,1,0]] }, // P41
  { steps: 16, events: [[0,1,0],[2,1,-2],[4,1,-12],[5,1,0],[7,1,-12],[8,1,-5],[10,1,-2],[12,1,-12],[13,1,0],[14,1,-5],[15,1,-12]] }, // P42
  { steps: 16, events: [[0,1,0],[2,1,15],[3,1,14],[4,1,10],[5,1,12],[6,1,7],[7,1,5],[8,1,12],[9,1,0],[10,1,3],[11,1,7],[12,1,8],[13,1,7],[14,1,3],[15,1,5]] }, // P43
  { steps: 16, events: [[0,1,-12],[1,1,0],[2,1,0],[3,1,-12],[4,1,0],[5,1,-12],[6,1,-2],[7,1,0],[8,1,-12],[9,1,0],[10,1,0],[11,1,0],[12,1,-12],[13,1,3],[14,1,3],[15,1,4]] }, // P44
  { steps: 16, events: [[0,1,0],[3,1,0],[11,1,0],[12,1,12],[14,1,19]] }, // P45
  { steps: 16, events: [[0,1,0],[1,1,9],[2,1,7],[3,1,9],[4,1,5],[5,1,7],[6,1,4],[7,1,5]] }, // P46
  { steps: 32, events: [[0,2,-12],[2,1,4],[3,1,4],[6,1,5],[8,1,4],[11,1,0],[14,2,-12],[16,2,-12],[18,1,4],[19,1,4],[22,1,5],[24,4,4]] }, // P47
  { steps: 16, events: [[0,1,0],[1,1,0],[2,1,-12],[3,1,2],[5,1,-12],[6,1,0],[8,1,3],[9,1,3],[10,1,-12],[11,1,5],[13,1,-12],[14,1,3]] }, // P48
  { steps: 16, events: [[0,1,0],[1,1,5],[2,1,7],[3,1,8],[5,2,7],[7,1,5]] }, // P49
  { steps: 16, events: [[0,1,0],[1,1,5],[2,1,9],[3,1,9],[4,1,12],[5,1,17],[6,1,21],[7,1,17],[8,1,12],[9,1,12],[10,1,9],[11,1,5]] }, // P50
  { steps: 16, events: [[0,1,0],[1,1,-16],[2,1,-9],[3,1,0],[4,1,3],[5,1,-16],[6,1,-9],[7,1,0],[8,1,8],[9,1,-16],[10,1,-9],[11,1,0],[12,1,3],[13,1,-16],[14,1,-9],[15,1,0]] }, // P51
  { steps: 16, events: [[0,1,0],[1,1,0],[2,1,-5],[3,1,3],[6,1,2],[8,1,0],[9,1,0],[10,1,-5],[11,1,-2],[14,1,0]] }, // P52
  { steps: 16, events: [[0,1,0],[1,1,0],[2,1,0],[3,1,12],[4,1,0],[5,1,0],[6,1,12],[7,1,0],[8,1,0],[9,1,12],[10,1,0],[11,1,0],[12,1,0],[13,1,0],[14,1,12],[15,1,0]] }, // P53
  { steps: 16, events: [[0,1,0],[1,1,0],[2,1,12],[3,1,0],[4,1,0],[5,3,15],[8,1,0],[9,1,14],[10,1,0],[12,1,0],[13,1,7],[14,1,0],[15,1,0]] }, // P54
  { steps: 32, events: [[0,1,0],[3,1,0],[6,3,3],[10,1,2],[12,1,2],[13,1,0],[16,1,0],[18,1,0],[19,1,0],[22,3,-2],[26,1,-5],[28,1,-2],[29,1,0]] }, // P55
  { steps: 16, events: [[0,1,0],[1,1,0],[3,1,3],[6,1,0],[8,1,5],[10,1,0],[11,1,3],[14,1,0]] }, // P56
  { steps: 16, events: [[0,1,0],[1,1,0],[2,4,12],[6,1,10],[8,1,0],[10,1,7],[12,1,5],[14,1,3]] }, // P57
  { steps: 16, events: [[0,1,-12],[1,1,-12],[2,2,0],[4,1,-2],[5,1,0],[6,1,-12],[7,3,0],[10,2,3],[12,1,-2],[13,3,0]] }, // P58
  { steps: 32, events: [[0,1,0],[1,1,0],[2,2,12],[4,1,16],[6,1,0],[7,1,12],[10,2,14],[12,1,10],[13,1,12],[14,2,7],[16,1,0],[18,1,0],[19,1,0],[20,1,16],[22,1,0],[23,1,17],[26,2,24],[28,1,19],[29,1,12],[30,1,7],[31,1,4]] }, // P59
  { steps: 16, events: [[0,1,0],[1,1,3],[2,1,7],[3,1,10],[4,1,15],[5,1,10],[6,1,7],[7,1,3]] }, // P60
  { steps: 16, events: [[0,1,0],[2,1,4],[3,1,7],[4,1,12],[6,1,7],[7,1,4]] }, // P61
  { steps: 16, events: [[0,1,0],[1,1,12],[2,1,0],[3,1,14],[4,1,0],[5,1,7],[6,1,16],[7,1,12],[8,1,0],[9,1,12],[10,1,0],[11,1,14],[12,1,19],[13,1,7],[14,1,12],[15,1,0]] }, // P62
  { steps: 16, events: [[0,1,0],[1,1,12],[2,1,0],[3,2,14],[5,1,12],[6,1,7],[7,1,0],[8,1,0],[9,1,12],[10,1,14],[11,2,19],[13,1,14],[14,1,7],[15,1,0]] }, // P63
  { steps: 16, events: [[0,1,0],[1,1,7],[2,1,12],[3,1,0],[4,1,13],[5,1,12],[6,1,7],[7,1,12],[8,1,0],[9,1,7],[10,1,12],[11,1,7],[12,1,19],[13,1,7],[14,1,12],[15,1,0]] }, // P64
]

export function clampArpPhrase(raw: number): number {
  if (!Number.isFinite(raw)) return ARP_PHRASE_MIN
  return Math.max(ARP_PHRASE_MIN, Math.min(ARP_PHRASE_MAX, Math.round(raw)))
}

export function getArpPhrase(raw: number): ArpPhraseEntry {
  return ARP_PHRASES[clampArpPhrase(raw) - 1]
}

/** Compact label for Overview picker, e.g. 14 -> "P14 · 32s". */
export function formatArpPhraseLabel(raw: number): string {
  const n = clampArpPhrase(raw)
  const entry = ARP_PHRASES[n - 1]
  return `P${String(n).padStart(2, '0')} · ${entry.steps}s`
}

/**
 * Parse typed phrase text ("14", "P14", "p14", "#14", "P14 · 32s") into a clamped 1..64 index.
 * Returns null on invalid input.
 */
export function parseArpPhraseInput(text: string): number | null {
  const m = /^\s*(?:[p#]\s*)?(\d+)(?:\s*(?:[·•\-/]\s*)?\d+\s*s)?\s*$/i.exec(text)
  if (!m) return null
  const n = Number(m[1])
  if (!Number.isFinite(n)) return null
  return clampArpPhrase(n)
}

/** Apply a vertical drag delta (positive = dragged up) from the press-time phrase index. */
export function dragArpPhrase(startRaw: number, deltaPx: number, fine: boolean): number {
  if (!Number.isFinite(deltaPx)) return clampArpPhrase(startRaw)
  const pxPerStep = fine ? ARP_PHRASE_FINE_DRAG_PX_PER_STEP : ARP_PHRASE_DRAG_PX_PER_STEP
  return clampArpPhrase(startRaw + Math.round(deltaPx / pxPerStep))
}

/** Step phrase index from keyboard arrows (direction +1 up / -1 down; Shift = 8 steps). */
export function nudgeArpPhrase(raw: number, direction: number, fine: boolean): number {
  if (!Number.isFinite(direction) || direction === 0) return clampArpPhrase(raw)
  const step = fine ? ARP_PHRASE_BIG_KEY_STEP : ARP_PHRASE_KEY_STEP
  return clampArpPhrase(raw + Math.sign(direction) * step)
}

/** Step phrase index from prev/next buttons (clamped 1..64). */
export function stepArpPhrase(raw: number, delta: number): number {
  if (!Number.isFinite(delta) || delta === 0) return clampArpPhrase(raw)
  return clampArpPhrase(raw + Math.round(delta))
}

export interface PhraseDiagramBar {
  x: number
  y: number
  width: number
  height: number
  step: number
  lenSteps: number
  semi: number
  opacity: number
}

export interface BuildPhraseDiagramOptions {
  phrase: number
  arplength?: number
  arpstepoffset?: number
  arpgate?: number
  x0: number
  x1: number
  yTop: number
  yBot: number
  chance?: number
}

function pseudoRand(i: number, salt = 0): number {
  const v = Math.sin((i + 1) * 12.9898 + salt * 78.233) * 43758.5453
  return v - Math.floor(v)
}

/**
 * Compute real piano-roll bar rectangles for a Phrase inside [x0..x1] x [yTop..yBot].
 * Preserves multi-step ties, 0.5-step notes (Phrase 01/24), arplength truncation,
 * arpstepoffset (raw 0..64 centered at 32, Manual p.79), and linear arpgate scaling (5..100%).
 */
export function buildPhraseDiagramBars(opts: BuildPhraseDiagramOptions): PhraseDiagramBar[] {
  const entry = getArpPhrase(opts.phrase)
  const phraseSteps = entry.steps
  const rawLen = Math.round(opts.arplength ?? 0)
  const patLen = rawLen > 0 ? Math.max(1, Math.min(32, rawLen)) : phraseSteps
  const stepOff = Math.max(-32, Math.min(32, Math.round(opts.arpstepoffset ?? 32) - 32))
  const startCursor = ((stepOff % patLen) + patLen) % patLen
  const gateFrac = Math.max(0.05, Math.min(1, (opts.arpgate ?? 50) / 100))
  const chanceFrac = opts.chance === undefined ? 1 : Math.max(0, Math.min(1, opts.chance / 100))

  let minSemi = Infinity
  let maxSemi = -Infinity
  for (const [, , semi] of entry.events) {
    if (semi < minSemi) minSemi = semi
    if (semi > maxSemi) maxSemi = semi
  }
  if (!Number.isFinite(minSemi)) {
    minSemi = 0
    maxSemi = 0
  }
  const semiSpan = maxSemi - minSemi
  const spanW = Math.max(1, opts.x1 - opts.x0)
  const stepW = spanW / patLen
  const barH = phraseSteps === 32 || patLen > 20 ? 1.8 : 2.1

  const eventByStep = new Map<number, ArpPhraseEvent>()
  for (const ev of entry.events) eventByStep.set(ev[0], ev)

  const bars: PhraseDiagramBar[] = []
  for (let k = 0; k < patLen; k++) {
    const curIdx = (startCursor + k) % patLen
    const stepInPhrase = curIdx % phraseSteps
    const ev = eventByStep.get(stepInPhrase)
    if (!ev) continue
    const evLen = ev[1]
    const semi = ev[2]
    // Cap duration at both the loop boundary and the right edge of the diagram.
    const maxLen = Math.min(evLen, patLen - curIdx, patLen - k)
    if (maxLen <= 0) continue
    const rawW = maxLen * gateFrac * stepW
    const gap = rawW > 2.2 ? 0.5 : 0.15
    const x = opts.x0 + k * stepW + 0.15
    const width = Math.max(0.8, Math.min(opts.x1 - x, rawW - gap))
    const normY = semiSpan > 0 ? (semi - minSemi) / semiSpan : 0.5
    const yc = opts.yBot - normY * (opts.yBot - opts.yTop)
    const opacity = chanceFrac >= 1 || pseudoRand(k, 3) <= chanceFrac ? 0.92 : 0.24
    bars.push({
      x,
      y: yc - barH / 2,
      width,
      height: barH,
      step: k,
      lenSteps: evLen,
      semi,
      opacity,
    })
  }
  return bars
}
