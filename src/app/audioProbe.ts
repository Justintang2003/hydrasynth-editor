// Records a short passage from the active audio input (native CoreAudio bridge for MOTU M4
// Ch 3+4, or the browser Web Audio fallback) and turns it into a compact timbre profile for
// the Tutor AI, using the same single-note analysis as the WAV-to-patch feature.
import { analyse, type SoundAnalysis } from '../audio/analyse'
import { BAND_HZ } from '../audio/bands'
import { noteName } from '../audio/pitch'
import { formatChannelsLabel } from './scopeAudioInput'
import { webScopeInput } from './scopeAudioInput'
import { nativeScopeBridge } from './nativeScopeBridge'

export interface AudioProbe {
  summary: string
  short: string
  source: string
  seconds: number
  analysis: SoundAnalysis
  capturedAt: number
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
const round = (v: number, digits = 1) => {
  if (!Number.isFinite(v)) return '?'
  const p = 10 ** digits
  return String(Math.round(v * p) / p)
}
const fmtTime = (s: number) => {
  if (!Number.isFinite(s) || s <= 0) return '0ms'
  if (s < 0.01) return `${round(s * 1000, 1)}ms`
  if (s < 1) return `${Math.round(s * 1000)}ms`
  return `${round(s, 2)}s`
}
const signed = (v: number, digits = 1) => `${v >= 0 ? '+' : '−'}${round(Math.abs(v), digits)}`

function bandLabel(hz: number): string {
  return hz >= 1000 ? `${hz / 1000}k` : String(hz)
}

function brightnessWord(a: SoundAnalysis): string {
  if (a.clarity < 0.6 || a.spectrum.share < 0.5) return '噪声/打击感'
  const c = a.spectrum.centroid
  if (c < 1.6) return '纯净/柔和'
  if (c < 3.2) return '温暖/圆润'
  if (c < 6.5) return '明亮/泛音丰富'
  return '尖锐/金属感'
}

function harmonicShape(a: SoundAnalysis): string {
  const levels = a.spectrum.levels.slice(0, 8).map((l, i) => `${i + 1}:${round(l, 1)}`)
  const even = a.spectrum.amps?.length > 2 ? a.spectrum.amps.filter((_, i) => (i + 1) % 2 === 0).reduce((s, v) => s + v, 0) : 0
  const odd = a.spectrum.amps?.length > 2 ? a.spectrum.amps.filter((_, i) => (i + 1) % 2 === 1).reduce((s, v) => s + v, 0) : 0
  const oddEven = odd + even > 0 ? odd / (odd + even) : 0.5
  const parity = oddEven > 0.62 ? '奇数谐波占优（近方波/脉冲/单簧管）' : oddEven < 0.38 ? '偶数谐波占优（近八度叠加）' : '奇偶谐波较均衡'
  return `前8次谐波相对峰值(dB): ${levels.join(', ')}；谐波质心 ${round(a.spectrum.centroid, 2)}；谐波能量占比 ${round(a.spectrum.share * 100, 0)}%；${parity}`
}

export function summarizeSoundAnalysis(a: SoundAnalysis): { summary: string; short: string } {
  const pitch = `${noteName(a.midi)} (${round(a.f0, 1)} Hz, ${signed(a.cents, 0)} cents, MIDI ${a.midi}), 重复清晰度 clarity ${round(a.clarity, 2)}`
  const env = `Attack ${fmtTime(a.adsr.attackS)}, Decay ${fmtTime(a.adsr.decayS)}, Sustain ${round(clamp(a.adsr.sustain, 0, 1) * 100, 0)}%, Release ${fmtTime(a.adsr.releaseS)}；onset ${fmtTime(a.onsetS)}, peak ${fmtTime(a.peakS)}, end ${fmtTime(a.endS)}${a.held ? '（采样结束时仍在发声，Release 未完整录到）' : ''}`
  const bands = a.bands.map((v, i) => `${bandLabel(BAND_HZ[i] ?? 0)}Hz:${Number.isFinite(v) ? round(v, 0) : '?'}`).join(', ')
  const bright = a.brightness.filter((b) => Number.isFinite(b.hz))
  let brightLine = `谐波质心 ${round(a.spectrum.centroid, 2)}（越低越圆润，越高越亮/尖锐）`
  if (bright.length > 0) {
    const loud = bright.filter((b) => b.db > -30)
    const pool = loud.length ? loud : bright
    let max = pool[0]
    let min = pool[0]
    for (const b of pool) {
      if (b.hz > max.hz) max = b
      if (b.hz < min.hz) min = b
    }
    const start = pool[0]
    const end = pool[pool.length - 1]
    brightLine += `；亮度轨迹 spectral centroid 峰值约 ${Math.round(max.hz)} Hz @${fmtTime(max.t)}，最低约 ${Math.round(min.hz)} Hz @${fmtTime(min.t)}（起点 ${Math.round(start.hz)} Hz → 末端 ${Math.round(end.hz)} Hz）`
  }
  const parts: string[] = []
  if (a.glide) parts.push(`音高滑音/下砸: 起始偏离 ${signed(a.glide.semitones, 1)} 半音，半程 ${fmtTime(a.glide.halfS)}，九成 ${fmtTime(a.glide.tenthS)}`)
  if (a.vibrato) parts.push(`颤音 vibrato: ${round(a.vibrato.rateHz, 1)} Hz, 深度 ±${round(a.vibrato.depth, 1)} cents`)
  if (a.tremolo) parts.push(`震音 tremolo: ${round(a.tremolo.rateHz, 1)} Hz, 深度 ±${round(a.tremolo.depth, 1)} dB`)
  if (a.movement) {
    const m = a.movement
    if (m.pitch) parts.push(`慢速音高摆动: ${round(m.pitch.rateHz, 2)} Hz ±${round(m.pitch.depth, 1)} cents`)
    if (m.level) parts.push(`慢速音量摆动: ${round(m.level.rateHz, 2)} Hz ±${round(m.level.depth, 1)} dB`)
    if (m.timbre) parts.push(`慢速音色摆动: ${round(m.timbre.rateHz, 2)} Hz（滤波/波形在缓慢开合）`)
    if (m.beat) parts.push(`拍频/失谐拍: ${round(m.beat.rateHz, 2)} Hz, ${round(m.beat.depth, 1)} dB`)
  }
  if (a.second) {
    const s = a.second
    const kind = s.kind === 'sub' ? '低八度 Sub' : s.kind === 'octave' ? '高八度叠加' : `另一振荡器/音程`
    parts.push(`第二音源: ${kind} ${signed(s.semitones, 2)} 半音, 相对主音峰值 ${round(s.db, 1)} dB${s.movement ? '（自身也有运动）' : ''}`)
  }
  if (a.voices && a.voices.length) {
    parts.push(`齐奏/多声部: ${a.voices.length} 个声部，偏离主音 ${a.voices.map((v) => `${signed(v.cents, 1)}c/${round(v.db, 1)}dB`).join(', ')}`)
  }
  if (a.tine) parts.push(`FM Tine / 金属起音: 比例约 ${round(a.tine.ratio, 2)}:1, 强度 ${round(a.tine.db, 1)} dB, ${fmtTime(a.tine.fadeS)} 内衰减 20dB`)
  const d = a.dirt
  const dirtBits: string[] = []
  if (d.noise) dirtBits.push(`谐波间噪声 ${round(d.noise.db, 1)} dB, 斜率 ${round(d.noise.slope, 1)} dB/oct（白0/粉-3/褐-6）`)
  if (d.detune) dirtBits.push(`失谐拍频 ${round(d.detune.cents, 1)} cents / ${round(d.detune.depth, 1)} dB`)
  if (d.chorus) dirtBits.push(`合唱/合奏感 ${round(d.chorus.cents, 1)} cents, 拍动 ${round(d.chorus.beat, 1)} dB${d.chorus.rateHz ? ` @${round(d.chorus.rateHz, 2)}Hz` : ''}`)
  if (d.drift > 0.5) dirtBits.push(`音高漂移 ${round(d.drift, 1)} cents RMS`)
  if (dirtBits.length) parts.push(`质感/杂质: ${dirtBits.join('；')}`)
  else parts.push('质感/杂质: 很干净，未见明显噪声、失谐或合唱扩散')
  const warnings = a.warnings.map((w) =>
    w === 'clipped' ? '削波(clipped)' : w === 'no very short' ? '过短' : w === 'very short' ? '过短' : w === 'no clear single note' ? '无清晰单一音高（可能是和弦/噪声/打击）' : w === 'inharmonic or noisy' ? '非谐波/噪声成分强' : w,
  )
  const summary = [
    `- 音高与音准: ${pitch}`,
    `- 谐波结构（峰值时）: ${harmonicShape(a)}`,
    `- 八度频段（相对最响频段 dB）: ${bands}`,
    `- 亮度与音色变化: ${brightLine}`,
    `- 振幅包络（近似 ADSR）: ${env}`,
    `- 动态/调制/音源: ${parts.join('；')}`,
    `- 系统判断: 主音色印象 = ${brightnessWord(a)}${warnings.length ? `；注意: ${warnings.join(', ')}` : ''}`,
  ].join('\n')

  const c = a.clarity
  const short = `${noteName(a.midi)} · ${brightnessWord(a)} · A ${fmtTime(a.adsr.attackS)} · D ${fmtTime(a.adsr.decayS)} · S ${round(clamp(a.adsr.sustain, 0, 1) * 100, 0)}% · clarity ${round(c, 2)}`
  return { summary, short }
}

function describeInput(): string {
  const native = nativeScopeBridge.getState()
  if (native.available && native.active) {
    const ch = formatChannelsLabel(native.channels, native.channelCount)
    return `CoreAudio ${native.deviceName || 'input'} ${ch} @${Math.round(native.sampleRate || 48000)}Hz`
  }
  const web = webScopeInput.getState()
  if (web.active) {
    const ch = formatChannelsLabel(web.channels, web.channelCount)
    return `WebAudio input ${ch} @${Math.round(web.sampleRate || 48000)}Hz`
  }
  return ''
}

/** Record `seconds` from the currently active scope input and analyse it. */
export async function recordAndAnalyseAudio(seconds = 4): Promise<AudioProbe> {
  const native = nativeScopeBridge.getState()
  const web = webScopeInput.getState()
  let audio: { samples: Float32Array; sampleRate: number }
  if (native.available && native.active) {
    audio = await nativeScopeBridge.record(seconds)
  } else if (web.active) {
    audio = await webScopeInput.record(seconds)
  } else {
    throw new Error('没有活动的音频输入。请先在 OSCILLOSCOPE 里连接输入设备（MOTU M4 的 CoreAudio Ch 3+4）。')
  }
  if (audio.samples.length < Math.round(0.1 * audio.sampleRate)) throw new Error('录音太短，请重试')
  let analysis: SoundAnalysis
  try {
    analysis = analyse({ samples: audio.samples, sampleRate: audio.sampleRate })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (/silent/i.test(msg)) throw new Error('录音几乎静音：请先在 Hydrasynth 上弹奏一个音，再点击采集。')
    if (/too short/i.test(msg)) throw new Error('录音太短：请弹奏一个音并保持到采集完成。')
    throw err
  }
  const { summary, short } = summarizeSoundAnalysis(analysis)
  const source = describeInput() || 'audio input'
  return {
    summary,
    short,
    source,
    seconds: audio.samples.length / audio.sampleRate,
    analysis,
    capturedAt: Date.now(),
  }
}
