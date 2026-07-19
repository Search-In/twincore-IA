/**
 * Simulation Clock service (§10.4) — single source of platform time.
 * LIVE: wall clock. REPLAY/SIM: cursor advances at `speed×` from an anchor.
 */

import type { ClockMode, SimClock } from './context.js';

export function createClock(): SimClock {
  let state: ClockMode = { mode: 'LIVE' };
  const listeners = new Set<(s: ClockMode) => void>();

  const nowMs = (): number => {
    if (state.mode === 'LIVE') return Date.now();
    const s = state;
    if (s.paused && s.paused_at_ms !== undefined) return s.paused_at_ms;
    const elapsed = (Date.now() - s.anchor_wall_ms) * s.speed;
    const t = s.from_ms + elapsed;
    if (t >= s.to_ms) {
      // loop replay windows so demo screens never freeze at the end of a window
      const span = Math.max(s.to_ms - s.from_ms, 1);
      return s.from_ms + ((t - s.from_ms) % span);
    }
    return t;
  };

  return {
    state: () => state,
    nowMs,
    set(next) {
      state = next;
      for (const fn of listeners) fn(state);
    },
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
