import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { isMaxJweb } from '../midi/maxBridge'
import {
  getMidiRouterSnapshot,
  setMidiRouterPortEnabled,
  setMidiRouterThru,
  subscribeMidiRouter,
} from '../midi/midiRouter'

/**
 * Browser-only MIDI routing popover: forwards selected external MIDI controllers
 * directly to the connected Hydrasynth (plus drives live modulation animations).
 */
export function MidiRouterMenu() {
  if (isMaxJweb()) return null
  return <MidiRouterMenuInner />
}

function MidiRouterMenuInner() {
  const snap = useSyncExternalStore(subscribeMidiRouter, getMidiRouterSnapshot, getMidiRouterSnapshot)
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const externalPorts = snap.ports.filter((p) => !p.isSynth)
  const externalEnabledCount = externalPorts.filter((p) => p.enabled).length

  return (
    <div className="midi-router-wrap" ref={wrapRef}>
      <button
        type="button"
        className={`midi-router-btn${open ? ' is-open' : ''}${snap.connected && snap.thruEnabled && externalEnabledCount > 0 ? ' is-armed' : ''}`}
        aria-expanded={open}
        title="Route external MIDI controllers directly to Hydrasynth (standalone browser mode)"
        onClick={() => setOpen((v) => !v)}
      >
        <span className={`midi-router-led${snap.anyActive ? ' is-lit' : ''}`} aria-hidden="true" />
        <span>MIDI Route{snap.connected ? ` (${externalEnabledCount}/${externalPorts.length})` : ''}</span>
      </button>

      {open && (
        <div className="midi-router-pop" role="dialog" aria-label="MIDI Routing">
          <div className="midi-router-head">
            <span className="midi-router-title">MIDI Routing <span className="midi-router-badge">MPE · PolyAT</span></span>
            <label className="midi-router-thru">
              <input
                type="checkbox"
                checked={snap.thruEnabled}
                onChange={(e) => setMidiRouterThru(e.target.checked)}
              />
              <span>Thru → Synth</span>
            </label>
          </div>

          {!snap.connected ? (
            <div className="midi-router-empty">
              Connect Hydrasynth first to enable MIDI routing.
            </div>
          ) : snap.ports.length === 0 ? (
            <div className="midi-router-empty">
              No MIDI input ports detected.
            </div>
          ) : (
            <ul className="midi-router-list">
              {snap.ports.map((p) => (
                <li key={p.id} className="midi-router-item">
                  <label className="midi-router-item__label">
                    <input
                      type="checkbox"
                      checked={p.enabled}
                      onChange={(e) => setMidiRouterPortEnabled(p.name, e.target.checked, p.isSynth)}
                    />
                    <span className={`midi-router-led${p.active ? ' is-lit' : ''}`} aria-hidden="true" />
                    <span className="midi-router-item__name" title={p.name}>{p.name}</span>
                    {p.isSynth && (
                      <span className="midi-router-badge" title="Drives UI visuals only; never forwarded back to prevent MIDI feedback loop">
                        No Thru
                      </span>
                    )}
                  </label>
                </li>
              ))}
            </ul>
          )}

          <div className="midi-router-foot">
            Verbatim multi-channel pass-through (MPE Ch 1–16, PolyAT, Channel AT, Pitch Bend, CC 74 / Slide, RPN 6). External ports start off and remember your last selection.
          </div>
        </div>
      )}
    </div>
  )
}
