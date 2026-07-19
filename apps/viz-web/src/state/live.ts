/**
 * Live channel client: one WebSocket to /ws, channel fan-out to subscribers.
 * High-frequency surfaces (map, scenes, charts) subscribe on `liveBus` directly;
 * common snapshots (clock, data-mode, latest values) are exposed via zustand.
 * INV: no `new Date()` for platform time — use usePlatformClock (§10.4 clock rule).
 */

import { create } from 'zustand';
import type { ClockState, DataMode } from './types';

type Listener = (payload: unknown, tEmit: number) => void;

class LiveBus {
  private ws: WebSocket | null = null;
  private listeners = new Map<string, Set<Listener>>();
  private wanted = new Set<string>(['clock']);
  private retryMs = 1000;
  latency_ms = 0;
  connected = false;

  connect(): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    this.ws = new WebSocket(`${proto}://${location.host}/ws`);
    this.ws.onopen = () => {
      this.connected = true;
      this.retryMs = 1000;
      this.ws?.send(JSON.stringify({ subscribe: [...this.wanted] }));
      this.pingLoop();
      useLive.setState({ connected: true });
    };
    this.ws.onclose = () => {
      this.connected = false;
      useLive.setState({ connected: false });
      setTimeout(() => this.connect(), this.retryMs);
      this.retryMs = Math.min(this.retryMs * 2, 15000);
    };
    this.ws.onmessage = (ev) => {
      try {
        const { channel, t_emit, payload } = JSON.parse(ev.data as string);
        if (channel === 'pong') {
          this.latency_ms = Date.now() - (payload?.echo ?? Date.now());
          useLive.setState({ latency_ms: this.latency_ms });
          return;
        }
        const subs = this.listeners.get(channel);
        if (subs) for (const fn of subs) fn(payload, t_emit);
      } catch {
        /* malformed frame */
      }
    };
  }

  private pingLoop(): void {
    if (!this.connected) return;
    this.ws?.send(JSON.stringify({ ping: Date.now() }));
    setTimeout(() => this.pingLoop(), 10_000);
  }

  on(channel: string, fn: Listener): () => void {
    if (!this.listeners.has(channel)) this.listeners.set(channel, new Set());
    this.listeners.get(channel)!.add(fn);
    if (!this.wanted.has(channel)) {
      this.wanted.add(channel);
      if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ subscribe: [channel] }));
    }
    return () => this.listeners.get(channel)?.delete(fn);
  }
}

export const liveBus = new LiveBus();

interface LiveState {
  connected: boolean;
  latency_ms: number;
  clock: ClockState | null;
  dataMode: { overall: DataMode; breakdown: { layer: string; layer_id: string; data_mode: DataMode }[] } | null;
  alertsOpen: number;
}

export const useLive = create<LiveState>(() => ({
  connected: false,
  latency_ms: 0,
  clock: null,
  dataMode: null,
  alertsOpen: 0,
}));

let booted = false;
export function bootLive(): void {
  if (booted) return;
  booted = true;
  liveBus.connect();
  liveBus.on('clock', (payload) => useLive.setState({ clock: payload as ClockState }));
  liveBus.on('hello', (payload) => {
    const p = payload as { clock?: ClockState };
    if (p.clock) useLive.setState({ clock: p.clock });
  });
  refreshDataMode();
  setInterval(refreshDataMode, 15_000);
}

async function refreshDataMode(): Promise<void> {
  try {
    const res = await fetch('/api/v1/data-mode');
    if (res.ok) useLive.setState({ dataMode: await res.json() });
  } catch {
    /* server unreachable; banner shows reconnect state */
  }
}

/** Platform time in ms — LIVE wall time or replay cursor, driven by server clock frames. */
export function usePlatformClock(): { nowMs: number; clock: ClockState | null } {
  const clock = useLive((s) => s.clock);
  if (!clock) return { nowMs: Date.now(), clock: null };
  return { nowMs: Date.parse(clock.platform_time), clock };
}
