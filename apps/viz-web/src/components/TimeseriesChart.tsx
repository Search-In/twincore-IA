/**
 * Time-series chart (uPlot) — the standard telemetry chart used across dashboards,
 * twin surfaces and scenario compare. Dense, fast, dark/light aware, replay-coherent
 * (windows derive from the platform clock, never the wall clock).
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import Box from '@cloudscape-design/components/box';
import Spinner from '@cloudscape-design/components/spinner';
import { api } from '../api/client';
import { liveBus, usePlatformClock } from '../state/live';
import { useSession } from '../state/session';
import type { LivePoint } from '../state/types';

export interface SeriesSpec {
  entity: string;
  channel: string;
  label?: string;
  color?: string;
}

const PALETTE = ['#0972d3', '#037f0c', '#ff9900', '#d13212', '#7d2e68', '#0d7d87'];

interface BatchResponse {
  from: string;
  to: string;
  series: { entity_id: string; channel: string; unit: string; points: { ts: string; value: number }[] }[];
}

export function TimeseriesChart({
  series,
  windowS = 24 * 3600,
  height = 220,
  live = true,
  agg,
}: {
  series: SeriesSpec[];
  windowS?: number;
  height?: number;
  live?: boolean;
  agg?: 'avg' | 'min' | 'max';
}): JSX.Element {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const plotRef = useRef<uPlot | null>(null);
  const dataRef = useRef<number[][]>([]);
  const [loading, setLoading] = useState(true);
  const [unit, setUnit] = useState('');
  const dark = useSession((s) => s.dark);
  const { clock } = usePlatformClock();
  const clockMode = clock?.mode ?? 'LIVE';
  const specKey = useMemo(() => JSON.stringify(series.map((s) => `${s.entity}:${s.channel}`)) + windowS + clockMode, [series, windowS, clockMode]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    async function load(): Promise<void> {
      const res = await api.post<BatchResponse>('/api/v1/telemetry/history/batch', {
        series: series.map((s) => ({ entity: s.entity, channel: s.channel })),
        from: new Date((clock ? Date.parse(clock.platform_time) : Date.now()) - windowS * 1000).toISOString(),
        to: clock ? clock.platform_time : new Date().toISOString(),
        step_s: Math.max(30, Math.round(windowS / 400)),
        agg,
      });
      if (cancelled || !rootRef.current) return;
      setUnit(res.series[0]?.unit ?? '');
      const xs = res.series[0]?.points.map((p) => Date.parse(p.ts) / 1000) ?? [];
      const data: number[][] = [xs, ...res.series.map((s) => s.points.map((p) => p.value))];
      dataRef.current = data;
      renderPlot(data);
      setLoading(false);
    }
    void load();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [specKey, dark]);

  // Live append: cheap in-place update from WS telemetry frames.
  useEffect(() => {
    if (!live) return;
    const apply = (payload: unknown): void => {
      const pts = (payload as { points?: LivePoint[] }).points ?? [];
      let dirty = false;
      for (const p of pts) {
        const idx = series.findIndex((s) => s.entity === p.entity_id && s.channel === p.channel);
        if (idx < 0 || typeof p.value !== 'number') continue;
        const data = dataRef.current;
        if (!data.length) continue;
        const t = Date.parse(p.ts) / 1000;
        if (t <= data[0][data[0].length - 1]) continue;
        data[0].push(t);
        for (let s = 1; s < data.length; s++) data[s].push(s === idx + 1 ? p.value : data[s][data[s].length - 1]);
        const cutoff = t - windowS;
        while (data[0].length > 2 && data[0][0] < cutoff) for (const col of data) col.shift();
        dirty = true;
      }
      if (dirty && plotRef.current) plotRef.current.setData(dataRef.current as uPlot.AlignedData);
    };
    const off1 = liveBus.on('telemetry', apply);
    const off2 = liveBus.on('telemetry-slow', apply);
    return () => {
      off1();
      off2();
    };
  }, [live, series, windowS]);

  function renderPlot(data: number[][]): void {
    plotRef.current?.destroy();
    if (!rootRef.current) return;
    const axisColor = dark ? '#a4a4ad' : '#5f6b7a';
    const gridColor = dark ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.08)';
    const opts: uPlot.Options = {
      width: rootRef.current.clientWidth || 600,
      height,
      cursor: { points: { size: 6 } },
      legend: { show: series.length > 1 },
      scales: { x: { time: true } },
      axes: [
        { stroke: axisColor, grid: { stroke: gridColor }, ticks: { stroke: gridColor } },
        { stroke: axisColor, grid: { stroke: gridColor }, ticks: { stroke: gridColor }, size: 56 },
      ],
      series: [
        {},
        ...series.map((s, i) => ({
          label: s.label ?? `${s.entity.split('-').pop()} ${s.channel}`,
          stroke: s.color ?? PALETTE[i % PALETTE.length],
          width: 1.6,
          points: { show: false },
        })),
      ],
    };
    plotRef.current = new uPlot(opts, data as uPlot.AlignedData, rootRef.current);
  }

  useEffect(() => {
    const onResize = (): void => {
      if (plotRef.current && rootRef.current) plotRef.current.setSize({ width: rootRef.current.clientWidth, height });
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      plotRef.current?.destroy();
      plotRef.current = null;
    };
  }, [height]);

  return (
    <div>
      {loading ? (
        <Box textAlign="center" padding="l">
          <Spinner />
        </Box>
      ) : null}
      <div ref={rootRef} style={{ width: '100%', minHeight: loading ? 0 : height }} />
      {unit && unit !== '1' && !loading ? (
        <Box fontSize="body-s" color="text-body-secondary" padding={{ top: 'xxs' }}>
          unit: {unit}
        </Box>
      ) : null}
    </div>
  );
}
