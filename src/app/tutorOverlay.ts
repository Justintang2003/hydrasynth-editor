import { formatValue } from '../params/display'
import { initPatchBytes } from '../params/initPatch'
import { PARAM_BY_KEY, Patch, param } from '../params/patch'
import { useEditor } from './store'
import { DESTINATION_KEYS, destinationOf } from '../ui/modDestinations'
import { recordAndAnalyseAudio } from './audioProbe'
import { nativeScopeBridge } from './nativeScopeBridge'
import { formatChannelsLabel, webScopeInput } from './scopeAudioInput'
import {
  BYOK_PRESETS,
  ByokError,
  applyByokPreset,
  callByokJson,
  clearByokApiKey,
  filterByokModels,
  getByokApiKey,
  getByokPreset,
  isOllamaEndpoint,
  listByokModels,
  loadByokConfig,
  saveByokConfig,
  setByokApiKey,
  testByokConnection,
  validateByokConfig,
  type ByokConfig,
  type ByokModelOption,
  type ByokPresetId,
  type ByokRuntimeConfig,
  type TutorBackendMode,
} from './tutorByok'
import {
  buildAnalyzeInstruction,
  buildAskInstruction,
  buildMacroInstruction,
  buildReviewInstruction,
} from './tutorPrompts'
import {
  buildChipActions,
  canReplayPlan,
  clampPanelPos,
  overviewModTargetKey,
  resolveChipTargets,
  resolveModParamInfo,
  chooseAuditionNote,
  modActionOwnedKeys,
  modulationChipLabel,
  modTargetLabel,
  formatModParamValue,
  modulationGroupOfKey,
  normalizeModulationChips,
  createStepSnapshot,
  computeRollbackParams,
  rollbackStepsFrom,
  filterReviewNotesFrom,
  type StepSnapshot,
  TUTOR_ANIMATE_STORAGE_KEY,
  formatRouteDisplaySummary,
  formatStepMenuItems,
  formatStepRunLabel,
  getDemoButtonLabel,
  parseKeyValueChip,
  parseRouteChip,
  prepareActionForExecution,
  resolveAnimatePreference,
  resolveDestinationId,
  type PanelPos,
  type TutorAction,
  type TutorOverlayPayload,
  type TutorStepItem,
  type TutorStepStatus,
} from './tutorHelpers'

export type { TutorAction, TutorOverlayPayload, TutorStepItem, TutorStepStatus }

export type TutorActionRunner = (action: TutorAction) => Promise<unknown>

const ROOT_ID = 'hydra-tutor-overlay-root'
const TOGGLE_ID = 'hydra-tutor-toggle-btn'
const STYLE_ID = 'hydra-tutor-overlay-style'
const POS_STORAGE_KEY = 'hydra-tutor-panel-pos'
const SAVED_PLANS_KEY = 'hydra-tutor-saved-plans-v1'
const MODEL_STORAGE_KEY = 'hydra-tutor-model'
const DEFAULT_TUTOR_MODEL = 'gemini-4-hydrogen-medium'
const DEFAULT_TUTOR_MODEL_KEY = `agy::${DEFAULT_TUTOR_MODEL}`

interface TutorModelOption {
  id: string
  name: string
}

interface TutorProvider {
  id: string
  label: string
  models: TutorModelOption[]
}

function parseModelKey(key: string): { provider: string; model: string } {
  const sep = key.indexOf('::')
  if (sep <= 0) return { provider: 'agy', model: key || DEFAULT_TUTOR_MODEL }
  return { provider: key.slice(0, sep), model: key.slice(sep + 2) }
}

interface SavedTutorPlan {
  id: string
  name: string
  savedAt: number
  /** Base plan, or the Macro-only plan when macroOnly is true. */
  payload: TutorOverlayPayload
  /** Optional Macro extension attached to this sound preset's base plan. */
  macroExtension?: TutorOverlayPayload
  /** True when this preset was saved from a standalone Macro extension. */
  macroOnly?: boolean
  goal?: string
}

interface TutorDraft {
  base?: TutorOverlayPayload
  macro?: TutorOverlayPayload
  goal?: string
  presetId?: string | null
}

function loadSavedPlans(): SavedTutorPlan[] {
  try {
    const raw = window.localStorage.getItem(SAVED_PLANS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as SavedTutorPlan[]) : []
  } catch {
    return []
  }
}

function savePlans(plans: SavedTutorPlan[]) {
  try {
    window.localStorage.setItem(SAVED_PLANS_KEY, JSON.stringify(plans))
  } catch {
    // ignore storage errors
  }
}

let panelOpen = false
let collapsed = false
let docked = (() => {
  try {
    return window.localStorage.getItem('hydra-tutor-docked') !== '0'
  } catch {
    return true
  }
})()
let asking = false
let askingKind: 'plan' | 'analyze' | 'macro' | null = null
let askAbort: AbortController | null = null
let runCancelled = false
let runningStepIdx: number | null = null
let runningAll = false
let errorText: string | null = null
let mutedMutantNums: number[] = []
let draftPrompt = ''
let presetMenuOpen = false
let analyzeMenuOpen = false
let moreMenuOpen = false
let openStepMenuIdx: number | null = null
let animateSteps = (() => {
  try {
    const stored = window.localStorage.getItem(TUTOR_ANIMATE_STORAGE_KEY)
    const prefersReduced =
      typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    return resolveAnimatePreference(stored, prefersReduced)
  } catch {
    return true
  }
})()
let originalSnapshot: { name: string; params: Record<string, number> } | null = null
let htZoomApplied = false
let headerRaf = 0
let savedPlans: SavedTutorPlan[] = loadSavedPlans()

function allPresetPlans(): SavedTutorPlan[] {
  return savedPlans
}
let selectedModelKey = (() => {
  try {
    const raw = window.localStorage.getItem(MODEL_STORAGE_KEY) || ''
    if (!raw) return DEFAULT_TUTOR_MODEL_KEY
    return raw.includes('::') ? raw : `agy::${raw}`
  } catch {
    return DEFAULT_TUTOR_MODEL_KEY
  }
})()
let availableProviders: TutorProvider[] = []
let localProxyAvailable: boolean | null = null
let modelsLoading = false
let modelsLoaded = false
let modelsLoadPromise: Promise<void> | null = null
let byokConfig: ByokConfig = loadByokConfig()
let byokKeyVisible = false
let byokTesting = false
let byokTestAbort: AbortController | null = null
let byokTestState: { kind: 'ok' | 'error'; message: string } | null = null
let byokFocusField: 'baseUrl' | 'model' | 'apiKey' | null = null
let byokModels: ByokModelOption[] = []
let byokModelsLoading = false
let byokModelsAbort: AbortController | null = null
let byokModelsState: { kind: 'ok' | 'error'; message: string } | null = null
let byokModelsMenuOpen = false
let byokModelQuery = ''
let byokModelActiveIdx = -1
const BYOK_MODEL_MENU_LIMIT = 120

function isByokMode(): boolean {
  return localProxyAvailable === false || byokConfig.backendMode === 'byok'
}

function currentByokRuntimeConfig(): ByokRuntimeConfig {
  return {
    ...byokConfig,
    backendMode: 'byok',
    apiKey: getByokApiKey(byokConfig),
  }
}

function clearByokModelsState() {
  if (byokModelsAbort) {
    byokModelsAbort.abort()
    byokModelsAbort = null
  }
  byokModels = []
  byokModelsLoading = false
  byokModelsState = null
  byokModelsMenuOpen = false
  byokModelQuery = ''
  byokModelActiveIdx = -1
}

function byokStatusInfo(): { kind: 'ok' | 'error' | ''; text: string; title: string } {
  if (byokModelsLoading) return { kind: '', text: '获取中…', title: '正在获取模型列表' }
  if (byokTesting) return { kind: '', text: '测试中…', title: '正在测试连接' }
  if (byokTestState) return { kind: byokTestState.kind, text: byokTestState.message, title: byokTestState.message }
  if (byokModelsState) return { kind: byokModelsState.kind, text: byokModelsState.message, title: byokModelsState.message }
  const preset = getByokPreset(byokConfig.preset)
  return { kind: '', text: preset.hint, title: preset.hint }
}

function byokStatusMarkup(): string {
  const info = byokStatusInfo()
  const cls = info.kind ? ` is-${info.kind}` : ''
  return `<span class="ht-byok-status${cls}" title="${escapeHtml(info.title)}">${escapeHtml(info.text)}</span>`
}

function updateByokStatusDom(root: HTMLElement | null = document.getElementById(ROOT_ID)) {
  if (!root) return
  const el = root.querySelector<HTMLElement>('.ht-byok-status')
  if (el) {
    const info = byokStatusInfo()
    el.textContent = info.text
    el.title = info.title
    el.classList.toggle('is-ok', info.kind === 'ok')
    el.classList.toggle('is-error', info.kind === 'error')
  }
  const busyNow = runningAll || runningStepIdx !== null || asking || reviewInProgress
  const fetchBtn = root.querySelector<HTMLButtonElement>('[data-ht-byok-fetch-models]')
  if (fetchBtn) {
    fetchBtn.textContent = byokModelsLoading ? '获取中…' : '获取'
    fetchBtn.disabled = busyNow || byokModelsLoading || byokTesting
  }
  const testBtn = root.querySelector<HTMLButtonElement>('[data-ht-byok-test]')
  if (testBtn) {
    testBtn.disabled = busyNow || byokTesting || byokModelsLoading
    testBtn.textContent = byokTesting ? '测试中…' : '测试连接'
  }
  const toggleBtn = root.querySelector<HTMLButtonElement>('[data-ht-byok-model-toggle]')
  if (toggleBtn) toggleBtn.disabled = busyNow || byokModels.length === 0
}

function byokModelMenuMarkup(): string {
  const filtered = filterByokModels(byokModels, byokModelQuery)
  if (!filtered.length) return `<div class="ht-byok-model-empty">没有匹配的模型</div>`
  const shown = filtered.slice(0, BYOK_MODEL_MENU_LIMIT)
  const options = shown
    .map((m, i) => {
      const title = m.name || m.label || m.id
      const sub = m.id !== title ? m.id : ''
      const cls = i === byokModelActiveIdx ? ' is-active' : ''
      const selected = m.id === byokConfig.model ? 'true' : 'false'
      return `<button type="button" role="option" class="ht-byok-model-opt${cls}" aria-selected="${selected}" data-ht-byok-model-pick="${escapeHtml(m.id)}" title="${escapeHtml(sub ? `${title} · ${m.id}` : m.id)}"><span class="ht-byok-model-opt-main">${escapeHtml(title)}</span>${sub ? `<span class="ht-byok-model-opt-id">${escapeHtml(sub)}</span>` : ''}</button>`
    })
    .join('')
  const more =
    filtered.length > shown.length
      ? `<div class="ht-byok-model-more">仅显示前 ${BYOK_MODEL_MENU_LIMIT} 项（共 ${filtered.length} 项），继续输入可缩小范围</div>`
      : ''
  return options + more
}

function syncByokModelMenuDom(root: HTMLElement | null = document.getElementById(ROOT_ID)) {
  if (!root) return
  const menu = root.querySelector<HTMLElement>('[data-ht-byok-model-menu]')
  if (!menu) return
  const input = root.querySelector<HTMLInputElement>('[data-ht-byok-model]')
  const toggle = root.querySelector<HTMLButtonElement>('[data-ht-byok-model-toggle]')
  const open = byokModelsMenuOpen && byokModels.length > 0
  menu.hidden = !open
  menu.innerHTML = open ? byokModelMenuMarkup() : ''
  input?.setAttribute('aria-expanded', String(open))
  toggle?.setAttribute('aria-expanded', String(open))
  toggle?.classList.toggle('is-open', open)
}

function closeByokModelsMenu(root: HTMLElement | null = document.getElementById(ROOT_ID)) {
  if (!byokModelsMenuOpen && byokModelActiveIdx < 0) return
  byokModelsMenuOpen = false
  byokModelActiveIdx = -1
  syncByokModelMenuDom(root)
}

function chooseByokModel(root: HTMLElement | null, id: string) {
  if (!id) return
  byokConfig = { ...byokConfig, model: id }
  saveByokConfig(byokConfig)
  byokTestState = null
  byokModelsMenuOpen = false
  byokModelActiveIdx = -1
  const input = root?.querySelector<HTMLInputElement>('[data-ht-byok-model]')
  if (input) input.value = id
  syncByokModelMenuDom(root)
  updateByokSummaryDom()
  updateByokStatusDom(root)
}

function isAbortLikeError(err: unknown): boolean {
  return (err instanceof DOMException && err.name === 'AbortError') || (err instanceof ByokError && err.kind === 'abort')
}

function openSettingsForByokError(err: ByokError) {
  settingsOpen = true
  try {
    window.localStorage.setItem(SETTINGS_OPEN_KEY, '1')
  } catch {
    /* ignore */
  }
  byokTestState = { kind: 'error', message: err.message }
  if (err.missingField) byokFocusField = err.missingField
  errorText = err.message
  if (lastPayload && panelOpen) render(lastPayload)
}

function ensureByokReadyOrPrompt(): boolean {
  const invalid = validateByokConfig(currentByokRuntimeConfig())
  if (!invalid) return true
  openSettingsForByokError(invalid)
  return false
}

function updateByokSummaryDom() {
  const summaryBtn = document.querySelector<HTMLButtonElement>('[data-ht-settings-toggle]')
  if (!summaryBtn) return
  const hint = summaryBtn.querySelector<HTMLElement>('.ht-settings-mode-hint')
  const runtime = currentByokRuntimeConfig()
  const missing = validateByokConfig(runtime)
  if (hint) {
    if (isByokMode()) {
      const label = missing ? (missing.missingField === 'apiKey' ? '未配置 Key' : '未配置') : runtime.model.trim() || 'BYOK'
      hint.textContent = label
      hint.classList.toggle('is-warn', Boolean(missing))
    } else {
      hint.textContent = ''
      hint.classList.remove('is-warn')
    }
  }
  let dot = summaryBtn.querySelector<HTMLElement>('.ht-settings-alert-dot')
  const shouldAlert = Boolean(audioError || (autoReview && !audioInputBadge().ready) || (isByokMode() && missing))
  if (shouldAlert && !dot) {
    dot = document.createElement('span')
    dot.className = 'ht-settings-alert-dot'
    summaryBtn.appendChild(dot)
  } else if (!shouldAlert && dot) {
    dot.remove()
  }
}

const AUDIO_PROBE_SECONDS = 4
let audioProbe: { summary: string; short: string; source: string; seconds: number; capturedAt: number } | null = null
let audioRecording = false
let audioRecordStartedAt = 0
let audioError: string | null = null
let audioRecordTimer: number | null = null
let audioAutoNoteLabel: string | null = null
const AUTO_REVIEW_KEY = 'hydra-tutor-auto-review'
let autoReview = (() => {
  try {
    return window.localStorage.getItem(AUTO_REVIEW_KEY) === '1'
  } catch {
    return false
  }
})()
const MAX_AUTO_REVIEWS = 3
let reviewInProgress = false
let reviewAbort: AbortController | null = null
let reviewCount = 0
let lastGoal = ''
let currentDraft: TutorDraft | null = null
let activeSection: 'base' | 'macro' = 'base'
let stepSnapshots: Record<'base' | 'macro', Record<number, StepSnapshot>> = { base: {}, macro: {} }

function clearStepSnapshots(section?: 'base' | 'macro') {
  if (section) stepSnapshots[section] = {}
  else stepSnapshots = { base: {}, macro: {} }
}
interface TutorReviewNote {
  afterTitle: string
  afterStepIndex?: number
  verdict: 'on_track' | 'adjust' | 'error'
  assessment: string
  actionsCount: number
  revisedCount: number
  error?: string
}
let reviewNotes: TutorReviewNote[] = []
const SETTINGS_OPEN_KEY = 'hydra-tutor-settings-open'
let settingsOpen = (() => {
  try {
    return window.localStorage.getItem(SETTINGS_OPEN_KEY) === '1'
  } catch {
    return false
  }
})()
let audioDetailOpen = false
let collapseDoneSteps = true
let expandedDoneSteps = new Set<number>()
let collapsedOpenSteps = new Set<number>()

function isStepCollapsed(step: TutorStepItem, index: number): boolean {
  if (step.status === 'done' && collapseDoneSteps) return !expandedDoneSteps.has(index)
  return collapsedOpenSteps.has(index)
}

function toggleStepCollapsed(step: TutorStepItem, index: number) {
  if (step.status === 'done' && collapseDoneSteps) {
    if (expandedDoneSteps.has(index)) expandedDoneSteps.delete(index)
    else expandedDoneSteps.add(index)
    return
  }
  if (collapsedOpenSteps.has(index)) collapsedOpenSteps.delete(index)
  else collapsedOpenSteps.add(index)
}

function closeTransientMenus() {
  analyzeMenuOpen = false
  moreMenuOpen = false
  openStepMenuIdx = null
}

function syncAnimateSwitchDom(root: HTMLElement | null) {
  if (!root) return
  const sw = root.querySelector<HTMLButtonElement>('[data-ht-animate-toggle]')
  if (sw) {
    sw.setAttribute('aria-checked', String(animateSteps))
    sw.classList.toggle('is-on', animateSteps)
    sw.title = animateSteps
      ? '执行动画已开启：逐参转动并播放调制连线（点击关闭改为立即写入）'
      : '执行动画已关闭：所有参数与调制路由立即写入，跳过动画等待（最终音色一致）'
  }
  const runBtn = root.querySelector<HTMLButtonElement>('[data-ht-run-all]')
  if (runBtn && lastPayload) {
    runBtn.textContent = getDemoButtonLabel(animateSteps, canReplayPlan(lastPayload))
  }
}

function setAnimateSteps(next: boolean, rerenderIfIdle = true) {
  animateSteps = next
  try {
    window.localStorage.setItem(TUTOR_ANIMATE_STORAGE_KEY, next ? '1' : '0')
  } catch {
    // ignore storage errors
  }
  const root = document.getElementById(ROOT_ID)
  if (runningAll || runningStepIdx !== null || reviewInProgress) {
    syncAnimateSwitchDom(root)
    return
  }
  if (rerenderIfIdle && lastPayload) render(lastPayload)
  else syncAnimateSwitchDom(root)
}
let presetSearch = ''
const DOCK_WIDTH_KEY = 'hydra-tutor-dock-width'
const MIN_DOCK_WIDTH = 320
const MAX_DOCK_WIDTH = 560
function clampDockWidth(v: number): number {
  return Math.max(MIN_DOCK_WIDTH, Math.min(MAX_DOCK_WIDTH, Math.round(Number.isFinite(v) ? v : 360)))
}
let dockedWidth = (() => {
  try {
    const raw = Number(window.localStorage.getItem(DOCK_WIDTH_KEY))
    return raw ? clampDockWidth(raw) : 360
  } catch {
    return 360
  }
})()
let audioWatcherBound = false

function audioInputBadge(): { text: string; ready: boolean } {
  const native = nativeScopeBridge.getState()
  if (native.available && native.active) {
    const ch = formatChannelsLabel(native.channels, native.channelCount)
    return { text: `${native.deviceName || 'CoreAudio'} ${ch} ✓`, ready: true }
  }
  const web = webScopeInput.getState()
  if (web.active) {
    return { text: `WebAudio ${formatChannelsLabel(web.channels, web.channelCount)} ✓`, ready: true }
  }
  return { text: '音频未连接', ready: false }
}

function chipModuleClass(text: string, step: TutorStepItem, ci: number): string {
  const t = text.toLowerCase()
  const keys = step.chipKeys?.[ci] ?? []
  const keyJoined = keys.join(' ')
  const hay = `${t} ${keyJoined}`
  if (/filter|filt|cutoff|resonance|res|drive|滤波|截止|共振|过载/.test(hay)) return 'is-filter'
  if (/env\s*[1-5]|attack|decay|sustain|release|包络|起音|释音|衰减/.test(hay)) return 'is-env'
  if (/lfo|rate|vibrato|tremolo|晃动|颤音|震音/.test(hay)) return 'is-lfo'
  if (/mutant|mut[1-4]|fm-|wavstack|wavscan|sync|音色扫描/.test(hay)) return 'is-mut'
  if (/noise|噪/.test(hay)) return 'is-noise'
  if (/delay|reverb|prefx|postfx|pre-fx|post-fx|chorus|phaser|flanger|rotary|distort|compressor|fx|延迟|混响|效果/.test(hay)) return 'is-fx'
  if (/macro|宏/.test(hay)) return 'is-macro'
  if (/matrix|mod|->|→|source|destination|调制|连线/.test(hay)) return 'is-matrix'
  if (/osc|wave|saw|sine|square|triangle|锯齿|正弦|方波|波形/.test(hay)) return 'is-osc'
  return ''
}

function reviewNoteHtml(n: TutorReviewNote): string {
  const tone = n.verdict === 'adjust' ? 'is-adjust' : n.verdict === 'error' ? 'is-error' : 'is-ok'
  const label = n.verdict === 'adjust' ? '已自动修正' : n.verdict === 'error' ? '复核失败' : '方向正确'
  const extras = [
    n.actionsCount ? `自动执行 ${n.actionsCount} 个修正动作` : '',
    n.revisedCount ? `重排后续 ${n.revisedCount} 步` : '',
    n.error ? `错误：${n.error}` : '',
  ]
    .filter(Boolean)
    .join(' · ')
  return `<details class="ht-step-review ${tone}" ${n.verdict !== 'on_track' ? 'open' : ''}><summary><span class="ht-review-badge">🎧 ${label}</span><span class="ht-review-snippet">${escapeHtml(n.assessment)}</span></summary><div class="ht-review-body">${escapeHtml(n.assessment)}${extras ? `<div class="ht-review-extra">${escapeHtml(extras)}</div>` : ''}</div></details>`
}

function audioStatusText(): string {
  if (audioRecording) {
    const remain = Math.max(0, AUDIO_PROBE_SECONDS - (Date.now() - audioRecordStartedAt) / 1000)
    return audioAutoNoteLabel
      ? `自动弹奏 ${audioAutoNoteLabel} 并录音… ${remain.toFixed(1)}s`
      : `请弹奏并保持一个音… ${remain.toFixed(1)}s`
  }
  if (reviewInProgress) return 'AI 正在试听复核并调整方案…'
  if (audioError) return audioError
  if (audioProbe) return `已采集 ${audioProbe.seconds.toFixed(1)}s · ${audioProbe.short}`
  return '未采集：弹一个音后点击采集，AI 会结合真实音频特征分析'
}

function updateAudioRowDom() {
  const row = document.querySelector<HTMLElement>('.ht-audio-row')
  if (!row) return
  const btn = row.querySelector<HTMLButtonElement>('[data-ht-audio]')
  const status = row.querySelector<HTMLElement>('.ht-audio-status')
  if (btn) {
    btn.disabled = asking || runningAll || runningStepIdx !== null || audioRecording || reviewInProgress
    if (audioRecording) {
      const remain = Math.max(0, AUDIO_PROBE_SECONDS - (Date.now() - audioRecordStartedAt) / 1000)
      btn.textContent = `● 录制中 ${remain.toFixed(1)}s`
    } else {
      btn.textContent = audioProbe ? '↻ 重新采集' : '● 采集音频'
    }
  }
  if (status) {
    const clickable = status.classList.contains('is-clickable')
    status.textContent = audioStatusText()
    status.className = `ht-audio-status${clickable ? ' is-clickable' : ''}${audioError ? ' is-error' : reviewInProgress ? ' is-review' : audioProbe ? ' is-ok' : ''}`
    status.title = audioProbe?.summary ?? ''
  }
}

async function captureAudioProfile(opts?: { auto?: boolean; note?: number; noteLabel?: string }): Promise<boolean> {
  if (audioRecording) return false
  audioRecording = true
  audioError = null
  audioRecordStartedAt = Date.now()
  audioAutoNoteLabel = opts?.auto ? opts.noteLabel ?? null : null
  updateAudioRowDom()
  if (audioRecordTimer !== null) window.clearInterval(audioRecordTimer)
  audioRecordTimer = window.setInterval(updateAudioRowDom, 100)
  let noteOnTimer: number | null = null
  let noteOffTimer: number | null = null
  let noteOn = false
  let ok = false
  try {
    const recordingPromise = recordAndAnalyseAudio(AUDIO_PROBE_SECONDS)
    if (opts?.auto && typeof opts.note === 'number') {
      const note = opts.note
      const store = useEditor.getState()
      noteOnTimer = window.setTimeout(() => {
        noteOn = true
        useEditor.getState().note(note, true, 108)
      }, 280)
      noteOffTimer = window.setTimeout(
        () => {
          if (!noteOn) return
          noteOn = false
          useEditor.getState().note(note, false)
        },
        Math.min(2400, Math.round((AUDIO_PROBE_SECONDS - 1.0) * 1000)),
      )
    }
    const probe = await recordingPromise
    audioProbe = {
      summary: probe.summary,
      short: probe.short,
      source: probe.source,
      seconds: probe.seconds,
      capturedAt: probe.capturedAt,
    }
    ok = true
  } catch (err) {
    audioError = err instanceof Error ? err.message : String(err)
  } finally {
    if (noteOnTimer !== null) window.clearTimeout(noteOnTimer)
    if (noteOffTimer !== null) window.clearTimeout(noteOffTimer)
    if (noteOn && typeof opts?.note === 'number') useEditor.getState().note(opts.note, false)
    if (audioRecordTimer !== null) {
      window.clearInterval(audioRecordTimer)
      audioRecordTimer = null
    }
    audioRecording = false
    audioAutoNoteLabel = null
    if (lastPayload) render(lastPayload)
  }
  return ok
}

function loadTutorModels(): Promise<void> {
  if (modelsLoaded) return Promise.resolve()
  if (modelsLoadPromise) return modelsLoadPromise
  modelsLoading = true
  modelsLoadPromise = (async () => {
    try {
      const res = await fetch('/__tutor_models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      })
      if (!res.ok) {
        localProxyAvailable = false
        return
      }
      const data = (await res.json()) as {
        ok?: boolean
        providers?: Array<{ id?: string; label?: string; models?: Array<{ id?: string; name?: string }> }>
      }
      if (data && data.ok === true && Array.isArray(data.providers)) {
        const providers: TutorProvider[] = []
        for (const p of data.providers) {
          if (!p || typeof p.id !== 'string' || !Array.isArray(p.models)) continue
          const models = p.models
            .filter((m) => m && typeof m.id === 'string' && m.id.trim())
            .map((m) => ({ id: String(m.id), name: String(m.name || m.id) }))
          if (models.length > 0) providers.push({ id: p.id, label: String(p.label || p.id), models })
        }
        if (providers.length > 0) availableProviders = providers
        localProxyAvailable = true
      } else {
        localProxyAvailable = false
      }
    } catch {
      // Static hosting (no local proxy) -> automatically use browser-direct BYOK mode.
      localProxyAvailable = false
    } finally {
      modelsLoading = false
      modelsLoaded = true
      modelsLoadPromise = null
      if (lastPayload && panelOpen) render(lastPayload)
    }
  })()
  return modelsLoadPromise
}

let analyzeMode: 'init' | 'modfx' = (() => {
  try {
    return window.localStorage.getItem('hydra-tutor-analyze-mode') === 'modfx' ? 'modfx' : 'init'
  } catch {
    return 'init'
  }
})()
let panelPos: PanelPos | null = loadPanelPos()
let lastPayload: TutorOverlayPayload | null = null
let actionRunner: TutorActionRunner | null = null
let cancelHandler: (() => void) | null = null
let stateProvider: (() => string | null) | null = null
let headerObserver: MutationObserver | null = null
let escBound = false
let byokOutsideBound = false

function loadPanelPos(): PanelPos | null {
  try {
    const raw = window.localStorage.getItem(POS_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<PanelPos>
    if (typeof parsed.left === 'number' && typeof parsed.top === 'number') {
      return { left: parsed.left, top: parsed.top }
    }
  } catch {
    // ignore storage errors
  }
  return null
}

function savePanelPos(pos: PanelPos | null) {
  panelPos = pos
  try {
    if (pos) window.localStorage.setItem(POS_STORAGE_KEY, JSON.stringify(pos))
    else window.localStorage.removeItem(POS_STORAGE_KEY)
  } catch {
    // ignore storage errors
  }
}

function clampPos(pos: PanelPos, el: HTMLElement): PanelPos {
  return clampPanelPos(pos, el.offsetWidth, el.offsetHeight, window.innerWidth, window.innerHeight)
}

function applyPanelPos(root: HTMLElement) {
  if (!panelPos) {
    root.style.left = ''
    root.style.top = ''
    root.style.right = '18px'
    root.style.bottom = '18px'
    return
  }
  const clamped = clampPos(panelPos, root)
  panelPos = clamped
  root.style.left = `${clamped.left}px`
  root.style.top = `${clamped.top}px`
  root.style.right = 'auto'
  root.style.bottom = 'auto'
}

export function registerTutorActionRunner(runner: TutorActionRunner) {
  actionRunner = runner
}

export function registerTutorCancelHandler(handler: () => void) {
  cancelHandler = handler
}

function stopActiveWork() {
  runCancelled = true
  cancelHandler?.()
  if (askAbort) {
    askAbort.abort()
    askAbort = null
  }
  if (reviewAbort) {
    reviewAbort.abort()
    reviewAbort = null
  }
  if (byokTestAbort) {
    byokTestAbort.abort()
    byokTestAbort = null
    byokTesting = false
  }
  if (byokModelsAbort) {
    byokModelsAbort.abort()
    byokModelsAbort = null
    byokModelsLoading = false
  }
  asking = false
  askingKind = null
  reviewInProgress = false
  runningAll = false
  runningStepIdx = null
  clearHoverHighlights()
  if (lastPayload && panelOpen) render(lastPayload)
}

export function registerTutorStateProvider(provider: () => string | null) {
  stateProvider = provider
}

export function notifyMutedMutants(nums: number[]) {
  mutedMutantNums = nums
  if (lastPayload && panelOpen) render(lastPayload)
}

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = `
header.patch-bar .more-menu {
  margin-left: 0;
}
#${TOGGLE_ID} {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
  flex-shrink: 0;
  margin-left: auto;
}
#${TOGGLE_ID}.is-open {
  background: rgba(249, 115, 22, 0.2);
  border-color: rgba(249, 115, 22, 0.85);
  color: #fdba74;
}
#${TOGGLE_ID} .ht-toggle-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #f97316;
  box-shadow: 0 0 6px rgba(249, 115, 22, 0.85);
}
#${ROOT_ID} {
  position: fixed;
  right: 18px;
  bottom: 18px;
  width: 344px;
  max-width: calc(100vw - 36px);
  max-height: calc(100vh - 90px);
  display: flex;
  flex-direction: column;
  z-index: 9999;
  font-family: 'Barlow', -apple-system, BlinkMacSystemFont, sans-serif;
  color: #f4f4f5;
  background: rgba(18, 18, 22, 0.92);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 12px;
  box-shadow: 0 18px 42px rgba(0, 0, 0, 0.52), 0 0 0 1px rgba(249, 115, 22, 0.14);
  overflow: hidden;
  transition: opacity 0.2s ease, transform 0.2s ease;
}
#${ROOT_ID}.is-docked:not(.is-collapsed) {
  top: 0 !important;
  right: 0 !important;
  bottom: 0 !important;
  left: auto !important;
  width: var(--ht-dock-w, 360px) !important;
  height: 100vh !important;
  max-height: 100vh !important;
  border-radius: 0 !important;
  border-top: 0 !important;
  border-right: 0 !important;
  border-bottom: 0 !important;
  display: flex;
  flex-direction: column;
  box-shadow: -8px 0 28px rgba(0, 0, 0, 0.45);
}
#${ROOT_ID}.is-docked:not(.is-collapsed) .ht-header {
  cursor: default;
}
#${ROOT_ID}.is-docked:not(.is-collapsed) .ht-body {
  flex: 1 1 auto;
  max-height: none !important;
}
body.ht-docked-active .app,
body.ht-docked-active .app.app--no-pads:not(.app--fit),
body.ht-docked-active .app.app--fit {
  width: calc(100vw - var(--ht-dock-w, 360px)) !important;
  max-width: none !important;
  margin: 0 !important;
  padding-right: 10px !important;
  box-sizing: border-box !important;
  overflow-x: auto !important;
  transform-origin: top left;
}
body.ht-docked-active .app .dash {
  min-width: 0;
}
#${ROOT_ID}.is-collapsed .ht-body,
#${ROOT_ID}.is-collapsed .ht-plan,
#${ROOT_ID}.is-collapsed .ht-sections,
#${ROOT_ID}.is-collapsed .ht-composer,
#${ROOT_ID}.is-collapsed .ht-error,
#${ROOT_ID}.is-collapsed .ht-warn,
#${ROOT_ID}.is-collapsed .ht-toolbar,
#${ROOT_ID}.is-collapsed .ht-preset-drawer,
#${ROOT_ID}.is-collapsed .ht-model-row,
#${ROOT_ID}.is-collapsed .ht-audio-row,
#${ROOT_ID}.is-collapsed .ht-audio-opts,
#${ROOT_ID}.is-collapsed .ht-settings {
  display: none;
}
#${ROOT_ID}.is-collapsed .ht-header {
  border-bottom: 0;
  padding: 8px 12px;
}
#${ROOT_ID}.is-collapsed.is-running {
  border-color: rgba(249, 115, 22, 0.55);
  box-shadow: 0 14px 32px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(249, 115, 22, 0.25);
}
.ht-mini-bar {
  display: none;
}
#${ROOT_ID}.is-collapsed .ht-mini-bar {
  display: flex;
  flex-direction: column;
  background: rgba(14, 15, 19, 0.9);
  border-top: 1px solid rgba(255, 255, 255, 0.06);
}
.ht-mini-row {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 6px 12px 7px;
  font-size: 11.5px;
  line-height: 1.25;
  color: #e4e6ec;
  min-width: 0;
}
.ht-mini-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
  background: #525663;
}
.ht-mini-dot.is-running {
  background: #f97316;
  box-shadow: 0 0 8px rgba(249, 115, 22, 0.9);
  animation: htPulse 1s ease-in-out infinite;
}
.ht-mini-dot.is-done {
  background: #22c55e;
  box-shadow: 0 0 6px rgba(34, 197, 94, 0.65);
}
.ht-mini-count {
  flex-shrink: 0;
  font-weight: 700;
  font-size: 10.5px;
  color: #f5b372;
  font-variant-numeric: tabular-nums;
}
.ht-mini-text {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #d7dae2;
}
.ht-mini-track {
  height: 2px;
  width: 100%;
  background: rgba(255, 255, 255, 0.07);
}
.ht-mini-fill {
  height: 100%;
  background: linear-gradient(90deg, #f18c2e, #fbbf24);
  transition: width 0.25s ease;
}
@keyframes htPulse {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.45; transform: scale(0.85); }
}
.ht-header {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 12px;
  background: rgba(255, 255, 255, 0.04);
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  cursor: grab;
  user-select: none;
  touch-action: none;
}
.ht-header:active {
  cursor: grabbing;
}
.ht-title-group {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 7px;
}
.ht-dot {
  width: 6px;
  height: 6px;
  flex: 0 0 auto;
  border-radius: 50%;
  background: #f97316;
  box-shadow: 0 0 8px rgba(249, 115, 22, 0.85);
}
.ht-title {
  min-width: 0;
  flex: 1 1 auto;
  font-size: 13.5px;
  font-weight: 600;
  line-height: 1.25;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ht-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}
.ht-btn {
  height: 24px;
  min-width: 24px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.06);
  color: #e4e4e7;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  padding: 0 7px;
  font-family: inherit;
}
.ht-btn:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.15);
  color: #fff;
}
.ht-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.ht-btn--primary {
  background: #f97316;
  border-color: #fb923c;
  color: #111;
}
.ht-btn--primary:hover:not(:disabled) {
  background: #fb923c;
  color: #111;
}
.ht-icon-btn {
  width: 28px;
  height: 28px;
  min-width: 28px;
  padding: 0;
  border-radius: 7px;
  color: #c4c7d0;
}
.ht-icon-btn svg {
  width: 14px;
  height: 14px;
  display: block;
  pointer-events: none;
}
.ht-plan {
  flex: 0 0 auto;
  margin: 0 0 2px;
  padding: 7px 8px;
  font-size: 11.5px;
  line-height: 1.5;
  color: #e4e4e7;
  background: rgba(255, 255, 255, 0.035);
  border: 1px solid rgba(255, 255, 255, 0.09);
  border-radius: 8px;
  max-height: none;
  overflow: visible;
  white-space: pre-wrap;
  word-break: break-word;
}
.ht-toolbar {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 6px 8px 2px;
}
.ht-model-row,
.ht-audio-row {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 8px 0;
}
.ht-model-label {
  flex: 0 0 auto;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: #9ea3b0;
}
.ht-model-select {
  flex: 1 1 auto;
  min-width: 0;
  height: 24px;
  border-radius: 6px;
  border: 1px solid #3a3d48;
  background: #1b1c23;
  color: #f4f4f5;
  font: 500 11px/1 'Barlow', -apple-system, BlinkMacSystemFont, sans-serif;
  padding: 0 6px;
  outline: none;
  cursor: pointer;
}
.ht-model-select:hover:not(:disabled) { border-color: #f18c2e; }
.ht-model-select:focus-visible { border-color: #f18c2e; box-shadow: 0 0 0 2px rgba(241, 140, 46, 0.25); }
.ht-model-select:disabled { opacity: 0.55; cursor: default; }
.ht-model-note {
  flex: 0 0 auto;
  font-size: 10px;
  color: #9ea3b0;
}
.ht-audio-row { padding-bottom: 5px; border-bottom: 1px solid #2b2e37; }
.ht-audio-row .ht-btn { flex: 0 0 auto; padding: 2px 7px; font-size: 10.5px; }
.ht-audio-status {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 10.5px;
  line-height: 1.25;
  color: #9ea3b0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ht-audio-status.is-ok { color: #86efac; }
.ht-audio-status.is-error { color: #fca5a5; white-space: normal; }
.ht-auto-toggle {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 10px;
  color: #c4c7d0;
  cursor: pointer;
  user-select: none;
  white-space: nowrap;
}
.ht-auto-toggle input { margin: 0; accent-color: #f18c2e; width: 12px; height: 12px; }
.ht-audio-opts {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 10px;
  padding: 4px 12px 6px;
  border-bottom: 1px solid #2b2e37;
}
.ht-audio-status.is-review { color: #fbbf24; }
.ht-reviews {
  margin: 6px 10px 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 150px;
  overflow-y: auto;
}
.ht-review {
  padding: 6px 8px;
  border-radius: 7px;
  border: 1px solid #2f323d;
  background: #17181e;
  font-size: 10.5px;
  line-height: 1.35;
}
.ht-review.is-ok { border-color: rgba(34, 197, 94, 0.45); }
.ht-review.is-adjust { border-color: rgba(241, 140, 46, 0.65); background: rgba(241, 140, 46, 0.08); }
.ht-review.is-error { border-color: rgba(239, 68, 68, 0.55); }
.ht-review-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  color: #f5b372;
  font-weight: 600;
  margin-bottom: 2px;
}
.ht-review.is-ok .ht-review-title { color: #86efac; }
.ht-review.is-error .ht-review-title { color: #fca5a5; }
.ht-review-text { color: #d4d7df; white-space: normal; }
.ht-body {
  flex: 1 1 auto;
  padding: 6px 8px 10px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-height: 0;
}
.ht-step {
  display: grid;
  grid-template-columns: 20px 1fr;
  gap: 8px;
  padding: 8px 9px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.06);
  background: rgba(255, 255, 255, 0.02);
  transition: border-color 0.2s ease, background 0.2s ease;
}
.ht-step.is-active {
  border-color: rgba(249, 115, 22, 0.65);
  background: rgba(249, 115, 22, 0.12);
}
.ht-step.is-done {
  opacity: 0.78;
}
.ht-step.is-pending {
  opacity: 0.68;
}
.ht-step.is-skipped {
  opacity: 0.4;
  text-decoration: line-through;
}
.ht-badge {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
  font-weight: 700;
  margin-top: 1px;
  border: 1px solid rgba(255, 255, 255, 0.22);
  color: #a1a1aa;
}
.ht-step.is-active .ht-badge {
  border-color: #f97316;
  background: #f97316;
  color: #111;
  box-shadow: 0 0 10px rgba(249, 115, 22, 0.6);
}
.ht-step.is-done .ht-badge {
  border-color: rgba(74, 222, 128, 0.6);
  background: rgba(34, 197, 94, 0.18);
  color: #86efac;
}
.ht-step-content {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.ht-step-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.ht-step-title {
  font-size: 12.5px;
  font-weight: 600;
  color: #f4f4f5;
  line-height: 1.3;
}
.ht-step-detail {
  font-size: 11.5px;
  line-height: 1.4;
  color: #d4d4d8;
}
.ht-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 3px;
}
.ht-chip {
  display: inline-flex;
  align-items: center;
  font-size: 10.5px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  padding: 2px 6px;
  border-radius: 4px;
  background: rgba(0, 0, 0, 0.38);
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-left-width: 3px;
  color: #fdba74;
  cursor: default;
  transition: border-color 0.14s ease, background 0.14s ease, color 0.14s ease;
}
.ht-chip [data-v]::before {
  content: attr(data-v);
}
.ht-chip.is-linkable {
  cursor: pointer;
}
.ht-chip.is-linkable::after {
  content: '';
  display: inline-block;
  margin-left: 5px;
  flex: 0 0 auto;
  border: 4px solid transparent;
  border-right: 0;
  border-left-color: currentColor;
  opacity: 0.72;
}
.ht-chip.is-linkable:hover {
  border-color: rgba(249, 115, 22, 0.9);
  background: rgba(249, 115, 22, 0.2);
  color: #fff;
}
.ht-chip.is-linkable:focus-visible {
  outline: 2px solid #f97316;
  outline-offset: 1px;
}
.ht-chip.is-static {
  border: 0;
  border-left-width: 0;
  background: transparent;
  padding: 2px 2px;
  color: #94a3b8;
  cursor: default;
}
.ht-chip.is-kv {
  gap: 4px;
}
.ht-chip .ht-kv-k {
  color: #8b95a5;
  font-weight: 400;
}
.ht-chip .ht-kv-v {
  color: #ffedd5;
  font-weight: 700;
}
.ht-chip.is-static .ht-kv-k {
  color: #7c8594;
  font-weight: 400;
}
.ht-chip.is-static .ht-kv-v {
  color: #cbd5e1;
  font-weight: 600;
}
.ht-chip.route {
  display: grid;
  grid-template-columns: minmax(0, max-content) auto minmax(0, 1fr) auto minmax(6.5ch, auto) 5px;
  align-items: center;
  gap: 4px;
  flex: 0 0 100%;
  box-sizing: border-box;
  min-width: 0;
  min-height: 28px;
  padding: 4px 7px;
  border-radius: 9px;
  text-align: left;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-left-width: 3px;
}
.ht-chip.route.is-linkable::after {
  grid-column: 6;
  justify-self: end;
  margin-left: 0;
}
.ht-chip.route.is-static {
  border: 0;
  border-left-width: 0;
  background: transparent;
  padding: 2px 2px;
}
.ht-chip.route .ht-r-src,
.ht-chip.route .ht-r-dst {
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.ht-chip.route .ht-r-src {
  color: var(--src, #cbd5e1);
  font-weight: 600;
}
.ht-chip.route .ht-r-arr {
  color: #64748b;
  font-size: 10px;
}
.ht-chip.route .ht-r-dot {
  color: #64748b;
  font-size: 10px;
}
.ht-chip.route .ht-r-dst {
  color: #e2e8f0;
  font-weight: 500;
}
.ht-chip.route .ht-r-dep {
  position: relative;
  text-align: right;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  padding-bottom: 5px;
  color: #f4f4f5;
  white-space: nowrap;
  background:
    linear-gradient(#ffffff, #ffffff) 50% 100% / 1px 4px no-repeat,
    linear-gradient(#475569, #475569) 0 100% / 100% 3px no-repeat;
}
.ht-chip.route .ht-r-dep::after {
  content: '';
  position: absolute;
  bottom: 0;
  left: var(--x, 50%);
  width: var(--w, 0%);
  height: 3px;
  background: #7dd3fc;
  border-radius: 1px;
  pointer-events: none;
}
.ht-chip.is-running {
  border-color: #f97316;
  background: rgba(249, 115, 22, 0.3);
  color: #fff;
  box-shadow: 0 0 10px rgba(249, 115, 22, 0.55);
}
.ht-error {
  flex: 0 0 auto;
  margin: 0 10px 6px;
  padding: 6px 8px;
  border-radius: 6px;
  font-size: 11px;
  color: #fca5a5;
  background: rgba(239, 68, 68, 0.12);
  border: 1px solid rgba(239, 68, 68, 0.35);
}
.ht-warn {
  flex: 0 0 auto;
  margin: 0 10px 6px;
  padding: 6px 8px;
  border-radius: 6px;
  font-size: 11px;
  color: #fde68a;
  background: rgba(245, 158, 11, 0.12);
  border: 1px solid rgba(245, 158, 11, 0.4);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.ht-composer {
  flex: 0 0 auto;
  display: flex;
  gap: 6px;
  padding: 8px 10px 10px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(0, 0, 0, 0.25);
}
.ht-input {
  flex: 1;
  min-width: 0;
  height: 30px;
  border-radius: 7px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.06);
  color: #fff;
  font-size: 12px;
  font-family: inherit;
  padding: 0 9px;
  outline: none;
}
.ht-input:focus {
  border-color: #f97316;
  box-shadow: 0 0 0 2px rgba(249, 115, 22, 0.22);
}
.ht-input::placeholder {
  color: #71717a;
}
.ht-empty {
  font-size: 11.5px;
  color: #a1a1aa;
  padding: 8px 4px;
  line-height: 1.45;
}
.param-shell.ht-knob-active {
  position: relative;
  z-index: 25;
  border-radius: 10px;
  box-shadow: 0 0 0 2px #f97316, 0 0 22px rgba(249, 115, 22, 0.72), inset 0 0 10px rgba(249, 115, 22, 0.22);
  background: rgba(249, 115, 22, 0.12);
  transform: scale(1.05);
  transition: transform 0.16s ease, box-shadow 0.16s ease, background 0.16s ease;
}
.param-shell.ht-knob-hover,
[data-mod-source].ht-knob-hover {
  position: relative;
  z-index: 24;
  border-radius: 10px;
  box-shadow: 0 0 0 2px rgba(251, 191, 36, 0.95), 0 0 18px rgba(251, 191, 36, 0.6);
  background: rgba(251, 191, 36, 0.1);
  transition: box-shadow 0.14s ease, background 0.14s ease;
}
.dial__mod-ring.ht-ring-hover,
.wt-mod-ring.ht-ring-hover {
  position: relative;
  transform: scale(1.55) !important;
  filter: brightness(1.45);
  box-shadow: 0 0 0 2px rgba(255, 241, 196, 0.95), 0 0 14px rgba(251, 191, 36, 0.95) !important;
  transition: transform 0.12s ease, box-shadow 0.12s ease !important;
}
.dial__mod-ring.ht-ring-active,
.wt-mod-ring.ht-ring-active {
  position: relative;
  z-index: 30;
  transform: scale(1.45) !important;
  filter: brightness(1.4);
  box-shadow: 0 0 0 2px rgba(255, 251, 235, 0.98), 0 0 16px rgba(251, 191, 36, 0.98),
    0 0 28px rgba(200, 107, 255, 0.7) !important;
}
.dial__mod-ring.ht-ring-active::before,
.wt-mod-ring.ht-ring-active::before {
  content: '';
  position: absolute;
  top: -1px;
  left: 50%;
  width: 2.5px;
  height: 2.5px;
  margin-left: -1.25px;
  border-radius: 50%;
  background: #fffbe8;
  box-shadow: 0 0 4px #fff7cc, 0 0 8px rgba(251, 191, 36, 0.95);
  pointer-events: none;
}
.dial__mod-ring.ht-ring-turning,
.wt-mod-ring.ht-ring-turning {
  animation: ht-ring-turn 0.75s cubic-bezier(0.22, 0.8, 0.36, 1) both !important;
}
@keyframes ht-ring-turn {
  0% { transform: rotate(0deg) scale(1.05); }
  45% { transform: rotate(200deg) scale(1.6); }
  100% { transform: rotate(360deg) scale(1.45); }
}
.mod-src-chip.ht-knob-hover,
.dash-expr-card [data-mod-source].ht-knob-hover {
  position: relative;
  z-index: 26;
  border-radius: 5px;
  box-shadow: 0 0 0 2px #fbbf24, 0 0 18px rgba(251, 191, 36, 0.85) !important;
  background: rgba(251, 191, 36, 0.24) !important;
  transform: scale(1.06);
  transition: transform 0.14s ease, box-shadow 0.14s ease, background 0.14s ease;
}
.mod-src-chip.ht-knob-hover .mod-src-chip__label { color: #fff7dc !important; font-weight: 700; }
.mod-tip__row.is-tutor-focus {
  background: rgba(241, 140, 46, 0.28) !important;
  box-shadow: inset 0 0 0 1px rgba(251, 191, 36, 0.95), 0 0 12px rgba(241, 140, 46, 0.5);
  color: #fff;
}
.mod-tip__row.is-tutor-focus .mod-tip__desc { color: #fff; font-weight: 600; }
.mod-tip__row.is-tutor-focus .mod-tip__depthbar i {
  filter: brightness(1.45);
  transition: left 0.04s linear, width 0.04s linear;
}
.mod-tip__row.is-tutor-focus .mod-tip__amount { color: #ffd08a; text-shadow: 0 0 8px rgba(251, 191, 36, 0.6); }

/* ===== Tutor UI cleanup: clearer hierarchy, larger targets, collapsible settings ===== */
#${ROOT_ID} { font-size: 12px; }
.ht-resize-handle {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 6px;
  cursor: ew-resize;
  z-index: 40;
  background: transparent;
  transition: background 0.12s ease;
}
.ht-resize-handle:hover { background: rgba(249, 115, 22, 0.5); }
.ht-btn { height: 28px; min-width: 28px; font-size: 11.5px; padding: 0 9px; border-radius: 7px; }
.ht-toolbar {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  justify-content: flex-start;
  gap: 6px;
  padding: 7px 10px 6px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
}
.ht-toolbar-row { display: flex; align-items: center; gap: 6px; min-width: 0; }
.ht-toolbar-row--run { justify-content: space-between; gap: 8px; }
.ht-toolbar-row .ht-spacer { flex: 1 1 auto; }
.ht-toolbar .ht-actions { flex-wrap: nowrap; min-width: 0; }
.ht-menu-wrap { position: relative; display: inline-flex; flex: 0 0 auto; }
.ht-split-btn {
  display: inline-flex;
  align-items: stretch;
  border-radius: 7px;
  overflow: visible;
  flex: 0 0 auto;
}
.ht-split-btn > .ht-split-main {
  border-top-right-radius: 0;
  border-bottom-right-radius: 0;
  padding: 0 9px;
  white-space: nowrap;
}
.ht-split-btn > .ht-split-caret {
  border-top-left-radius: 0;
  border-bottom-left-radius: 0;
  border-left: 1px solid rgba(17, 17, 17, 0.25);
  min-width: 24px;
  padding: 0 5px;
  font-size: 10px;
}
.ht-popover {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  z-index: 80;
  min-width: 172px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 4px;
  border-radius: 8px;
  border: 1px solid #3f4350;
  background: #181a22;
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.65);
}
.ht-popover.is-right { left: auto; right: 0; }
.ht-menu-item {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: #e4e6ec;
  font: 500 11.5px/1.25 'Barlow', -apple-system, BlinkMacSystemFont, sans-serif;
  text-align: left;
  cursor: pointer;
  white-space: nowrap;
}
.ht-menu-item:hover:not(:disabled) { background: rgba(255, 255, 255, 0.08); color: #fff; }
.ht-menu-item:disabled { opacity: 0.45; cursor: not-allowed; }
.ht-menu-item.is-active { color: #fdba74; background: rgba(249, 115, 22, 0.14); }
.ht-menu-item-meta { font-size: 10px; color: #8b91a0; }
.ht-menu-check { width: 12px; flex: 0 0 12px; text-align: center; color: #fb923c; font-weight: 700; }
.ht-menu-sep { height: 1px; margin: 2px 4px; background: rgba(255, 255, 255, 0.08); }
.ht-btn--stop { flex: 1 1 auto; min-width: 0; height: 30px; border-color: #ef4444; color: #fca5a5; background: rgba(239, 68, 68, 0.12); white-space: nowrap; }
.ht-btn--stop:hover:not(:disabled) { background: rgba(239, 68, 68, 0.24); color: #fff; }
.ht-run-btn { flex: 1 1 auto; min-width: 0; height: 30px; font-size: 12px; white-space: nowrap; }
.ht-switch {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 2px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: #c4c7d0;
  font: 500 11px/1 'Barlow', -apple-system, BlinkMacSystemFont, sans-serif;
  cursor: pointer;
  white-space: nowrap;
  user-select: none;
}
.ht-switch:hover { color: #fff; }
.ht-switch:focus-visible { outline: 2px solid #f97316; outline-offset: 1px; }
.ht-switch-track {
  position: relative;
  width: 30px;
  height: 17px;
  border-radius: 999px;
  background: #3f424d;
  border: 1px solid rgba(255, 255, 255, 0.14);
  box-sizing: border-box;
  transition: background 0.16s ease, border-color 0.16s ease;
}
.ht-switch.is-on .ht-switch-track {
  background: #f97316;
  border-color: #fb923c;
}
.ht-switch-thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 11px;
  height: 11px;
  border-radius: 50%;
  background: #f4f4f5;
  transition: transform 0.16s ease;
}
.ht-switch.is-on .ht-switch-thumb {
  transform: translateX(13px);
  background: #fff;
}
.ht-settings { flex: 0 0 auto; border-top: 1px solid #2b2e37; background: rgba(12, 13, 17, 0.55); }
.ht-settings-summary {
  width: 100%; display: flex; align-items: center; gap: 6px;
  padding: 5px 10px; border: 0; background: transparent; color: #9ea3b0; cursor: pointer;
  font: 500 11px/1.25 'Barlow', -apple-system, BlinkMacSystemFont, sans-serif; text-align: left;
}
.ht-settings-summary:hover { color: #e4e6ec; background: rgba(255,255,255,0.03); }
.ht-settings-caret { color: #8b91a0; font-size: 10px; width: 10px; flex: 0 0 10px; }
.ht-settings-mode-hint {
  margin-left: auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 10px;
  color: #8b91a0;
}
.ht-settings-mode-hint.is-warn { color: #fbbf24; font-weight: 600; }
.ht-settings-alert-dot {
  width: 6px; height: 6px; border-radius: 50%; flex: 0 0 auto;
  background: #ef4444; box-shadow: 0 0 6px rgba(239, 68, 68, 0.8);
}
.ht-settings-body { padding-bottom: 4px; border-top: 1px solid rgba(255,255,255,0.05); }
.ht-byok-box { display: flex; flex-direction: column; gap: 5px; padding: 6px 10px 7px; border-bottom: 1px solid rgba(255,255,255,0.06); }
.ht-byok-mode-row { display: flex; align-items: center; gap: 4px; padding: 5px 10px 2px; }
.ht-byok-mode-seg { flex: 1 1 auto; display: flex; gap: 3px; padding: 2px; border-radius: 6px; border: 1px solid #2f323d; background: #14151a; }
.ht-byok-mode-btn {
  flex: 1 1 0; height: 22px; border: 0; border-radius: 4px; background: transparent;
  color: #9ea3b0; font: 600 10.5px/1 'Barlow', -apple-system, BlinkMacSystemFont, sans-serif; cursor: pointer; white-space: nowrap;
}
.ht-byok-mode-btn:hover:not(:disabled) { color: #f4f4f5; }
.ht-byok-mode-btn.is-active { background: rgba(249,115,22,0.22); color: #fdba74; }
.ht-byok-row { display: flex; align-items: center; gap: 5px; min-width: 0; }
.ht-byok-label { flex: 0 0 54px; font-size: 10.5px; color: #a1a5b0; white-space: nowrap; }
.ht-byok-input, .ht-byok-select {
  flex: 1 1 auto; min-width: 0; height: 26px; padding: 0 7px; box-sizing: border-box;
  border: 1px solid #3a3d48; border-radius: 6px; background: #15161c; color: #f4f4f5;
  font: 500 11px/1 'Barlow', -apple-system, BlinkMacSystemFont, sans-serif; outline: none;
}
.ht-byok-input:focus-visible, .ht-byok-select:focus-visible {
  border-color: #f18c2e; box-shadow: 0 0 0 2px rgba(241, 140, 46, 0.22);
}
.ht-byok-input:disabled, .ht-byok-select:disabled { opacity: 0.55; cursor: default; }
.ht-byok-key-btn { flex: 0 0 auto; height: 26px; padding: 0 6px; font-size: 10px; white-space: nowrap; }
.ht-byok-model-field { position: relative; flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; }
.ht-byok-model-line { display: flex; align-items: center; gap: 4px; min-width: 0; }
.ht-byok-model-line .ht-byok-input { flex: 1 1 auto; min-width: 0; }
.ht-byok-model-fetch, .ht-byok-model-toggle { flex: 0 0 auto; height: 26px; padding: 0 6px; font-size: 10px; white-space: nowrap; }
.ht-byok-model-toggle { width: 24px; padding: 0; }
.ht-byok-model-toggle.is-open { color: #fdba74; border-color: rgba(249, 115, 22, 0.55); }
.ht-byok-model-menu {
  position: absolute; left: 0; right: 0; top: calc(100% + 3px); z-index: 55;
  max-height: 180px; overflow-y: auto; overscroll-behavior: contain;
  display: flex; flex-direction: column; gap: 1px; padding: 3px;
  background: #181a22; border: 1px solid #474d5c; border-radius: 7px;
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.65);
}
.ht-byok-model-menu[hidden] { display: none; }
.ht-byok-model-opt {
  width: 100%; display: flex; flex-direction: column; align-items: flex-start; gap: 1px;
  padding: 4px 6px; border: 0; border-radius: 4px; background: transparent; color: #e2e6ef;
  font: 500 11px/1.25 'Barlow', -apple-system, BlinkMacSystemFont, sans-serif; text-align: left; cursor: pointer;
}
.ht-byok-model-opt:hover, .ht-byok-model-opt.is-active { background: rgba(220, 230, 242, 0.12); color: #fff; }
.ht-byok-model-opt[aria-selected='true'] { box-shadow: inset 2px 0 0 #dce6f2; color: #fff; }
.ht-byok-model-opt-main, .ht-byok-model-opt-id { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ht-byok-model-opt-id { font-size: 9.5px; color: #8e96a6; }
.ht-byok-model-empty, .ht-byok-model-more { padding: 5px 6px; font-size: 10px; color: #8e96a6; text-align: left; }
.ht-byok-checks { display: flex; align-items: center; justify-content: space-between; gap: 6px 10px; flex-wrap: wrap; }
.ht-byok-check { display: inline-flex; align-items: center; gap: 4px; font-size: 10.5px; color: #b8bcc7; cursor: pointer; }
.ht-byok-check input { width: 13px; height: 13px; margin: 0; accent-color: #f18c2e; }
.ht-byok-actions { display: flex; align-items: center; gap: 6px; min-width: 0; }
.ht-byok-actions .ht-btn { flex: 0 0 auto; height: 24px; padding: 0 8px; font-size: 10.5px; white-space: nowrap; }
.ht-byok-status { flex: 1 1 auto; min-width: 0; font-size: 10.5px; line-height: 1.3; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #9ea3b0; }
.ht-byok-status.is-ok { color: #86efac; }
.ht-byok-status.is-error { color: #fca5a5; white-space: normal; }
.ht-byok-note { font-size: 10px; line-height: 1.35; color: #7e8494; }
.ht-model-label { font-size: 10.5px; }
.ht-model-select { height: 27px; font-size: 11.5px; }
.ht-model-note { font-size: 10.5px; }
.ht-audio-row { padding: 6px 10px 4px; }
.ht-audio-row .ht-btn { font-size: 11px; }
.ht-audio-status {
  border: 0; background: transparent; padding: 0; font: 500 11px/1.3 'Barlow', -apple-system, BlinkMacSystemFont, sans-serif;
  text-align: left; cursor: default;
}
.ht-audio-status.is-clickable { cursor: pointer; text-decoration: underline dotted rgba(255,255,255,0.25); }
.ht-audio-status.is-clickable:hover { color: #fff; }
.ht-audio-opts { padding: 3px 10px 6px; gap: 4px 10px; }
.ht-auto-toggle { font-size: 11px; gap: 5px; }
.ht-auto-toggle input { width: 14px; height: 14px; }
.ht-audio-detail {
  margin: 0 10px 7px; padding: 7px 8px; border: 1px solid #343844; border-radius: 7px;
  background: #14151a; color: #d4d7df; font-size: 10.5px; line-height: 1.4;
}
.ht-audio-detail-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 4px; color: #9ea3b0; font-size: 10px; }
.ht-audio-detail pre { margin: 0; white-space: pre-wrap; word-break: break-word; font: 10.5px/1.45 ui-monospace, SFMono-Regular, Menlo, monospace; max-height: 130px; overflow: auto; }
.ht-empty { font-size: 12px; line-height: 1.5; padding: 10px 4px; }
.ht-examples { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.ht-example {
  height: 26px; padding: 0 9px; border-radius: 999px; border: 1px solid rgba(249,115,22,0.45);
  background: rgba(249,115,22,0.10); color: #fdba74; font: 600 10.5px/1 'Barlow', sans-serif; cursor: pointer;
}
.ht-example:hover:not(:disabled) { background: rgba(249,115,22,0.24); color: #fff; }
.ht-example:disabled { opacity: 0.45; cursor: not-allowed; }
.ht-composer {
  flex: 0 0 auto; align-items: flex-end; gap: 7px; }
.ht-input {
  flex: 1 1 auto; min-width: 0; min-height: 34px; max-height: 112px; resize: none; overflow-y: auto;
  padding: 8px 9px; font-size: 12px; line-height: 1.4; box-sizing: border-box;
}
.ht-composer .ht-btn { height: 34px; padding: 0 12px; font-size: 12px; flex: 0 0 auto; }
.ht-list-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 2px 2px 3px;
  color: #a1a5b0;
  font-size: 11px;
}
.ht-list-count {
  flex: 0 0 auto;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.ht-list-progress {
  flex: 1 1 auto;
  min-width: 40px;
  height: 4px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.1);
  overflow: hidden;
}
.ht-list-progress-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #f97316, #fbbf24);
  transition: width 0.28s ease;
}
.ht-link-btn {
  flex: 0 0 auto;
  border: 0;
  background: transparent;
  color: #fdba74;
  font: 600 10.5px/1 'Barlow', sans-serif;
  cursor: pointer;
  padding: 2px 0;
  white-space: nowrap;
}
.ht-link-btn:hover { color: #fff; }
.ht-step { padding: 9px 10px; gap: 9px; position: relative; }
.ht-step.is-collapsed { padding: 7px 10px; }
.ht-step.is-collapsed .ht-step-title,
.ht-step.is-collapsed .ht-badge { opacity: 0.78; }
.ht-step.is-menu-open { z-index: 50; opacity: 1; }
.ht-step.is-checkpoint { border-left: 2px solid rgba(251,191,36,0.55); }
.ht-step-head {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: start;
  gap: 6px;
}
.ht-step-head.is-no-run {
  grid-template-columns: minmax(0, 1fr) auto;
}
.ht-step-title-btn {
  min-width: 0;
  display: flex;
  align-items: flex-start;
  gap: 4px;
  padding: 2px 0;
  border: 0;
  background: transparent;
  color: #f4f4f5;
  text-align: left;
  cursor: pointer;
  font-family: inherit;
  border-radius: 5px;
}
.ht-step-title-btn:hover .ht-step-title { color: #fff; }
.ht-step-title-btn:focus-visible { outline: 2px solid #f97316; outline-offset: 1px; }
.ht-step-caret {
  flex: 0 0 11px;
  color: #8b91a0;
  font-size: 10px;
  line-height: 1.75;
}
.ht-step-title {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.35;
  word-break: break-word;
}
.ht-step-run-btn {
  height: 26px;
  min-width: 44px;
  padding: 0 8px;
  font-size: 11px;
  white-space: nowrap;
}
.ht-step-menu-btn {
  width: 26px;
  height: 26px;
  min-width: 26px;
  padding: 0;
  font-size: 13px;
  line-height: 1;
}
.ht-step-detail { font-size: 11.5px; line-height: 1.45; color: #d4d7df; }
.ht-checkpoint {
  display: inline-flex; align-items: center; gap: 3px; align-self: flex-start;
  margin-top: 2px; padding: 1px 5px; border-radius: 4px;
  border: 1px solid rgba(251,191,36,0.45); background: rgba(251,191,36,0.10);
  color: #fde68a; font-size: 10px; line-height: 1.25; white-space: nowrap;
}
.ht-chip { font-size: 11px; padding: 3px 7px; border-left-width: 3px; }
.ht-chip.is-osc { border-left-color: #fb923c; }
.ht-chip.is-env { border-left-color: #22c55e; }
.ht-chip.is-lfo { border-left-color: #38bdf8; }
.ht-chip.is-filter { border-left-color: #facc15; }
.ht-chip.is-mut { border-left-color: #c084fc; }
.ht-chip.is-noise { border-left-color: #94a3b8; }
.ht-chip.is-fx { border-left-color: #2dd4bf; }
.ht-chip.is-macro { border-left-color: #d946ef; }
.ht-chip.is-matrix { border-left-color: #60a5fa; }
.ht-chip.is-running {
  border-color: #f97316;
  background: rgba(249, 115, 22, 0.28);
  box-shadow: 0 0 10px rgba(249, 115, 22, 0.5);
}
.ht-step-review {
  margin-top: 5px; border-radius: 6px; border: 1px solid #343844; background: #16171d;
  font-size: 11px; line-height: 1.4; overflow: hidden;
}
.ht-step-review.is-ok { border-color: rgba(34,197,94,0.5); }
.ht-step-review.is-adjust { border-color: rgba(241,140,46,0.7); background: rgba(241,140,46,0.07); }
.ht-step-review.is-error { border-color: rgba(239,68,68,0.55); }
.ht-step-review summary { display: flex; align-items: flex-start; gap: 6px; padding: 5px 7px; cursor: pointer; list-style: none; }
.ht-step-review summary::-webkit-details-marker { display: none; }
.ht-review-badge { flex: 0 0 auto; font-weight: 700; color: #f5b372; white-space: nowrap; }
.ht-step-review.is-ok .ht-review-badge { color: #86efac; }
.ht-step-review.is-error .ht-review-badge { color: #fca5a5; }
.ht-review-snippet { flex: 1 1 auto; min-width: 0; color: #d4d7df; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ht-review-body { padding: 0 8px 7px; color: #d4d7df; white-space: normal; }
.ht-review-extra { margin-top: 4px; color: #9ea3b0; font-size: 10px; }
.ht-preset-drawer {
  position: absolute;
  top: 52px;
  left: 8px;
  right: 8px;
  z-index: 40;
  max-height: min(calc(100% - 62px), 420px);
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px;
  border-radius: 10px;
  border: 1px solid #3a3d48;
  background: #14151a;
  box-shadow: 0 18px 36px rgba(0, 0, 0, 0.72), 0 0 0 1px rgba(241, 140, 46, 0.16);
  overflow: hidden;
  box-sizing: border-box;
}
.ht-preset-head {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.ht-preset-title {
  font-size: 12px;
  font-weight: 700;
  color: #f4f4f5;
  letter-spacing: 0.01em;
}
.ht-preset-actions {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  flex-wrap: wrap;
}
.ht-preset-list {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding-right: 1px;
}
.ht-preset-search {
  flex: 0 0 auto;
  width: 100%; height: 27px; box-sizing: border-box; border-radius: 6px; border: 1px solid #353844;
  background: #17181d; color: #f4f4f5; padding: 0 8px; font: 500 11px/1 'Barlow', sans-serif; outline: none;
}
.ht-preset-search:focus { border-color: #f18c2e; }
.ht-plan-item { flex: 0 0 auto; display: flex; align-items: center; gap: 4px; background: #1c1d24; border: 1px solid #2f323d; border-radius: 7px; padding: 5px 6px; }
.ht-plan-item__main { flex: 1; min-width: 0; text-align: left; background: transparent; border: 0; color: #e5e7ef; font-size: 11.5px; cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ht-plan-item__meta { color: #7e8494; font-size: 10px; margin-left: 5px; }
.ht-plan-item .ht-btn { height: 24px; min-width: 24px; padding: 0 5px; font-size: 11px; }
.ht-sections {
  flex: 0 0 auto;
  display: flex; align-items: center; gap: 4px; margin: 6px 8px 0;
  padding: 3px; border-radius: 8px; border: 1px solid #2f323d; background: #14151a;
}
.ht-section-tab {
  flex: 1 1 0; height: 27px; border: 0; border-radius: 6px; background: transparent;
  color: #a1a5b0; font: 600 11px/1 'Barlow', -apple-system, BlinkMacSystemFont, sans-serif;
  cursor: pointer; white-space: nowrap;
}
.ht-section-tab span { font-size: 10px; color: #7e8494; margin-left: 3px; }
.ht-section-tab:hover { color: #fff; background: rgba(255,255,255,0.05); }
.ht-section-tab.is-active { background: rgba(249,115,22,0.22); color: #fdba74; }
.ht-section-tab.is-active span { color: #fdba74; }
.ht-section-single { display: inline-flex; align-items: center; gap: 4px; padding: 5px 7px; font-size: 11px; color: #f5b372; }
.ht-section-single span { color: #9ea3b0; font-size: 10px; }
.ht-section-run {
  flex: 0 0 auto; height: 27px; padding: 0 8px; border: 0; border-radius: 6px;
  background: rgba(249,115,22,0.18); color: #fdba74; font: 700 10.5px/1 'Barlow', sans-serif; cursor: pointer;
  border-left: 1px solid #2f323d; margin-left: 2px;
}
.ht-section-run:hover:not(:disabled) { background: rgba(249,115,22,0.32); color: #fff; }
.ht-section-run:disabled { opacity: 0.45; cursor: not-allowed; }
`
  document.head.appendChild(style)
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function clearHoverHighlights() {
  document.querySelectorAll('.ht-knob-hover, .ht-ring-hover').forEach((el) => el.classList.remove('ht-knob-hover', 'ht-ring-hover'))
}

function findHoverElements(targets: { params: string[]; modSources: string[] }, step?: TutorStepItem): HTMLElement[] {
  const els: HTMLElement[] = []
  const patch = useEditor.getState().sync?.patch ?? null
  for (const key of targets.params) {
    const modInfo = resolveModParamInfo(key, step, patch)
    if (modInfo) {
      for (const destKey of modInfo.destKeys) {
        const shell = document.querySelector<HTMLElement>(`.param-shell[data-param="${CSS.escape(destKey)}"]`)
        if (!shell) continue
        const ring = shell.querySelector<HTMLElement>(
          `.dial__mod-ring--${modInfo.kind}, .wt-mod-ring--${modInfo.kind}`,
        )
        if (ring) {
          els.push(ring)
          if (modInfo.depthKey) continue
        }
        els.push(shell)
      }
      for (const token of modInfo.sourceTokens ?? []) {
        const found = document.querySelectorAll<HTMLElement>('[data-mod-source]')
        for (const el of found) {
          const tokens = (el.dataset.modSource ?? '').split(/\s+/).filter(Boolean)
          if (tokens.includes(token)) els.push(el)
        }
      }
      continue
    }
    const el = document.querySelector<HTMLElement>(`.param-shell[data-param="${CSS.escape(key)}"]`)
    if (el) els.push(el)
  }
  for (const token of targets.modSources) {
    const found = document.querySelectorAll<HTMLElement>('[data-mod-source]')
    for (const el of found) {
      const tokens = (el.dataset.modSource ?? '').split(/\s+/).filter(Boolean)
      if (tokens.includes(token)) els.push(el)
    }
  }
  return els
}

function ensureInView(el: HTMLElement) {
  const r = el.getBoundingClientRect()
  if (r.top < 50 || r.bottom > window.innerHeight - 20 || r.left < 10 || r.right > window.innerWidth - 10) {
    el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' })
  }
}

async function runChip(stepIndex: number, chipIndex: number, chipEl: HTMLElement) {
  if (!lastPayload || !actionRunner || runningAll || runningStepIdx !== null) return
  const step = lastPayload.steps[stepIndex]
  const chipText = step?.chips?.[chipIndex]
  if (!step || !chipText) return
  const actions = buildChipActions(chipText, step, chipIndex)
  if (actions.length === 0) return

  runCancelled = false
  errorText = null
  closeTransientMenus()
  clearHoverHighlights()
  chipEl.classList.add('is-running')
  try {
    for (const act of actions) {
      if (runCancelled) break
      const prepared = prepareActionForExecution(act, animateSteps, useEditor.getState().sync?.patch)
      await actionRunner(prepared)
    }
  } catch (err) {
    errorText = err instanceof Error ? err.message : String(err)
    if (lastPayload) render(lastPayload)
  } finally {
    chipEl.classList.remove('is-running')
  }
}

function resolveTutorTargetKey(rawTarget: string): string | null {
  const t = rawTarget.trim()
  if (!t) return null
  if (destinationOf(t) !== undefined) return t
  const tgtId = resolveDestinationId(t)
  if (!tgtId) return null
  const keys = DESTINATION_KEYS[tgtId]
  if (!keys || keys.length === 0) return null
  return visibleOverviewTargetKey(tgtId) ?? keys[0] ?? null
}

function sanitizeTutorActions(rawActions: unknown): TutorAction[] {
  if (!Array.isArray(rawActions)) return []
  const out: TutorAction[] = []
  for (const raw of rawActions) {
    if (!raw || typeof raw !== 'object') continue
    let a = raw as Record<string, unknown>
    if (a.op === 'mod_animate' && a.params && typeof a.params === 'object') {
      a = { ...a, ...(a.params as Record<string, unknown>) }
    }
    const op = a.op
    if (op === 'patch') {
      const rawParams = a.params && typeof a.params === 'object' ? (a.params as Record<string, unknown>) : {}
      const params: Record<string, number | string> = {}
      for (const [k, v] of Object.entries(rawParams)) {
        if (!PARAM_BY_KEY.has(k)) continue
        if (typeof v === 'number' && Number.isFinite(v)) params[k] = v
        else if (typeof v === 'string' && v.trim()) params[k] = v.trim()
      }
      const macroNames: Record<string, string> = {}
      if (a.macroNames && typeof a.macroNames === 'object') {
        for (const [k, v] of Object.entries(a.macroNames as Record<string, unknown>)) {
          if (typeof v === 'string' && v.trim()) macroNames[k] = v.trim()
        }
      }
      if (Object.keys(params).length === 0 && Object.keys(macroNames).length === 0 && !a.name) continue
      out.push({
        op: 'patch',
        name: typeof a.name === 'string' ? a.name : undefined,
        label: typeof a.label === 'string' ? a.label : undefined,
        params,
        animate: a.animate !== false,
        ...(Object.keys(macroNames).length ? { macroNames } : {}),
      })
      continue
    }
    if (op === 'mod_animate') {
      let kind = typeof a.sourceKind === 'string' ? a.sourceKind.toLowerCase() : ''
      const rawId = String(a.sourceId ?? '')
      let sourceId = Number(rawId.replace(/^[^0-9-]+/, ''))
      if (kind === 'lfo' || kind === 'env') {
        if (Number.isFinite(sourceId)) sourceId = kind === 'lfo' ? sourceId + 5 : sourceId
        kind = 'matrix'
      }
      if (kind !== 'matrix' && kind !== 'macro') continue
      if (!Number.isFinite(sourceId) || sourceId <= 0) continue
      if (kind === 'matrix' && sourceId > 34) continue
      if (kind === 'macro' && (sourceId < 1 || sourceId > 8)) continue
      const rawTarget = typeof a.targetKey === 'string' ? a.targetKey.trim() : ''
      if (!rawTarget) continue
      const targetKey = resolveTutorTargetKey(rawTarget)
      if (!targetKey) continue
      const depth =
        typeof a.depth === 'number' && Number.isFinite(a.depth)
          ? Math.max(0, Math.min(1024, Math.round(a.depth)))
          : typeof a.depth === 'string' && a.depth.trim()
            ? a.depth.trim()
            : undefined
      out.push({
        op: 'mod_animate',
        sourceKind: kind,
        sourceId,
        route: typeof a.route === 'number' && Number.isFinite(a.route) ? a.route : undefined,
        slot: typeof a.slot === 'number' && Number.isFinite(a.slot) ? a.slot : undefined,
        sourceLabel: typeof a.sourceLabel === 'string' ? a.sourceLabel : undefined,
        targetKey,
        depth,
        durationMs: typeof a.durationMs === 'number' && Number.isFinite(a.durationMs) ? a.durationMs : 1500,
        label: typeof a.label === 'string' ? a.label : undefined,
      })
      continue
    }
    if (op === 'note') {
      const note = typeof a.note === 'number' && Number.isFinite(a.note) ? Math.max(0, Math.min(127, Math.round(a.note))) : 48
      out.push({
        op: 'note',
        note,
        velocity: typeof a.velocity === 'number' && Number.isFinite(a.velocity) ? Math.max(1, Math.min(127, Math.round(a.velocity))) : undefined,
        durationMs: typeof a.durationMs === 'number' && Number.isFinite(a.durationMs) ? Math.max(20, Math.min(4000, a.durationMs)) : undefined,
      })
    }
  }
  return out
}

function isCustomMacroName(name: string, m: number): boolean {
  const trimmed = name.trim()
  if (!trimmed) return false
  const lower = trimmed.toLowerCase()
  // Init / factory patches store "Macro1" ... "Macro8" as the default names.
  return lower !== `macro${m}` && lower !== `macro ${m}`
}

function freeMacroNumbers(patch: Patch): number[] {
  const free: number[] = []
  for (let m = 1; m <= 8; m++) {
    let used = false
    for (let slot = 1; slot <= 8; slot++) {
      if (patch.get(`macro${m}target${slot}`) > 0) {
        used = true
        break
      }
    }
    const customName = isCustomMacroName(patch.macroName(m), m)
    if (!used && !customName) free.push(m)
  }
  return free
}

function restrictMacroExtensionPayload(payload: TutorOverlayPayload, allowedMacros: number[]): TutorOverlayPayload {
  const allowed = new Set(allowedMacros)
  const steps: TutorStepItem[] = []
  for (const step of payload.steps ?? []) {
    if (!step || typeof step !== 'object') continue
    const sanitized = sanitizeTutorActions(step.actions)
    const actions: TutorAction[] = []
    for (const act of sanitized) {
      if (act.op === 'mod_animate') {
        if (act.sourceKind !== 'macro' || !allowed.has(act.sourceId)) continue
        actions.push(act)
        continue
      }
      if (act.op === 'patch') {
        const macroNames: Record<string, string> = {}
        if (act.macroNames) {
          for (const [k, v] of Object.entries(act.macroNames)) {
            const m = Number(k)
            const name = String(v).trim().slice(0, 16)
            if (Number.isInteger(m) && allowed.has(m) && name) macroNames[String(m)] = name
          }
        }
        if (Object.keys(macroNames).length > 0) {
          actions.push({
            op: 'patch',
            label: act.label,
            params: {},
            animate: act.animate,
            macroNames,
          })
        }
      }
    }
    if (actions.length === 0) continue
    const { checkpoint: _checkpoint, ...rest } = step
    steps.push({
      ...rest,
      status: 'pending',
      actions,
    })
  }
  return {
    ...payload,
    title: payload.title || 'Macro 扩展方案',
    steps,
  }
}

async function runCheckpointReview(stepIndex: number, step: TutorStepItem): Promise<boolean> {
  if (!autoReview || reviewInProgress || reviewCount >= MAX_AUTO_REVIEWS) return false
  if (!lastPayload || !actionRunner) return false
  const st = useEditor.getState()
  if (st.connection.status !== 'connected') {
    audioError = 'AI 试听复核需要先连接 Hydrasynth'
    if (lastPayload) render(lastPayload)
    return false
  }
  reviewInProgress = true
  reviewCount++
  if (lastPayload) render(lastPayload)
  try {
    if (!modelsLoaded) await loadTutorModels()
    const usingByok = isByokMode()
    if (usingByok) {
      const invalid = validateByokConfig(currentByokRuntimeConfig())
      if (invalid) {
        openSettingsForByokError(invalid)
        reviewNotes.push({
          afterTitle: step.title,
          afterStepIndex: stepIndex,
          verdict: 'error',
          assessment: 'BYOK 配置不完整，已跳过 AI 试听复核。',
          actionsCount: 0,
          revisedCount: 0,
          error: invalid.message,
        })
        return true
      }
      if (!audioProbe && !audioInputBadge().ready) {
        audioError = '纯静态模式下无音频采集桥，已跳过 AI 试听复核。'
        reviewNotes.push({
          afterTitle: step.title,
          afterStepIndex: stepIndex,
          verdict: 'error',
          assessment: '纯静态模式下无音频采集桥，已跳过 AI 试听复核。',
          actionsCount: 0,
          revisedCount: 0,
        })
        return true
      }
    }
    const shouldCapture = !usingByok || audioInputBadge().ready
    if (shouldCapture) {
      const choice = chooseAuditionNote(st.sync?.patch ?? null)
      const captured = await captureAudioProfile({
        auto: true,
        note: choice.note,
        noteLabel: `${choice.label}（${choice.reason}）`,
      })
      if (!captured && !audioProbe) return true
    }
    if (!audioProbe || !lastPayload) return true
    const patchSummary = stateProvider ? stateProvider() : null
    if (!patchSummary) return true
    const allSteps = lastPayload.steps
    const completed = allSteps.slice(0, stepIndex + 1).map((s) => ({
      title: s.title,
      detail: s.detail,
      checkpoint: Boolean(s.checkpoint),
      status: s.status,
      actions: s.actions,
    }))
    const upcoming = allSteps.slice(stepIndex + 1).map((s) => ({
      title: s.title,
      detail: s.detail,
      chips: s.chips,
      actions: s.actions,
    }))
    const parsed = parseModelKey(selectedModelKey)
    const ac = new AbortController()
    reviewAbort = ac
    type ReviewResult = {
      verdict?: string
      assessment?: string
      actions?: unknown[]
      revisedSteps?: unknown[]
    }
    let result: ReviewResult | null = null
    let fetchError = ''
    try {
      if (usingByok) {
        const instruction = buildReviewInstruction({
          goal: lastGoal || lastPayload.plan || lastPayload.title,
          patchSummary,
          audioSummary: audioProbe.summary,
          completedSteps: JSON.stringify(completed),
          upcomingSteps: JSON.stringify(upcoming),
        })
        result = await callByokJson<ReviewResult>(currentByokRuntimeConfig(), instruction, ac.signal)
      } else {
        const res = await fetch('/__tutor_review', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            goal: lastGoal || lastPayload.plan || lastPayload.title,
            patchSummary,
            audioSummary: audioProbe.summary,
            completedSteps: JSON.stringify(completed),
            upcomingSteps: JSON.stringify(upcoming),
            model: parsed.model,
            provider: parsed.provider,
          }),
          signal: ac.signal,
        })
        const data = (await res.json()) as { ok: boolean; error?: string; result?: ReviewResult }
        if (!res.ok || !data.ok || !data.result) throw new Error(data.error || 'AI 试听复核失败')
        result = data.result
      }
    } catch (err) {
      if (isAbortLikeError(err)) return true
      fetchError = err instanceof Error ? err.message : String(err)
    } finally {
      if (reviewAbort === ac) reviewAbort = null
    }
    if (fetchError || !result) {
      reviewNotes.push({
        afterTitle: step.title,
        afterStepIndex: stepIndex,
        verdict: 'error',
        assessment: 'AI 复核请求失败，已保留当前方案继续执行。',
        actionsCount: 0,
        revisedCount: 0,
        error: fetchError || undefined,
      })
      return true
    }
    const verdict: 'on_track' | 'adjust' = result.verdict === 'adjust' ? 'adjust' : 'on_track'
    const assessment = typeof result.assessment === 'string' ? result.assessment.trim() : ''
    let actionsCount = 0
    let revisedCount = 0
    let actionError = ''
    const validActions = sanitizeTutorActions(result.actions)
    for (const act of validActions) {
      if (runCancelled || !actionRunner) break
      const normAct = prepareActionForExecution(act, animateSteps, useEditor.getState().sync?.patch)
      try {
        const out = (await actionRunner(normAct)) as { cancelled?: boolean } | undefined
        if (out?.cancelled || runCancelled) break
        actionsCount++
      } catch (err) {
        actionError = err instanceof Error ? err.message : String(err)
        break
      }
      if (animateSteps) await new Promise((r) => window.setTimeout(r, 120))
    }
    const rawRevised = Array.isArray(result.revisedSteps) ? result.revisedSteps : []
    if (rawRevised.length > 0 && lastPayload && !runCancelled) {
      const cleanedRevised = rawRevised
        .filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === 'object')
        .map((s) => ({
          ...s,
          title: typeof s.title === 'string' && s.title.trim() ? s.title.trim() : '复核调整步骤',
          detail: typeof s.detail === 'string' ? s.detail : undefined,
          chips: Array.isArray(s.chips) ? s.chips.filter((c): c is string => typeof c === 'string') : undefined,
          actions: sanitizeTutorActions(s.actions),
          status: 'pending' as const,
        }))
        .filter((s) => s.actions.length > 0)
      const candidate = normalizeModulationChips(
        upgradeInlineModActions({
          title: '',
          steps: cleanedRevised as TutorStepItem[],
        }),
      )
      const nextSteps = candidate.steps.filter(
        (s) => s && typeof s.title === 'string' && Array.isArray(s.actions) && s.actions.length > 0,
      )
      if (nextSteps.length > 0) {
        const prefix = lastPayload.steps.slice(0, stepIndex + 1)
        lastPayload = { ...lastPayload, steps: [...prefix, ...nextSteps] }
        revisedCount = nextSteps.length
        const sectionSnaps = stepSnapshots[activeSection] ?? {}
        for (const k of Object.keys(sectionSnaps)) {
          if (Number(k) > stepIndex) delete sectionSnaps[Number(k)]
        }
      }
    }
    reviewNotes.push({
      afterTitle: step.title,
      afterStepIndex: stepIndex,
      verdict,
      assessment: assessment || (verdict === 'on_track' ? '当前声音方向正确，继续后续步骤。' : '已根据试听结果调整当前音色。'),
      actionsCount,
      revisedCount,
      error: actionError || undefined,
    })
    return true
  } finally {
    reviewInProgress = false
    if (lastPayload) render(lastPayload)
  }
}

async function runStep(index: number, opts: { autoReview?: boolean } = {}) {
  if (!lastPayload || !actionRunner || runningStepIdx !== null) return
  const step = lastPayload.steps[index]
  if (!step || !step.actions || step.actions.length === 0) return
  const allowAutoReview = opts.autoReview ?? true

  runCancelled = false
  errorText = null
  const patchBeforeStep = useEditor.getState().sync?.patch
  if (patchBeforeStep) {
    stepSnapshots[activeSection] = stepSnapshots[activeSection] ?? {}
    stepSnapshots[activeSection][index] = createStepSnapshot(patchBeforeStep)
  }
  runningStepIdx = index
  lastPayload = {
    ...lastPayload,
    steps: lastPayload.steps.map((s, i) => (i === index ? { ...s, status: 'active' } : s)),
  }
  render(lastPayload)

  let completed = false
  try {
    let cancelled = false
    for (const act of step.actions) {
      if (runCancelled) {
        cancelled = true
        break
      }
      const prepared = prepareActionForExecution(act, animateSteps, useEditor.getState().sync?.patch)
      const res = (await actionRunner(prepared)) as
        | { cancelled?: boolean }
        | undefined
      if (res?.cancelled || runCancelled) {
        cancelled = true
        break
      }
    }
    if (!lastPayload || cancelled) return
    lastPayload = {
      ...lastPayload,
      steps: lastPayload.steps.map((s, i) => (i === index ? { ...s, status: 'done' } : s)),
    }
    completed = true
  } catch (err) {
    errorText = err instanceof Error ? err.message : String(err)
  } finally {
    runningStepIdx = null
    if (lastPayload) render(lastPayload)
  }
  if (completed && !runCancelled && allowAutoReview && autoReview && step.checkpoint) {
    await runCheckpointReview(index, step)
  }
}

async function runAllSteps(replayFromStart = false) {
  if (!lastPayload || runningAll || runningStepIdx !== null) return
  runCancelled = false
  reviewNotes = []
  reviewCount = 0
  expandedDoneSteps.clear()
  collapsedOpenSteps.clear()
  closeTransientMenus()
  if (replayFromStart) {
    clearStepSnapshots(activeSection)
    lastPayload = {
      ...lastPayload,
      steps: lastPayload.steps.map((s, i) => ({ ...s, status: i === 0 ? 'active' : 'pending' })),
    }
  }
  runningAll = true
  errorText = null
  render(lastPayload)
  try {
    for (let i = 0; i < (lastPayload?.steps.length ?? 0); i++) {
      if (!lastPayload || runCancelled) break
      const step = lastPayload.steps[i]
      if (step.status === 'done' || !step.actions || step.actions.length === 0) continue
      await runStep(i)
      if (errorText || runCancelled) break
      if (animateSteps) await new Promise((r) => window.setTimeout(r, 350))
    }
  } finally {
    runningAll = false
    if (lastPayload) render(lastPayload)
  }
}

async function restoreOriginalSnapshot() {
  if (!originalSnapshot || !actionRunner || runningAll || runningStepIdx !== null) return
  errorText = null
  try {
    await actionRunner({
      op: 'patch',
      name: originalSnapshot.name,
      label: 'A/B 恢复原音色',
      params: originalSnapshot.params,
      animate: false,
    })
  } catch (err) {
    errorText = err instanceof Error ? err.message : String(err)
    if (lastPayload) render(lastPayload)
  }
}

async function rollbackToBeforeStep(index: number) {
  if (!lastPayload || !actionRunner || runningAll || runningStepIdx !== null || asking || reviewInProgress || audioRecording) return
  const snap: StepSnapshot | null =
    stepSnapshots[activeSection]?.[index] ??
    (index === 0 && originalSnapshot
      ? { name: originalSnapshot.name, macroNames: {}, params: originalSnapshot.params }
      : null)
  if (!snap) return
  const patch = useEditor.getState().sync?.patch
  if (!patch) {
    errorText = '未连接到音色，请先点击 Connect 并打开音色'
    render(lastPayload)
    return
  }
  runCancelled = false
  errorText = null
  try {
    const params = computeRollbackParams(patch, snap)
    const macroNames: Record<string, string> = {}
    for (const [k, v] of Object.entries(snap.macroNames ?? {})) {
      const m = Number(k)
      if (Number.isInteger(m) && m >= 1 && m <= 8 && patch.macroName(m) !== v) macroNames[k] = v
    }
    const action: Extract<TutorAction, { op: 'patch' }> = {
      op: 'patch',
      label: '回到此步骤',
      params,
      animate: false,
      ...(patch.name !== snap.name ? { name: snap.name } : {}),
      ...(Object.keys(macroNames).length > 0 ? { macroNames } : {}),
    }
    if (Object.keys(params).length > 0 || action.name !== undefined || action.macroNames !== undefined) {
      await actionRunner(action)
    }
  } catch (err) {
    errorText = err instanceof Error ? err.message : String(err)
    render(lastPayload)
    return
  }
  const previousSteps = lastPayload.steps
  reviewNotes = filterReviewNotesFrom(reviewNotes, previousSteps, index)
  const sectionSnaps = stepSnapshots[activeSection] ?? {}
  for (const k of Object.keys(sectionSnaps)) {
    if (Number(k) >= index) delete sectionSnaps[Number(k)]
  }
  for (const idx of [...expandedDoneSteps]) {
    if (idx >= index) expandedDoneSteps.delete(idx)
  }
  for (const idx of [...collapsedOpenSteps]) {
    if (idx >= index) collapsedOpenSteps.delete(idx)
  }
  closeTransientMenus()
  lastPayload = rollbackStepsFrom(lastPayload, index)
  if (currentDraft) {
    if (activeSection === 'base') currentDraft.base = lastPayload
    else currentDraft.macro = lastPayload
  }
  render(lastPayload)
}

async function submitPrompt(overridePrompt?: string) {
  const prompt = (overridePrompt ?? draftPrompt).trim()
  if (!prompt || asking) return
  if (!modelsLoaded) await loadTutorModels()
  if (isByokMode() && !ensureByokReadyOrPrompt()) return
  asking = true
  askingKind = 'plan'
  errorText = null
  askAbort?.abort()
  const ac = new AbortController()
  askAbort = ac
  if (lastPayload) render(lastPayload)

  try {
    const patchSummary = stateProvider ? stateProvider() : null
    let rawResult: TutorOverlayPayload
    if (isByokMode()) {
      const instruction = buildAskInstruction({
        prompt,
        patchSummary,
        audioSummary: audioProbe?.summary ?? null,
      })
      rawResult = await callByokJson<TutorOverlayPayload>(currentByokRuntimeConfig(), instruction, ac.signal)
    } else {
      const res = await fetch('/__tutor_ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, patchSummary, model: parseModelKey(selectedModelKey).model, provider: parseModelKey(selectedModelKey).provider, audioSummary: audioProbe?.summary ?? undefined }),
        signal: ac.signal,
      })
      const data = (await res.json()) as { ok: boolean; error?: string; result?: TutorOverlayPayload }
      if (!res.ok || !data.ok || !data.result) {
        throw new Error(data.error || '生成方案失败')
      }
      rawResult = data.result
    }
    if (!overridePrompt) draftPrompt = ''
    collapsed = false
    panelOpen = true
    originalSnapshot = null
    lastGoal = prompt
    reviewNotes = []
    reviewCount = 0
    expandedDoneSteps.clear()
    collapsedOpenSteps.clear()
    closeTransientMenus()
    const normalized = normalizeModulationChips(upgradeInlineModActions(rawResult))
    lastPayload = {
      ...normalized,
      steps: (normalized.steps ?? []).map((s, i) => ({
        ...s,
        status: s.status ?? (i === 0 ? 'active' : 'pending'),
      })),
    }
    currentDraft = { base: lastPayload, goal: prompt, presetId: null }
    activeSection = 'base'
    clearStepSnapshots()
  } catch (err) {
    if (isAbortLikeError(err)) return
    errorText = err instanceof Error ? err.message : String(err)
  } finally {
    if (askAbort === ac) askAbort = null
    askingKind = null
    asking = false
    if (lastPayload) render(lastPayload)
  }
}

const MOD_FX_PREFIX = /^(modmatrix|macro|lfo|env[345]|prefx|postfx|delay|reverb|arp)/

function buildBaselinePatch(original: Patch, mode: 'init' | 'modfx'): Patch {
  const initPatch = new Patch(initPatchBytes())
  if (mode === 'init') return initPatch
  const base = original.clone()
  for (const def of PARAM_BY_KEY.values()) {
    if (MOD_FX_PREFIX.test(def.key)) {
      base.set(def.key, initPatch.get(def.key))
    }
  }
  return base
}

function visibleOverviewTargetKey(targetId: number): string | null {
  const keys = DESTINATION_KEYS[targetId] ?? []
  for (const key of keys) {
    if (document.querySelector(`.param-shell[data-param="${CSS.escape(key)}"]`)) return key
  }
  return null
}

/** Upgrade inline patch actions that configure mod-matrix routes or macro assignments into
 * slow-motion mod_animate actions (keeps old saved plans / AI payloads in sync with analysis). */
function upgradeInlineModActions(payload: TutorOverlayPayload): TutorOverlayPayload {
  const steps = (payload.steps ?? []).map((step) => {
    const actions = step.actions ?? []
    const existing = new Set<string>()
    for (const act of actions) {
      if (act.op !== 'mod_animate') continue
      if (act.sourceKind === 'matrix') existing.add(`matrix:${act.route ?? ''}:${act.sourceId}:${act.targetKey}`)
      else existing.add(`macro:${act.sourceId}:${act.slot ?? ''}:${act.targetKey}`)
    }
    const extra: TutorAction[] = []
    let changed = false
    const nextActions: TutorAction[] = []
    for (const act of actions) {
      if (act.op !== 'patch' || act.animate === false) {
        nextActions.push(act)
        continue
      }
      const hadParams = Object.keys(act.params ?? {}).length > 0
      const params = { ...(act.params ?? {}) }
      const macroSlots = new Map<string, { macro: number; slot: number; tKey: string; dKey: string }>()
      const matrixRoutes = new Map<number, { route: number; tKey: string; dKey: string; sKey: string }>()
      for (const k of Object.keys(params)) {
        const mm = /^macro(\d+)(?:target|depth)(\d+)$/.exec(k)
        if (mm) macroSlots.set(`${mm[1]}:${mm[2]}`, { macro: Number(mm[1]), slot: Number(mm[2]), tKey: `macro${mm[1]}target${mm[2]}`, dKey: `macro${mm[1]}depth${mm[2]}` })
        const rm = /^modmatrix(\d+)(?:modsource|modtarget|depth)$/.exec(k)
        if (rm) {
          const r = Number(rm[1])
          matrixRoutes.set(r, { route: r, sKey: `modmatrix${r}modsource`, tKey: `modmatrix${r}modtarget`, dKey: `modmatrix${r}depth` })
        }
      }
      for (const info of macroSlots.values()) {
        const livePatch = useEditor.getState().sync?.patch
        const tgtId = resolveDestinationId(params[info.tKey] ?? livePatch?.get(info.tKey))
        if (!tgtId || !(info.tKey in params || info.dKey in params)) continue
        const targetKey = visibleOverviewTargetKey(tgtId)
        if (!targetKey) continue
        if (existing.has(`macro:${info.macro}:${info.slot}:${targetKey}`)) continue
        existing.add(`macro:${info.macro}:${info.slot}:${targetKey}`)
        extra.push({
          op: 'mod_animate',
          sourceKind: 'macro',
          sourceId: info.macro,
          slot: info.slot,
          targetKey,
          depth: params[info.dKey],
          durationMs: 1800,
          label: act.label || step.title,
        })
        delete params[info.tKey]
        delete params[info.dKey]
        changed = true
      }
      for (const info of matrixRoutes.values()) {
        const livePatch = useEditor.getState().sync?.patch
        const srcRaw = params[info.sKey] ?? livePatch?.get(info.sKey)
        const srcId = typeof srcRaw === 'number' ? srcRaw : undefined
        const tgtId = resolveDestinationId(params[info.tKey] ?? livePatch?.get(info.tKey))
        if (!srcId || !tgtId) continue
        const targetKey = visibleOverviewTargetKey(tgtId)
        if (!targetKey) continue
        if (existing.has(`matrix:${info.route}:${srcId}:${targetKey}`)) continue
        existing.add(`matrix:${info.route}:${srcId}:${targetKey}`)
        extra.push({
          op: 'mod_animate',
          sourceKind: 'matrix',
          sourceId: srcId,
          route: info.route,
          targetKey,
          depth: params[info.dKey],
          durationMs: 1800,
          label: act.label || step.title,
        })
        delete params[info.sKey]
        delete params[info.tKey]
        delete params[info.dKey]
        changed = true
      }
      if (Object.keys(params).length > 0 || !hadParams) nextActions.push({ ...act, params })
      else changed = true
    }
    return changed ? { ...step, actions: [...nextActions, ...extra] } : step
  })
  return { ...payload, steps }
}

async function analyzeCurrentPatch() {
  if (asking || runningAll || runningStepIdx !== null) return
  const current = useEditor.getState().sync?.patch
  if (!current) {
    errorText = '请先加载或连接一个音色后再分析'
    if (lastPayload) render(lastPayload)
    return
  }
  if (!modelsLoaded) await loadTutorModels()
  if (isByokMode() && !ensureByokReadyOrPrompt()) return

  asking = true
  askingKind = 'analyze'
  errorText = null
  askAbort?.abort()
  const ac = new AbortController()
  askAbort = ac
  if (lastPayload) render(lastPayload)

  try {
    const original = current.clone()
    const baseline = buildBaselinePatch(original, analyzeMode)
    const modeLabel = analyzeMode === 'init' ? 'Init Patch（从零搭建）' : '保留干声基底（仅拆解调制与效果）'

    const diffItems: Array<{ key: string; label: string; from: string; to: string }> = []
    const origRawMap = new Map<string, number>()
    const baseRawMap = new Map<string, number>()

    for (const def of PARAM_BY_KEY.values()) {
      const origActive = original.isActive(def)
      const baseActive = baseline.isActive(def)
      if (!origActive && !baseActive) continue
      const origVal = original.get(def.key)
      const baseVal = baseline.get(def.key)
      if (origVal === baseVal) continue
      origRawMap.set(def.key, origVal)
      baseRawMap.set(def.key, baseVal)
      const label = def.labels.filter(Boolean).join(' ') || def.key
      diffItems.push({
        key: def.key,
        label,
        from: formatValue(def, baseVal),
        to: formatValue(def, origVal),
      })
    }

    if (diffItems.length === 0) {
      throw new Error(
        analyzeMode === 'init'
          ? '当前音色与 Init Patch 完全一致，没有可拆解的差异'
          : '当前音色的调制与效果层与默认一致（可切换到“从 Init”查看完整拆解）',
      )
    }

    // Save A/B snapshot so the user can jump back to the exact original sound anytime
    const snapParams: Record<string, number> = {}
    for (const [k, v] of origRawMap) snapParams[k] = v
    originalSnapshot = { name: original.name || 'Current Patch', params: snapParams }

    type AnalyzeResult = {
      title?: string
      subtitle?: string
      plan?: string
      steps?: Array<{ title?: string; detail?: string; keys?: string[] }>
    }
    let analyzeResult: AnalyzeResult
    if (isByokMode()) {
      const instruction = buildAnalyzeInstruction({
        patchName: original.name || 'Current Patch',
        modeLabel,
        diffItems,
        audioSummary: audioProbe?.summary ?? null,
      })
      analyzeResult = await callByokJson<AnalyzeResult>(currentByokRuntimeConfig(), instruction, ac.signal)
    } else {
      const res = await fetch('/__tutor_analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          patchName: original.name || 'Current Patch',
          modeLabel,
          diffItems,
          model: parseModelKey(selectedModelKey).model,
          provider: parseModelKey(selectedModelKey).provider,
          audioSummary: audioProbe?.summary ?? undefined,
        }),
        signal: ac.signal,
      })
      const data = (await res.json()) as {
        ok: boolean
        error?: string
        result?: AnalyzeResult
      }
      if (!res.ok || !data.ok || !data.result) {
        throw new Error(data.error || '分析当前音色失败')
      }
      analyzeResult = data.result
    }
    const data = { ok: true as const, result: analyzeResult }

    const usedKeys = new Set<string>()
    const builtSteps: TutorStepItem[] = []

    // Step 1: baseline reset (real-time NRPN, no SysEx init interruption)
    const baseParams: Record<string, number> = {}
    for (const [k, v] of baseRawMap) baseParams[k] = v
    builtSteps.push({
      title: analyzeMode === 'init' ? '起点：切回 Init Patch 基底' : '起点：保留干声，清零调制与效果',
      detail:
        analyzeMode === 'init'
          ? '将所有与 Init 不同的参数先恢复到干净起点（共 ' + diffItems.length + ' 项），接下来每一步都会用真实原始值逐步还原到原音色。'
          : '保留振荡器、滤波、主包络等干声核心，仅将调制、效果与宏旋钮重置到默认起点（共 ' + diffItems.length + ' 项），逐步加回感受层次。',
      chips: [`起点: ${analyzeMode === 'init' ? 'Init' : '干声基底'}`, `差异: ${diffItems.length} 项`],
      status: 'active',
      actions: [{ op: 'patch', label: '回到起点', params: baseParams, animate: false }],
    })

    // Macro assignments whose destination knob is visible on Overview also get slow-motion cables.
    const macroAssignments = new Map<
      string,
      { macro: number; slot: number; targetKey: string; depth: number; keys: string[] }
    >()
    for (let m = 1; m <= 8; m++) {
      for (let sl = 1; sl <= 8; sl++) {
        const tKey = `macro${m}target${sl}`
        const dKey = `macro${m}depth${sl}`
        if (!origRawMap.has(tKey) && !origRawMap.has(dKey)) continue
        const tgtId = original.get(tKey)
        if (!tgtId) continue
        const targetKey = visibleOverviewTargetKey(tgtId)
        if (!targetKey) continue
        macroAssignments.set(`${m}:${sl}`, {
          macro: m,
          slot: sl,
          targetKey,
          depth: original.get(dKey),
          keys: [tKey, dKey].filter((k) => origRawMap.has(k)),
        })
      }
    }
    const animatedMacroSlots = new Set<string>()

    // Keep every modulation slot's source/target/depth keys together in one step, even if
    // the model split them; one slot must become one combined label.
    const rawAiSteps = (data.result.steps ?? []).map((s) => ({
      ...s,
      keys: Array.isArray(s.keys) ? [...s.keys] : [],
    }))
    const groupHome = new Map<string, number>()
    rawAiSteps.forEach((s, idx) => {
      for (const k of s.keys) {
        if (typeof k !== 'string' || !origRawMap.has(k)) continue
        const gid = modulationGroupOfKey(k)
        if (gid && !groupHome.has(gid)) groupHome.set(gid, idx)
      }
    })
    const movedKeys = new Map<number, string[]>()
    rawAiSteps.forEach((s, idx) => {
      s.keys = s.keys.filter((k) => {
        if (typeof k !== 'string') return false
        const gid = modulationGroupOfKey(k)
        if (!gid) return true
        const home = groupHome.get(gid)
        if (home === undefined || home === idx) return true
        const list = movedKeys.get(home) ?? []
        if (origRawMap.has(k) && !list.includes(k)) list.push(k)
        movedKeys.set(home, list)
        return false
      })
    })
    for (const [home, keys] of movedKeys) {
      const existing = new Set(rawAiSteps[home].keys)
      for (const k of keys) {
        if (!existing.has(k)) {
          rawAiSteps[home].keys.push(k)
          existing.add(k)
        }
      }
    }

    // AI-grouped teaching steps (exact raw values from originalPatch!)
    for (const s of rawAiSteps) {
      const validKeys = (Array.isArray(s.keys) ? s.keys : []).filter(
        (k) => typeof k === 'string' && origRawMap.has(k) && !usedKeys.has(k),
      )
      if (validKeys.length === 0) continue
      const params: Record<string, number> = {}
      const chips: string[] = []
      const chipKeys: string[][] = []
      for (const k of validKeys) {
        const raw = origRawMap.get(k)!
        params[k] = raw
        if (chips.length < 6) {
          const def = param(k)
          const shortLabel = def.labels[0] || k
          chips.push(`${shortLabel}: ${formatValue(def, raw)}`)
          chipKeys.push([k])
        }
      }
      const actions: TutorAction[] = []
      const animatedRouteNums = new Set<number>()
      const routeNumsInStep = new Set<number>()
      for (const k of validKeys) {
        const m = /^modmatrix(\d+)(modsource|modtarget|depth)$/.exec(k)
        if (m) routeNumsInStep.add(Number(m[1]))
      }
      // Upgrade Mod Matrix routes whose target exists on Overview into slow-motion mod_animate cables
      for (const rn of [...routeNumsInStep].sort((a, b) => a - b)) {
        const srcId = original.get(`modmatrix${rn}modsource`)
        const tgtId = original.get(`modmatrix${rn}modtarget`)
        const depthRaw = original.get(`modmatrix${rn}depth`)
        const targetKey = visibleOverviewTargetKey(tgtId) ?? overviewModTargetKey(tgtId)
        if (srcId >= 1 && srcId <= 34 && targetKey && document.querySelector(`.param-shell[data-param="${CSS.escape(targetKey)}"]`)) {
          animatedRouteNums.add(rn)
          for (const kk of [`modmatrix${rn}modsource`, `modmatrix${rn}modtarget`, `modmatrix${rn}depth`]) {
            if (origRawMap.has(kk)) usedKeys.add(kk)
          }
          actions.push({
            op: 'mod_animate',
            sourceKind: 'matrix',
            sourceId: srcId,
            route: rn,
            targetKey,
            depth: depthRaw,
            durationMs: 1800,
            label: s.title || `Route #${rn}`,
          })
        }
      }
      // Upgrade Macro assignments (same slow cable + depth-dot animation, violet cable)
      const animatedMacroKeys = new Set<string>()
      for (const k of validKeys) {
        const mm = /^macro(\d+)(target|depth)(\d+)$/.exec(k)
        if (!mm) continue
        const slotId = `${mm[1]}:${mm[3]}`
        const info = macroAssignments.get(slotId)
        if (!info) continue
        if (!animatedMacroSlots.has(slotId)) {
          animatedMacroSlots.add(slotId)
          for (const kk of info.keys) usedKeys.add(kk)
          actions.push({
            op: 'mod_animate',
            sourceKind: 'macro',
            sourceId: info.macro,
            slot: info.slot,
            targetKey: info.targetKey,
            depth: info.depth,
            durationMs: 1800,
            label: s.title || `Macro ${info.macro}`,
          })
        }
        for (const kk of info.keys) animatedMacroKeys.add(kk)
      }
      for (const k of validKeys) usedKeys.add(k)
      const patchParams: Record<string, number> = {}
      for (const [k, v] of Object.entries(params)) {
        const m = /^modmatrix(\d+)(modsource|modtarget|depth)$/.exec(k)
        if (m && animatedRouteNums.has(Number(m[1]))) continue
        if (animatedMacroKeys.has(k)) continue
        patchParams[k] = v
      }
      if (Object.keys(patchParams).length > 0) {
        actions.unshift({ op: 'patch', label: s.title || '应用步骤', params: patchParams })
      }
      builtSteps.push({
        title: (s.title || '调整参数').trim(),
        detail: (s.detail || '').trim(),
        chips,
        chipKeys,
        status: 'pending',
        actions,
      })
    }

    // Final catch-all step so executing all steps guarantees 100% parity with originalPatch
    const leftoverKeys = [...origRawMap.keys()].filter((k) => !usedKeys.has(k))
    if (leftoverKeys.length > 0) {
      const leftoverParams: Record<string, number> = {}
      const leftoverChips: string[] = []
      const leftoverChipKeys: string[][] = []
      const leftoverModActions: TutorAction[] = []
      const leftoverHandledKeys = new Set<string>()
      const leftoverRouteNums = new Set<number>()
      for (const k of leftoverKeys) {
        const rm = /^modmatrix(\d+)(modsource|modtarget|depth)$/.exec(k)
        if (rm) leftoverRouteNums.add(Number(rm[1]))
      }
      for (const rn of [...leftoverRouteNums].sort((a, b) => a - b)) {
        const srcId = original.get(`modmatrix${rn}modsource`)
        const tgtId = original.get(`modmatrix${rn}modtarget`)
        const targetKey = visibleOverviewTargetKey(tgtId) ?? overviewModTargetKey(tgtId)
        if (srcId < 1 || srcId > 34 || !targetKey || !document.querySelector(`.param-shell[data-param="${CSS.escape(targetKey)}"]`)) continue
        leftoverModActions.push({
          op: 'mod_animate',
          sourceKind: 'matrix',
          sourceId: srcId,
          route: rn,
          targetKey,
          depth: original.get(`modmatrix${rn}depth`),
          durationMs: 1800,
          label: '补齐调制连接',
        })
        for (const kk of [`modmatrix${rn}modsource`, `modmatrix${rn}modtarget`, `modmatrix${rn}depth`]) leftoverHandledKeys.add(kk)
      }
      for (const k of leftoverKeys) {
        const mm = /^macro(\d+)(target|depth)(\d+)$/.exec(k)
        if (!mm) continue
        const info = macroAssignments.get(`${mm[1]}:${mm[3]}`)
        if (!info || leftoverModActions.some((a) => a.op === 'mod_animate' && a.sourceKind === 'macro' && a.sourceId === info.macro && a.slot === info.slot)) continue
        leftoverModActions.push({
          op: 'mod_animate',
          sourceKind: 'macro',
          sourceId: info.macro,
          slot: info.slot,
          targetKey: info.targetKey,
          depth: info.depth,
          durationMs: 1800,
          label: '补齐 Macro 连接',
        })
        for (const kk of info.keys) leftoverHandledKeys.add(kk)
      }
      for (const k of leftoverKeys) {
        const raw = origRawMap.get(k)!
        if (!leftoverHandledKeys.has(k)) leftoverParams[k] = raw
        if (leftoverChips.length < 6) {
          const def = param(k)
          leftoverChips.push(`${def.labels[0] || k}: ${formatValue(def, raw)}`)
          leftoverChipKeys.push([k])
        }
      }
      if (leftoverKeys.length > 6) {
        leftoverChips.push(`+其余 ${leftoverKeys.length - 6} 项`)
        leftoverChipKeys.push(leftoverKeys.slice(6))
      }
      const leftoverActions: TutorAction[] = []
      if (Object.keys(leftoverParams).length > 0) {
        leftoverActions.push({ op: 'patch', label: '补齐收尾参数', params: leftoverParams })
      }
      leftoverActions.push(...leftoverModActions)
      builtSteps.push({
        title: '细节与收尾补齐',
        detail: `补齐其余 ${leftoverKeys.length} 项细微参数，确保执行完所有步骤后与原音色 “${original.name || 'Current'}” 100% 一致。`,
        chips: leftoverChips,
        chipKeys: leftoverChipKeys,
        status: 'pending',
        actions: leftoverActions,
      })
    }

    collapsed = false
    panelOpen = true
    lastGoal = '拆解当前音色'
    reviewNotes = []
    reviewCount = 0
    expandedDoneSteps.clear()
    collapsedOpenSteps.clear()
    closeTransientMenus()
    lastPayload = normalizeModulationChips({
      title: data.result.title || `${original.name || '当前音色'} 拆解`,
      subtitle: `${builtSteps.length} 步精确还原 · ${analyzeMode === 'init' ? '从 Init' : '仅调制/FX'}`,
      plan: data.result.plan || '',
      steps: builtSteps,
    })
    currentDraft = { base: lastPayload, goal: lastGoal, presetId: null }
    activeSection = 'base'
    clearStepSnapshots()
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return
    errorText = err instanceof Error ? err.message : String(err)
  } finally {
    if (askAbort === ac) askAbort = null
    askingKind = null
    asking = false
    if (lastPayload) render(lastPayload)
  }
}

function buildMacroState(): string | null {
  const patch = useEditor.getState().sync?.patch
  if (!patch) return null
  const lines: string[] = []
  for (let m = 1; m <= 8; m++) {
    const used: string[] = []
    for (let slot = 1; slot <= 8; slot++) {
      const tgtId = patch.get(`macro${m}target${slot}`)
      if (!tgtId) continue
      const def = param(`macro${m}target${slot}`)
      used.push(`${slot}→${formatValue(def, tgtId)}`)
    }
    const name = patch.macroName(m).trim()
    const defined = used.length > 0 || isCustomMacroName(name, m)
    lines.push(
      `Macro ${m}${name ? ` "${name}"` : ''}: defined=${defined ? 'yes' : 'no'}, panelvalue=${patch.get(`macro${m}panelvalue`)}, freeSlots=${8 - used.length}${used.length ? `, used=[${used.join(', ')}]` : ', used=[]'}`,
    )
  }
  return lines.join('\n')
}

async function generateMacroPlan() {
  if (asking || runningAll || runningStepIdx !== null || reviewInProgress) return
  const patch = useEditor.getState().sync?.patch
  const patchSummary = stateProvider ? stateProvider() : null
  if (!patch || !patchSummary) {
    errorText = '请先加载或连接一个音色后再生成 Macro 方案'
    if (lastPayload) render(lastPayload)
    return
  }
  const freeMacros = freeMacroNumbers(patch)
  if (freeMacros.length === 0) {
    errorText = 'Macro 1–8 均已定义（已有分配或自定义名称），无需扩展'
    if (lastPayload) render(lastPayload)
    return
  }
  if (!modelsLoaded) await loadTutorModels()
  if (isByokMode() && !ensureByokReadyOrPrompt()) return
  asking = true
  askingKind = 'macro'
  errorText = null
  askAbort?.abort()
  const ac = new AbortController()
  askAbort = ac
  if (lastPayload) render(lastPayload)

  try {
    let rawMacroResult: TutorOverlayPayload
    if (isByokMode()) {
      const instruction = buildMacroInstruction({
        patchSummary,
        macroState: buildMacroState(),
        audioSummary: audioProbe?.summary ?? null,
        freeMacros,
      })
      rawMacroResult = await callByokJson<TutorOverlayPayload>(currentByokRuntimeConfig(), instruction, ac.signal)
    } else {
      const res = await fetch('/__tutor_macros', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          patchSummary,
          macroState: buildMacroState(),
          freeMacros,
          audioSummary: audioProbe?.summary ?? undefined,
          model: parseModelKey(selectedModelKey).model,
          provider: parseModelKey(selectedModelKey).provider,
        }),
        signal: ac.signal,
      })
      const data = (await res.json()) as { ok: boolean; error?: string; result?: TutorOverlayPayload }
      if (!res.ok || !data.ok || !data.result) {
        throw new Error(data.error || '生成 Macro 扩展方案失败')
      }
      rawMacroResult = data.result
    }
    collapsed = false
    panelOpen = true
    reviewNotes = []
    reviewCount = 0
    expandedDoneSteps.clear()
    collapsedOpenSteps.clear()
    closeTransientMenus()
    const restricted = restrictMacroExtensionPayload(rawMacroResult, freeMacros)
    const normalized = normalizeModulationChips(upgradeInlineModActions(restricted))
    const prepared: TutorOverlayPayload = {
      ...normalized,
      steps: (normalized.steps ?? []).map((s, i) => ({
        ...s,
        status: s.status ?? (i === 0 ? 'active' : 'pending'),
      })),
    }
    if (prepared.steps.length === 0) {
      throw new Error('Macro 扩展结果里没有有效的未定义 Macro 调制动作，请重试')
    }
    const covered = new Set<number>()
    for (const step of prepared.steps) {
      for (const act of step.actions ?? []) {
        if (act.op === 'mod_animate' && act.sourceKind === 'macro') covered.add(act.sourceId)
      }
    }
    const missing = freeMacros.filter((m) => !covered.has(m))
    if (missing.length > 0) {
      errorText = `AI 未覆盖 Macro ${missing.join('、')}，可再次点击「Macro 扩展」重试`
    }
    const prevDraft = currentDraft
    lastGoal = prevDraft?.goal || '基于当前音色生成 Macro 调制扩展方案'
    currentDraft = {
      base: prevDraft?.base,
      macro: prepared,
      goal: lastGoal,
      presetId: prevDraft?.presetId ?? null,
    }
    activeSection = 'macro'
    clearStepSnapshots('macro')
    lastPayload = prepared
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return
    errorText = err instanceof Error ? err.message : String(err)
  } finally {
    if (askAbort === ac) askAbort = null
    askingKind = null
    asking = false
    if (lastPayload) render(lastPayload)
  }
}

async function runFullPlan() {
  if (!currentDraft?.base || !currentDraft?.macro) return
  if (asking || runningAll || runningStepIdx !== null || reviewInProgress) return
  runCancelled = false
  errorText = null
  for (const sec of ['base', 'macro'] as const) {
    if (runCancelled) return
    const payload = currentDraft?.[sec]
    if (!payload) continue
    activeSection = sec
    lastPayload = payload
    render(lastPayload)
    const hasRunnable = payload.steps.some((s) => s.actions && s.actions.length > 0 && s.status !== 'done')
    if (hasRunnable) {
      await runAllSteps(false)
      if (errorText || runCancelled) return
    }
  }
}

function cloneTutorPayload(payload: TutorOverlayPayload): TutorOverlayPayload {
  const clone = JSON.parse(JSON.stringify(payload)) as TutorOverlayPayload
  clone.steps = (clone.steps ?? []).map((step, i) => ({
    ...step,
    status: i === 0 ? 'active' : 'pending',
  }))
  return clone
}

function saveCurrentDraft(mode: 'new' | 'update' | 'copy') {
  if (!lastPayload) return
  const draft: TutorDraft =
    currentDraft ??
    {
      base: activeSection === 'base' ? lastPayload : undefined,
      macro: activeSection === 'macro' ? lastPayload : undefined,
      goal: lastGoal,
      presetId: null,
    }
  const existing = mode === 'update' && draft.presetId ? savedPlans.find((p) => p.id === draft.presetId) : undefined
  const base = draft.base ? cloneTutorPayload(draft.base) : undefined
  const macro = draft.macro ? cloneTutorPayload(draft.macro) : undefined
  if (!base && !macro) return
  let name = existing?.name || draft.base?.title || draft.macro?.title || lastPayload.title || '未命名方案'
  if (mode === 'copy') {
    const nextName = window.prompt('另存为预设名称', existing ? `${existing.name} 副本` : name)?.trim()
    if (!nextName) return
    name = nextName
  }
  const newId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  const id = existing?.id ?? newId()
  const saved: SavedTutorPlan =
    base && macro
      ? { id, name, savedAt: Date.now(), payload: base, macroExtension: macro, goal: draft.goal }
      : base
        ? { id, name, savedAt: Date.now(), payload: base, goal: draft.goal }
        : {
            id,
            name,
            savedAt: Date.now(),
            payload: macro!,
            macroOnly: true,
            goal: draft.goal,
          }
  if (existing) savedPlans = savedPlans.map((p) => (p.id === existing.id ? saved : p))
  else savedPlans = [saved, ...savedPlans]
  savePlans(savedPlans)
  currentDraft = { ...draft, presetId: id }
  render(lastPayload)
}

function metaName(payload: TutorOverlayPayload): string {
  return payload.title || 'Macro 扩展方案'
}

const LO_FI_PAD_PRESET: TutorOverlayPayload = {
  title: '温暖晃动 Lo-Fi Pad',
  subtitle: '测试预设 · 4 步',
  plan: '先从基础锯齿波与柔和的慢起音包络出发，铺垫出绵长松弛的 Pad 基底；接着压低低通滤波并加入适度过载与底噪，塑造模拟磁带的温暖质感；最后用 Mutant 叠音增加厚度，并通过慢速 LFO 与包络调制带来自然的音高晃动与滤镜呼吸感。（全程走实时 NRPN，不会打断按住的琴键发音。）',
  steps: [
    {
      title: '初始化波形与缓慢包络',
      detail: '保留锯齿波丰富的泛音作为温暖音色的基础，叠加少量噪声模拟磁带底噪，并将振幅包络 Env 2 设为慢起音与长释音，让和弦如云雾般缓缓浮现。',
      chips: ['OSC1: Saw', 'Noise: 12%', 'Env2: 慢起慢落'],
      status: 'pending',
      actions: [
        {
          op: 'patch',
          name: 'Lo-Fi Pad',
          label: 'Step 1: 锯齿波与慢包络',
          params: {
            osc1type: 3,
            mixerosc1vol: 960,
            mixernoisevol: 120,
            env2attacksyncoff: 460,
            env2decaysyncoff: 680,
            env2sustain: 780,
            env2releasesyncoff: 640,
          },
        },
      ],
    },
    {
      title: '低通滤波与温暖过载',
      detail: '将 Filter 1 截止频率压低滤掉刺耳高频，配合适度的 Drive 过载与轻微共振，让声音立刻呈现出复古模拟合成器般的圆润暖意。',
      chips: ['Cutoff: 低通柔化', 'Drive: 温暖饱和', 'Res: 轻微共振'],
      status: 'pending',
      actions: [
        {
          op: 'patch',
          label: 'Step 2: 低通滤波与过载',
          params: {
            filter1cutoff: 440,
            filter1drive: 240,
            filter1resonance: 160,
          },
        },
      ],
    },
    {
      title: 'Mutant 叠音增加厚度',
      detail: '启用 Mutant 1 的 WavStack 叠音模式，在不增加额外振荡器的情况下营造出类似老式合唱效果器的宽广厚度，使 Pad 听起来更加饱满蓬松。',
      chips: ['Mut1: WavStack', 'Depth: 36%', 'Wet: 65%'],
      status: 'pending',
      actions: [
        {
          op: 'patch',
          label: 'Step 3: Mutant 叠音',
          params: {
            mutant1mode: 'WavStack',
            mutant1depth: 368,
            mutant1wet: 665,
          },
        },
      ],
    },
    {
      title: 'LFO 磁带晃动与滤镜呼吸',
      detail: '用 LFO 1 极轻微地调制 Osc 1 音高制造 Lo-Fi 磁带机特有的微晃感，同时用慢速 Env 3 温和推动 Filter 1 Cutoff，让长音保持自然的动态呼吸。',
      chips: ['LFO 1-->Osc 1 Pitch,depth=4.0', 'Env 3-->Filt 1 Cutoff,depth=32.0', 'Lo-Fi 晃动'],
      status: 'pending',
      checkpoint: true,
      actions: [
        {
          op: 'patch',
          label: 'Step 4: LFO 与 Env 3 参数',
          params: {
            lfo1wave: 'Sine',
            lfo1bpmsync: 0,
            lfo1ratesyncoff: 220,
            env3attacksyncoff: 520,
            env3decaysyncoff: 700,
            env3sustain: 600,
            modmatrix1modsource: 'LFO 1',
            modmatrix1modtarget: 'Osc 1 Pitch',
            modmatrix1depth: 528,
          },
        },
        {
          op: 'mod_animate',
          sourceKind: 'matrix',
          sourceId: 3,
          targetKey: 'filter1cutoff',
          depth: 640,
          durationMs: 2000,
          label: 'Env 3 -> Filter 1 Cutoff',
        },
      ],
    },
  ],
}

function defaultPayload(): TutorOverlayPayload {
  return {
    title: 'Hydrasynth 音色导师',
    subtitle: parseModelKey(selectedModelKey).model,
    steps: [],
  }
}

function ensureToggleButton() {
  ensureStyle()
  const header = document.querySelector<HTMLElement>('header.patch-bar')
  if (!header) return
  const moreMenu = header.querySelector<HTMLElement>('.more-menu')
  let btn = document.getElementById(TOGGLE_ID) as HTMLButtonElement | null
  if (!btn) {
    btn = document.createElement('button')
    btn.id = TOGGLE_ID
    btn.type = 'button'
    btn.className = 'function-button'
    btn.innerHTML = `<span class="ht-toggle-dot"></span><span>Tutor</span>`
    btn.addEventListener('click', () => {
      panelOpen = !panelOpen
      if (!lastPayload) lastPayload = defaultPayload()
      render(lastPayload)
    })
  }
  if (moreMenu) {
    if (btn.parentElement !== header || btn.nextElementSibling !== moreMenu) {
      header.insertBefore(btn, moreMenu)
    }
  } else if (btn.parentElement !== header) {
    header.appendChild(btn)
  }
  btn.classList.toggle('is-open', panelOpen)
  btn.setAttribute('aria-pressed', String(panelOpen))
  btn.title = panelOpen ? '隐藏 Tutor 面板' : '打开 Tutor 面板'
}

function watchHeader() {
  if (headerObserver) return
  const root = document.getElementById('root') ?? document.body
  headerObserver = new MutationObserver(() => {
    if (headerRaf) return
    headerRaf = window.requestAnimationFrame(() => {
      headerRaf = 0
      const header = document.querySelector<HTMLElement>('header.patch-bar')
      if (!header) return
      const moreMenu = header.querySelector<HTMLElement>('.more-menu')
      const btn = document.getElementById(TOGGLE_ID)
      if (!btn || btn.parentElement !== header || (moreMenu && btn.nextElementSibling !== moreMenu)) {
        ensureToggleButton()
      }
    })
  })
  headerObserver.observe(root, { childList: true, subtree: true })
}

function applyDockedAppScale(active: boolean) {
  const appEl = document.querySelector<HTMLElement>('.app')
  if (!appEl) return
  if (!active) {
    if (htZoomApplied) {
      appEl.style.removeProperty('zoom')
      appEl.style.removeProperty('width')
      htZoomApplied = false
    }
    return
  }
  const avail = Math.max(600, window.innerWidth - clampDockWidth(dockedWidth))
  const target = 1440
  if (avail < target) {
    const z = Math.max(0.55, avail / target)
    appEl.style.setProperty('zoom', z.toFixed(4))
    appEl.style.setProperty('width', `${Math.round(avail / z)}px`, 'important')
    htZoomApplied = true
  } else {
    if (htZoomApplied) appEl.style.removeProperty('zoom')
    appEl.style.setProperty('width', `${avail}px`, 'important')
    htZoomApplied = true
  }
}

function render(payload: TutorOverlayPayload) {
  if (currentDraft) {
    if (activeSection === 'base' && currentDraft.base) currentDraft.base = payload
    else if (activeSection === 'macro' && currentDraft.macro) currentDraft.macro = payload
  }
  ensureToggleButton()
  if (!modelsLoaded && !modelsLoading) void loadTutorModels()
  if (!panelOpen) {
    document.body.classList.remove('ht-docked-active')
    applyDockedAppScale(false)
    clearHoverHighlights()
    document.getElementById(ROOT_ID)?.remove()
    window.dispatchEvent(new Event('resize'))
    return
  }
  let root = document.getElementById(ROOT_ID)
  if (!root) {
    root = document.createElement('div')
    root.id = ROOT_ID
    root.addEventListener('click', (ev) => {
      const target = ev.target as HTMLElement | null
      if (byokModelsMenuOpen && !target?.closest('.ht-byok-model-field')) {
        closeByokModelsMenu(document.getElementById(ROOT_ID))
      }
      if (!analyzeMenuOpen && !moreMenuOpen && openStepMenuIdx === null) return
      if (target?.closest('.ht-menu-wrap')) return
      closeTransientMenus()
      if (lastPayload) render(lastPayload)
    })
    document.body.appendChild(root)
  }
  const isDockedOpen = panelOpen && docked && !collapsed
  const safeDockWidth = clampDockWidth(dockedWidth)
  document.documentElement.style.setProperty('--ht-dock-w', `${safeDockWidth}px`)
  root.classList.toggle('is-collapsed', collapsed)
  root.classList.toggle('is-docked', docked)
  root.classList.toggle('is-running', runningAll || runningStepIdx !== null)
  document.body.classList.toggle('ht-docked-active', isDockedOpen)
  applyDockedAppScale(isDockedOpen)
  if (!docked || collapsed) {
    root.style.removeProperty('width')
    applyPanelPos(root)
  } else {
    root.style.width = `${safeDockWidth}px`
    root.style.left = ''
    root.style.top = ''
    root.style.right = '0'
    root.style.bottom = '0'
  }

  const total = payload.steps.length
  const doneCount = payload.steps.filter((s) => s.status === 'done').length
  const activeIdx = payload.steps.findIndex((s) => s.status === 'active')
  const pct = total > 0 ? Math.round((doneCount / total) * 100) : 0
  const prevBodyScroll = root.querySelector<HTMLElement>('.ht-body')?.scrollTop ?? 0
  const prevInput = root.querySelector<HTMLTextAreaElement | HTMLInputElement>('.ht-input')
  const restoreInputFocus = Boolean(prevInput && document.activeElement === prevInput)
  const prevSelStart = restoreInputFocus ? prevInput?.selectionStart ?? null : null
  const prevSelEnd = restoreInputFocus ? prevInput?.selectionEnd ?? null : null
  const activeEl = document.activeElement as HTMLElement | null
  const prevByokField =
    activeEl && activeEl.tagName === 'INPUT' && activeEl.closest('.ht-byok-box')
      ? activeEl.matches('[data-ht-byok-model]')
        ? 'model'
        : activeEl.matches('[data-ht-byok-url]')
          ? 'url'
          : activeEl.matches('[data-ht-byok-key]')
            ? 'key'
            : null
      : null
  const prevByokSelStart = prevByokField ? (activeEl as HTMLInputElement).selectionStart : null
  const prevByokSelEnd = prevByokField ? (activeEl as HTMLInputElement).selectionEnd : null
  const hasRunnable = payload.steps.some((s) => s.actions && s.actions.length > 0 && s.status !== 'done')
  const allDone = total > 0 && doneCount === total
  const canReplay = canReplayPlan(payload)
  const planHtml = payload.plan ? `<div class="ht-plan">${escapeHtml(payload.plan)}</div>` : ''
  const draftBase = currentDraft?.base
  const draftMacro = currentDraft?.macro
  const sectionBusy = asking || runningAll || runningStepIdx !== null || reviewInProgress
  const sectionTabsHtml =
    draftBase && draftMacro
      ? `<div class="ht-sections" role="tablist" aria-label="方案分段">
          <button type="button" role="tab" class="ht-section-tab${activeSection === 'base' ? ' is-active' : ''}" data-ht-section="base" aria-selected="${activeSection === 'base'}">基础方案 <span>${draftBase.steps.length}</span></button>
          <button type="button" role="tab" class="ht-section-tab${activeSection === 'macro' ? ' is-active' : ''}" data-ht-section="macro" aria-selected="${activeSection === 'macro'}">Macro 扩展 <span>${draftMacro.steps.length}</span></button>
          <button type="button" class="ht-section-run" data-ht-run-both="1" ${sectionBusy ? 'disabled' : ''} title="先执行基础方案，再执行 Macro 扩展">▶ 全部</button>
        </div>`
      : draftMacro && !draftBase
        ? `<div class="ht-sections"><span class="ht-section-single">✨ 仅 Macro 扩展方案 <span>${draftMacro.steps.length}</span></span></div>`
        : ''
  const currentPatchForMacros = useEditor.getState().sync?.patch ?? null
  const freeMacrosNow = currentPatchForMacros ? freeMacroNumbers(currentPatchForMacros) : []
  const macroButtonTitle =
    freeMacrosNow.length > 0
      ? `将补全未定义的 ${freeMacrosNow.length} 个 Macro：${freeMacrosNow.map((n) => `Macro ${n}`).join('、')}（不重写基础音色）`
      : 'Macro 1–8 均已定义或尚未加载音色'
  const activePresetExists = currentDraft?.presetId ? savedPlans.find((p) => p.id === currentDraft?.presetId) : undefined
  const isBusyNow = asking || runningAll || runningStepIdx !== null || reviewInProgress
  const analyzeModeShort = analyzeMode === 'init' ? '从 Init' : '调制·FX'
  const animateSwitchTitle = animateSteps
    ? '执行动画已开启：逐参转动并播放调制连线（点击关闭改为立即写入）'
    : '执行动画已关闭：所有参数与调制路由立即写入，跳过动画等待（最终音色一致）'
  const animateSwitchHtml = `<button type="button" class="ht-switch${animateSteps ? ' is-on' : ''}" role="switch" aria-checked="${animateSteps}" data-ht-animate-toggle="1" title="${escapeHtml(animateSwitchTitle)}"><span>执行动画</span><span class="ht-switch-track" aria-hidden="true"><span class="ht-switch-thumb"></span></span></button>`
  const macroMenuLabel =
    asking && askingKind === 'macro'
      ? '✨ 扩展中…'
      : freeMacrosNow.length > 0
        ? `✨ Macro 扩展 (${freeMacrosNow.length})`
        : '✨ Macro 扩展'
  const totalPresetCount = savedPlans.length
  const toolbarHtml = `<div class="ht-toolbar">
      <div class="ht-toolbar-row">
        <div class="ht-menu-wrap">
          <div class="ht-split-btn">
            <button class="ht-btn ht-btn--primary ht-split-main" type="button" data-ht-analyze="1" ${isBusyNow ? 'disabled' : ''} title="按当前模式「${analyzeModeShort}」拆解当前音色">${asking && askingKind === 'analyze' ? '分析中…' : '分析音色'}</button>
            <button class="ht-btn ht-btn--primary ht-split-caret" type="button" data-ht-analyze-menu="1" ${isBusyNow ? 'disabled' : ''} aria-haspopup="menu" aria-expanded="${analyzeMenuOpen}" aria-label="选择拆解模式" title="切换拆解模式（当前：${analyzeModeShort}）">▾</button>
          </div>
          ${
            analyzeMenuOpen
              ? `<div class="ht-popover" role="menu" aria-label="拆解模式">
                  <button type="button" role="menuitemradio" aria-checked="${analyzeMode === 'init'}" class="ht-menu-item${analyzeMode === 'init' ? ' is-active' : ''}" data-ht-mode="init"><span><span class="ht-menu-check">${analyzeMode === 'init' ? '✓' : ''}</span>从 Init</span><span class="ht-menu-item-meta">完整重演</span></button>
                  <button type="button" role="menuitemradio" aria-checked="${analyzeMode === 'modfx'}" class="ht-menu-item${analyzeMode === 'modfx' ? ' is-active' : ''}" data-ht-mode="modfx"><span><span class="ht-menu-check">${analyzeMode === 'modfx' ? '✓' : ''}</span>调制·FX</span><span class="ht-menu-item-meta">保留干声</span></button>
                </div>`
              : ''
          }
        </div>
        <button class="ht-btn" type="button" data-ht-preset-menu="1" style="${presetMenuOpen ? 'border-color:#f18c2e;color:#f5b372;' : ''}" ${isBusyNow ? 'disabled' : ''}>预设 (${totalPresetCount}) ▾</button>
        <span class="ht-spacer"></span>
        <div class="ht-menu-wrap">
          <button class="ht-btn ht-icon-btn" type="button" data-ht-more-menu="1" ${isBusyNow ? 'disabled' : ''} aria-haspopup="menu" aria-expanded="${moreMenuOpen}" aria-label="更多操作" title="更多操作">⋯</button>
          ${
            moreMenuOpen
              ? `<div class="ht-popover is-right" role="menu" aria-label="更多操作">
                  <button type="button" role="menuitem" class="ht-menu-item" data-ht-macros="1" ${isBusyNow ? 'disabled' : ''} title="${escapeHtml(macroButtonTitle)}"><span>${macroMenuLabel}</span></button>
                  ${
                    originalSnapshot
                      ? `<div class="ht-menu-sep"></div><button type="button" role="menuitem" class="ht-menu-item" data-ht-restore-orig="1" ${isBusyNow ? 'disabled' : ''} title="A/B 对比：一键恢复到分析前的原音色"><span>恢复原音</span></button>`
                      : ''
                  }
                </div>`
              : ''
          }
        </div>
      </div>
      ${
        total > 0 || isBusyNow
          ? `<div class="ht-toolbar-row ht-toolbar-row--run">
              ${
                isBusyNow
                  ? `<button class="ht-btn ht-btn--stop" type="button" data-ht-stop="1">■ 停止</button>`
                  : `<button class="ht-btn ht-btn--primary ht-run-btn" type="button" data-ht-run-all="1" ${!hasRunnable && !canReplay ? 'disabled' : ''}>${getDemoButtonLabel(animateSteps, canReplay)}</button>`
              }
              ${animateSwitchHtml}
            </div>`
          : ''
      }
    </div>`

  const presetDrawerHtml = presetMenuOpen
    ? `<div class="ht-preset-drawer" role="dialog" aria-label="选择预设">
        <div class="ht-preset-head">
          <span class="ht-preset-title">选择预设</span>
          <button class="ht-btn" type="button" data-ht-preset-close="1" title="关闭预设面板">×</button>
        </div>
        <div class="ht-preset-actions">
          <span style="font-size:10.5px;color:#9ea3b0;">内置精选与已保存的 Tutor 方案</span>
          <div style="display:flex;gap:4px;">
            <button class="ht-btn" type="button" data-ht-import-plans="1" title="导入 JSON 预设">导入</button>
            <button class="ht-btn" type="button" data-ht-export-plans="1" ${savedPlans.length === 0 ? 'disabled' : ''} title="导出已保存预设为 JSON">导出</button>
            ${
              activePresetExists
                ? `<button class="ht-btn ht-btn--primary" type="button" data-ht-save-plan="update" ${!draftBase && !draftMacro ? 'disabled' : ''} title="更新当前预设（包含基础方案与 Macro 扩展）">更新预设</button>
                   <button class="ht-btn" type="button" data-ht-save-plan="copy" ${!draftBase && !draftMacro ? 'disabled' : ''} title="另存为新的预设副本">另存为</button>`
                : `<button class="ht-btn ht-btn--primary" type="button" data-ht-save-plan="new" ${!draftBase && !draftMacro && total === 0 ? 'disabled' : ''}>＋ 保存</button>`
            }
          </div>
        </div>
        <input class="ht-preset-search" type="text" placeholder="搜索预设名称…" data-ht-preset-search="1" value="${escapeHtml(presetSearch)}" />
        <div class="ht-preset-list">
          ${allPresetPlans()
            .map((p) => {
              const date = new Date(p.savedAt)
              const dateLabel = `${date.getMonth() + 1}/${date.getDate()}`
              const hidden = presetSearch && !p.name.toLowerCase().includes(presetSearch.toLowerCase()) ? ' style="display:none;"' : ''
              const meta = p.macroOnly
                ? `仅 Macro · ${p.payload.steps.length}步 · ${dateLabel}`
                : p.macroExtension
                  ? `基础 ${p.payload.steps.length}步 + Macro ${p.macroExtension.steps.length}步 · ${dateLabel}`
                  : `${p.payload.steps.length}步 · ${dateLabel}`
              return `<div class="ht-plan-item" data-plan-name="${escapeHtml(p.name.toLowerCase())}"${hidden}>
                <button type="button" class="ht-plan-item__main" data-ht-load-plan="${escapeHtml(p.id)}" title="载入这个音色预设（包含基础方案和 Macro 扩展）">${escapeHtml(p.name)}<span class="ht-plan-item__meta">${escapeHtml(meta)}</span></button>
                <button type="button" data-ht-rename-plan="${escapeHtml(p.id)}" class="ht-btn" title="重命名">✎</button>
                <button type="button" data-ht-del-plan="${escapeHtml(p.id)}" class="ht-btn" title="删除">×</button>
              </div>`
            })
            .join('')}
          <div class="ht-plan-item" style="border-style:dashed;">
            <button type="button" class="ht-plan-item__main" data-ht-preset="1" style="color:#f5b372;">★ 内置预设：Lo-Fi Pad (4步)</button>
          </div>
        </div>
      </div>`
    : ''

  const selectedParsed = parseModelKey(selectedModelKey)
  const modelProviders: TutorProvider[] =
    availableProviders.length > 0
      ? availableProviders.map((p) => ({ ...p, models: [...p.models] }))
      : [{ id: 'agy', label: 'Antigravity CLI (agy)', models: [{ id: DEFAULT_TUTOR_MODEL, name: 'Gemini Hydrogen (Medium)' }] }]
  let selectedFound = false
  for (const p of modelProviders) {
    if (p.id === selectedParsed.provider && p.models.some((m) => m.id === selectedParsed.model)) selectedFound = true
  }
  if (!selectedFound) {
    const owner = modelProviders.find((p) => p.id === selectedParsed.provider)
    if (owner) owner.models.unshift({ id: selectedParsed.model, name: selectedParsed.model })
    else modelProviders.push({ id: selectedParsed.provider, label: selectedParsed.provider, models: [{ id: selectedParsed.model, name: selectedParsed.model }] })
  }
  const modelOptionsHtml = modelProviders
    .map((p) => {
      const opts = p.models
        .map((m) => {
          const key = `${p.id}::${m.id}`
          return `<option value="${escapeHtml(key)}"${key === selectedModelKey ? ' selected' : ''}>${escapeHtml(m.name)}</option>`
        })
        .join('')
      return `<optgroup label="${escapeHtml(p.label)}">${opts}</optgroup>`
    })
    .join('')
  const selectedModelLabel = (() => {
    for (const p of modelProviders) {
      if (p.id !== selectedParsed.provider) continue
      const hit = p.models.find((m) => m.id === selectedParsed.model)
      if (hit) return hit.name
    }
    return selectedParsed.provider === 'cindy' ? 'Cindy 快问快答' : selectedParsed.model
  })()
  const inputBadge = audioInputBadge()
  const modelRowHtml = `<div class="ht-model-row">
      <span class="ht-model-label" title="Tutor 使用的 AI 模型">AI 模型</span>
      <select class="ht-model-select" data-ht-model="1" ${isBusyNow ? 'disabled' : ''} title="选择生成方案与拆解音色使用的模型">
        ${modelOptionsHtml}
      </select>
      ${
        modelsLoading
          ? `<span class="ht-model-note">读取中…</span>`
          : selectedParsed.provider === 'cindy'
            ? `<span class="ht-model-note" title="Cindy 快问快答使用的具体模型，请到 Cindy 插件详情 → Hydrasynth Tutor Bridge → 模型与任务中切换">插件设置选模型</span>`
            : ''
      }
    </div>`

  const audioStatusCls = audioError ? ' is-error' : reviewInProgress ? ' is-review' : audioProbe ? ' is-ok' : ''
  const audioRemain = audioRecording ? Math.max(0, AUDIO_PROBE_SECONDS - (Date.now() - audioRecordStartedAt) / 1000) : 0
  const audioStatusHtml = audioProbe
    ? `<button type="button" class="ht-audio-status is-clickable${audioStatusCls}" data-ht-audio-detail="1" title="点击查看完整音频分析">${escapeHtml(audioStatusText())}</button>`
    : `<span class="ht-audio-status${audioStatusCls}" title="${escapeHtml(audioRecording || reviewInProgress ? audioStatusText() : '')}">${escapeHtml(audioStatusText())}</span>`
  const audioRowHtml = `<div class="ht-audio-row">
      <button class="ht-btn" type="button" data-ht-audio="1" ${isBusyNow || audioRecording ? 'disabled' : ''} title="从当前 OSCILLOSCOPE 音频输入录制 ${AUDIO_PROBE_SECONDS} 秒；采集时请弹奏并保持一个音">${audioRecording ? `● 录制中 ${audioRemain.toFixed(1)}s` : audioProbe ? '↻ 重新采集' : '● 采集音频'}</button>
      ${audioStatusHtml}
      ${audioProbe ? `<button class="ht-btn ht-btn--mini" type="button" data-ht-audio-clear="1" title="清除音频分析">×</button>` : ''}
    </div>`
  const audioOptionsHtml = `<div class="ht-audio-opts">
      <label class="ht-auto-toggle" title="打开后：AI 会在方案中自己标记的试听节点自动弹奏合适音区、录音并复核；根据真实音频修正当前音色或重排后续步骤（每次运行最多 3 次复核）。">
        <input type="checkbox" data-ht-auto-review="1" ${autoReview ? 'checked' : ''} ${isBusyNow ? 'disabled' : ''} />
        <span>AI 试听复核</span>
      </label>
      ${reviewInProgress ? `<span class="ht-model-note" style="color:#fbbf24;">复核中…</span>` : autoReview ? `<span class="ht-model-note">AI 自选节点试听并修正</span>` : ''}
    </div>`
  const audioDetailHtml =
    audioDetailOpen && audioProbe
      ? `<div class="ht-audio-detail">
          <div class="ht-audio-detail-head"><span>${escapeHtml(audioProbe.source)} · ${new Date(audioProbe.capturedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</span><button class="ht-btn ht-btn--mini" type="button" data-ht-audio-detail-close="1" title="收起详情">×</button></div>
          <pre>${escapeHtml(audioProbe.summary)}</pre>
        </div>`
      : ''
  const usingByok = isByokMode()
  const byokRuntime = currentByokRuntimeConfig()
  const byokMissing = usingByok ? validateByokConfig(byokRuntime) : null
  const byokPreset = getByokPreset(byokConfig.preset)
  const byokModeHint = usingByok
    ? byokMissing
      ? byokMissing.missingField === 'apiKey'
        ? '未配置 Key'
        : '未配置'
      : byokRuntime.model.trim() || 'BYOK'
    : ''
  const byokModeSwitchHtml =
    localProxyAvailable === true
      ? `<div class="ht-byok-mode-row">
          <span class="ht-byok-label">后端模式</span>
          <div class="ht-byok-mode-seg" role="radiogroup" aria-label="AI 后端模式">
            <button type="button" class="ht-byok-mode-btn${!usingByok ? ' is-active' : ''}" data-ht-backend-mode="local" ${isBusyNow ? 'disabled' : ''}>本地代理</button>
            <button type="button" class="ht-byok-mode-btn${usingByok ? ' is-active' : ''}" data-ht-backend-mode="byok" ${isBusyNow ? 'disabled' : ''}>自备 API Key</button>
          </div>
        </div>`
      : ''
  const byokPresetOptions = BYOK_PRESETS.map(
    (p) => `<option value="${escapeHtml(p.id)}"${p.id === byokConfig.preset ? ' selected' : ''}>${escapeHtml(p.label)}</option>`,
  ).join('')
  const byokStatusHtml = byokStatusMarkup()
  const modelMenuOpenNow = byokModelsMenuOpen && byokModels.length > 0
  const modelMenuHtml = modelMenuOpenNow ? byokModelMenuMarkup() : ''
  const byokBoxHtml = usingByok
    ? `<div class="ht-byok-box">
        <div class="ht-byok-row">
          <span class="ht-byok-label">厂商预设</span>
          <select class="ht-byok-select" data-ht-byok-preset="1" ${isBusyNow || byokTesting ? 'disabled' : ''}>${byokPresetOptions}</select>
        </div>
        <div class="ht-byok-row">
          <span class="ht-byok-label">Base URL</span>
          <input class="ht-byok-input" type="url" data-ht-byok-url="1" value="${escapeHtml(byokConfig.baseUrl)}" placeholder="https://api.openai.com/v1" autocomplete="off" spellcheck="false" ${isBusyNow ? 'disabled' : ''} />
        </div>
        <div class="ht-byok-row">
          <span class="ht-byok-label">Model</span>
          <div class="ht-byok-model-field">
            <div class="ht-byok-model-line">
              <input class="ht-byok-input" type="text" role="combobox" data-ht-byok-model="1" value="${escapeHtml(byokConfig.model)}" placeholder="例如 openai/gpt-4o-mini" autocomplete="off" spellcheck="false" aria-expanded="${modelMenuOpenNow}" aria-controls="ht-byok-model-menu" ${isBusyNow ? 'disabled' : ''} />
              <button type="button" class="ht-btn ht-byok-key-btn ht-byok-model-fetch" data-ht-byok-fetch-models="1" ${isBusyNow || byokModelsLoading || byokTesting ? 'disabled' : ''} title="从当前 Base URL 获取模型列表（保留手填 Model，不会清空输入）">${byokModelsLoading ? '获取中…' : '获取'}</button>
              <button type="button" class="ht-btn ht-byok-key-btn ht-byok-model-toggle${modelMenuOpenNow ? ' is-open' : ''}" data-ht-byok-model-toggle="1" aria-label="展开或收起模型列表" aria-expanded="${modelMenuOpenNow}" title="展开/收起已获取的模型列表" ${isBusyNow || byokModels.length === 0 ? 'disabled' : ''}>▾</button>
            </div>
            <div class="ht-byok-model-menu" id="ht-byok-model-menu" data-ht-byok-model-menu="1" role="listbox" aria-label="模型列表" ${modelMenuOpenNow ? '' : 'hidden'}>${modelMenuHtml}</div>
          </div>
        </div>
        <div class="ht-byok-row">
          <span class="ht-byok-label">API Key</span>
          <input class="ht-byok-input" type="${byokKeyVisible ? 'text' : 'password'}" data-ht-byok-key="1" value="${escapeHtml(byokRuntime.apiKey)}" placeholder="${isOllamaEndpoint(byokConfig) ? '本地 Ollama 可留空' : '粘贴你的 API Key'}" autocomplete="off" spellcheck="false" ${isBusyNow ? 'disabled' : ''} />
          <button type="button" class="ht-btn ht-byok-key-btn" data-ht-byok-key-toggle="1" title="${byokKeyVisible ? '隐藏 Key' : '显示 Key'}">${byokKeyVisible ? '隐藏' : '显示'}</button>
          <button type="button" class="ht-btn ht-byok-key-btn" data-ht-byok-key-clear="1" title="清除内存与本机保存的 Key">清除</button>
        </div>
        <div class="ht-byok-checks">
          <label class="ht-byok-check" title="默认仅当前页面会话有效；请勿在公共电脑勾选">
            <input type="checkbox" data-ht-byok-remember="1" ${byokConfig.rememberKey ? 'checked' : ''} ${isBusyNow ? 'disabled' : ''} />
            <span>记住 Key 到本机（请勿在公共电脑开启）</span>
          </label>
          <label class="ht-byok-check" title="请求模型直接返回 JSON；不支持时会自动降级重试">
            <input type="checkbox" data-ht-byok-json="1" ${byokConfig.jsonMode ? 'checked' : ''} ${isBusyNow ? 'disabled' : ''} />
            <span>JSON 模式</span>
          </label>
        </div>
        <div class="ht-byok-actions">
          <button type="button" class="ht-btn" data-ht-byok-test="1" ${isBusyNow || byokTesting || byokModelsLoading ? 'disabled' : ''}>${byokTesting ? '测试中…' : '测试连接'}</button>
          ${byokStatusHtml}
        </div>
        <div class="ht-byok-note">Key 仅保存在你的浏览器中并直连所选 API，不会经过本站服务器；请勿在公共电脑勾选记住 Key。</div>
      </div>`
    : ''
  const hasSettingsAlert = Boolean(audioError || (autoReview && !inputBadge.ready) || (usingByok && byokMissing))
  const settingsAlertTitle =
    (usingByok && byokMissing ? byokMissing.message : '') ||
    audioError ||
    (autoReview && !inputBadge.ready ? 'AI 试听复核已开启，但音频输入未连接' : '')
  const settingsSummaryTitle = settingsOpen
    ? '收起 AI 与音频设置'
    : usingByok
      ? `展开 AI 设置（BYOK · ${byokMissing ? '未配置' : byokRuntime.model || '已就绪'}）`
      : `展开 AI 设置（${selectedModelLabel} · ${inputBadge.text} · 复核${autoReview ? '开' : '关'}）`
  const settingsHtml = `<div class="ht-settings">
      <button type="button" class="ht-settings-summary" data-ht-settings-toggle="1" aria-expanded="${settingsOpen}" title="${escapeHtml(settingsSummaryTitle)}">
        <span class="ht-settings-caret">${settingsOpen ? '▾' : '▸'}</span>
        <span>AI 设置</span>
        <span class="ht-settings-mode-hint${usingByok && byokMissing ? ' is-warn' : ''}">${escapeHtml(byokModeHint)}</span>
        ${hasSettingsAlert ? `<span class="ht-settings-alert-dot" title="${escapeHtml(settingsAlertTitle)}"></span>` : ''}
      </button>
      ${
        settingsOpen
          ? `<div class="ht-settings-body">
              ${byokModeSwitchHtml}
              ${usingByok ? byokBoxHtml : modelRowHtml}
              ${audioRowHtml}
              ${audioOptionsHtml}
              ${audioDetailHtml}
            </div>`
          : ''
      }
    </div>`

  const examples = ['做一个温暖带一点晃动的 Lo-Fi Pad', '做一个硬派 Techno Kick', '做一个厚实有深度的 808 Sub Bass']
  const listBarHtml =
    total > 0
      ? `<div class="ht-list-bar">
          <span class="ht-list-count">${doneCount}/${total}${reviewInProgress ? ' · 复核中' : ''}</span>
          <div class="ht-list-progress" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="步骤进度"><div class="ht-list-progress-fill" style="width:${pct}%"></div></div>
          ${
            doneCount > 0
              ? `<button type="button" class="ht-link-btn" data-ht-toggle-done="1">${collapseDoneSteps ? '展开已完成' : '折叠已完成'}</button>`
              : ''
          }
        </div>`
      : ''
  const stepsHtml =
    total === 0
      ? `<div class="ht-empty">
          <div>描述你想捏的音色，或点一个例子填入：</div>
          <div class="ht-examples">${examples
            .map((ex) => `<button type="button" class="ht-example" data-ht-example="${escapeHtml(ex)}" ${isBusyNow ? 'disabled' : ''}>${escapeHtml(ex)}</button>`)
            .join('')}</div>
        </div>`
      : listBarHtml +
        payload.steps
          .map((step, i) => {
            const icon = step.status === 'done' ? '✓' : step.status === 'skipped' ? '–' : String(i + 1)
            const stepReviews = reviewNotes.filter((n) => n.afterTitle === step.title)
            const collapsedStep = isStepCollapsed(step, i)
            const chipsHtml =
              step.chips && step.chips.length > 0
                ? `<div class="ht-chips">${step.chips
                    .map((c, ci) => {
                      const t = resolveChipTargets(c, step, ci)
                      const linkable = t.params.length > 0 || t.modSources.length > 0
                      const route = parseRouteChip(c)
                      if (route) {
                        const rCls = route.kind === 'macro' ? 'is-macro' : 'is-matrix'
                        const tip = formatRouteDisplaySummary(route)
                        const fullTip = `${route.source} → ${route.destination} · ${route.depthText}`
                        const xPct = route.barX.toFixed(2)
                        const wPct = route.barW.toFixed(2)
                        const inner = `<span hidden>${escapeHtml(c)}</span><b class="ht-r-src" data-v="${escapeHtml(route.sourceShort)}"></b><span class="ht-r-arr" data-v="→"></span><span class="ht-r-dst" data-v="${escapeHtml(route.destinationShort)}"></span><span class="ht-r-dot" data-v="·"></span><b class="ht-r-dep" data-v="${escapeHtml(route.depthText)}"></b>`
                        const style = `--src:${route.sourceColor};--x:${xPct}%;--w:${wPct}%`
                        if (linkable) {
                          return `<button type="button" class="ht-chip is-linkable ${rCls} route" data-ht-chip="${i}:${ci}" title="${escapeHtml(fullTip)}" aria-label="${escapeHtml(tip)}" style="${style}">${inner}</button>`
                        }
                        return `<span class="ht-chip is-static ${rCls} route" title="${escapeHtml(fullTip)}" aria-label="${escapeHtml(tip)}" style="${style}">${inner}</span>`
                      }
                      const kv = parseKeyValueChip(c)
                      const moduleCls = chipModuleClass(c, step, ci)
                      if (kv) {
                        const inner = `<span hidden>${escapeHtml(c)}</span><span class="ht-kv-k" data-v="${escapeHtml(`${kv.key}:`)}"></span><span class="ht-kv-v" data-v="${escapeHtml(kv.value)}"></span>`
                        if (linkable) {
                          return `<button type="button" class="ht-chip is-linkable is-kv${moduleCls ? ` ${moduleCls}` : ''}" data-ht-chip="${i}:${ci}" title="${escapeHtml(c)}">${inner}</button>`
                        }
                        return `<span class="ht-chip is-static is-kv" title="${escapeHtml(c)}">${inner}</span>`
                      }
                      if (linkable) {
                        return `<button type="button" class="ht-chip is-linkable${moduleCls ? ` ${moduleCls}` : ''}" data-ht-chip="${i}:${ci}">${escapeHtml(c)}</button>`
                      }
                      return `<span class="ht-chip is-static">${escapeHtml(c)}</span>`
                    })
                    .join('')}</div>`
                : ''
            const detailHtml = step.detail ? `<div class="ht-step-detail">${escapeHtml(step.detail)}</div>` : ''
            const canRun = Boolean(step.actions && step.actions.length > 0)
            const runBtn = canRun
              ? `<button class="ht-btn ht-step-run-btn" type="button" data-ht-run="${i}" ${runningStepIdx !== null || runningAll || asking || reviewInProgress ? 'disabled' : ''}>${formatStepRunLabel(step.status, runningStepIdx === i)}</button>`
              : ''
            const hasStepSnapshot = Boolean(stepSnapshots[activeSection]?.[i]) || (i === 0 && Boolean(originalSnapshot))
            const menuBusy = runningStepIdx !== null || runningAll || asking || reviewInProgress || audioRecording
            const menuItems = formatStepMenuItems({ isCollapsed: collapsedStep, hasSnapshot: hasStepSnapshot, busy: menuBusy })
            const stepMenuOpen = openStepMenuIdx === i
            const menuWrap = `<div class="ht-menu-wrap">
              <button class="ht-btn ht-step-menu-btn" type="button" data-ht-step-menu="${i}" aria-haspopup="menu" aria-expanded="${stepMenuOpen}" aria-label="步骤操作" title="更多操作">⋯</button>
              ${
                stepMenuOpen
                  ? `<div class="ht-popover is-right" role="menu" aria-label="步骤操作">
                      <button type="button" role="menuitem" class="ht-menu-item" data-ht-rollback="${i}" ${menuItems.rollbackDisabled ? 'disabled' : ''} title="${escapeHtml(menuItems.rollbackTitle)}"><span>${escapeHtml(menuItems.rollbackLabel)}</span></button>
                      <button type="button" role="menuitem" class="ht-menu-item" data-ht-toggle-step="${i}"><span>${escapeHtml(menuItems.toggleLabel)}</span></button>
                    </div>`
                  : ''
              }
            </div>`
            const checkpointHtml = step.checkpoint
              ? `<div class="ht-checkpoint" title="AI 将在此步骤完成后自动弹奏、录音并复核音色（需打开 AI 试听复核）">🎧 AI 试听复核节点</div>`
              : ''
            const reviewBlock = stepReviews.map(reviewNoteHtml).join('')
            return `
              <div class="ht-step is-${step.status}${step.checkpoint ? ' is-checkpoint' : ''}${collapsedStep ? ' is-collapsed' : ''}${stepMenuOpen ? ' is-menu-open' : ''}">
                <span class="ht-badge">${icon}</span>
                <div class="ht-step-content">
                  <div class="ht-step-head${canRun ? '' : ' is-no-run'}">
                    <button type="button" class="ht-step-title-btn" data-ht-step-title="${i}" aria-expanded="${!collapsedStep}" title="${collapsedStep ? '点击展开步骤' : '点击收起步骤'}">
                      <span class="ht-step-caret" aria-hidden="true">${collapsedStep ? '▸' : '▾'}</span>
                      <span class="ht-step-title">${escapeHtml(step.title)}</span>
                    </button>
                    ${runBtn}
                    ${menuWrap}
                  </div>
                  ${checkpointHtml}
                  ${collapsedStep ? '' : `${detailHtml}${chipsHtml}`}
                  ${reviewBlock}
                </div>
              </div>`
          })
          .join('')

  const errHtml = errorText ? `<div class="ht-error">${escapeHtml(errorText)}</div>` : ''
  const warnHtml =
    mutedMutantNums.length > 0
      ? `<div class="ht-warn">
          <span>Mutant ${mutedMutantNums.join('/')} 的 Wet 为 0%，可能听不到效果</span>
          <button class="ht-btn" type="button" data-ht-audition-mut="1">试听 65%</button>
        </div>`
      : ''
  const isBusyRun = runningAll || runningStepIdx !== null
  const currentStepIdx = runningStepIdx !== null ? runningStepIdx : activeIdx >= 0 ? activeIdx : allDone ? total - 1 : 0
  const currentStep = total > 0 ? payload.steps[currentStepIdx] : null
  const miniDotCls = isBusyRun ? 'is-running' : allDone ? 'is-done' : ''
  const miniCount = isBusyRun
    ? `${currentStepIdx + 1}/${total}`
    : allDone
      ? `${total}/${total}`
      : `${Math.min(doneCount + 1, total)}/${total}`
  const miniText = isBusyRun
    ? `执行中：${currentStep?.title ?? ''}`
    : allDone
      ? '全部步骤已完成'
      : currentStep?.title ?? ''
  const miniBarHtml =
    total > 0
      ? `<div class="ht-mini-bar" data-ht-toggle="1" title="点击展开 Tutor">
          <div class="ht-mini-row">
            <span class="ht-mini-dot ${miniDotCls}"></span>
            <span class="ht-mini-count">${miniCount}</span>
            <span class="ht-mini-text">${escapeHtml(miniText)}</span>
          </div>
          <div class="ht-mini-track"><div class="ht-mini-fill" style="width:${pct}%"></div></div>
        </div>`
      : ''

  const dockIconSvg = docked
    ? `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="2"/><rect x="4.5" y="5.5" width="5" height="4" rx="0.8"/></svg>`
    : `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="2.5" width="12" height="11" rx="2"/><line x1="9.5" y1="2.5" x2="9.5" y2="13.5"/></svg>`
  const collapseIconSvg = collapsed
    ? `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6l4 4 4-4"/></svg>`
    : `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10l4-4 4 4"/></svg>`
  const closeIconSvg = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>`

  root.innerHTML = `
    ${isDockedOpen ? `<div class="ht-resize-handle" data-ht-resize="1" title="拖动调整宽度（双击恢复 360px）"></div>` : ''}
    <div class="ht-header" data-ht-toggle="1">
      <div class="ht-title-group">
        <span class="ht-dot" aria-hidden="true"></span>
        <div class="ht-title" title="${escapeHtml(payload.title)}">${escapeHtml(payload.title)}</div>
      </div>
      <div class="ht-actions">
        <button class="ht-btn ht-icon-btn" type="button" data-ht-dock="1" title="${docked ? '切换为浮窗' : '停靠在右侧不遮挡'}" aria-label="${docked ? '切换为浮窗' : '停靠在右侧不遮挡'}">${dockIconSvg}</button>
        <button class="ht-btn ht-icon-btn" type="button" data-ht-toggle="1" title="${collapsed ? '展开' : '折叠'}" aria-label="${collapsed ? '展开 Tutor 面板' : '折叠 Tutor 面板'}">${collapseIconSvg}</button>
        <button class="ht-btn ht-icon-btn" type="button" data-ht-close="1" title="关闭" aria-label="关闭 Tutor 面板">${closeIconSvg}</button>
      </div>
    </div>
    ${miniBarHtml}
    ${sectionTabsHtml}
    ${toolbarHtml}
    <div class="ht-body">${planHtml}${stepsHtml}</div>
    ${presetDrawerHtml}
    ${warnHtml}
    ${errHtml}
    ${settingsHtml}
    <div class="ht-composer">
      <textarea class="ht-input" rows="1" placeholder="描述你想捏的音色…（Enter 生成，Shift+Enter 换行）" ${asking || reviewInProgress ? 'disabled' : ''}>${escapeHtml(draftPrompt)}</textarea>
      <button class="ht-btn ht-btn--primary" type="button" data-ht-send="1" ${asking || reviewInProgress ? 'disabled' : ''}>${reviewInProgress ? 'AI 复核中…' : asking && askingKind === 'plan' ? '思考中…' : '生成'}</button>
    </div>
  `

  // Restore scroll position so clicking "重做" or finishing a step never jumps back to the top.
  // During full auto-playback, keep the currently executing step scrolled into view.
  const nextBody = root.querySelector<HTMLElement>('.ht-body')
  if (nextBody && prevBodyScroll > 0) nextBody.scrollTop = prevBodyScroll
  if (runningAll && runningStepIdx !== null && !collapsed && nextBody) {
    const activeCard = nextBody.querySelectorAll<HTMLElement>('.ht-step')[runningStepIdx]
    activeCard?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }
  const fitPromptInput = () => {
    const ta = root.querySelector<HTMLTextAreaElement>('.ht-input')
    if (!ta) return
    ta.style.height = 'auto'
    ta.style.height = `${Math.min(112, Math.max(34, ta.scrollHeight))}px`
  }
  fitPromptInput()
  if (restoreInputFocus) {
    const nextInput = root.querySelector<HTMLTextAreaElement | HTMLInputElement>('.ht-input')
    if (nextInput && !nextInput.disabled) {
      nextInput.focus()
      if (prevSelStart !== null && prevSelEnd !== null) {
        try { nextInput.setSelectionRange(prevSelStart, prevSelEnd) } catch { /* ignore */ }
      }
    }
  }
  if (prevByokField) {
    const nextByok = root.querySelector<HTMLInputElement>(`[data-ht-byok-${prevByokField}]`)
    if (nextByok && !nextByok.disabled) {
      nextByok.focus()
      if (prevByokSelStart !== null && prevByokSelEnd !== null) {
        try { nextByok.setSelectionRange(prevByokSelStart, prevByokSelEnd) } catch { /* ignore */ }
      }
    }
  }

  const headerEl = root.querySelector<HTMLElement>('.ht-header')
  headerEl?.addEventListener('pointerdown', (ev) => {
    if (docked && !collapsed) return
    if (ev.button !== 0) return
    if ((ev.target as HTMLElement).closest('button')) return
    const rect = root!.getBoundingClientRect()
    const startX = ev.clientX
    const startY = ev.clientY
    const originLeft = rect.left
    const originTop = rect.top
    let moved = false
    headerEl.setPointerCapture(ev.pointerId)

    const onMove = (me: PointerEvent) => {
      const dx = me.clientX - startX
      const dy = me.clientY - startY
      if (!moved && Math.hypot(dx, dy) < 4) return
      moved = true
      const next = clampPos({ left: originLeft + dx, top: originTop + dy }, root!)
      panelPos = next
      root!.style.left = `${next.left}px`
      root!.style.top = `${next.top}px`
      root!.style.right = 'auto'
      root!.style.bottom = 'auto'
    }
    const onUp = () => {
      headerEl.removeEventListener('pointermove', onMove)
      headerEl.removeEventListener('pointerup', onUp)
      headerEl.removeEventListener('pointercancel', onUp)
      if (moved && panelPos) savePanelPos(panelPos)
    }
    headerEl.addEventListener('pointermove', onMove)
    headerEl.addEventListener('pointerup', onUp)
    headerEl.addEventListener('pointercancel', onUp)
  })
  root.querySelector('[data-ht-dock]')?.addEventListener('click', (ev) => {
    ev.stopPropagation()
    docked = !docked
    try { window.localStorage.setItem('hydra-tutor-docked', docked ? '1' : '0') } catch { /* ignore */ }
    if (lastPayload) render(lastPayload)
    window.dispatchEvent(new Event('resize'))
  })
  root.querySelector('[data-ht-settings-toggle]')?.addEventListener('click', (ev) => {
    ev.stopPropagation()
    settingsOpen = !settingsOpen
    if (!settingsOpen) {
      audioDetailOpen = false
      byokModelsMenuOpen = false
      byokModelActiveIdx = -1
    }
    try { window.localStorage.setItem(SETTINGS_OPEN_KEY, settingsOpen ? '1' : '0') } catch { /* ignore */ }
    if (lastPayload) render(lastPayload)
  })
  root.querySelector('[data-ht-audio-detail]')?.addEventListener('click', (ev) => {
    ev.stopPropagation()
    audioDetailOpen = !audioDetailOpen
    if (lastPayload) render(lastPayload)
  })
  root.querySelector('[data-ht-audio-detail-close]')?.addEventListener('click', (ev) => {
    ev.stopPropagation()
    audioDetailOpen = false
    if (lastPayload) render(lastPayload)
  })
  const resizeHandle = root.querySelector<HTMLElement>('[data-ht-resize]')
  if (resizeHandle) {
    const applyWidth = (w: number) => {
      dockedWidth = clampDockWidth(w)
      try { window.localStorage.setItem(DOCK_WIDTH_KEY, String(dockedWidth)) } catch { /* ignore */ }
      document.documentElement.style.setProperty('--ht-dock-w', `${dockedWidth}px`)
      root!.style.width = `${dockedWidth}px`
      applyDockedAppScale(true)
    }
    resizeHandle.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return
      ev.preventDefault()
      ev.stopPropagation()
      const target = ev.currentTarget as HTMLElement
      target.setPointerCapture(ev.pointerId)
      const startX = ev.clientX
      const startWidth = dockedWidth
      const onMove = (me: PointerEvent) => applyWidth(startWidth + (startX - me.clientX))
      const onUp = () => {
        resizeHandle.removeEventListener('pointermove', onMove)
        resizeHandle.removeEventListener('pointerup', onUp)
        resizeHandle.removeEventListener('pointercancel', onUp)
        window.dispatchEvent(new Event('resize'))
      }
      resizeHandle.addEventListener('pointermove', onMove)
      resizeHandle.addEventListener('pointerup', onUp)
      resizeHandle.addEventListener('pointercancel', onUp)
    })
    resizeHandle.addEventListener('dblclick', (ev) => {
      ev.preventDefault()
      applyWidth(360)
      window.dispatchEvent(new Event('resize'))
    })
  }
  root.querySelectorAll('button[data-ht-toggle], .ht-mini-bar').forEach((el) => {
    el.addEventListener('click', (ev) => {
      ev.stopPropagation()
      collapsed = !collapsed
      if (lastPayload) render(lastPayload)
      window.dispatchEvent(new Event('resize'))
    })
  })
  root.querySelector('[data-ht-stop]')?.addEventListener('click', (ev) => {
    ev.stopPropagation()
    stopActiveWork()
  })
  root.querySelector('[data-ht-restore-orig]')?.addEventListener('click', (ev) => {
    ev.stopPropagation()
    moreMenuOpen = false
    if (lastPayload) render(lastPayload)
    void restoreOriginalSnapshot()
  })
  root.querySelector('[data-ht-animate-toggle]')?.addEventListener('click', (ev) => {
    ev.stopPropagation()
    setAnimateSteps(!animateSteps)
  })
  root.querySelector('[data-ht-analyze-menu]')?.addEventListener('click', (ev) => {
    ev.stopPropagation()
    const next = !analyzeMenuOpen
    closeTransientMenus()
    analyzeMenuOpen = next
    if (lastPayload) render(lastPayload)
  })
  root.querySelector('[data-ht-more-menu]')?.addEventListener('click', (ev) => {
    ev.stopPropagation()
    const next = !moreMenuOpen
    closeTransientMenus()
    moreMenuOpen = next
    if (lastPayload) render(lastPayload)
  })
  root.querySelectorAll<HTMLButtonElement>('[data-ht-step-menu]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation()
      const idx = Number(btn.dataset.htStepMenu)
      if (Number.isNaN(idx)) return
      const next = openStepMenuIdx === idx ? null : idx
      closeTransientMenus()
      openStepMenuIdx = next
      if (lastPayload) render(lastPayload)
    })
  })
  root.querySelector('[data-ht-export-plans]')?.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(savedPlans, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `hydrasynth-tutor-plans-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 5000)
  })
  root.querySelector('[data-ht-import-plans]')?.addEventListener('click', () => {
    const picker = document.createElement('input')
    picker.type = 'file'
    picker.accept = 'application/json,.json'
    picker.addEventListener('change', async () => {
      const file = picker.files?.[0]
      if (!file) return
      try {
        const parsed = JSON.parse(await file.text()) as SavedTutorPlan[]
        if (!Array.isArray(parsed)) throw new Error('JSON 必须是预设数组')
        const valid = parsed.filter((p) => p && typeof p.name === 'string' && p.payload && Array.isArray(p.payload.steps))
        savedPlans = [...valid, ...savedPlans]
        savePlans(savedPlans)
        errorText = null
      } catch (err) {
        errorText = `导入失败：${err instanceof Error ? err.message : String(err)}`
      }
      if (lastPayload) render(lastPayload)
    })
    picker.click()
  })
  root.querySelectorAll<HTMLButtonElement>('[data-ht-rename-plan]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation()
      const id = btn.dataset.htRenamePlan
      const found = savedPlans.find((p) => p.id === id)
      if (!found) return
      const nextName = window.prompt('重命名预设方案', found.name)?.trim()
      if (!nextName) return
      found.name = nextName
      savePlans(savedPlans)
      if (lastPayload) render(lastPayload)
    })
  })
  root.querySelector('[data-ht-audition-mut]')?.addEventListener('click', () => {
    if (!actionRunner || mutedMutantNums.length === 0) return
    const params: Record<string, number> = {}
    for (const n of mutedMutantNums) params[`mutant${n}wet`] = 665
    mutedMutantNums = []
    if (lastPayload) render(lastPayload)
    void actionRunner({ op: 'patch', label: '临时试听 Mutant Wet 65%', params, animate: true })
  })
  root.querySelector('[data-ht-close]')?.addEventListener('click', (ev) => {
    ev.stopPropagation()
    clearTutorOverlay()
  })
  root.querySelectorAll<HTMLButtonElement>('[data-ht-mode]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation()
      const m = btn.dataset.htMode === 'modfx' ? 'modfx' : 'init'
      analyzeMode = m
      analyzeMenuOpen = false
      try { window.localStorage.setItem('hydra-tutor-analyze-mode', m) } catch { /* ignore */ }
      if (lastPayload) render(lastPayload)
    })
  })
  root.querySelector('[data-ht-analyze]')?.addEventListener('click', () => {
    closeTransientMenus()
    void analyzeCurrentPatch()
  })
  root.querySelector('[data-ht-macros]')?.addEventListener('click', (ev) => {
    ev.stopPropagation()
    moreMenuOpen = false
    if (lastPayload) render(lastPayload)
    void generateMacroPlan()
  })
  root.querySelector('[data-ht-preset-menu]')?.addEventListener('click', () => {
    closeTransientMenus()
    presetMenuOpen = !presetMenuOpen
    if (lastPayload) render(lastPayload)
    if (presetMenuOpen) {
      root.querySelector<HTMLInputElement>('[data-ht-preset-search]')?.focus()
    }
  })
  root.querySelector('[data-ht-preset-close]')?.addEventListener('click', (ev) => {
    ev.stopPropagation()
    presetMenuOpen = false
    if (lastPayload) render(lastPayload)
  })
  root.querySelector<HTMLInputElement>('[data-ht-preset-search]')?.addEventListener('input', (ev) => {
    const q = (ev.currentTarget as HTMLInputElement).value.trim().toLowerCase()
    presetSearch = q
    root.querySelectorAll<HTMLElement>('.ht-plan-item[data-plan-name]').forEach((el) => {
      const hit = !q || (el.dataset.planName ?? '').includes(q)
      el.style.display = hit ? '' : 'none'
    })
  })
  root.querySelectorAll<HTMLElement>('[data-ht-example]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation()
      draftPrompt = btn.dataset.htExample ?? ''
      const ta = root.querySelector<HTMLTextAreaElement>('.ht-input')
      if (ta) {
        ta.value = draftPrompt
        ta.focus()
        ta.style.height = 'auto'
        ta.style.height = `${Math.min(112, Math.max(34, ta.scrollHeight))}px`
      }
    })
  })
  root.querySelector('[data-ht-toggle-done]')?.addEventListener('click', (ev) => {
    ev.stopPropagation()
    collapseDoneSteps = !collapseDoneSteps
    expandedDoneSteps.clear()
    collapsedOpenSteps.clear()
    closeTransientMenus()
    if (lastPayload) render(lastPayload)
  })
  root.querySelectorAll<HTMLElement>('[data-ht-step-title]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation()
      const idx = Number(btn.dataset.htStepTitle)
      const step = payload.steps[idx]
      if (!step || Number.isNaN(idx)) return
      closeTransientMenus()
      toggleStepCollapsed(step, idx)
      if (lastPayload) render(lastPayload)
    })
  })
  root.querySelectorAll<HTMLElement>('[data-ht-toggle-step]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation()
      const idx = Number(btn.dataset.htToggleStep)
      const step = payload.steps[idx]
      if (!step || Number.isNaN(idx)) return
      closeTransientMenus()
      toggleStepCollapsed(step, idx)
      if (lastPayload) render(lastPayload)
    })
  })
  root.querySelectorAll<HTMLButtonElement>('[data-ht-section]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation()
      const sec = btn.dataset.htSection === 'macro' ? 'macro' : 'base'
      if (!currentDraft) return
      const target = currentDraft[sec]
      if (!target) return
      activeSection = sec
      lastPayload = target
      expandedDoneSteps.clear()
      collapsedOpenSteps.clear()
      closeTransientMenus()
      render(lastPayload)
    })
  })
  root.querySelector('[data-ht-run-both]')?.addEventListener('click', (ev) => {
    ev.stopPropagation()
    void runFullPlan()
  })
  root.querySelectorAll<HTMLButtonElement>('[data-ht-save-plan]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation()
      const raw = btn.dataset.htSavePlan
      saveCurrentDraft(raw === 'update' ? 'update' : raw === 'copy' ? 'copy' : 'new')
    })
  })
  root.querySelectorAll<HTMLButtonElement>('[data-ht-load-plan]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.htLoadPlan
      const found = allPresetPlans().find((p) => p.id === id)
      if (!found) return
      errorText = null
      collapsed = false
      presetMenuOpen = false
      reviewNotes = []
      reviewCount = 0
      expandedDoneSteps.clear()
      collapsedOpenSteps.clear()
      closeTransientMenus()
      clearStepSnapshots()
      originalSnapshot = null
      const loadPayload = (raw: TutorOverlayPayload) => {
        const loaded = normalizeModulationChips(upgradeInlineModActions(JSON.parse(JSON.stringify(raw))))
        loaded.steps = (loaded.steps ?? []).map((s, i) => ({ ...s, status: i === 0 ? 'active' : 'pending' }))
        return loaded
      }
      if (found.macroOnly) {
        const macro = loadPayload(found.payload)
        currentDraft = { macro, goal: found.goal, presetId: found.id }
        activeSection = 'macro'
        lastGoal = found.goal || macro.plan || macro.title
        lastPayload = macro
      } else {
        const base = loadPayload(found.payload)
        const macro = found.macroExtension ? loadPayload(found.macroExtension) : undefined
        currentDraft = { base, macro, goal: found.goal, presetId: found.id }
        activeSection = 'base'
        lastGoal = found.goal || base.plan || base.title
        lastPayload = base
      }
      render(lastPayload)
    })
  })
  root.querySelectorAll<HTMLButtonElement>('[data-ht-del-plan]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation()
      const id = btn.dataset.htDelPlan
      savedPlans = savedPlans.filter((p) => p.id !== id)
      savePlans(savedPlans)
      if (currentDraft?.presetId === id) currentDraft = { ...currentDraft, presetId: null }
      if (lastPayload) render(lastPayload)
    })
  })
  root.querySelector('[data-ht-preset]')?.addEventListener('click', () => {
    errorText = null
    collapsed = false
    presetMenuOpen = false
    lastGoal = LO_FI_PAD_PRESET.plan || LO_FI_PAD_PRESET.title
    reviewNotes = []
    reviewCount = 0
    expandedDoneSteps.clear()
    collapsedOpenSteps.clear()
    closeTransientMenus()
    clearStepSnapshots()
    lastPayload = normalizeModulationChips({
      ...LO_FI_PAD_PRESET,
      steps: LO_FI_PAD_PRESET.steps.map((s, i) => ({ ...s, status: i === 0 ? 'active' : 'pending' })),
    })
    currentDraft = { base: lastPayload, goal: lastGoal, presetId: null }
    activeSection = 'base'
    render(lastPayload)
  })
  root.querySelector('[data-ht-run-all]')?.addEventListener('click', () => {
    void runAllSteps(canReplay)
  })
  root.querySelectorAll<HTMLElement>('[data-ht-chip]').forEach((chipEl) => {
    const [si, ci] = (chipEl.dataset.htChip ?? '').split(':').map(Number)
    const step = payload.steps[si]
    const chipText = step?.chips?.[ci]
    if (!step || !chipText) return
    const targets = resolveChipTargets(chipText, step, ci)
    if (targets.params.length === 0 && targets.modSources.length === 0) return
    chipEl.addEventListener('pointerenter', () => {
      clearHoverHighlights()
      const els = findHoverElements(targets, step)
      els.forEach((el) => {
        const isRing = el.classList.contains('dial__mod-ring') || el.classList.contains('wt-mod-ring')
        el.classList.add(isRing ? 'ht-ring-hover' : 'ht-knob-hover')
      })
      if (els[0]) ensureInView((els[0].closest('.param-shell') as HTMLElement | null) ?? els[0])
    })
    chipEl.addEventListener('pointerleave', () => {
      clearHoverHighlights()
    })
    if (chipEl.title) {
      if (!chipEl.title.includes('点击立即执行')) {
        chipEl.title = `${chipEl.title} · 点击立即执行此参数动画`
      }
    } else {
      chipEl.title = '点击立即执行此参数动画'
    }
    chipEl.addEventListener('click', (ev) => {
      ev.stopPropagation()
      void runChip(si, ci, chipEl)
    })
  })
  root.querySelectorAll<HTMLButtonElement>('[data-ht-run]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation()
      closeTransientMenus()
      const idx = Number(btn.dataset.htRun)
      if (!Number.isNaN(idx)) void runStep(idx)
    })
  })
  root.querySelectorAll<HTMLButtonElement>('[data-ht-rollback]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation()
      closeTransientMenus()
      const idx = Number(btn.dataset.htRollback)
      if (!Number.isNaN(idx)) void rollbackToBeforeStep(idx)
    })
  })
  root.querySelector('[data-ht-audio]')?.addEventListener('click', (ev) => {
    ev.stopPropagation()
    void captureAudioProfile()
  })
  root.querySelector('[data-ht-audio-clear]')?.addEventListener('click', (ev) => {
    ev.stopPropagation()
    audioProbe = null
    audioError = null
    if (lastPayload) render(lastPayload)
  })
  root.querySelector<HTMLInputElement>('[data-ht-auto-review]')?.addEventListener('change', (ev) => {
    autoReview = (ev.currentTarget as HTMLInputElement).checked
    try {
      window.localStorage.setItem(AUTO_REVIEW_KEY, autoReview ? '1' : '0')
    } catch {
      /* ignore */
    }
    if (lastPayload) render(lastPayload)
  })
  root.querySelector<HTMLSelectElement>('[data-ht-model]')?.addEventListener('change', (ev) => {
    const value = (ev.currentTarget as HTMLSelectElement).value
    if (!value) return
    selectedModelKey = value
    try {
      window.localStorage.setItem(MODEL_STORAGE_KEY, value)
    } catch {
      /* ignore */
    }
    if (lastPayload) render(lastPayload)
  })
  root.querySelectorAll<HTMLButtonElement>('[data-ht-backend-mode]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation()
      const mode = btn.dataset.htBackendMode === 'byok' ? 'byok' : ('local' as TutorBackendMode)
      if (byokConfig.backendMode === mode) return
      byokConfig = { ...byokConfig, backendMode: mode }
      saveByokConfig(byokConfig)
      byokTestState = null
      errorText = null
      byokModelsMenuOpen = false
      byokModelActiveIdx = -1
      if (lastPayload) render(lastPayload)
    })
  })
  root.querySelector<HTMLSelectElement>('[data-ht-byok-preset]')?.addEventListener('change', (ev) => {
    const presetId = (ev.currentTarget as HTMLSelectElement).value as ByokPresetId
    const oldDefault = getByokPreset(byokConfig.preset).defaultModel
    const customModel = byokConfig.model.trim() && byokConfig.model !== oldDefault ? byokConfig.model : ''
    const nextCfg = applyByokPreset(byokConfig, presetId)
    // Switching preset clears the old model cache, but never clears a model the user typed/selected.
    byokConfig = customModel ? { ...nextCfg, model: customModel } : nextCfg
    clearByokModelsState()
    saveByokConfig(byokConfig)
    byokTestState = null
    if (lastPayload) render(lastPayload)
  })
  root.querySelector<HTMLInputElement>('[data-ht-byok-url]')?.addEventListener('input', (ev) => {
    byokConfig = { ...byokConfig, baseUrl: (ev.currentTarget as HTMLInputElement).value }
    saveByokConfig(byokConfig)
    byokTestState = null
    if (byokModels.length || byokModelsLoading || byokModelsState || byokModelsMenuOpen) {
      clearByokModelsState()
      syncByokModelMenuDom(root)
    }
    updateByokSummaryDom()
    updateByokStatusDom(root)
  })
  const modelInput = root.querySelector<HTMLInputElement>('[data-ht-byok-model]')
  modelInput?.addEventListener('input', (ev) => {
    const value = (ev.currentTarget as HTMLInputElement).value
    byokConfig = { ...byokConfig, model: value }
    saveByokConfig(byokConfig)
    byokTestState = null
    updateByokSummaryDom()
    if (byokModels.length > 0) {
      byokModelsMenuOpen = true
      byokModelQuery = value
      const filtered = filterByokModels(byokModels, byokModelQuery)
      byokModelActiveIdx = filtered.length > 0 ? 0 : -1
      syncByokModelMenuDom(root)
    } else {
      syncByokModelMenuDom(root)
    }
    updateByokStatusDom(root)
  })
  modelInput?.addEventListener('focus', () => {
    if (byokModels.length === 0 || byokModelsMenuOpen) return
    byokModelsMenuOpen = true
    byokModelQuery = ''
    byokModelActiveIdx = 0
    syncByokModelMenuDom(root)
  })
  modelInput?.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      if (!byokModelsMenuOpen) return
      ev.preventDefault()
      ev.stopPropagation()
      closeByokModelsMenu(root)
      return
    }
    if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp' && ev.key !== 'Enter') return
    if (byokModels.length === 0) return
    if (!byokModelsMenuOpen) {
      if (ev.key === 'Enter') return
      byokModelsMenuOpen = true
      byokModelQuery = ''
      byokModelActiveIdx = -1
      syncByokModelMenuDom(root)
    }
    const filtered = filterByokModels(byokModels, byokModelQuery)
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault()
      ev.stopPropagation()
      if (filtered.length === 0) {
        byokModelActiveIdx = -1
        syncByokModelMenuDom(root)
        return
      }
      const delta = ev.key === 'ArrowDown' ? 1 : -1
      const cur =
        byokModelActiveIdx >= 0 && byokModelActiveIdx < filtered.length
          ? byokModelActiveIdx
          : delta > 0
            ? -1
            : 0
      byokModelActiveIdx = (cur + delta + filtered.length) % filtered.length
      syncByokModelMenuDom(root)
      root.querySelector<HTMLElement>('.ht-byok-model-opt.is-active')?.scrollIntoView({ block: 'nearest' })
    } else if (ev.key === 'Enter') {
      ev.preventDefault()
      ev.stopPropagation()
      if (byokModelActiveIdx >= 0 && byokModelActiveIdx < filtered.length) {
        chooseByokModel(root, filtered[byokModelActiveIdx].id)
      } else if (filtered.length === 1) {
        chooseByokModel(root, filtered[0].id)
      }
    }
  })
  root.querySelector('[data-ht-byok-model-toggle]')?.addEventListener('click', (ev) => {
    ev.stopPropagation()
    if (!byokModels.length) return
    if (byokModelsMenuOpen) {
      closeByokModelsMenu(root)
    } else {
      byokModelsMenuOpen = true
      byokModelQuery = ''
      byokModelActiveIdx = 0
      syncByokModelMenuDom(root)
      root.querySelector<HTMLInputElement>('[data-ht-byok-model]')?.focus()
    }
  })
  root.querySelector<HTMLElement>('[data-ht-byok-model-menu]')?.addEventListener('click', (ev) => {
    const opt = (ev.target as HTMLElement).closest<HTMLButtonElement>('[data-ht-byok-model-pick]')
    if (!opt) return
    ev.stopPropagation()
    chooseByokModel(root, opt.dataset.htByokModelPick ?? '')
  })
  root.querySelector('[data-ht-byok-fetch-models]')?.addEventListener('click', (ev) => {
    ev.stopPropagation()
    if (byokModelsLoading) return
    const runtime = currentByokRuntimeConfig()
    byokModelsAbort?.abort()
    const ac = new AbortController()
    byokModelsAbort = ac
    byokModelsLoading = true
    byokModelsState = null
    byokTestState = null
    byokModelsMenuOpen = false
    byokModelQuery = ''
    byokModelActiveIdx = -1
    if (lastPayload) render(lastPayload)
    void (async () => {
      try {
        const models = await listByokModels(runtime, ac.signal)
        if (byokModelsAbort !== ac) return
        byokModels = models
        byokModelsLoading = false
        byokModelsAbort = null
        byokModelsState = { kind: 'ok', message: `已获取 ${models.length} 个模型` }
        byokModelsMenuOpen = models.length > 0
        byokModelQuery = ''
        byokModelActiveIdx = models.length > 0 ? 0 : -1
        byokFocusField = 'model'
        if (lastPayload && panelOpen) render(lastPayload)
      } catch (err) {
        if (byokModelsAbort !== ac) return
        byokModelsLoading = false
        byokModelsAbort = null
        if (isAbortLikeError(err)) return
        const message = err instanceof Error ? err.message : String(err)
        byokModelsState = { kind: 'error', message }
        byokModelsMenuOpen = false
        byokModelActiveIdx = -1
        if (err instanceof ByokError && err.missingField) byokFocusField = err.missingField
        if (lastPayload && panelOpen) render(lastPayload)
      }
    })()
  })
  root.querySelector<HTMLInputElement>('[data-ht-byok-key]')?.addEventListener('input', (ev) => {
    const nextKey = (ev.currentTarget as HTMLInputElement).value
    setByokApiKey(nextKey, byokConfig.rememberKey)
    byokTestState = null
    byokModelActiveIdx = -1
    updateByokSummaryDom()
    updateByokStatusDom(root)
  })
  root.querySelector('[data-ht-byok-key-toggle]')?.addEventListener('click', (ev) => {
    ev.stopPropagation()
    byokKeyVisible = !byokKeyVisible
    if (lastPayload) render(lastPayload)
  })
  root.querySelector('[data-ht-byok-key-clear]')?.addEventListener('click', (ev) => {
    ev.stopPropagation()
    clearByokApiKey()
    byokTestState = { kind: 'ok', message: '已清除 Key' }
    if (lastPayload) render(lastPayload)
  })
  root.querySelector<HTMLInputElement>('[data-ht-byok-remember]')?.addEventListener('change', (ev) => {
    const rememberKey = (ev.currentTarget as HTMLInputElement).checked
    byokConfig = { ...byokConfig, rememberKey }
    saveByokConfig(byokConfig)
    setByokApiKey(getByokApiKey(byokConfig), rememberKey)
    updateByokSummaryDom()
  })
  root.querySelector<HTMLInputElement>('[data-ht-byok-json]')?.addEventListener('change', (ev) => {
    byokConfig = { ...byokConfig, jsonMode: (ev.currentTarget as HTMLInputElement).checked }
    saveByokConfig(byokConfig)
  })
  root.querySelector('[data-ht-byok-test]')?.addEventListener('click', (ev) => {
    ev.stopPropagation()
    if (byokTesting || byokModelsLoading) return
    const runtime = currentByokRuntimeConfig()
    const invalid = validateByokConfig(runtime)
    if (invalid) {
      byokTestState = { kind: 'error', message: invalid.message }
      byokFocusField = invalid.missingField ?? 'apiKey'
      if (lastPayload) render(lastPayload)
      return
    }
    byokTesting = true
    byokTestState = null
    byokTestAbort?.abort()
    const ac = new AbortController()
    byokTestAbort = ac
    if (lastPayload) render(lastPayload)
    void (async () => {
      try {
        const res = await testByokConnection(runtime, ac.signal)
        byokTestState = { kind: 'ok', message: res.message }
      } catch (err) {
        if (isAbortLikeError(err)) return
        byokTestState = { kind: 'error', message: err instanceof Error ? err.message : String(err) }
      } finally {
        if (byokTestAbort === ac) byokTestAbort = null
        byokTesting = false
        if (lastPayload && panelOpen) render(lastPayload)
      }
    })()
  })
  if (byokFocusField && settingsOpen && usingByok) {
    const selector =
      byokFocusField === 'baseUrl'
        ? '[data-ht-byok-url]'
        : byokFocusField === 'model'
          ? '[data-ht-byok-model]'
          : '[data-ht-byok-key]'
    byokFocusField = null
    window.requestAnimationFrame(() => {
      root?.querySelector<HTMLInputElement>(selector)?.focus()
    })
  }
  const input = root.querySelector<HTMLTextAreaElement>('.ht-input')
  input?.addEventListener('input', () => {
    draftPrompt = input.value
    input.style.height = 'auto'
    input.style.height = `${Math.min(112, Math.max(34, input.scrollHeight))}px`
  })
  input?.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' || ev.isComposing) return
    if (ev.shiftKey && !ev.metaKey && !ev.ctrlKey) return
    ev.preventDefault()
    void submitPrompt()
  })
  root.querySelector('[data-ht-send]')?.addEventListener('click', () => {
    void submitPrompt()
  })
}

export function setTutorOverlay(payload: TutorOverlayPayload) {
  if (payload.visible === false) {
    clearTutorOverlay()
    return
  }
  errorText = null
  panelOpen = true
  lastPayload = normalizeModulationChips(payload)
  currentDraft = { base: lastPayload, goal: lastPayload.plan || lastPayload.title, presetId: null }
  activeSection = 'base'
  clearStepSnapshots()
  render(lastPayload)
}

let resizeBound = false

export function ensureTutorLauncher() {
  void loadTutorModels()
  if (!audioWatcherBound) {
    audioWatcherBound = true
    const rerenderForAudio = () => {
      if (panelOpen && lastPayload) render(lastPayload)
    }
    nativeScopeBridge.subscribe(rerenderForAudio)
    webScopeInput.subscribe(rerenderForAudio)
  }
  if (!resizeBound) {
    resizeBound = true
    window.addEventListener('resize', () => {
      if (panelOpen && docked && !collapsed) applyDockedAppScale(true)
    })
  }
  if (!escBound) {
    escBound = true
    window.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape' || !panelOpen) return
      if (byokModelsMenuOpen) {
        ev.preventDefault()
        ev.stopPropagation()
        closeByokModelsMenu(document.getElementById(ROOT_ID))
        return
      }
      if (analyzeMenuOpen || moreMenuOpen || openStepMenuIdx !== null) {
        closeTransientMenus()
        if (lastPayload) render(lastPayload)
      } else if (presetMenuOpen) {
        presetMenuOpen = false
        if (lastPayload) render(lastPayload)
      } else if (asking || runningAll || runningStepIdx !== null) {
        stopActiveWork()
      } else {
        clearTutorOverlay()
      }
    })
  }
  if (!byokOutsideBound) {
    byokOutsideBound = true
    window.addEventListener(
      'pointerdown',
      (ev) => {
        if (!panelOpen || !byokModelsMenuOpen) return
        const target = ev.target as Element | null
        if (target?.closest?.('.ht-byok-model-field')) return
        closeByokModelsMenu(document.getElementById(ROOT_ID))
      },
      true,
    )
  }
  if (!lastPayload) lastPayload = defaultPayload()
  watchHeader()
  ensureToggleButton()
  if (panelOpen) render(lastPayload)
}

export function clearTutorOverlay() {
  stopActiveWork()
  closeTransientMenus()
  byokModelsMenuOpen = false
  byokModelActiveIdx = -1
  presetMenuOpen = false
  panelOpen = false
  errorText = null
  document.body.classList.remove('ht-docked-active')
  applyDockedAppScale(false)
  clearHoverHighlights()
  document.getElementById(ROOT_ID)?.remove()
  window.dispatchEvent(new Event('resize'))
  ensureToggleButton()
}
