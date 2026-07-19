/**
 * Source-driven table widget (FR-VIZ-030): 'port-calls' (schedule window),
 * 'corridor-los' (12 corridor segments from /dashboards/sources/corridor-los)
 * or 'broker-topics' (bus stats). Entity cells cross-select into the twin card.
 */

import { useEffect, useState } from 'react';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Link from '@cloudscape-design/components/link';
import Table from '@cloudscape-design/components/table';
import type { DashboardWidget } from '@twincore/shared';
import { api } from '../../../api/client';
import { liveBus } from '../../../state/live';
import { useSelection } from '../../../state/session';
import { CALL_STATUS_BADGE, LOS_BADGE, istTime } from './common';

interface CallRow { call_id: string; call_ref: string; vessel: string; vessel_id: string; berth: string; berth_id: string; etb: string; status: string }
interface LosRow { segment: string; name: string; avg_speed: number | null; los_class: string | null; flow: number | null }
interface TopicRow { topic: string; msgs: number; msgs_per_min: number; subscribers: number }

const empty = (msg: string): JSX.Element => (
  <Box textAlign="center" color="text-body-secondary" padding="m">{msg}</Box>
);

export function TableWidget({ widget }: { widget: DashboardWidget }): JSX.Element {
  const source = (widget.options?.source as string | undefined) ?? 'port-calls';
  if (source === 'port-calls') return <PortCallsTable />;
  if (source === 'corridor-los') return <CorridorLosTable />;
  if (source === 'broker-topics') return <BrokerTopicsTable />;
  return empty(`Unknown table source “${source}” — supported: port-calls, corridor-los, broker-topics.`);
}

function PortCallsTable(): JSX.Element {
  const [rows, setRows] = useState<CallRow[]>([]);
  const [loading, setLoading] = useState(true);
  const select = useSelection((s) => s.select);
  useEffect(() => {
    const load = (): void => {
      api.get<{ items: CallRow[] }>('/api/v1/port-calls?window_h=48').then((r) => { setRows(r.items); setLoading(false); }).catch(() => setLoading(false));
    };
    load();
    return liveBus.on('port-calls', load);
  }, []);
  return (
    <Table
      variant="embedded"
      loading={loading}
      items={rows.filter((r) => r.status !== 'departed').slice(0, 8)}
      trackBy="call_id"
      columnDefinitions={[
        { id: 'ref', header: 'Call', cell: (c) => c.call_ref },
        { id: 'vessel', header: 'Vessel', cell: (c) => <Link onFollow={() => select(c.vessel_id)}>{c.vessel}</Link> },
        { id: 'berth', header: 'Berth', cell: (c) => <Link onFollow={() => select(c.berth_id)}>{c.berth}</Link> },
        { id: 'etb', header: 'ETB (IST)', cell: (c) => istTime(c.etb) },
        { id: 'status', header: 'Status', cell: (c) => <Badge color={CALL_STATUS_BADGE[c.status] ?? 'grey'}>{c.status}</Badge> },
      ]}
      empty={empty('No calls in the ±24 h window — widen the schedule window on the Port Calls page.')}
    />
  );
}

function CorridorLosTable(): JSX.Element {
  const [rows, setRows] = useState<LosRow[]>([]);
  const [loading, setLoading] = useState(true);
  const select = useSelection((s) => s.select);
  useEffect(() => {
    const load = (): void => {
      api.get<{ items: LosRow[] }>('/api/v1/dashboards/sources/corridor-los').then((r) => { setRows(r.items); setLoading(false); }).catch(() => setLoading(false));
    };
    load();
    return liveBus.on('telemetry-slow', load); // corridor channels tick on the slow loop
  }, []);
  return (
    <Table
      variant="embedded"
      loading={loading}
      items={rows}
      trackBy="segment"
      columnDefinitions={[
        { id: 'seg', header: 'Segment', cell: (r) => <Link onFollow={() => select(r.segment)}>{r.name}</Link> },
        { id: 'speed', header: 'Speed (km/h)', cell: (r) => (r.avg_speed === null ? '—' : r.avg_speed.toLocaleString('en-IN', { maximumFractionDigits: 1 })) },
        { id: 'los', header: 'LOS', cell: (r) => (r.los_class ? <Badge color={LOS_BADGE[r.los_class] ?? 'grey'}>{r.los_class}</Badge> : '—') },
        { id: 'flow', header: 'Flow (veh/h)', cell: (r) => (r.flow === null ? '—' : r.flow.toLocaleString('en-IN')) },
      ]}
      empty={empty('No corridor telemetry yet — the slow simulator tick fills this within 10 s.')}
    />
  );
}

function BrokerTopicsTable(): JSX.Element {
  const [rows, setRows] = useState<TopicRow[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const load = (): void => {
      api.get<{ items: TopicRow[] }>('/api/v1/dashboards/sources/broker-topics').then((r) => { setRows(r.items); setLoading(false); }).catch(() => setLoading(false));
    };
    load();
    const t = setInterval(load, 15_000);
    return () => clearInterval(t);
  }, []);
  return (
    <Table
      variant="embedded"
      loading={loading}
      items={rows.slice(0, 8)}
      trackBy="topic"
      columnDefinitions={[
        { id: 'topic', header: 'Topic', cell: (r) => <span className="twc-mono">{r.topic}</span> },
        { id: 'rate', header: 'msgs/min', cell: (r) => r.msgs_per_min.toLocaleString('en-IN') },
        { id: 'total', header: 'Total', cell: (r) => r.msgs.toLocaleString('en-IN') },
        { id: 'subs', header: 'Subs', cell: (r) => r.subscribers },
      ]}
      empty={empty('No bus traffic yet — simulators publish within a few seconds of boot.')}
    />
  );
}
