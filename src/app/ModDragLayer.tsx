import { useSyncExternalStore } from 'react'
import { getModArmed, getModDrag, labelPosition, subscribeModArmed, subscribeModDrag } from './modDrag'

/** Dashed drag line + label shown while ⌘-dragging (or Mod-mode dragging) a modulation source
 *  onto a control; also shows a short hint while the Mod button is armed with no drag yet. */
export function ModDragLayer() {
  const drag = useSyncExternalStore(subscribeModDrag, getModDrag)
  const armed = useSyncExternalStore(subscribeModArmed, getModArmed)
  if (!drag) {
    if (!armed) return null
    return (
      <div className="mod-arm-hint" role="status">
        <strong>Mod</strong> drag or click a highlighted source onto a knob · Esc to cancel
      </div>
    )
  }
  const { from, to, hover, blocked, source } = drag
  const dx = to.x - from.x
  const dy = to.y - from.y
  const bend = Math.max(40, Math.min(160, Math.abs(dx) * 0.45))
  const c1x = from.x + (dx >= 0 ? bend : -bend)
  const c2x = to.x - (dx >= 0 ? bend : -bend)
  const c1y = from.y + (Math.abs(dx) < 30 ? dy * 0.4 : 0)
  const c2y = to.y - (Math.abs(dx) < 30 ? dy * 0.4 : 0)
  const d = `M ${from.x.toFixed(1)} ${from.y.toFixed(1)} C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${to.x.toFixed(1)} ${to.y.toFixed(1)}`
  const tone = hover ? (hover.status === 'ok' ? 'is-ok' : 'is-bad') : ''
  const text = hover ? hover.text : blocked ? blocked : drag.picking ? `${source.label} → click a target · Esc to cancel` : `${source.label} →`
  const pos = labelPosition(to, text)
  return (
    <div className="mod-drag-layer" aria-hidden="true">
      <svg className="mod-drag-svg">
        <path d={d} className={`mod-drag-line ${tone}`} />
        <circle cx={from.x} cy={from.y} r="4" className="mod-drag-start" />
        <circle cx={to.x} cy={to.y} r="5" className={`mod-drag-cursor ${tone}`} />
      </svg>
      <div className={`mod-drag-label ${tone}`} style={{ left: pos.left, top: pos.top }}>
        {text}
      </div>
    </div>
  )
}
