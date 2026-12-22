import { useRef } from 'react'
import { formatValue } from '../../params/display'
import { param } from '../../params/patch'
import { useEditor, useGesture } from '../store'

/**
 * Steps a choice-like param by dragging sideways (a step per 12 px) or the arrow keys while
 * focused -- for picking waves by looking at them. The mouse wheel is deliberately NOT handled:
 * scrolling over a waveform diagram should scroll the page, never change the wave by accident.
 */
export function Stepper({
  paramKey,
  showName,
  className,
  onContextMenu,
  children,
}: {
  paramKey: string
  showName?: boolean
  className?: string
  onContextMenu?: (e: React.MouseEvent) => void
  children: React.ReactNode
}) {
  const def = param(paramKey)
  const value = useEditor((s) => s.sync?.patch?.get(paramKey) ?? def.min)
  const set = useEditor((s) => s.set)
  const drag = useRef<{ x: number; start: number } | null>(null)
  const { beginGesture, endGesture } = useGesture()
  const go = (v: number) => set(paramKey, Math.max(def.min, Math.min(def.max, v)))
  return (
    <div
      className={`screen__stepper${className ? ` ${className}` : ''}`}
      role="slider"
      tabIndex={0}
      aria-label={`${def.labels[0] ?? paramKey}: drag sideways or use the arrow keys`}
      aria-valuemin={def.min}
      aria-valuemax={def.max}
      aria-valuenow={value}
      aria-valuetext={formatValue(def, value)}
      onContextMenu={onContextMenu}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        beginGesture()
        drag.current = { x: e.clientX, start: value }
      }}
      onPointerMove={(e) => drag.current && go(drag.current.start + Math.round((e.clientX - drag.current.x) / 12))}
      onPointerUp={() => {
        drag.current = null
        endGesture()
      }}
      onPointerCancel={() => {
        drag.current = null
        endGesture()
      }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') go(value + 1)
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') go(value - 1)
        else return
        e.preventDefault()
      }}
    >
      {children}
      {showName && <span className="screen__stepper-name">{formatValue(def, value)}</span>}
    </div>
  )
}
