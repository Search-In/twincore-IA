/**
 * Platform event bus — CloudEvents 1.0 envelopes on canonical topics
 * tw.{tenant}.{workspace}.telemetry|lifecycle|alerts|sim|audit (FR-STO-003).
 * Demo-lite: in-process pub/sub with broker-console stats; compose profile: Kafka/Redpanda.
 */

import { ulid } from 'ulid';
import type { BusEvent } from '@twincore/shared';
import type { BusHandler, EventBus } from './context.js';

interface TopicStats {
  msgs: number;
  window: number[]; // publish timestamps (ms) inside the last minute
  last_at?: string;
}

export function createBus(): EventBus {
  const subs = new Map<string, Set<BusHandler>>(); // pattern → handlers
  const stats = new Map<string, TopicStats>();
  const ring = new Map<string, BusEvent[]>(); // topic → recent events
  const RING_MAX = 250;

  const matches = (pattern: string, topic: string): boolean => {
    if (pattern === '*' || pattern === topic) return true;
    const p = pattern.split('.');
    const t = topic.split('.');
    if (p.length !== t.length && !pattern.endsWith('.**')) return false;
    for (let i = 0; i < p.length; i++) {
      if (p[i] === '**') return true;
      if (p[i] !== '*' && p[i] !== t[i]) return false;
    }
    return p.length === t.length;
  };

  return {
    publish(topic, type, data) {
      const evt: BusEvent = {
        specversion: '1.0',
        id: ulid(),
        source: 'twincore/demo-host',
        type,
        time: new Date().toISOString(),
        datacontenttype: 'application/json',
        data: data as BusEvent['data'],
      };
      const st = stats.get(topic) ?? { msgs: 0, window: [] };
      st.msgs++;
      st.window.push(Date.now());
      st.last_at = evt.time;
      if (st.window.length > 5000) st.window.splice(0, st.window.length - 5000);
      stats.set(topic, st);
      const r = ring.get(topic) ?? [];
      r.push(evt);
      if (r.length > RING_MAX) r.splice(0, r.length - RING_MAX);
      ring.set(topic, r);
      for (const [pattern, handlers] of subs) {
        if (matches(pattern, topic)) for (const h of handlers) h(evt);
      }
      return evt;
    },
    subscribe(topicPattern, handler) {
      const set = subs.get(topicPattern) ?? new Set();
      set.add(handler);
      subs.set(topicPattern, set);
      return () => set.delete(handler);
    },
    topics() {
      const now = Date.now();
      return [...stats.entries()]
        .map(([topic, s]) => {
          s.window = s.window.filter((t) => now - t < 60_000);
          let subscribers = 0;
          for (const [pattern, handlers] of subs) if (matches(pattern, topic)) subscribers += handlers.size;
          return { topic, msgs: s.msgs, msgs_per_min: s.window.length, last_at: s.last_at, subscribers };
        })
        .sort((a, b) => a.topic.localeCompare(b.topic));
    },
    recent(topicPattern, limit) {
      const out: BusEvent[] = [];
      for (const [topic, events] of ring) {
        if (matches(topicPattern, topic)) out.push(...events);
      }
      return out.sort((a, b) => (a.time < b.time ? 1 : -1)).slice(0, limit);
    },
  };
}
