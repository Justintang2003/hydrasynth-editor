import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

class FakeSocket {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  readyState = FakeSocket.CONNECTING
  sent: string[] = []
  onopen: (() => void) | null = null
  onclose: (() => void) | null = null
  onmessage: ((ev: { data: string }) => void) | null = null
  constructor(public url: string) {}
  send(data: string) {
    this.sent.push(data)
  }
  open() {
    this.readyState = FakeSocket.OPEN
    this.onopen?.()
  }
  receive(obj: unknown) {
    this.onmessage?.({ data: JSON.stringify(obj) })
  }
}

const g = globalThis as unknown as { window?: unknown; WebSocket?: unknown }
let socket: FakeSocket | undefined

beforeEach(() => {
  vi.resetModules()
  socket = undefined
  g.window = {
    location: { protocol: 'http:', hostname: '127.0.0.1', port: '43210', host: '127.0.0.1:43210' },
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
  }
  g.WebSocket = class extends FakeSocket {
    constructor(url: string) {
      super(url)
      socket = this
    }
  }
})

afterEach(() => {
  delete g.window
  delete g.WebSocket
})

describe('persistent patch metadata cache bridge', () => {
  it('requests the disk cache on connect and delivers it to listeners', async () => {
    const bridge = await import('../src/midi/maxBridge')
    const seen: unknown[] = []
    bridge.onPatchMetaCache((data) => seen.push(data))
    socket!.open()
    // Request is sent once the socket opens; duplicates are avoided.
    const requests = socket!.sent.map((s) => JSON.parse(s)).filter((m) => m.type === 'meta_cache_req')
    expect(requests).toHaveLength(1)
    const cache = {
      v: 1,
      banks: { '0': { names: Array(128).fill(''), cats: '.'.repeat(128) } },
    }
    socket!.receive({ type: 'meta_cache', data: cache })
    expect(seen).toEqual([cache])
  })

  it('sends throttled meta_cache_save frames over the bridge', async () => {
    const bridge = await import('../src/midi/maxBridge')
    bridge.onPatchMetaCache(() => undefined)
    socket!.open()
    const cache = {
      v: 1 as const,
      banks: { '0': { names: Array(128).fill(''), cats: '.'.repeat(128) } },
    }
    bridge.sendPatchMetaCache(cache)
    // Throttled until the timer fires.
    expect(socket!.sent.some((s) => s.includes('meta_cache_save'))).toBe(false)
    await new Promise((r) => setTimeout(r, 350))
    const saves = socket!.sent.map((s) => JSON.parse(s)).filter((m) => m.type === 'meta_cache_save')
    expect(saves).toHaveLength(1)
    expect(saves[0].data).toEqual(cache)
  })
})
