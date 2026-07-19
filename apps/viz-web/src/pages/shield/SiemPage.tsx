/**
 * Shield — SIEM live tail (FR-SEC-030, D1-4 "log-enabled for SOC/SIEM").
 * Tails the 'audit' WS channel and renders each record as an RFC5424 syslog line
 * (client-side mirror of audit-svc toSyslog) or JSON Lines. Endpoint reference
 * for SOC integration: syslog export, JSONL endpoint, file ship, Loki note.
 */

import { useEffect, useRef, useState } from 'react';
import Alert from '@cloudscape-design/components/alert';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Toggle from '@cloudscape-design/components/toggle';
import type { AuditRecord } from '@twincore/shared';
import { api, ApiError } from '../../api/client';
import { liveBus, useLive } from '../../state/live';
import { useSession } from '../../state/session';

/** Client-side RFC5424 formatting — mirrors audit-svc toSyslog() exactly. */
function rfc5424(r: AuditRecord): string {
  const pri = r.outcome === 'denied' ? '<132>' : '<134>'; // local0.warning / local0.info
  return `${pri}1 ${r.ts} twincore audit-svc ${r.seq} ${r.action} [audit@twincore tenant="${r.tenant_id}" ws="${r.workspace_id}" actor="${r.actor}" role="${r.actor_role}" object="${r.object_type}/${r.object_id}" outcome="${r.outcome}" ip="${r.ip}"] hash=${r.hash.slice(0, 16)}`;
}

const MAX_LINES = 500;

export default function SiemPage(): JSX.Element {
  const role = useSession((s) => s.role);
  const connected = useLive((s) => s.connected);
  const [events, setEvents] = useState<AuditRecord[]>([]);
  const [paused, setPaused] = useState(false);
  const [jsonMode, setJsonMode] = useState(false);
  const [historyNote, setHistoryNote] = useState<string | null>(null);
  const pausedRef = useRef(false);
  const bufferRef = useRef<AuditRecord[]>([]);
  const paneRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api
      .get<{ items: AuditRecord[] }>('/api/v1/audit?limit=100')
      .then((r) => {
        setHistoryNote(null);
        setEvents([...r.items].sort((a, b) => a.seq - b.seq));
      })
      .catch((e: unknown) => {
        setHistoryNote(
          e instanceof ApiError && e.statusCode === 403
            ? `History backfill requires 'audit.read' (Auditor or Platform Admin) — the live tail below still shows new events as they stream.`
            : 'Could not backfill history — live tail only.',
        );
      });
  }, [role]);

  useEffect(() => {
    const off = liveBus.on('audit', (payload) => {
      const rec = payload as AuditRecord;
      if (!rec || typeof rec.seq !== 'number') return;
      if (pausedRef.current) {
        bufferRef.current.push(rec);
        return;
      }
      setEvents((prev) => (prev.some((r) => r.seq === rec.seq) ? prev : [...prev, rec].slice(-MAX_LINES)));
    });
    return off;
  }, []);

  useEffect(() => {
    if (!paused && paneRef.current) paneRef.current.scrollTop = paneRef.current.scrollHeight;
  }, [events, paused, jsonMode]);

  const togglePause = (): void => {
    const next = !paused;
    pausedRef.current = next;
    setPaused(next);
    if (!next && bufferRef.current.length) {
      const buffered = bufferRef.current;
      bufferRef.current = [];
      setEvents((prev) => {
        const merged = [...prev];
        for (const rec of buffered) if (!merged.some((r) => r.seq === rec.seq)) merged.push(rec);
        return merged.slice(-MAX_LINES);
      });
    }
  };

  const denials = events.filter((e) => e.outcome === 'denied').length;

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Live SOC/SIEM stream — every audit record is emitted on the platform bus and the 'audit' WS channel the moment it is appended; this pane renders the same RFC5424 lines a syslog collector would receive."
        >
          SIEM stream
        </Header>
      }
    >
      <SpaceBetween size="m">
        {historyNote ? <Alert type="info">{historyNote}</Alert> : null}
        <Container
          header={
            <Header
              variant="h2"
              counter={`(${events.length.toLocaleString('en-IN')})`}
              description={jsonMode ? 'JSON Lines — one audit record per line' : 'RFC5424 syslog — <134> info, <132> authz denials'}
              actions={
                <SpaceBetween direction="horizontal" size="s" alignItems="center">
                  {connected ? (
                    <StatusIndicator type="success">stream connected</StatusIndicator>
                  ) : (
                    <StatusIndicator type="pending">reconnecting</StatusIndicator>
                  )}
                  {denials > 0 ? <Badge color="red">{`${denials} denied`}</Badge> : null}
                  <Toggle checked={jsonMode} onChange={(e) => setJsonMode(e.detail.checked)}>
                    JSON Lines
                  </Toggle>
                  <Button iconName={paused ? 'play' : 'pause'} onClick={togglePause}>
                    {paused ? `Resume${bufferRef.current.length ? ` (${bufferRef.current.length} buffered)` : ''}` : 'Pause'}
                  </Button>
                </SpaceBetween>
              }
            >
              Live tail
            </Header>
          }
        >
          <div
            ref={paneRef}
            className="twc-mono"
            style={{ maxHeight: 420, minHeight: 220, overflowY: 'auto', overflowX: 'auto' }}
          >
            {events.length === 0 ? (
              <Box color="text-body-secondary" padding="m">
                Waiting for audit events — switch a role, edit an entity or trigger an authz denial anywhere in the console and the record streams here within a second.
              </Box>
            ) : (
              events.map((r) => (
                <div key={r.seq} style={r.outcome === 'denied' ? { color: '#d13212' } : undefined}>
                  {jsonMode ? JSON.stringify(r) : rfc5424(r)}
                </div>
              ))
            )}
          </div>
        </Container>

        <Container
          header={
            <Header variant="h2" description="Point any RFC5424 collector or log shipper at these surfaces — no application changes required">
              Endpoint reference
            </Header>
          }
        >
          <KeyValuePairs
            columns={3}
            items={[
              { label: 'Syslog stream (RFC5424)', value: <span className="twc-mono">GET /api/v1/audit/export?format=syslog</span> },
              { label: 'JSON-Lines endpoint', value: <span className="twc-mono">GET /api/v1/audit/export?format=jsonl</span> },
              { label: 'Live channel', value: <span className="twc-mono">WS /ws — subscribe: audit</span> },
              { label: 'File ship', value: 'Export downloads as twincore-audit.log / .jsonl for scheduled file-based SIEM ingestion' },
              { label: 'Authorization', value: "Requires 'audit.read' — Auditor or Platform Admin role, or a scoped API key" },
              { label: 'Retention', value: 'Security-log retention 180 days (CERT-In posture, FR-API-007)' },
            ]}
          />
          <Box padding={{ top: 'm' }}>
            <Alert type="info" header="SOC integration note (FR-SEC-030)">
              In the compose profile this same stream is scraped by promtail into Loki and visible in Grafana; a SOC can attach any RFC5424 collector to the syslog ship instead. The demo tails the stream live on this screen.
            </Alert>
          </Box>
        </Container>
      </SpaceBetween>
    </ContentLayout>
  );
}
