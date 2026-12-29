import { extractJsonObject } from './tutorPrompts'

export type TutorBackendMode = 'local' | 'byok'
export type ByokProtocol = 'openai-compat' | 'gemini'
export type ByokPresetId = 'openrouter' | 'openai' | 'deepseek' | 'gemini' | 'ollama' | 'custom'

export interface ByokPreset {
  id: ByokPresetId
  label: string
  protocol: ByokProtocol
  baseUrl: string
  defaultModel: string
  keyOptional: boolean
  hint: string
}

export interface ByokConfig {
  backendMode: TutorBackendMode
  preset: ByokPresetId
  protocol: ByokProtocol
  baseUrl: string
  model: string
  rememberKey: boolean
  jsonMode: boolean
}

export interface ByokRuntimeConfig extends ByokConfig {
  apiKey: string
}

export type ByokErrorKind =
  | 'config'
  | 'cors_or_network'
  | 'auth'
  | 'not_found'
  | 'rate_limit'
  | 'abort'
  | 'invalid_json'
  | 'http'

export class ByokError extends Error {
  readonly kind: ByokErrorKind
  readonly status?: number
  readonly missingField?: 'baseUrl' | 'model' | 'apiKey'

  constructor(
    kind: ByokErrorKind,
    message: string,
    opts?: { status?: number; missingField?: 'baseUrl' | 'model' | 'apiKey' },
  ) {
    super(message)
    this.name = 'ByokError'
    this.kind = kind
    this.status = opts?.status
    this.missingField = opts?.missingField
  }
}

export const BYOK_CONFIG_STORAGE_KEY = 'hydra-tutor-byok-config-v1'
export const BYOK_KEY_STORAGE_KEY = 'hydra-tutor-byok-key-v1'

export const BYOK_PRESETS: ByokPreset[] = [
  {
    id: 'openrouter',
    label: 'OpenRouter',
    protocol: 'openai-compat',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4o-mini',
    keyOptional: false,
    hint: '支持浏览器 CORS 直连，可切换多家模型。',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    protocol: 'openai-compat',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    keyOptional: false,
    hint: '使用 OpenAI Chat Completions 接口。',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    protocol: 'openai-compat',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    keyOptional: false,
    hint: '使用 DeepSeek OpenAI 兼容接口。',
  },
  {
    id: 'gemini',
    label: 'Gemini',
    protocol: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.5-flash',
    keyOptional: false,
    hint: '使用 Google Gemini 原生 REST 接口。',
  },
  {
    id: 'ollama',
    label: 'Ollama (Local)',
    protocol: 'openai-compat',
    baseUrl: 'http://localhost:11434/v1',
    defaultModel: 'qwen2.5:7b',
    keyOptional: true,
    hint: '本地 Ollama 服务，可留空 Key。如被浏览器拦截请设置 OLLAMA_ORIGINS。',
  },
  {
    id: 'custom',
    label: '自定义（OpenAI 兼容）',
    protocol: 'openai-compat',
    baseUrl: '',
    defaultModel: '',
    keyOptional: false,
    hint: '填写兼容 OpenAI /chat/completions 的 Base URL 与模型名。',
  },
]

const PRESET_MAP = new Map<ByokPresetId, ByokPreset>(BYOK_PRESETS.map((p) => [p.id, p]))

export function getByokPreset(id: ByokPresetId): ByokPreset {
  return PRESET_MAP.get(id) ?? BYOK_PRESETS[0]
}

export const DEFAULT_BYOK_CONFIG: ByokConfig = {
  backendMode: 'local',
  preset: 'openrouter',
  protocol: 'openai-compat',
  baseUrl: 'https://openrouter.ai/api/v1',
  model: 'openai/gpt-4o-mini',
  rememberKey: false,
  jsonMode: true,
}

let sessionApiKey = ''

function defaultStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null
  } catch {
    return null
  }
}

export function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '')
}

export function isOllamaEndpoint(cfg: Pick<ByokConfig, 'preset' | 'baseUrl'>): boolean {
  if (cfg.preset === 'ollama') return true
  const raw = cfg.baseUrl.trim()
  if (!raw) return false
  try {
    const parsed = new URL(raw)
    const host = parsed.hostname.toLowerCase()
    const isLoopback = host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]'
    return isLoopback && parsed.port === '11434'
  } catch {
    return false
  }
}

export function loadByokConfig(storage: Storage | null = defaultStorage()): ByokConfig {
  try {
    const raw = storage?.getItem(BYOK_CONFIG_STORAGE_KEY)
    if (!raw) return { ...DEFAULT_BYOK_CONFIG }
    const parsed = JSON.parse(raw) as Partial<ByokConfig>
    const presetId: ByokPresetId =
      typeof parsed.preset === 'string' && PRESET_MAP.has(parsed.preset as ByokPresetId)
        ? (parsed.preset as ByokPresetId)
        : DEFAULT_BYOK_CONFIG.preset
    const preset = getByokPreset(presetId)
    const protocol: ByokProtocol =
      parsed.protocol === 'gemini' || parsed.protocol === 'openai-compat'
        ? parsed.protocol
        : preset.protocol
    const backendMode: TutorBackendMode =
      parsed.backendMode === 'byok' || parsed.backendMode === 'local'
        ? parsed.backendMode
        : DEFAULT_BYOK_CONFIG.backendMode
    return {
      backendMode,
      preset: presetId,
      protocol,
      baseUrl: typeof parsed.baseUrl === 'string' ? parsed.baseUrl : preset.baseUrl,
      model: typeof parsed.model === 'string' ? parsed.model : preset.defaultModel,
      rememberKey: parsed.rememberKey === true,
      jsonMode: typeof parsed.jsonMode === 'boolean' ? parsed.jsonMode : true,
    }
  } catch {
    return { ...DEFAULT_BYOK_CONFIG }
  }
}

export function saveByokConfig(cfg: ByokConfig, storage: Storage | null = defaultStorage()): void {
  try {
    storage?.setItem(
      BYOK_CONFIG_STORAGE_KEY,
      JSON.stringify({
        backendMode: cfg.backendMode,
        preset: cfg.preset,
        protocol: cfg.protocol,
        baseUrl: cfg.baseUrl,
        model: cfg.model,
        rememberKey: cfg.rememberKey,
        jsonMode: cfg.jsonMode,
      }),
    )
    if (!cfg.rememberKey) {
      storage?.removeItem(BYOK_KEY_STORAGE_KEY)
    }
  } catch {
    // ignore storage quota/privacy errors
  }
}

export function getByokApiKey(
  cfg: Pick<ByokConfig, 'rememberKey'>,
  storage: Storage | null = defaultStorage(),
): string {
  if (sessionApiKey) return sessionApiKey
  if (!cfg.rememberKey) return ''
  try {
    const stored = storage?.getItem(BYOK_KEY_STORAGE_KEY) || ''
    sessionApiKey = stored
    return stored
  } catch {
    return ''
  }
}

export function setByokApiKey(
  apiKey: string,
  rememberKey: boolean,
  storage: Storage | null = defaultStorage(),
): void {
  sessionApiKey = apiKey
  try {
    if (rememberKey && apiKey) {
      storage?.setItem(BYOK_KEY_STORAGE_KEY, apiKey)
    } else {
      storage?.removeItem(BYOK_KEY_STORAGE_KEY)
    }
  } catch {
    // ignore storage errors
  }
}

export function clearByokApiKey(storage: Storage | null = defaultStorage()): void {
  sessionApiKey = ''
  try {
    storage?.removeItem(BYOK_KEY_STORAGE_KEY)
  } catch {
    // ignore storage errors
  }
}

/** Reset only in-memory session key (useful for isolated unit tests). */
export function resetByokSessionKey(): void {
  sessionApiKey = ''
}

export function applyByokPreset(current: ByokConfig, presetId: ByokPresetId): ByokConfig {
  const preset = getByokPreset(presetId)
  return {
    ...current,
    preset: preset.id,
    protocol: preset.protocol,
    baseUrl: preset.baseUrl,
    model: preset.defaultModel,
  }
}

export function validateByokConfig(cfg: ByokRuntimeConfig): ByokError | null {
  const baseUrl = normalizeBaseUrl(cfg.baseUrl)
  if (!baseUrl) {
    return new ByokError('config', '请先填写 API Base URL', { missingField: 'baseUrl' })
  }
  if (!/^https?:\/\//i.test(baseUrl)) {
    return new ByokError('config', 'Base URL 必须以 http:// 或 https:// 开头', { missingField: 'baseUrl' })
  }
  if (!cfg.model.trim()) {
    return new ByokError('config', '请先填写模型名称（Model）', { missingField: 'model' })
  }
  if (!cfg.apiKey.trim() && !isOllamaEndpoint(cfg)) {
    return new ByokError('config', '请先填写 API Key（本地 Ollama 可留空）', { missingField: 'apiKey' })
  }
  return null
}

function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const name = (err as { name?: string }).name
  return name === 'AbortError'
}

function isJsonFormatUnsupported(status: number, bodyText: string): boolean {
  if (status !== 400) return false
  return /response_format|json_object|json mode|responseMimeType|response_mime_type|generationConfig|unsupported|not supported|unknown parameter|invalid.*mime/i.test(
    bodyText,
  )
}

function briefErrorText(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  try {
    const parsed = JSON.parse(trimmed) as { error?: { message?: string } | string; message?: string }
    if (typeof parsed.error === 'string' && parsed.error.trim()) return parsed.error.trim().slice(0, 180)
    if (parsed.error && typeof parsed.error === 'object' && typeof parsed.error.message === 'string') {
      return parsed.error.message.trim().slice(0, 180)
    }
    if (typeof parsed.message === 'string' && parsed.message.trim()) return parsed.message.trim().slice(0, 180)
  } catch {
    // not JSON
  }
  return trimmed.replace(/\s+/g, ' ').slice(0, 180)
}

export function classifyByokHttpError(status: number, bodyText = ''): ByokError {
  const detail = briefErrorText(bodyText)
  const suffix = detail ? `（${detail}）` : ''
  if (status === 401 || status === 403) {
    return new ByokError('auth', `API Key 无效或无权限（HTTP ${status}），请检查 Key 与账户权限${suffix}`, { status })
  }
  if (status === 404) {
    return new ByokError('not_found', `Base URL 路径或 Model 名称不正确（HTTP 404），请检查设置${suffix}`, { status })
  }
  if (status === 429) {
    return new ByokError('rate_limit', `请求限流或额度不足（HTTP 429），请稍后重试或检查账户额度${suffix}`, { status })
  }
  return new ByokError('http', `API 请求失败（HTTP ${status}）${suffix}`, { status })
}

export function classifyByokThrownError(err: unknown): ByokError {
  if (err instanceof ByokError) return err
  if (isAbortError(err)) {
    return new ByokError('abort', '已取消请求')
  }
  const msg = err instanceof Error ? err.message : String(err)
  if (err instanceof TypeError || /failed to fetch|networkerror|load failed|network request failed/i.test(msg)) {
    return new ByokError(
      'cors_or_network',
      '请求失败：可能是 CORS 跨域拦截、网络错误或 Base URL 不正确（部分第三方中转站拦截浏览器直连）。',
    )
  }
  return new ByokError('http', msg || 'API 请求失败')
}

function extractOpenAiContent(data: unknown): string {
  const choices = (data as { choices?: Array<{ message?: { content?: unknown } }> })?.choices
  const content = choices?.[0]?.message?.content
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === 'object' && part && 'text' in part ? String((part as { text?: unknown }).text ?? '') : ''))
      .join('')
  }
  return ''
}

function extractGeminiContent(data: unknown): string {
  const candidates = (
    data as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: unknown }> } }>
    }
  )?.candidates
  const parts = candidates?.[0]?.content?.parts
  if (!Array.isArray(parts)) return ''
  return parts
    .map((part) => (part && typeof part.text === 'string' ? part.text : ''))
    .join('')
}

export interface BuiltRequest {
  url: string
  init: RequestInit
}

export function buildOpenAiCompatRequest(
  cfg: ByokRuntimeConfig,
  instruction: string,
  useJsonMode: boolean,
): BuiltRequest {
  const url = `${normalizeBaseUrl(cfg.baseUrl)}/chat/completions`
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  }
  const key = cfg.apiKey.trim()
  if (key) {
    headers.Authorization = `Bearer ${key}`
  }
  const body: Record<string, unknown> = {
    model: cfg.model.trim(),
    messages: [{ role: 'user', content: instruction }],
  }
  if (useJsonMode) {
    body.response_format = { type: 'json_object' }
  }
  return {
    url,
    init: {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    },
  }
}

export function buildGeminiRequest(
  cfg: ByokRuntimeConfig,
  instruction: string,
  useJsonMode: boolean,
): BuiltRequest {
  const model = encodeURIComponent(cfg.model.trim())
  const key = encodeURIComponent(cfg.apiKey.trim())
  const url = `${normalizeBaseUrl(cfg.baseUrl)}/models/${model}:generateContent?key=${key}`
  const body: Record<string, unknown> = {
    contents: [{ role: 'user', parts: [{ text: instruction }] }],
  }
  if (useJsonMode) {
    body.generationConfig = { responseMimeType: 'application/json' }
  }
  return {
    url,
    init: {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  }
}

export async function callByokJson<T = unknown>(
  cfg: ByokRuntimeConfig,
  instruction: string,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<T> {
  const invalid = validateByokConfig(cfg)
  if (invalid) throw invalid

  const sendOnce = async (useJsonMode: boolean): Promise<{ ok: true; text: string } | { ok: false; status: number; bodyText: string }> => {
    const req =
      cfg.protocol === 'gemini'
        ? buildGeminiRequest(cfg, instruction, useJsonMode)
        : buildOpenAiCompatRequest(cfg, instruction, useJsonMode)
    let res: Response
    try {
      res = await fetchImpl(req.url, { ...req.init, signal })
    } catch (err) {
      throw classifyByokThrownError(err)
    }
    if (!res.ok) {
      const bodyText = await res.text().catch(() => '')
      return { ok: false, status: res.status, bodyText }
    }
    let data: unknown
    try {
      data = await res.json()
    } catch (err) {
      if (isAbortError(err)) throw classifyByokThrownError(err)
      throw new ByokError('invalid_json', '接口返回的响应不是合法 JSON，请检查 Base URL 是否正确。')
    }
    const text = cfg.protocol === 'gemini' ? extractGeminiContent(data) : extractOpenAiContent(data)
    return { ok: true, text }
  }

  let outcome = await sendOnce(cfg.jsonMode)
  if (!outcome.ok && cfg.jsonMode && isJsonFormatUnsupported(outcome.status, outcome.bodyText)) {
    outcome = await sendOnce(false)
  }
  if (!outcome.ok) {
    throw classifyByokHttpError(outcome.status, outcome.bodyText)
  }

  try {
    return extractJsonObject(outcome.text) as T
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    throw new ByokError(
      'invalid_json',
      `${detail}。请尝试切换「JSON 模式」开关，或更换指令遵循更强的模型。`,
    )
  }
}

export async function testByokConnection(
  cfg: ByokRuntimeConfig,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: true; latencyMs: number; message: string }> {
  const start = Date.now()
  await callByokJson(cfg, '请只输出一个合法 JSON 对象：{"ok":true}', signal, fetchImpl)
  const latencyMs = Math.max(1, Date.now() - start)
  return {
    ok: true,
    latencyMs,
    message: `连接成功（${latencyMs} ms）`,
  }
}

export interface ByokModelOption {
  id: string
  /** Optional human-friendly name from the provider (e.g. OpenRouter name / Gemini displayName). */
  name?: string
  label?: string
}

function naturalModelCompare(a: string, b: string): number {
  const natural = a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
  if (natural !== 0) return natural
  return a < b ? -1 : a > b ? 1 : 0
}

function finishModelList(map: Map<string, ByokModelOption>): ByokModelOption[] {
  return [...map.values()].sort((a, b) => naturalModelCompare(a.id, b.id))
}

function openAiModelList(data: unknown): unknown[] | null {
  if (Array.isArray(data)) return data
  if (data && typeof data === 'object') {
    const rec = data as { data?: unknown; models?: unknown }
    if (Array.isArray(rec.data)) return rec.data
    if (Array.isArray(rec.models)) return rec.models
  }
  return null
}

function parseOpenAiModels(data: unknown): ByokModelOption[] {
  const list = openAiModelList(data)
  if (!list) {
    throw new ByokError('invalid_json', '接口返回中没有模型列表（data/models），请检查 Base URL 是否正确。')
  }
  const map = new Map<string, ByokModelOption>()
  for (const item of list) {
    let rawId = ''
    let rawName = ''
    let rawLabel = ''
    if (typeof item === 'string') rawId = item
    else if (item && typeof item === 'object') {
      const rec = item as { id?: unknown; name?: unknown; label?: unknown }
      if (typeof rec.id === 'string') rawId = rec.id
      if (typeof rec.name === 'string') rawName = rec.name
      if (typeof rec.label === 'string') rawLabel = rec.label
    }
    const id = rawId.trim()
    if (!id) continue
    const name = rawName.trim() && rawName.trim() !== id ? rawName.trim() : undefined
    const label = rawLabel.trim() && rawLabel.trim() !== id ? rawLabel.trim() : undefined
    const opt: ByokModelOption = { id, ...(name ? { name } : {}), ...(label ? { label } : {}) }
    const existing = map.get(id)
    if (!existing) map.set(id, opt)
    else if (!existing.name && opt.name) map.set(id, { ...existing, name: opt.name })
  }
  if (map.size === 0) {
    throw new ByokError('invalid_json', '接口返回中没有可用模型，请检查 Base URL 或账户权限。')
  }
  return finishModelList(map)
}

function parseGeminiModels(data: unknown): ByokModelOption[] {
  const raw = data && typeof data === 'object' ? (data as { models?: unknown }).models : undefined
  if (!Array.isArray(raw)) {
    throw new ByokError('invalid_json', '接口返回中没有模型列表（models），请检查 Base URL 是否正确。')
  }
  const map = new Map<string, ByokModelOption>()
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const rec = item as {
      name?: unknown
      id?: unknown
      displayName?: unknown
      supportedGenerationMethods?: unknown
    }
    if (Array.isArray(rec.supportedGenerationMethods)) {
      const supports = rec.supportedGenerationMethods.some((m) => m === 'generateContent')
      if (!supports) continue
    }
    const rawName = typeof rec.name === 'string' ? rec.name : typeof rec.id === 'string' ? rec.id : ''
    const id = rawName.trim().replace(/^models\//, '')
    if (!id) continue
    const display = typeof rec.displayName === 'string' ? rec.displayName.trim() : ''
    const name = display && display !== id ? display : undefined
    const opt: ByokModelOption = { id, ...(name ? { name } : {}) }
    const existing = map.get(id)
    if (!existing) map.set(id, opt)
    else if (!existing.name && opt.name) map.set(id, { ...existing, name: opt.name })
  }
  if (map.size === 0) {
    throw new ByokError('invalid_json', '接口返回中没有可用模型（需要支持 generateContent），请检查 Base URL 或账户权限。')
  }
  return finishModelList(map)
}

/**
 * Fetches the provider's model list. Works without a filled-in Model field; a non-Ollama
 * endpoint still needs an API key. Network/HTTP/JSON errors are classified as ByokError.
 */
export async function listByokModels(
  cfg: Pick<ByokRuntimeConfig, 'protocol' | 'baseUrl' | 'apiKey' | 'preset'> & { model?: string },
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<ByokModelOption[]> {
  const baseUrl = normalizeBaseUrl(cfg.baseUrl)
  if (!baseUrl) {
    throw new ByokError('config', '请先填写 API Base URL', { missingField: 'baseUrl' })
  }
  if (!/^https?:\/\//i.test(baseUrl)) {
    throw new ByokError('config', 'Base URL 必须以 http:// 或 https:// 开头', { missingField: 'baseUrl' })
  }
  const key = cfg.apiKey.trim()
  if (!key && !isOllamaEndpoint(cfg)) {
    throw new ByokError('config', '请先填写 API Key（本地 Ollama 可留空）', { missingField: 'apiKey' })
  }

  const url =
    cfg.protocol === 'gemini'
      ? `${baseUrl}/models?key=${encodeURIComponent(key)}`
      : `${baseUrl}/models`
  const headers: Record<string, string> = {}
  if (cfg.protocol !== 'gemini' && key) headers.Authorization = `Bearer ${key}`

  let res: Response
  try {
    res = await fetchImpl(url, { method: 'GET', headers, signal })
  } catch (err) {
    throw classifyByokThrownError(err)
  }
  if (!res.ok) {
    const bodyText = await res.text().catch(() => '')
    throw classifyByokHttpError(res.status, bodyText)
  }
  let data: unknown
  try {
    data = await res.json()
  } catch (err) {
    if (isAbortError(err)) throw classifyByokThrownError(err)
    throw new ByokError('invalid_json', '接口返回的模型列表不是合法 JSON，请检查 Base URL 是否正确。')
  }
  return cfg.protocol === 'gemini' ? parseGeminiModels(data) : parseOpenAiModels(data)
}

/** Case-insensitive substring filter over id plus optional name/label; empty query returns the list as-is. */
export function filterByokModels<T extends { id: string; name?: string; label?: string }>(
  models: T[],
  query: string,
): T[] {
  const q = query.trim().toLowerCase()
  if (!q) return models
  return models.filter((m) => {
    const id = typeof m.id === 'string' ? m.id.toLowerCase() : ''
    const name = typeof m.name === 'string' ? m.name.toLowerCase() : ''
    const label = typeof m.label === 'string' ? m.label.toLowerCase() : ''
    return id.includes(q) || name.includes(q) || label.includes(q)
  })
}
