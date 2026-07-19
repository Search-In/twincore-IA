/**
 * Dashboard widget shared helpers (§9.6 FR-VIZ-030, D1-2).
 * Kind metadata for the builder, DATA_MODE chip, status/LOS colour maps and the
 * binding→value hook used by KPI and gauge widgets (multi-entity aggregation).
 */

import { useEffect, useState } from 'react';
import Badge from '@cloudscape-design/components/badge';
import type { DashboardWidget, WidgetKind } from '@twincore/shared';
import { api } from '../../../api/client';
import { liveBus } from '../../../state/live';
import type { DataMode, LivePoint } from '../../../state/types';

export const KIND_META: { kind: WidgetKind; label: string; description: string; defaultGrid: { w: number; h: number } }[] = [
  { kind: 'kpi', label: 'KPI tile', description: 'Latest value of one channel, or an aggregate across entities.', defaultGrid: { w: 1, h: 1 } },
  { kind: 'timeseries', label: 'Time series', description: 'uPlot chart over one or more entity channels, replay-coherent.', defaultGrid: { w: 2, h: 2 } },
  { kind: 'gauge', label: 'Gauge', description: 'Arc gauge with green/orange/red thresholds.', defaultGrid: { w: 1, h: 2 } },
  { kind: 'table', label: 'Table', description: 'Source-driven rows: port calls, corridor LOS, broker topics.', defaultGrid: { w: 2, h: 2 } },
  { kind: 'alert-list', label: 'Alert list', description: 'Open alerts from the rules engine, live-refreshed.', defaultGrid: { w: 2, h: 2 } },
  { kind: 'map-mini', label: 'Map mini', description: 'Port boundary, berths and live vessel dots.', defaultGrid: { w: 2, h: 2 } },
  { kind: 'scene-mini', label: 'Scene mini', description: 'Card linking into the Port Overview 3D scene.', defaultGrid: { w: 1, h: 1 } },
  { kind: 'markdown', label: 'Text', description: 'Narrative text block for runbooks and notes.', defaultGrid: { w: 2, h: 1 } },
  { kind: 'iframe', label: 'Grafana embed', description: 'Placeholder for an auth-proxied Grafana panel (compose profile).', defaultGrid: { w: 2, h: 2 } },
];

export function DataModeChip({ mode, assumptionIds }: { mode: DataMode; assumptionIds?: string[] }): JSX.Element {
  return (
    <>
      <Badge color={mode === 'LIVE' ? 'green' : mode === 'CACHED' ? 'blue' : 'severity-medium'}>{mode}</Badge>
      {assumptionIds?.map((a) => (
        <Badge key={a} color="grey">{a}</Badge>
      ))}
    </>
  );
}

export const CALL_STATUS_BADGE: Record<string, 'green' | 'blue' | 'grey' | 'severity-medium'> = {
  alongside: 'green', inbound: 'blue', anchored: 'severity-medium', announced: 'grey', departed: 'grey',
};

export const LOS_BADGE: Record<string, 'green' | 'severity-low' | 'severity-medium' | 'severity-high' | 'severity-critical' | 'grey'> = {
  A: 'green', B: 'green', C: 'severity-low', D: 'severity-medium', E: 'severity-high', F: 'severity-critical',
};

export function istTime(iso: string): string {
  return new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
}

/**
 * Resolve a widget binding to one number: single entity latest, or client-side
 * aggregation (sum/avg/min/max) across entity_ids. Live-updates from telemetry
 * WS frames; the reported mode degrades to SIMULATED unless every input is LIVE.
 */
export function useBindingValue(binding: DashboardWidget['binding']): { value: number | null; unit?: string; mode: DataMode } {
  const [points, setPoints] = useState<Map<string, LivePoint>>(new Map());
  const ids = binding?.entity_ids?.length ? binding.entity_ids : binding?.entity_id ? [binding.entity_id] : [];
  const channel = binding?.channel;
  const key = ids.join(',') + ':' + (channel ?? '');

  useEffect(() => {
    if (!ids.length || !channel) return;
    let cancelled = false;
    void Promise.all(
      ids.map((id) =>
        api.get<LivePoint>(`/api/v1/telemetry/latest?entity=${encodeURIComponent(id)}&channel=${encodeURIComponent(channel)}`).then(
          (p) => [id, p] as const,
          () => null,
        ),
      ),
    ).then((pairs) => {
      if (cancelled) return;
      setPoints(new Map(pairs.filter((p): p is readonly [string, LivePoint] => p !== null)));
    });
    const apply = (payload: unknown): void => {
      const pts = (payload as { points?: LivePoint[] }).points ?? [];
      const mine = pts.filter((p) => p.channel === channel && ids.includes(p.entity_id));
      if (!mine.length) return;
      setPoints((prev) => {
        const next = new Map(prev);
        for (const p of mine) next.set(p.entity_id, p);
        return next;
      });
    };
    const off1 = liveBus.on('telemetry', apply);
    const off2 = liveBus.on('telemetry-slow', apply);
    return () => {
      cancelled = true;
      off1();
      off2();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const vals = [...points.values()].map((p) => (typeof p.value === 'number' ? p.value : NaN)).filter((v) => !Number.isNaN(v));
  if (!vals.length) return { value: null, mode: 'SIMULATED' };
  const agg = binding?.agg ?? (vals.length > 1 ? 'avg' : 'raw');
  const value =
    agg === 'sum' ? vals.reduce((s, v) => s + v, 0)
    : agg === 'min' ? Math.min(...vals)
    : agg === 'max' ? Math.max(...vals)
    : agg === 'avg' ? vals.reduce((s, v) => s + v, 0) / vals.length
    : vals[0];
  const first = [...points.values()][0];
  const mode: DataMode = [...points.values()].every((p) => p.data_mode === 'LIVE') ? 'LIVE' : first.data_mode;
  return { value, unit: first.unit, mode };
}
