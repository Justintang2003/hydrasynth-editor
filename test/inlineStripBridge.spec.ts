import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { StripCommand } from '../src/midi/maxBridge'

/** Stand-in for the browser WebSocket used by the Max jweb bridge. */
class FakeSocket {
  static CONNECTING = 0
  static OPEN = 1
  static CLOSING = 2
  static CLOSED = 3
  static instances: FakeSocket[] = []
  readyState = FakeSocket.CONNECTING
  sent: string[] = []
  onopen: (() => void) | null = null
  onclose: (() => void) | null = null
  onmessage: ((ev: { data: string }) => void) | null = null
  constructor(public url: string) {
    FakeSocket.instances.push(this)
  }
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

const stubWindow = (port: string) =>
  vi.stubGlobal('window', {
    location: { protocol: 'http:', hostname: '127.0.0.1', port, host: `127.0.0.1:${port}` },
    setTimeout,
    clearTimeout,
  } as unknown as Window)

describe('inline strip bridge protocol (Max jweb WebSocket)', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.stubGlobal('WebSocket', FakeSocket)
    FakeSocket.instances = []
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('delivers strip menu requests/commands to the editor listeners', async () => {
    stubWindow('4321')
    const bridge = await import('../src/midi/maxBridge')
    const seen: StripCommand[] = []
    const off = bridge.onStripCommand((m) => seen.push(m))

    const sock = FakeSocket.instances[0]
    expect(sock.url).toBe('ws://127.0.0.1:4321/midi')
    sock.open()

    sock.receive({ type: 'strip_menu_req', reqId: 7 })
    sock.receive({ type: 'strip_goto', bank: 1, patch: 12, force: 1 })
    sock.receive({ type: 'strip_step', dir: -1 })
    sock.receive({ type: 'strip_set', idx: 2, norm: 0.5 })
    sock.receive({ type: 'strip_categories_refresh' })
    sock.receive({ type: 'status', status: 'ready', port: 'Hydrasynth DR' })
    sock.receive({ type: 'strip_goto', bank: 9, patch: 999 }) // forwarded as-is; the editor validates ranges

    expect(seen.map((m) => m.type)).toEqual([
      'strip_menu_req', 'strip_goto', 'strip_step', 'strip_set', 'strip_categories_refresh', 'strip_goto',
    ])
    expect(seen[0].reqId).toBe(7)
    expect(seen[1]).toMatchObject({ bank: 1, patch: 12, force: 1 })
    expect(seen[2].dir).toBe(-1)
    expect(seen[3]).toMatchObject({ idx: 2, norm: 0.5 })

    off()
    sock.receive({ type: 'strip_menu_req', reqId: 8 })
    expect(seen).toHaveLength(6)
  })

  it('sends patch metadata snapshots, discard prompts and strip state as compact JSON frames', async () => {
    stubWindow('4321')
    const bridge = await import('../src/midi/maxBridge')
    bridge.onStripCommand(() => undefined) // opens the socket
    const sock = FakeSocket.instances[0]
    sock.open()

    const names = Array.from({ length: 128 }, (_, i) => (i === 0 ? 'Flutey Lead' : i === 5 ? 'Reese Bass' : ''))
    const categories = Array.from({ length: 128 }, (_, i) => (i === 0 ? 13 : i === 5 ? 2 : -1))
    const meta = {
      connected: true,
      loading: false,
      done: 1024,
      total: 1024,
      error: null,
      current: { bank: 1, patch: 11, name: 'Flutey Lead' },
      banks: [{ bank: 2, names, categories }],
    }
    bridge.sendStripMeta(meta, 9)
    bridge.sendStripMeta({ ...meta, loading: true, done: 16 })
    bridge.sendStripConfirm(4, 20)
    bridge.sendStripState('Flutey Lead', 'B012', ['Warmth'], [0.5])

    const sent = sock.sent.map((s) => JSON.parse(s))
    expect(sent[0]).toEqual({ type: 'strip_meta', ...meta, reqId: 9 })
    expect(sent[1]).toEqual({ type: 'strip_meta', ...meta, loading: true, done: 16 })
    expect(sent[2]).toEqual({ type: 'strip_confirm', bank: 4, patch: 20 })
    expect(sent[3]).toEqual({
      type: 'strip_state',
      patchName: 'Flutey Lead',
      slotLabel: 'B012',
      macroNames: ['Warmth'],
      norms: [0.5],
    })
  })

  it('stays silent in a plain browser (no Max bridge socket)', async () => {
    stubWindow('5179')
    const bridge = await import('../src/midi/maxBridge')
    const seen: StripCommand[] = []
    const off = bridge.onStripCommand((m) => seen.push(m))
    bridge.sendStripMeta({
      connected: false, loading: false, done: 0, total: 1024, error: null, current: null, banks: [],
    })
    bridge.sendStripConfirm(0, 1)
    bridge.sendStripState('P', 'A001', [], [])
    expect(FakeSocket.instances).toHaveLength(0)
    expect(seen).toHaveLength(0)
    off()
  })
})
