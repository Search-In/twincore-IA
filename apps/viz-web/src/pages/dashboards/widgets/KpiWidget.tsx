/**
 * KPI widget (FR-VIZ-030): reuses the shell KpiTile. Single binding → live
 * channel tile; multi-entity binding → client-side aggregate; options.source
 * shortcuts cover schedule-derived counts and platform-health sources.
 */

import { useEffect, useState } from 'react';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import type { DashboardWidget } from '@twincore/shared';
import { api } from '../../../api/client';
import { KpiTile } from '../../../components/KpiTile';
import { liveBus } from '../../../state/live';
import { useBindingValue } from './common';

export function KpiWidget({ widget }: { widget: DashboardWidget }): JSX.Element {
  const b = widget.binding;
  const source = widget.options?.source as string | undefined;
  if (b?.entity_id && b.channel && !b.entity_ids?.length) {
    return <KpiTile title={b.channel.replace(/_/g, ' ')} entity={b.entity_id} channel={b.channel} dataMode={widget.data_mode} />;
  }
  if (b?.entity_ids?.length && b.channel) return <AggregateKpi widget={widget} />;
  if (source === 'port-calls') return <PortCallsKpi widget={widget} />;
  if (source === 'bus-stats') return <BusStatsKpi />;
  return (
    <StatusIndicator type="pending">
      Source “{source ?? 'unbound'}” provisioning — bind an entity channel or wait for the ops slice.
    </StatusIndicator>
  );
}

function AggregateKpi({ widget }: { widget: DashboardWidget }): JSX.Element {
  const b = widget.binding!;
  const { value, unit, mode } = useBindingValue(b);
  const agg = b.agg ?? 'avg';
  // Binary occupancy channels report 0/100 % — summing percents gives a count.
  const isPctSum = agg === 'sum' && unit === '%';
  const display = value === null ? '—' : isPctSum ? value / 100 : value;
  return (
    <KpiTile
      title={`${agg} · ${b.entity_ids!.length} × ${(b.channel ?? '').replace(/_/g, ' ')}`}
      value={display}
      unit={isPctSum ? undefined : unit}
      dataMode={mode ?? widget.data_mode}
      precision={agg === 'sum' ? 0 : 2}
    />
  );
}

function PortCallsKpi({ widget }: { widget: DashboardWidget }): JSX.Element {
  const metric = (widget.options?.metric as string | undefined) ?? 'anchored';
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    api.get<{ items: { status: string }[] }>('/api/v1/port-calls?window_h=48').then((r) => setCount(r.items.filter((c) => c.status === metric).length)).catch(() => undefined);
    const off = liveBus.on('port-calls', (payload) => {
      const calls = (payload as { calls?: { status: string }[] }).calls ?? [];
      setCount(calls.filter((c) => c.status === metric).length);
    });
    return off;
  }, [metric]);
  return <KpiTile title={`${metric} calls`} value={count ?? '—'} dataMode="SIMULATED" precision={0} />;
}

function BusStatsKpi(): JSX.Element {
  const [rate, setRate] = useState<number | null>(null);
  useEffect(() => {
    const load = (): void => {
      api.get<{ items: { msgs_per_min: number }[] }>('/api/v1/dashboards/sources/broker-topics')
        .then((r) => setRate(r.items.reduce((s, t) => s + t.msgs_per_min, 0)))
        .catch(() => undefined);
    };
    load();
    const t = setInterval(load, 15_000);
    return () => clearInterval(t);
  }, []);
  return <KpiTile title="bus msgs/min" value={rate ?? '—'} dataMode="LIVE" precision={0} />;
}
