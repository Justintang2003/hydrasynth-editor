import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** Just enough of a browser WebSocket for the Max bridge module. */
class FakeWebSocket {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  readyState = FakeWebSocket.CONNECTING
  onopen: (() => void) | null = null
  onclose: (() => void) | null = null
  onmessage: ((ev: { data: string }) => void) | null = null
  readonly sent: string[] = []
  private openListeners: (() => void)[] = []
  constructor(readonly url: string) {}
  send(data: string) {
    this.sent.push(data)
  }
  addEventListener(type: string, listener: () => void) {
    if (type === 'open') this.openListeners.push(listener)
  }
  open() {
    this.readyState = FakeWebSocket.OPEN
    this.onopen?.()
    for (const l of this.openListeners.splice(0)) l()
  }
  message(obj: unknown) {
    this.onmessage?.({ data: JSON.stringify(obj) })
  }
}

const g = globalThis as unknown as { window?: unknown; WebSocket?: unknown }
let socket: FakeWebSocket | undefined

beforeEach(() => {
  vi.resetModules()
  socket = undefined
  g.window = {
    location: { protocol: 'http:', hostname: '127.0.0.1', port: '54321', host: '127.0.0.1:54321' },
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
  }
  g.WebSocket = class extends FakeWebSocket {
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

describe('Max CoreMIDI bridge status', () => {
  it('returns the port name the bridge reports (e.g. a Hydrasynth Deluxe)', async () => {
    const { requestMaxBridgeStatus } = await import('../src/midi/maxBridge')
    const pending = requestMaxBridgeStatus(1000)
    expect(socket?.url).toBe('ws://127.0.0.1:54321/midi')
    socket!.open()
    expect(socket!.sent).toContain(JSON.stringify({ type: 'status_req' }))
    socket!.message({ type: 'status', status: 'ready', port: 'Hydrasynth Deluxe' })
    await expect(pending).resolves.toBe('Hydrasynth Deluxe')
  })

  it('shows "Hydrasynth DR" when that is the connected Desktop port', async () => {
    const { requestMaxBridgeStatus } = await import('../src/midi/maxBridge')
    const pending = requestMaxBridgeStatus(1000)
    socket!.open()
    socket!.message({ type: 'status', status: 'ready', port: 'Hydrasynth DR' })
    await expect(pending).resolves.toBe('Hydrasynth DR')
  })

  it('falls back to the generic "Hydrasynth" when a ready bridge reports no port name', async () => {
    const { requestMaxBridgeStatus } = await import('../src/midi/maxBridge')
    const pending = requestMaxBridgeStatus(1000)
    socket!.open()
    socket!.message({ type: 'status', status: 'ready', port: '' })
    await expect(pending).resolves.toBe('Hydrasynth')
  })

  it('uses the generic fallback when the bridge was already ready without a port name', async () => {
    const { requestMaxBridgeStatus, onMaxBridgeStatus } = await import('../src/midi/maxBridge')
    onMaxBridgeStatus(() => undefined)
    socket!.open()
    socket!.message({ type: 'status', status: 'ready', port: '' })
    await expect(requestMaxBridgeStatus(1000)).resolves.toBe('Hydrasynth')
  })
})
