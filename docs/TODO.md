# TODO — Modulation & Real-Time Visualization

Pending items identified during the LFO / ENV audit (items 1–4 and all Medium Priority items already implemented):

## Medium Priority (done)

- [x] **LFO `One-Shot = Step` (value `2`) semantics**
  - `Step` mode now advances one step of the Step wave per trigger and holds that step value; free-running Step mode advances one step per cycle.
- [x] **ENV `Legato` / `Loop` / `Reset` / `Trig Source 1–4`**
  - Implemented legato retrigger suppression, Reset (start attack from 0 vs current level), Loop count (Off / 2–50 / Inf), and Trigger Sources (Note On, LFO 1–5, Sustain; Ribbon / Mod In remain untracked).
- [x] **Filter built-in modulation nesting**
  - `filter{f}env1amount`, `filter{f}lfo1amount`, and `filter{f}keytrack` now read live-modulated values from Macro / Matrix routes.
- [x] **ENV playhead dot along the curve**
  - Envelope graph now draws a vertical time-axis playhead and glowing dot moving along the curve, matching `LfoGraph`.

## Nice to Have

- [ ] **Sync Ableton Live project BPM**
  - Replace hardcoded `BPM = 120` in `src/app/liveMod.ts` and `src/ui/shapes.ts` with live transport tempo forwarded from the Max for Live bridge when running in Live.
- [ ] **Regression unit tests for `liveMod.ts`**
  - Cover multi-pass chained modulation (`Macro → Matrix → Matrix → Target`, higher-slot-to-lower-slot).
  - Cover LFO `Trig Sync` (`Poly` / `Single` / `Off`), `Delay` / `Fade In`, `One-Shot` return to initial value, `Quantize`, `Step` `smooth`, and live-modulated `lfoSpec()`.
  - Cover ENV `quantize` and `atkcurve` / `deccurve` / `relcurve`.
