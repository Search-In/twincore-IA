/**
 * Broker Console — FR-STO-004 (D1-5 proof). Read-only in-app view of the
 * middleware layer: broker roles, canonical topics, per-topic recent events.
 * §15.2: third-party ESB/iPaaS attaches via Kafka topics or signed webhooks.
 */

import { useCallback, useEffect, useState } from 'react';
import Alert from '@cloudscape-design/components/alert';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table from '@cloudscape-design/components/table';
import { useNavigate } from 'react-router-dom';
import { ApiError, api } from '../../api/client';
import { PermissionNote, fmtIst, type BrokerTopicView, type BusEventView } from './shared';

interface BrokerRole {
  id: string;
  name: string;
  role: string;
  protocol: string;
  description: string;
  compose_service: string;
  demo_note: string;
}

export default function BrokersPage(): JSX.Element {
  const [brokers, setBrokers] = useState<BrokerRole[]>([]);
  const [middlewareNote, setMiddlewareNote] = useState('');
  const [topics, setTopics] = useState<BrokerTopicView[] | null>(null);
  const [selected, setSelected] = useState<BrokerTopicView | null>(null);
  const [events, setEvents] = useState<BusEventView[] | null>(null);
  const [denied, setDenied] = useState<string | null>(null);
  const navigate = useNavigate();

  const loadTopics = useCallback((): void => {
    api.get<{ items: BrokerTopicView[] }>('/api/v1/brokers/topics')
      .then((r) => {
        setTopics(r.items);
        setDenied(null);
      })
      .catch((e: ApiError) => {
        if (e.statusCode === 403) setDenied(e.message);
        setTopics([]);
      });
  }, []);

  useEffect(() => {
    api.get<{ brokers: BrokerRole[]; middleware_note: string }>('/api/v1/brokers')
      .then((r) => {
        setBrokers(r.brokers);
        setMiddlewareNote(r.middleware_note);
      })
      .catch((e: ApiError) => {
        if (e.statusCode === 403) setDenied(e.message);
      });
    loadTopics();
    const timer = setInterval(loadTopics, 5000);
    return () => clearInterval(timer);
  }, [loadTopics]);

  useEffect(() => {
    if (!selected) {
      setEvents(null);
      return;
    }
    let cancelled = false;
    const fetchEvents = (): void => {
      api.get<{ items: BusEventView[] }>(`/api/v1/brokers/topics/recent?pattern=${encodeURIComponent(selected.topic)}&limit=20`)
        .then((r) => {
          if (!cancelled) setEvents(r.items);
        })
        .catch(() => undefined);
    };
    fetchEvents();
    const timer = setInterval(fetchEvents, 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [selected]);

  if (denied) {
    return (
      <ContentLayout header={<Header variant="h1">Broker Console</Header>}>
        <Container>
          <PermissionNote message={denied} />
        </Container>
      </ContentLayout>
    );
  }

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Read-only view of the middleware layer: Mosquitto at the OT edge, Kafka as the platform backbone, Redis as hot cache — topics and consumers without opening raw broker consoles (FR-STO-004)."
        >
          Broker Console
        </Header>
      }
    >
      <SpaceBetween size="l">
        <ColumnLayout columns={3}>
          {brokers.map((b) => (
            <Container
              key={b.id}
              header={
                <Header variant="h2" description={b.role} actions={<Badge color="blue">{b.id}</Badge>}>
                  {b.name}
                </Header>
              }
            >
              <SpaceBetween size="s">
                <Box fontSize="body-s">{b.description}</Box>
                <KeyValuePairs
                  columns={1}
                  items={[
                    { label: 'Protocol', value: b.protocol },
                    { label: 'Compose profile', value: b.compose_service },
                  ]}
                />
                <Box fontSize="body-s" color="text-body-secondary">{b.demo_note}</Box>
              </SpaceBetween>
            </Container>
          ))}
        </ColumnLayout>

        <Table<BrokerTopicView>
          header={
            <Header
              variant="h2"
              counter={topics ? `(${topics.length})` : ''}
              description="Canonical topics tw.{tenant}.{workspace}.telemetry|lifecycle|alerts|sim|audit with CloudEvents 1.0 envelopes (FR-STO-003). Auto-refreshes every 5 s — select a topic for its recent events."
              actions={<Button iconName="refresh" onClick={loadTopics} ariaLabel="Refresh topics" />}
            >
              Topics
            </Header>
          }
          items={topics ?? []}
          loading={topics === null}
          loadingText="Loading topic statistics"
          trackBy="topic"
          selectionType="single"
          selectedItems={selected ? [selected] : []}
          onSelectionChange={({ detail }) => setSelected(detail.selectedItems[0] ?? null)}
          variant="container"
          columnDefinitions={[
            { id: 'topic', header: 'Topic', minWidth: 320, cell: (t) => <span className="twc-mono">{t.topic}</span> },
            { id: 'msgs', header: 'Messages (total)', cell: (t) => t.msgs.toLocaleString('en-IN') },
            { id: 'rate', header: 'Msgs/min', cell: (t) => t.msgs_per_min.toLocaleString('en-IN') },
            { id: 'subs', header: 'Subscribers', cell: (t) => t.subscribers.toLocaleString('en-IN') },
            { id: 'last', header: 'Last event (IST)', cell: (t) => fmtIst(t.last_at) },
          ]}
          empty={
            <Box textAlign="center" color="text-body-secondary" padding="l">
              <b>No topics yet</b>
              <Box color="text-body-secondary">
                Topics appear as soon as the simulators or connectors publish — within seconds of boot.
              </Box>
            </Box>
          }
        />

        {selected ? (
          <Container
            header={
              <Header
                variant="h2"
                counter={events ? `(${events.length})` : ''}
                description="Newest first — CloudEvents envelope with type, time and JSON data. Refreshes with the topic table."
              >
                Recent events — <span className="twc-mono">{selected.topic}</span>
              </Header>
            }
          >
            {events === null ? (
              <StatusIndicator type="loading">Loading events</StatusIndicator>
            ) : events.length === 0 ? (
              <Box color="text-body-secondary">No events retained for this topic yet.</Box>
            ) : (
              <SpaceBetween size="s">
                {events.map((e) => (
                  <div key={e.id}>
                    <SpaceBetween direction="horizontal" size="xs">
                      <Badge color="grey">{e.type}</Badge>
                      <Box fontSize="body-s" color="text-body-secondary">{fmtIst(e.time)} IST</Box>
                      <Box fontSize="body-s" color="text-body-secondary">{e.source}</Box>
                    </SpaceBetween>
                    <pre className="twc-mono" style={{ margin: '4px 0 0', whiteSpace: 'pre-wrap', overflowX: 'auto', fontSize: '12px' }}>
                      {JSON.stringify(e.data, null, 2)}
                    </pre>
                  </div>
                ))}
              </SpaceBetween>
            )}
          </Container>
        ) : null}

        <Alert type="info" header="How third-party middleware attaches (§15.2)">
          {middlewareNote || 'Third-party middleware (ESB/iPaaS) attaches by consuming or producing the canonical Kafka topics, or via signed webhooks from the API portal.'}{' '}
          <Link onFollow={() => navigate('/portal/webhooks')}>Manage webhook subscriptions</Link>
        </Alert>
      </SpaceBetween>
    </ContentLayout>
  );
}
