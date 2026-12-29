import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  BYOK_CONFIG_STORAGE_KEY,
  BYOK_KEY_STORAGE_KEY,
  ByokError,
  DEFAULT_BYOK_CONFIG,
  buildGeminiRequest,
  buildOpenAiCompatRequest,
  callByokJson,
  classifyByokHttpError,
  classifyByokThrownError,
  clearByokApiKey,
  filterByokModels,
  getByokApiKey,
  listByokModels,
  loadByokConfig,
  resetByokSessionKey,
  saveByokConfig,
  setByokApiKey,
  testByokConnection,
  validateByokConfig,
  type ByokRuntimeConfig,
} from '../src/app/tutorByok'
import {
  PATCH_EXAMPLES,
  buildAnalyzeInstruction,
  buildAskInstruction,
  buildMacroInstruction,
  buildReviewInstruction,
  extractJsonObject,
  selectRelevantExamples,
} from '../src/app/tutorPrompts'

function makeMemoryStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    clear() {
      map.clear()
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null
    },
    removeItem(key: string) {
      map.delete(key)
    },
    setItem(key: string, value: string) {
      map.set(key, String(value))
    },
  }
}

function makeFakeResponse(status: number, body: unknown): Response {
  const isText = typeof body === 'string'
  return new Response(isText ? body : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': isText ? 'text/plain' : 'application/json' },
  })
}

const FORBIDDEN_TERMS = [
  ['dio', 'synth'].join(''),
  ['C:/Users/', 'HASEE'].join(''),
  ['med', 'eli'].join(''),
  ['tea', 'mo'].join(''),
  ['ag', 'y'].join(''),
  ['gh', 'o_'].join(''),
  ['s', 'k-'].join(''),
  ['api', '_key'].join(''),
]

afterEach(() => {
  resetByokSessionKey()
})

describe('tutorByok openai-compat', () => {
  const baseCfg: ByokRuntimeConfig = {
    ...DEFAULT_BYOK_CONFIG,
    backendMode: 'byok',
    preset: 'openrouter',
    protocol: 'openai-compat',
    baseUrl: 'https://example.test/v1///',
    model: 'openai/gpt-4o-mini',
    apiKey: 'demo-token-123',
    jsonMode: true,
  }

  it('builds request with stripped trailing slashes, Bearer header, and response_format', () => {
    const req = buildOpenAiCompatRequest(baseCfg, 'hello', true)
    expect(req.url).toBe('https://example.test/v1/chat/completions')
    const headers = req.init.headers as Record<string, string>
    expect(headers.Authorization).toBe('Bearer demo-token-123')
    expect(headers['Content-Type']).toBe('application/json')
    const body = JSON.parse(String(req.init.body)) as Record<string, unknown>
    expect(body.model).toBe('openai/gpt-4o-mini')
    expect(body.response_format).toEqual({ type: 'json_object' })
  })

  it('omits Authorization header for local Ollama with empty key and passes validation', () => {
    const ollamaCfg: ByokRuntimeConfig = {
      ...DEFAULT_BYOK_CONFIG,
      backendMode: 'byok',
      preset: 'ollama',
      protocol: 'openai-compat',
      baseUrl: 'http://localhost:11434/v1/',
      model: 'qwen2.5:7b',
      apiKey: '',
      jsonMode: false,
    }
    expect(validateByokConfig(ollamaCfg)).toBeNull()
    const req = buildOpenAiCompatRequest(ollamaCfg, 'hello', false)
    const headers = req.init.headers as Record<string, string>
    expect(req.url).toBe('http://localhost:11434/v1/chat/completions')
    expect(headers.Authorization).toBeUndefined()
    const body = JSON.parse(String(req.init.body)) as Record<string, unknown>
    expect(body.response_format).toBeUndefined()
  })

  it('retries without response_format when HTTP 400 reports it unsupported', async () => {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = []
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), body: JSON.parse(String(init?.body)) as Record<string, unknown> })
      if (calls.length === 1) {
        return makeFakeResponse(400, { error: { message: 'response_format json_object is not supported' } })
      }
      return makeFakeResponse(200, {
        choices: [{ message: { content: '```json\n{"title":"Warm Pad","steps":[]}\n```' } }],
      })
    })
    const result = await callByokJson<{ title: string }>(baseCfg, 'make pad', undefined, fetchMock as unknown as typeof fetch)
    expect(result.title).toBe('Warm Pad')
    expect(calls).toHaveLength(2)
    expect(calls[0].body.response_format).toEqual({ type: 'json_object' })
    expect(calls[1].body.response_format).toBeUndefined()
  })

  it('testByokConnection sends a minimal JSON probe and succeeds', async () => {
    const fetchMock = vi.fn(async () =>
      makeFakeResponse(200, { choices: [{ message: { content: '{"ok":true}' } }] }),
    )
    const res = await testByokConnection(baseCfg, undefined, fetchMock as unknown as typeof fetch)
    expect(res.ok).toBe(true)
    expect(res.message).toContain('连接成功')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('tutorByok gemini native REST', () => {
  const geminiCfg: ByokRuntimeConfig = {
    ...DEFAULT_BYOK_CONFIG,
    backendMode: 'byok',
    preset: 'gemini',
    protocol: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/',
    model: 'gemini-2.5-flash',
    apiKey: 'demo-gemini-token',
    jsonMode: true,
  }

  it('builds Gemini generateContent request and extracts concatenated candidate text', async () => {
    const built = buildGeminiRequest(geminiCfg, 'hi', true)
    expect(built.url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=demo-gemini-token',
    )
    const body = JSON.parse(String(built.init.body)) as Record<string, unknown>
    expect(body.generationConfig).toEqual({ responseMimeType: 'application/json' })

    const fetchMock = vi.fn(async () =>
      makeFakeResponse(200, {
        candidates: [{ content: { parts: [{ text: '{"verdict":"' }, { text: 'on_track"}' }] } }],
      }),
    )
    const out = await callByokJson<{ verdict: string }>(geminiCfg, 'review', undefined, fetchMock as unknown as typeof fetch)
    expect(out.verdict).toBe('on_track')
  })

  it('retries without generationConfig when HTTP 400 rejects responseMimeType', async () => {
    const bodies: Array<Record<string, unknown>> = []
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>)
      if (bodies.length === 1) {
        return makeFakeResponse(400, { error: { message: 'Unsupported responseMimeType application/json' } })
      }
      return makeFakeResponse(200, {
        candidates: [{ content: { parts: [{ text: '{"title":"FM Bell","steps":[]}' }] } }],
      })
    })
    const out = await callByokJson<{ title: string }>(geminiCfg, 'bell', undefined, fetchMock as unknown as typeof fetch)
    expect(out.title).toBe('FM Bell')
    expect(bodies).toHaveLength(2)
    expect(bodies[0].generationConfig).toEqual({ responseMimeType: 'application/json' })
    expect(bodies[1].generationConfig).toBeUndefined()
  })
})

describe('extractJsonObject', () => {
  it('parses raw JSON, fenced code blocks, and JSON surrounded by prose', () => {
    expect(extractJsonObject('{"a":1}')).toEqual({ a: 1 })
    expect(extractJsonObject('```json\n{"b":2}\n```')).toEqual({ b: 2 })
    expect(extractJsonObject('Here is the result:\n{"c":3}\nHope this helps!')).toEqual({ c: 3 })
  })

  it('throws clear error for empty or invalid JSON', () => {
    expect(() => extractJsonObject('   ')).toThrow(/空内容/)
    expect(() => extractJsonObject('no braces here')).toThrow(/JSON/)
    expect(() => extractJsonObject('{broken: true}')).toThrow(/解析失败/)
  })
})

describe('tutorByok error classification', () => {
  it('classifies 401/403, 404, 429, CORS TypeError, and AbortError', () => {
    expect(classifyByokHttpError(401).kind).toBe('auth')
    expect(classifyByokHttpError(403).kind).toBe('auth')
    expect(classifyByokHttpError(404).kind).toBe('not_found')
    expect(classifyByokHttpError(429).kind).toBe('rate_limit')

    const corsErr = classifyByokThrownError(new TypeError('Failed to fetch'))
    expect(corsErr.kind).toBe('cors_or_network')
    expect(corsErr.message).toMatch(/CORS/)

    const abortDom = new DOMException('aborted', 'AbortError')
    const abortErr = classifyByokThrownError(abortDom)
    expect(abortErr.kind).toBe('abort')
    expect(abortErr.message).toContain('取消')
  })

  it('maps invalid JSON model output to invalid_json ByokError', async () => {
    const fetchMock = vi.fn(async () =>
      makeFakeResponse(200, { choices: [{ message: { content: 'not json at all' } }] }),
    )
    const cfg: ByokRuntimeConfig = {
      ...DEFAULT_BYOK_CONFIG,
      backendMode: 'byok',
      apiKey: 'demo-token',
    }
    await expect(callByokJson(cfg, 'test', undefined, fetchMock as unknown as typeof fetch)).rejects.toSatisfy(
      (err: unknown) => err instanceof ByokError && err.kind === 'invalid_json',
    )
  })
})

describe('tutorByok storage policy', () => {
  it('keeps key memory-only when rememberKey=false and removes persisted key', () => {
    const storage = makeMemoryStorage()
    storage.setItem(BYOK_KEY_STORAGE_KEY, 'stale-key')

    const cfg = { ...DEFAULT_BYOK_CONFIG, backendMode: 'byok' as const, rememberKey: false }
    saveByokConfig(cfg, storage)
    expect(storage.getItem(BYOK_CONFIG_STORAGE_KEY)).toBeTruthy()
    expect(storage.getItem(BYOK_KEY_STORAGE_KEY)).toBeNull()

    setByokApiKey('session-only-token', false, storage)
    expect(getByokApiKey(cfg, storage)).toBe('session-only-token')
    expect(storage.getItem(BYOK_KEY_STORAGE_KEY)).toBeNull()

    resetByokSessionKey()
    expect(getByokApiKey(cfg, storage)).toBe('')
  })

  it('persists key when rememberKey=true and wipes both on clearByokApiKey', () => {
    const storage = makeMemoryStorage()
    const cfg = { ...DEFAULT_BYOK_CONFIG, backendMode: 'byok' as const, rememberKey: true }
    saveByokConfig(cfg, storage)
    setByokApiKey('saved-token', true, storage)

    expect(storage.getItem(BYOK_KEY_STORAGE_KEY)).toBe('saved-token')
    expect(loadByokConfig(storage).rememberKey).toBe(true)

    resetByokSessionKey()
    expect(getByokApiKey(cfg, storage)).toBe('saved-token')

    // Unchecking rememberKey removes persisted key immediately
    saveByokConfig({ ...cfg, rememberKey: false }, storage)
    expect(storage.getItem(BYOK_KEY_STORAGE_KEY)).toBeNull()

    // Re-persist then clear both memory and storage
    setByokApiKey('saved-again', true, storage)
    expect(storage.getItem(BYOK_KEY_STORAGE_KEY)).toBe('saved-again')
    clearByokApiKey(storage)
    expect(storage.getItem(BYOK_KEY_STORAGE_KEY)).toBeNull()
    expect(getByokApiKey(cfg, storage)).toBe('')
  })
})

describe('tutorPrompts builders and sanitization', () => {
  it('selects relevant examples for Chinese and English queries', () => {
    expect(PATCH_EXAMPLES.length).toBe(4)
    const kickExamples = selectRelevantExamples('做一个硬派底鼓', 2)
    expect(kickExamples.some((e) => e.name.toLowerCase().includes('kick'))).toBe(true)
  })

  it('builds all four instructions with expected content and zero forbidden terms', () => {
    const ask = buildAskInstruction({
      prompt: '做一个温暖的 Lo-Fi Pad',
      patchSummary: 'OSC 1: Saw',
      audioSummary: 'RMS -18dB, warm low-mid',
    })
    const analyze = buildAnalyzeInstruction({
      patchName: 'Punchy Kick',
      modeLabel: 'Init Patch',
      diffItems: [{ key: 'filter1cutoff', label: 'Filter 1 Cutoff', from: '128.0', to: '48.0' }],
      audioSummary: 'short transient',
    })
    const macro = buildMacroInstruction({
      patchSummary: 'Filter 1: LP Ladder 24',
      macroState: 'Macro 1: defined=no',
      audioSummary: 'slightly dark',
      freeMacros: [1, 2],
    })
    const review = buildReviewInstruction({
      goal: 'warm pad',
      patchSummary: 'OSC 1: Saw',
      audioSummary: 'bright high-end',
      completedSteps: '[{"title":"Step 1"}]',
      upcomingSteps: '[{"title":"Step 2"}]',
    })

    expect(ask).toContain('做一个温暖的 Lo-Fi Pad')
    expect(ask).toContain('mod_animate')
    expect(analyze).toContain('filter1cutoff (Filter 1 Cutoff): 128.0 -> 48.0')
    expect(macro).toContain('Macro 1、Macro 2')
    expect(review).toContain('revisedSteps')

    const combined = [ask, analyze, macro, review, ...PATCH_EXAMPLES.map((e) => e.summary)].join('\n').toLowerCase()
    for (const term of FORBIDDEN_TERMS) {
      expect(combined).not.toContain(term.toLowerCase())
    }
  })
})

describe('tutorByok model listing', () => {
  const openAiCfg: ByokRuntimeConfig = {
    ...DEFAULT_BYOK_CONFIG,
    backendMode: 'byok',
    preset: 'openrouter',
    protocol: 'openai-compat',
    baseUrl: 'https://example.test/v1///',
    model: '',
    apiKey: 'demo-token-123',
    jsonMode: true,
  }

  it('GETs /models with Bearer, dedupes/naturally sorts ids, and keeps optional name', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = []
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init })
      return makeFakeResponse(200, {
        data: [
          { id: 'model-10', name: 'Model Ten' },
          { id: 'model-2', name: 'Model Two' },
          { id: 'model-10', name: 'Duplicate' },
          { id: '  ' },
          { name: 'Missing Id' },
          { id: 'alpha' },
        ],
      })
    })
    const models = await listByokModels(openAiCfg, undefined, fetchMock as unknown as typeof fetch)
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe('https://example.test/v1/models')
    expect(calls[0].init?.method).toBe('GET')
    const headers = calls[0].init?.headers as Record<string, string>
    expect(headers.Authorization).toBe('Bearer demo-token-123')
    expect(models).toEqual([
      { id: 'alpha' },
      { id: 'model-2', name: 'Model Two' },
      { id: 'model-10', name: 'Model Ten' },
    ])
  })

  it('accepts top-level array and { models } payloads', async () => {
    const top = vi.fn(async () => makeFakeResponse(200, [{ id: 'b' }, { id: 'a' }]))
    expect(await listByokModels(openAiCfg, undefined, top as unknown as typeof fetch)).toEqual([{ id: 'a' }, { id: 'b' }])
    const nested = vi.fn(async () => makeFakeResponse(200, { models: [{ id: 'z' }, { id: 'y' }] }))
    expect(await listByokModels(openAiCfg, undefined, nested as unknown as typeof fetch)).toEqual([{ id: 'y' }, { id: 'z' }])
  })

  it('omits Authorization for local Ollama with empty key and permits an empty model field', async () => {
    const cfg: ByokRuntimeConfig = {
      ...DEFAULT_BYOK_CONFIG,
      backendMode: 'byok',
      preset: 'ollama',
      protocol: 'openai-compat',
      baseUrl: 'http://localhost:11434/v1/',
      model: '',
      apiKey: '',
      jsonMode: false,
    }
    let seenHeaders: Record<string, string> | undefined
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      seenHeaders = init?.headers as Record<string, string>
      return makeFakeResponse(200, { data: [{ id: 'qwen2.5:7b' }] })
    })
    const models = await listByokModels(cfg, undefined, fetchMock as unknown as typeof fetch)
    expect(models).toEqual([{ id: 'qwen2.5:7b' }])
    expect(seenHeaders?.Authorization).toBeUndefined()
    expect(validateByokConfig(cfg)?.missingField).toBe('model')
  })

  it('does not require model for listing, but requires apiKey for non-Ollama endpoints', async () => {
    const fetchMock = vi.fn(async () => makeFakeResponse(200, { data: [{ id: 'm1' }] }))
    await expect(
      listByokModels({ ...openAiCfg, model: '', apiKey: 'token' }, undefined, fetchMock as unknown as typeof fetch),
    ).resolves.toEqual([{ id: 'm1' }])
    await expect(
      listByokModels({ ...openAiCfg, model: '', apiKey: '' }, undefined, fetchMock as unknown as typeof fetch),
    ).rejects.toSatisfy(
      (err: unknown) => err instanceof ByokError && err.kind === 'config' && err.missingField === 'apiKey',
    )
    await expect(
      listByokModels({ ...openAiCfg, baseUrl: 'not-a-url', apiKey: 'token' }, undefined, fetchMock as unknown as typeof fetch),
    ).rejects.toSatisfy(
      (err: unknown) => err instanceof ByokError && err.kind === 'config' && err.missingField === 'baseUrl',
    )
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('Gemini GETs /models?key=... and filters generateContent + strips models/ prefix', async () => {
    const cfg: ByokRuntimeConfig = {
      ...DEFAULT_BYOK_CONFIG,
      backendMode: 'byok',
      preset: 'gemini',
      protocol: 'gemini',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/',
      model: '',
      apiKey: 'demo-gemini-token',
      jsonMode: true,
    }
    let urlSeen = ''
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      urlSeen = String(url)
      return makeFakeResponse(200, {
        models: [
          { name: 'models/gemini-2.5-pro', displayName: 'Gemini 2.5 Pro', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/embedding-001', supportedGenerationMethods: ['embedContent'] },
          { name: 'models/legacy-no-methods', displayName: 'Legacy' },
          { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
          { name: '' },
        ],
      })
    })
    const models = await listByokModels(cfg, undefined, fetchMock as unknown as typeof fetch)
    expect(urlSeen).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models?key=demo-gemini-token',
    )
    expect(models).toEqual([
      { id: 'gemini-2.5-flash' },
      { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro' },
      { id: 'legacy-no-methods', name: 'Legacy' },
    ])
    expect(models.some((m) => m.id.includes('embedding'))).toBe(false)
  })

  it('classifies HTTP/CORS/invalid JSON/empty list errors and supports AbortSignal', async () => {
    for (const [status, kind] of [[401, 'auth'], [404, 'not_found'], [429, 'rate_limit']] as const) {
      const fetchMock = vi.fn(async () => makeFakeResponse(status, { error: { message: 'nope' } }))
      await expect(listByokModels(openAiCfg, undefined, fetchMock as unknown as typeof fetch)).rejects.toSatisfy(
        (err: unknown) => err instanceof ByokError && err.kind === kind && err.status === status,
      )
    }
    const network = vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    })
    await expect(listByokModels(openAiCfg, undefined, network as unknown as typeof fetch)).rejects.toSatisfy(
      (err: unknown) => err instanceof ByokError && err.kind === 'cors_or_network',
    )
    const badJson = vi.fn(async () => makeFakeResponse(200, 'not json at all'))
    await expect(listByokModels(openAiCfg, undefined, badJson as unknown as typeof fetch)).rejects.toSatisfy(
      (err: unknown) => err instanceof ByokError && err.kind === 'invalid_json',
    )
    const empty = vi.fn(async () => makeFakeResponse(200, { data: [] }))
    await expect(listByokModels(openAiCfg, undefined, empty as unknown as typeof fetch)).rejects.toSatisfy(
      (err: unknown) => err instanceof ByokError && err.kind === 'invalid_json',
    )
    const badShape = vi.fn(async () => makeFakeResponse(200, { nope: true }))
    await expect(listByokModels(openAiCfg, undefined, badShape as unknown as typeof fetch)).rejects.toSatisfy(
      (err: unknown) => err instanceof ByokError && err.kind === 'invalid_json',
    )
    const abortError = vi.fn(async () => {
      throw new DOMException('aborted', 'AbortError')
    })
    await expect(listByokModels(openAiCfg, undefined, abortError as unknown as typeof fetch)).rejects.toSatisfy(
      (err: unknown) => err instanceof ByokError && err.kind === 'abort',
    )
    const ac = new AbortController()
    let signalSeen: AbortSignal | undefined
    const signalMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      signalSeen = init?.signal ?? undefined
      return makeFakeResponse(200, { data: [{ id: 'ok' }] })
    })
    await listByokModels(openAiCfg, ac.signal, signalMock as unknown as typeof fetch)
    expect(signalSeen).toBe(ac.signal)
  })

  it('filterByokModels matches id/name/label case-insensitively and keeps the list on empty query', () => {
    const models = [
      { id: 'openai/gpt-4o-mini', name: 'GPT-4o Mini' },
      { id: 'anthropic/claude-3.5', label: 'Claude Sonnet' },
      { id: 'deepseek-chat' },
    ]
    expect(filterByokModels(models, '')).toBe(models)
    expect(filterByokModels(models, '   ')).toBe(models)
    expect(filterByokModels(models, 'GPT-4O').map((m) => m.id)).toEqual(['openai/gpt-4o-mini'])
    expect(filterByokModels(models, 'sonnet').map((m) => m.id)).toEqual(['anthropic/claude-3.5'])
    expect(filterByokModels(models, 'DEEPSEEK').map((m) => m.id)).toEqual(['deepseek-chat'])
    expect(filterByokModels(models, 'missing')).toEqual([])
  })
})
