// The plugin window (Max jweb) can be resized freely. The editor is laid out for a
// 1440 x 962 design area; `computeWindowFit` scales the whole UI (CSS zoom) so it grows and
// shrinks with the window and always fills it. Fixed-position popovers live inside that zoomed
// tree, so every viewport measurement they take goes through the helpers below
// (viewport px -> layout px inside the zoomed app).
import { isMaxJweb } from '../midi/maxBridge'

export const DESIGN_W = 1440
export const DESIGN_H = 962

let uiScale = 1

/** Current zoom factor of the app root (1 when window-fit is off). */
export const getUiScale = () => uiScale

export interface WindowFit {
  active: boolean
  scale: number
  /** Size of the zoomed root in its own (pre-zoom) CSS pixels. */
  width: number
  height: number
}

/** Window-fit is on inside the Max jweb host, or with `?fit` in the URL for previewing. */
export function fitEnabled(): boolean {
  if (typeof window === 'undefined') return false
  return isMaxJweb() || new URLSearchParams(window.location.search).has('fit')
}

export function computeWindowFit(): WindowFit {
  const vw = window.innerWidth
  const vh = window.innerHeight
  if (!fitEnabled() || vw < 50 || vh < 50) {
    uiScale = 1
    return { active: false, scale: 1, width: vw, height: vh }
  }
  // Fill the window: the tighter dimension decides the zoom factor; the other gets extra room.
  const raw = Math.min(vw / DESIGN_W, vh / DESIGN_H)
  const scale = Math.max(0.4, Math.min(3, raw))
  uiScale = scale
  return { active: true, scale, width: vw / scale, height: vh / scale }
}

/** Viewport rect (getBoundingClientRect) -> coordinates inside the zoomed app. */
export const toUiRect = (r: { left: number; top: number; right: number; bottom: number; width: number; height: number }) => ({
  left: r.left / uiScale,
  top: r.top / uiScale,
  right: r.right / uiScale,
  bottom: r.bottom / uiScale,
  width: r.width / uiScale,
  height: r.height / uiScale,
})

/** Visible viewport size in the zoomed app's own CSS pixels. */
export const uiViewport = () => ({
  width: window.innerWidth / uiScale,
  height: window.innerHeight / uiScale,
})

/** Viewport pointer position (clientX/clientY) -> coordinates inside the zoomed app. */
export const toUiPoint = (x: number, y: number) => ({ x: x / uiScale, y: y / uiScale })
