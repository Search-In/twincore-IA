/**
 * Platform Health (FR-OPS-003, §14) — service readiness tiles + SLO KPIs
 * (API p95 vs <300 ms NFR, edge→UI latency vs <2 s NFR, WS clients, entities).
 * Auto-refreshes every 10 s from the self-metrics surface.
 */

import { useCallback, useEffect, useState } from 'react';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { api } from '../../api/client';
import { KpiTile } from '../../components/KpiTile';
import { useLive } from '../../state/live';

interface HealthResponse {
  services: { name: string; ok: boolean }[];
  metrics: {
    api_p95_ms: number;
    api_p95_target_ms: number;
    requests_total: number;
    ws_clients: number;
    bus_topics: number;
    entities: number;
    audit_len: number;
    uptime_s: number;
  };
}

function fmtUptime(s: number): string {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h} h ${m} min` : `${m} min ${s % 60} s`;
}

export default function HealthPage(): JSX.Element {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [error, setError] = useState('');
  const latencyMs = useLive((s) => s.latency_ms);
  const connected = useLive((s) => s.connected);

  const load = useCallback(() => {
    api.get<HealthResponse>('/api/v1/ops/health')
      .then((h) => {
        setHealth(h);
        setError('');
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 10_000);
    return () => clearInterval(t);
  }, [load]);

  const m = health?.metrics;

  return (
    <ContentLayout
      header={
        <Header variant="h1" description="Live readiness and SLO posture of the demo host. Compose profile: Prometheus scrapes every service and Grafana renders the provisioned Platform Health dashboard." actions={<Button iconName="refresh" onClick={load}>Refresh</Button>}>
          Platform Health
        </Header>
      }
    >
      <SpaceBetween size="l">
        {error ? <StatusIndicator type="error">{error}</StatusIndicator> : null}

        <Container header={<Header variant="h2" description="Non-functional targets from §20, measured on this host — not claimed, shown.">SLO snapshot</Header>}>
          <ColumnLayout columns={4} variant="text-grid">
            <div>
              <KpiTile title="API p95 (reads)" value={m ? Math.round(m.api_p95_ms * 10) / 10 : '—'} unit="ms" dataMode="LIVE" precision={1} />
              {m ? (
                m.api_p95_ms < m.api_p95_target_ms ? (
                  <StatusIndicator type="success">within NFR target &lt; {m.api_p95_target_ms} ms</StatusIndicator>
                ) : (
                  <StatusIndicator type="warning">above NFR target {m.api_p95_target_ms} ms</StatusIndicator>
                )
              ) : null}
            </div>
            <div>
              <KpiTile title="Edge→UI latency (WS ping)" value={connected ? latencyMs : '—'} unit="ms" dataMode="LIVE" precision={0} />
              {connected ? (
                latencyMs < 2000 ? (
                  <StatusIndicator type="success">within NFR target &lt; 2 s</StatusIndicator>
                ) : (
                  <StatusIndicator type="warning">above NFR target 2 s</StatusIndicator>
                )
              ) : (
                <StatusIndicator type="pending">websocket reconnecting</StatusIndicator>
              )}
            </div>
            <KpiTile title="WebSocket clients" value={m?.ws_clients ?? '—'} dataMode="LIVE" precision={0} />
            <KpiTile title="Registered entities" value={m?.entities ?? '—'} dataMode="LIVE" precision={0} />
          </ColumnLayout>
        </Container>

        <Container header={<Header variant="h2" counter={health ? `(${health.services.length})` : undefined}>Service readiness</Header>}>
          <ColumnLayout columns={4} variant="text-grid">
            {(health?.services ?? []).map((s) => (
              <div key={s.name}>
                {s.ok ? <StatusIndicator type="success">{s.name}</StatusIndicator> : <StatusIndicator type="error">{s.name}</StatusIndicator>}
                <Box variant="small" color="text-body-secondary">{s.ok ? 'serving' : 'not ready'}</Box>
              </div>
            ))}
          </ColumnLayout>
        </Container>

        <Container header={<Header variant="h2">Runtime counters</Header>}>
          <KeyValuePairs
            columns={4}
            items={[
              { label: 'HTTP requests served', value: (m?.requests_total ?? 0).toLocaleString('en-IN') },
              { label: 'Bus topics active', value: (m?.bus_topics ?? 0).toLocaleString('en-IN') },
              { label: 'Audit ledger length', value: (m?.audit_len ?? 0).toLocaleString('en-IN') },
              { label: 'Uptime', value: m ? fmtUptime(m.uptime_s) : '—' },
            ]}
          />
          <Box padding={{ top: 's' }}>
            <Badge color="grey">auto-refresh 10 s</Badge>{' '}
            <Box display="inline" variant="small" color="text-body-secondary">
              Source: /metrics (Prometheus text) + /readyz — the same surfaces external monitoring scrapes.
            </Box>
          </Box>
        </Container>
      </SpaceBetween>
    </ContentLayout>
  );
}
