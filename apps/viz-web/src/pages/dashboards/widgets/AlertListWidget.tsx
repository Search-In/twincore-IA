/**
 * Alert-list widget (FR-VIZ-030): open alerts from the rules engine with
 * live refresh on the 'alerts' channel. The alerts API belongs to the Rules
 * slice — a 404 renders an honest provisioning state instead of an error.
 */

import { useEffect, useState } from 'react';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Spinner from '@cloudscape-design/components/spinner';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { ApiError, api } from '../../../api/client';
import { liveBus } from '../../../state/live';
import { useSelection } from '../../../state/session';
import { istTime } from './common';

interface AlertRow {
  alert_id: string;
  severity: string;
  title: string;
  entity_id?: string;
  raised_at: string;
  state: string;
}

const SEV_BADGE: Record<string, 'severity-critical' | 'severity-high' | 'severity-medium' | 'severity-low' | 'severity-neutral'> = {
  critical: 'severity-critical', high: 'severity-high', medium: 'severity-medium', low: 'severity-low', info: 'severity-neutral',
};

export function AlertListWidget(): JSX.Element {
  const [rows, setRows] = useState<AlertRow[] | null>(null);
  const [provisioning, setProvisioning] = useState(false);
  const select = useSelection((s) => s.select);

  useEffect(() => {
    const load = (): void => {
      api.get<{ items?: AlertRow[] } | AlertRow[]>('/api/v1/alerts?state=open&limit=10')
        .then((r) => setRows(Array.isArray(r) ? r : (r.items ?? [])))
        .catch((e: unknown) => {
          if (e instanceof ApiError && e.statusCode === 404) setProvisioning(true);
          else setRows([]);
        });
    };
    load();
    return liveBus.on('alerts', load);
  }, []);

  if (provisioning) return <StatusIndicator type="pending">Alerts service provisioning — the Rules slice mounts /api/v1/alerts.</StatusIndicator>;
  if (rows === null) return <Box textAlign="center" padding="m"><Spinner /></Box>;
  if (!rows.length) {
    return (
      <Box textAlign="center" color="text-body-secondary" padding="m">
        No open alerts — rules fire on threshold, rate-of-change and spatial conditions.
      </Box>
    );
  }
  return (
    <SpaceBetween size="xs">
      {rows.slice(0, 10).map((a) => (
        <div key={a.alert_id} style={{ display: 'flex', gap: 8, alignItems: 'baseline' }}>
          <Badge color={SEV_BADGE[a.severity] ?? 'severity-neutral'}>{a.severity}</Badge>
          <Box variant="span">
            {a.entity_id ? <Link onFollow={() => select(a.entity_id ?? null)}>{a.title}</Link> : a.title}
          </Box>
          <Box variant="span" color="text-body-secondary" fontSize="body-s">{istTime(a.raised_at)}</Box>
        </div>
      ))}
    </SpaceBetween>
  );
}
