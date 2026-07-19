/**
 * Universal twin card (FR-REG-013) — the one inspector used from map, 3D, graph,
 * dashboards and search. Renders GET /entities/{id}/card in the AppLayout tools panel.
 */

import { useEffect, useState } from 'react';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import ExpandableSection from '@cloudscape-design/components/expandable-section';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Spinner from '@cloudscape-design/components/spinner';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useNavigate } from 'react-router-dom';
import type { TwinCard } from '@twincore/shared';
import { api } from '../api/client';
import { liveBus } from '../state/live';
import { useSelection } from '../state/session';
import type { LivePoint } from '../state/types';

const SEV_COLOR: Record<string, 'red' | 'severity-high' | 'severity-medium' | 'blue' | 'grey'> = {
  critical: 'red', high: 'severity-high', medium: 'severity-medium', low: 'blue', info: 'grey',
};

export function TwinCardPanel({ entityId }: { entityId: string }): JSX.Element {
  const [card, setCard] = useState<TwinCard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [liveValues, setLiveValues] = useState<Record<string, LivePoint>>({});
  const select = useSelection((s) => s.select);
  const navigate = useNavigate();

  useEffect(() => {
    setCard(null);
    setError(null);
    setLiveValues({});
    api
      .get<TwinCard>(`/api/v1/entities/${entityId}/card`)
      .then(setCard)
      .catch((e: Error) => setError(e.message));
    const off1 = liveBus.on('telemetry', (payload) => applyPoints(payload));
    const off2 = liveBus.on('telemetry-slow', (payload) => applyPoints(payload));
    function applyPoints(payload: unknown): void {
      const pts = (payload as { points?: LivePoint[] }).points ?? [];
      const mine = pts.filter((p) => p.entity_id === entityId);
      if (mine.length) {
        setLiveValues((prev) => {
          const next = { ...prev };
          for (const p of mine) next[p.channel] = p;
          return next;
        });
      }
    }
    return () => {
      off1();
      off2();
    };
  }, [entityId]);

  if (error) return <StatusIndicator type="error">{error}</StatusIndicator>;
  if (!card) return <Spinner size="large" />;

  const e = card.entity;
  return (
    <SpaceBetween size="m">
      <Header
        variant="h3"
        description={e.types.join(' · ')}
        actions={
          <Link onFollow={() => navigate(`/graph?root=${e.entity_id}`)}>Open in graph</Link>
        }
      >
        {e.display_name}
      </Header>
      <SpaceBetween direction="horizontal" size="xs">
        <Badge color={e.lifecycle === 'operational' ? 'green' : 'grey'}>{e.lifecycle}</Badge>
        {e.tags.map((t) => (
          <Badge key={t} color="grey">{t}</Badge>
        ))}
      </SpaceBetween>

      {card.live.length > 0 && (
        <ExpandableSection headerText={`Live telemetry (${card.live.length})`} defaultExpanded>
          <ColumnLayout columns={2} variant="text-grid">
            {card.live.map((ch) => {
              const lv = liveValues[ch.channel];
              const value = lv ? lv.value : ch.value;
              const mode = lv ? lv.data_mode : ch.data_mode;
              return (
                <div key={ch.channel}>
                  <Box variant="awsui-key-label">{ch.channel}</Box>
                  <SpaceBetween direction="horizontal" size="xs" alignItems="center">
                    <Box fontSize="heading-s" fontWeight="bold">
                      {typeof value === 'number' ? value.toLocaleString('en-IN', { maximumFractionDigits: 2 }) : String(value)}
                      {ch.unit && ch.unit !== '1' ? ` ${ch.unit}` : ''}
                    </Box>
                    <Badge color={mode === 'LIVE' ? 'green' : mode === 'CACHED' ? 'blue' : 'severity-medium'}>{mode}</Badge>
                  </SpaceBetween>
                </div>
              );
            })}
          </ColumnLayout>
        </ExpandableSection>
      )}

      {card.open_alerts.length > 0 && (
        <ExpandableSection headerText={`Open alerts (${card.open_alerts.length})`} defaultExpanded>
          <SpaceBetween size="xs">
            {card.open_alerts.map((a) => (
              <SpaceBetween key={a.alert_id} direction="horizontal" size="xs" alignItems="center">
                <Badge color={SEV_COLOR[a.severity] ?? 'grey'}>{a.severity}</Badge>
                <Link onFollow={() => navigate('/alerts')}>{a.title}</Link>
              </SpaceBetween>
            ))}
          </SpaceBetween>
        </ExpandableSection>
      )}

      <ExpandableSection headerText={`Properties (${Object.keys(e.properties).length})`}>
        <ColumnLayout columns={2} variant="text-grid">
          {Object.entries(e.properties).slice(0, 16).map(([k, v]) => (
            <div key={k}>
              <Box variant="awsui-key-label">{k}</Box>
              <Box fontSize="body-s">{String(v)}</Box>
            </div>
          ))}
        </ColumnLayout>
      </ExpandableSection>

      {card.relationships.length > 0 && (
        <ExpandableSection headerText={`Relationships (${card.relationships.length})`}>
          <SpaceBetween size="xxs">
            {card.relationships.slice(0, 14).map((r) => (
              <Box key={r.relationship.relationship_id} fontSize="body-s">
                <Badge color="grey">{r.relationship.type}</Badge>{' '}
                <Link onFollow={() => select(r.peer.entity_id)}>{r.peer.display_name}</Link>
              </Box>
            ))}
          </SpaceBetween>
        </ExpandableSection>
      )}

      {card.documents.length > 0 && (
        <ExpandableSection headerText={`Linked documents (${card.documents.length})`}>
          <SpaceBetween size="xxs">
            {card.documents.map((d) => (
              <Box key={d.doc_id} fontSize="body-s">
                <Link onFollow={() => navigate(`/dms?doc=${d.doc_id}`)}>{d.title}</Link>{' '}
                <Box color="text-body-secondary" display="inline">rev {d.revision} · {d.doc_class}</Box>
              </Box>
            ))}
          </SpaceBetween>
        </ExpandableSection>
      )}

      {card.recent_events.length > 0 && (
        <ExpandableSection headerText="Recent events">
          <SpaceBetween size="xxs">
            {card.recent_events.map((ev, i) => (
              <Box key={i} fontSize="body-s">
                <Box color="text-body-secondary" display="inline">
                  {new Date(ev.ts).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })}
                </Box>{' '}
                {ev.summary}
              </Box>
            ))}
          </SpaceBetween>
        </ExpandableSection>
      )}
    </SpaceBetween>
  );
}
