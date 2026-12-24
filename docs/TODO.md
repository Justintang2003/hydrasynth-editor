# TODO — Modulation & Real-Time Visualization

Items identified during the LFO / ENV audit — all Medium and Nice to Have items are implemented:

## Medium Priority (done)

- [x] **LFO `One-Shot = Step` (value `2`) semantics**
  - `Step` mode now advances one step of the Step wave per trigger and holds that step value; free-running Step mode advances one step per cycle.
- [x] **ENV `Legato` / `Loop` / `Reset` / `Trig Source 1–4`**
  - Implemented legato retrigger suppression, Reset (start attack from 0 vs current level), Loop count (Off / 2–50 / Inf), and Trigger Sources (Note On, LFO 1–5, Sustain; Ribbon / Mod In remain untracked).
- [x] **Filter built-in modulation nesting**
  - `filter{f}env1amount`, `filter{f}lfo1amount`, and `filter{f}keytrack` now read live-modulated values from Macro / Matrix routes.
- [x] **ENV playhead dot along the curve**
  - Envelope graph now draws a vertical time-axis playhead and glowing dot moving along the curve, matching `LfoGraph`.

## Nice to Have (done)

- [x] **Sync Ableton Live project BPM**
  - Max for Live now observes `live_set tempo` (via `live.path` / `live.observer`) and forwards it through the Node bridge (`live_tempo` -> `tempo` WebSocket frame) to the editor.
  - `shapes.ts` uses a live `getDrawBpm()` / `setDrawBpm()` tempo for BPM-synced ENV/LFO times, and `liveMod.ts` uses the same tempo for synced LFO / ENV timing. The web build keeps the 120 BPM default.
- [x] **Regression unit tests for `liveMod.ts`**
  - Added `test/liveMod.spec.ts` covering multi-pass chained modulation (`Macro → Matrix → Matrix → Target`), LFO `Trig Sync` (`Poly` / `Single` / `Off`), `Delay` / `Fade In`, `One-Shot` return to initial value, `One-Shot = Step`, `Quantize`, `Step` `smooth`, live-modulated `lfoSpec()`, ENV `quantize` and `atkcurve` / `deccurve` / `relcurve`, and forwarded transport BPM.
