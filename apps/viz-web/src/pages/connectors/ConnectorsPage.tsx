/**
 * Connectors — instance fleet + catalog (§6.1/§6.2, D1-1).
 * FR-ING-001 entry point (Add connector → wizard), FR-ING-003 throughput/error
 * tiles per connector, FR-ING-004 backfill launcher, FR-ING-005 federated example.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ButtonDropdown from '@cloudscape-design/components/button-dropdown';
import Cards from '@cloudscape-design/components/cards';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Flashbar, { type FlashbarProps } from '@cloudscape-design/components/flashbar';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Link from '@cloudscape-design/components/link';
import Modal from '@cloudscape-design/components/modal';
import ProgressBar from '@cloudscape-design/components/progress-bar';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table from '@cloudscape-design/components/table';
import { useNavigate } from 'react-router-dom';
import { ApiError, api } from '../../api/client';
import { TimeseriesChart } from '../../components/TimeseriesChart';
import { liveBus, usePlatformClock } from '../../state/live';
import { useSelection } from '../../state/session';
import {
  CATEGORY_ORDER, ConnectorStatus, DataModeBadge, PermissionNote, configPairs, fmtIst,
  type BackfillJobView, type ConnectorInstanceView, type ConnectorMetaView,
} from './shared';

export default function ConnectorsPage(): JSX.Element {
  const [instances, setInstances] = useState<ConnectorInstanceView[] | null>(null);
  const [catalog, setCatalog] = useState<ConnectorMetaView[]>([]);
  const [selected, setSelected] = useState<ConnectorInstanceView | null>(null);
  const [detail, setDetail] = useState<ConnectorInstanceView | null>(null);
  const [denied, setDenied] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<FlashbarProps.MessageDefinition[]>([]);
  const [backfillFor, setBackfillFor] = useState<ConnectorInstanceView | null>(null);
  const navigate = useNavigate();
  const select = useSelection((s) => s.select);

  const load = useCallback((): void => {
    api.get<{ items: ConnectorInstanceView[] }>('/api/v1/connectors')
      .then((r) => {
        setInstances(r.items);
        setDenied(null);
        setError(null);
      })
      .catch((e: ApiError) => {
        if (e.statusCode === 403) setDenied(e.message);
        else setError(e.message);
        setInstances([]);
      });
  }, []);

  useEffect(() => {
    load();
    api.get<{ items: ConnectorMetaView[] }>('/api/v1/connectors/catalog').then((r) => setCatalog(r.items)).catch(() => undefined);
    const timer = setInterval(load, 5000);
    const off = liveBus.on('connectors', () => load());
    return () => {
      clearInterval(timer);
      off();
    };
  }, [load]);

  useEffect(() => {
    if (!selected) {
      setDetail(null);
      return;
    }
    api.get<ConnectorInstanceView>(`/api/v1/connectors/${selected.instance_id}`).then(setDetail).catch(() => setDetail(null));
  }, [selected]);

  const notify = (type: FlashbarProps.Type, content: string): void =>
    setFlash([{ type, content, dismissible: true, id: `f-${Date.now()}`, onDismiss: () => setFlash([]) }]);

  async function action(inst: ConnectorInstanceView, verb: 'activate' | 'pause' | 'delete'): Promise<void> {
    try {
      if (verb === 'delete') {
        await api.del(`/api/v1/connectors/${inst.instance_id}`);
        if (selected?.instance_id === inst.instance_id) setSelected(null);
        notify('success', `${inst.name} deleted (audited).`);
      } else {
        await api.post(`/api/v1/connectors/${inst.instance_id}/${verb}`);
        notify('success', `${inst.name} ${verb === 'activate' ? 'activated' : 'paused'} (audited).`);
      }
      load();
    } catch (e) {
      notify('error', e instanceof Error ? e.message : String(e));
    }
  }

  const byCategory = useMemo(() => {
    const groups = new Map<string, ConnectorMetaView[]>();
    for (const c of catalog) {
      const list = groups.get(c.category) ?? [];
      list.push(c);
      groups.set(c.category, list);
    }
    return [...groups.entries()].sort(
      (a, b) => CATEGORY_ORDER.indexOf(a[0]) - CATEGORY_ORDER.indexOf(b[0]),
    );
  }, [catalog]);

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Every external source enters through a versioned connector: test, discover, map to twin channels, stamp DATA_MODE at the edge. Eight instances are wired in this workspace; the catalog below is the §6.2 contract."
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button onClick={() => navigate('/connectors/schemas')}>Schema registry</Button>
              <Button onClick={() => navigate('/connectors/dlq')}>Dead-letter queue</Button>
              <Button onClick={() => navigate('/brokers')}>Broker console</Button>
              <Button variant="primary" iconName="add-plus" onClick={() => navigate('/connectors/wizard')}>
                Add connector
              </Button>
            </SpaceBetween>
          }
        >
          Connectors
        </Header>
      }
    >
      <SpaceBetween size="l">
        {flash.length > 0 ? <Flashbar items={flash} /> : null}
        <Table<ConnectorInstanceView>
          header={
            <Header
              variant="h2"
              counter={instances ? `(${instances.length})` : ''}
              description="Throughput joins live bus rates where the stream is bus-backed; DLQ depth counts quarantined events awaiting reprocess."
              actions={<Button iconName="refresh" onClick={load} ariaLabel="Refresh instances" />}
            >
              Instances
            </Header>
          }
          items={instances ?? []}
          loading={instances === null}
          loadingText="Loading connector instances"
          trackBy="instance_id"
          selectionType="single"
          selectedItems={selected ? [selected] : []}
          onSelectionChange={({ detail: d }) => setSelected(d.selectedItems[0] ?? null)}
          variant="container"
          columnDefinitions={[
            {
              id: 'name', header: 'Name', minWidth: 220,
              cell: (i) => <Link onFollow={() => setSelected(i)}>{i.name}</Link>,
            },
            { id: 'connector', header: 'Connector', cell: (i) => i.catalog_name },
            { id: 'status', header: 'Status', cell: (i) => <ConnectorStatus status={i.status} /> },
            {
              id: 'rate', header: 'Msgs/min',
              cell: (i) => (i.status === 'roadmap' ? '—' : i.metrics.msgs_per_min.toLocaleString('en-IN')),
            },
            {
              id: 'errors', header: 'Errors/min',
              cell: (i) => (i.status === 'roadmap' ? '—' : i.metrics.errors_per_min.toLocaleString('en-IN')),
            },
            {
              id: 'dlq', header: 'DLQ depth',
              cell: (i) =>
                i.metrics.dlq_depth > 0 ? (
                  <Badge color="severity-medium">{i.metrics.dlq_depth.toLocaleString('en-IN')} quarantined</Badge>
                ) : (
                  '0'
                ),
            },
            { id: 'last', header: 'Last event (IST)', cell: (i) => fmtIst(i.metrics.last_event_at) },
            { id: 'mode', header: 'DATA_MODE', cell: (i) => <DataModeBadge mode={i.data_mode_default} /> },
            {
              id: 'actions', header: 'Actions',
              cell: (i) => (
                <ButtonDropdown
                  ariaLabel={`Actions for ${i.name}`}
                  expandToViewport
                  items={[
                    { id: 'activate', text: 'Activate', disabled: i.status === 'active' || i.status === 'roadmap' },
                    { id: 'pause', text: 'Pause', disabled: i.status !== 'active' },
                    { id: 'backfill', text: 'Backfill window…', disabled: i.status === 'roadmap' },
                    { id: 'delete', text: 'Delete', disabled: i.status === 'roadmap' },
                  ]}
                  onItemClick={({ detail: d }) => {
                    if (d.id === 'backfill') setBackfillFor(i);
                    else void action(i, d.id as 'activate' | 'pause' | 'delete');
                  }}
                  variant="inline-icon"
                />
              ),
            },
          ]}
          empty={
            denied ? (
              <PermissionNote message={denied} />
            ) : error ? (
              <Box padding="l">
                <StatusIndicator type="error">{error}</StatusIndicator>
              </Box>
            ) : (
              <Box textAlign="center" color="text-body-secondary" padding="l">
                <b>No connectors yet</b>
                <Box color="text-body-secondary" padding={{ bottom: 's' }}>
                  Add your first source — the wizard tests the connection, discovers the schema and maps fields to twin channels in under three minutes.
                </Box>
                <Button variant="primary" onClick={() => navigate('/connectors/wizard')}>Add connector</Button>
              </Box>
            )
          }
        />

        {selected && detail ? <InstanceDetail inst={detail} onOpenEntity={(id) => select(id)} /> : null}

        <FederatedExample denied={denied !== null} onOpenEntity={(id) => select(id)} />

        <Container
          header={
            <Header
              variant="h2"
              counter={`(${catalog.length})`}
              description="Phase A connectors are operational in this build. Phase B cards are ROADMAP stubs — the config contract is frozen, the runtime ships later (§6.2)."
            >
              Connector catalog
            </Header>
          }
        >
          <SpaceBetween size="m">
            {byCategory.map(([category, items]) => (
              <div key={category}>
                <Box variant="h3" padding={{ bottom: 'xs' }}>{category}</Box>
                <Cards<ConnectorMetaView>
                  items={items}
                  trackBy="connector_id"
                  cardsPerRow={[{ cards: 1 }, { minWidth: 600, cards: 2 }, { minWidth: 900, cards: 3 }]}
                  cardDefinition={{
                    header: (c) => (
                      <SpaceBetween direction="horizontal" size="xs">
                        <Box variant="strong" color={c.phase === 'A' ? 'inherit' : 'text-status-inactive'}>{c.name}</Box>
                        {c.phase === 'A' ? <Badge color="blue">Phase A</Badge> : <Badge color="grey">ROADMAP</Badge>}
                      </SpaceBetween>
                    ),
                    sections: [
                      {
                        id: 'desc',
                        content: (c) => (
                          <Box color={c.phase === 'A' ? 'text-body-secondary' : 'text-status-inactive'} fontSize="body-s">
                            {c.description}
                          </Box>
                        ),
                      },
                      {
                        id: 'action',
                        content: (c) =>
                          c.phase === 'A' ? (
                            <Button onClick={() => navigate(`/connectors/wizard?connector=${c.connector_id}`)}>Add instance</Button>
                          ) : (
                            <StatusIndicator type="pending">Locked — Phase {c.phase} roadmap</StatusIndicator>
                          ),
                      },
                    ],
                  }}
                />
              </div>
            ))}
            {catalog.length === 0 ? (
              denied ? <PermissionNote message={denied} /> : <StatusIndicator type="loading">Loading catalog</StatusIndicator>
            ) : null}
          </SpaceBetween>
        </Container>
      </SpaceBetween>

      {backfillFor ? (
        <BackfillModal
          inst={backfillFor}
          onClose={() => setBackfillFor(null)}
          onStarted={(job) => notify('success', `Backfill ${job.job_id} started for ${backfillFor.name} (${job.from} → ${job.to}).`)}
        />
      ) : null}
    </ContentLayout>
  );
}

function InstanceDetail({ inst, onOpenEntity }: { inst: ConnectorInstanceView; onOpenEntity: (id: string) => void }): JSX.Element {
  return (
    <Container
      header={
        <Header
          variant="h2"
          description={`Instance ${inst.instance_id} — created ${fmtIst(inst.created_at)} IST`}
          actions={inst.live_wired ? <Badge color="green">LIVE-WIRED</Badge> : undefined}
        >
          {inst.name}
        </Header>
      }
    >
      <ColumnLayout columns={2} variant="text-grid">
        <SpaceBetween size="m">
          <KeyValuePairs
            columns={2}
            items={[
              { label: 'Connector', value: inst.catalog_name },
              { label: 'Status', value: <ConnectorStatus status={inst.status} /> },
              { label: 'DATA_MODE default', value: <DataModeBadge mode={inst.data_mode_default} /> },
              { label: 'DLQ depth', value: inst.metrics.dlq_depth.toLocaleString('en-IN') },
              ...configPairs(inst.config),
            ]}
          />
          <div>
            <Box variant="h3" padding={{ bottom: 'xs' }}>Field mappings</Box>
            <Table
              variant="embedded"
              items={inst.mappings}
              trackBy={(m) => `${m.source_field}:${m.target_channel}`}
              columnDefinitions={[
                { id: 'src', header: 'Source field', cell: (m) => <span className="twc-mono">{m.source_field}</span> },
                {
                  id: 'target', header: 'Target entity',
                  cell: (m) =>
                    inst.primary_binding?.entity_id === m.target_entity_pattern ? (
                      <Link onFollow={() => onOpenEntity(m.target_entity_pattern)}>{m.target_entity_pattern}</Link>
                    ) : (
                      <span className="twc-mono">{m.target_entity_pattern}</span>
                    ),
                },
                { id: 'channel', header: 'Channel', cell: (m) => m.target_channel },
                { id: 'unit', header: 'Unit', cell: (m) => (m.unit_from || m.unit_to ? `${m.unit_from ?? '—'} → ${m.unit_to ?? '—'}` : '—') },
                { id: 'transform', header: 'Transform', cell: (m) => m.transform ?? '—' },
              ]}
              empty={
                <Box color="text-body-secondary" padding="s">
                  No field mappings — this instance federates reads or feeds layers directly.
                </Box>
              }
            />
          </div>
        </SpaceBetween>
        <div>
          {inst.primary_binding ? (
            <SpaceBetween size="xs">
              <SpaceBetween direction="horizontal" size="xs">
                <Box variant="h3">
                  Mapped channel — {inst.primary_binding.entity_id} / {inst.primary_binding.channel}
                </Box>
                {inst.binding_data_mode ? <DataModeBadge mode={inst.binding_data_mode} /> : null}
              </SpaceBetween>
              <TimeseriesChart
                series={[{ entity: inst.primary_binding.entity_id, channel: inst.primary_binding.channel, label: inst.primary_binding.channel }]}
                windowS={3600}
                height={200}
              />
            </SpaceBetween>
          ) : (
            <Box color="text-body-secondary" padding="l">
              No direct twin binding to chart — the mapping resolves entities by pattern at ingest time.
            </Box>
          )}
        </div>
      </ColumnLayout>
    </Container>
  );
}

interface FederatedRow {
  call_ref: string;
  vessel: string;
  vessel_id: string;
  berth: string;
  berth_id: string;
  etb: string;
  etd: string;
  moves_planned: number;
  status: string;
}

function FederatedExample({ denied, onOpenEntity }: { denied: boolean; onOpenEntity: (id: string) => void }): JSX.Element | null {
  const [rows, setRows] = useState<FederatedRow[] | null>(null);
  const [meta, setMeta] = useState<{ resolver: string; note: string; resolver_latency_ms: number } | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open || denied) return;
    api.get<{ items: FederatedRow[]; resolver: string; note: string; resolver_latency_ms: number }>('/api/v1/connectors/federated/berth-plan')
      .then((r) => {
        setRows(r.items);
        setMeta({ resolver: r.resolver, note: r.note, resolver_latency_ms: r.resolver_latency_ms });
      })
      .catch(() => setRows([]));
  }, [open, denied]);

  if (denied) return null;
  return (
    <Container
      header={
        <Header
          variant="h2"
          description="FR-ING-005 data-in-place: the berth plan below is resolved from the mock TOS at request time via resolver conn-tos-restmock — proxied, never copied into the store."
          actions={<Button onClick={() => setOpen(!open)}>{open ? 'Hide example' : 'Resolve now'}</Button>}
        >
          Federated read — TOS berth plan (next 24 h)
        </Header>
      }
    >
      {!open ? (
        <Box color="text-body-secondary">
          Click Resolve now to fetch the berth plan through the federated resolver and watch the round-trip latency.
        </Box>
      ) : rows === null ? (
        <StatusIndicator type="loading">Resolving from source</StatusIndicator>
      ) : (
        <SpaceBetween size="s">
          <SpaceBetween direction="horizontal" size="xs">
            <DataModeBadge mode="SIMULATED" />
            <Badge color="grey">resolver: {meta?.resolver}</Badge>
            <Badge color="grey">round-trip {meta?.resolver_latency_ms} ms</Badge>
          </SpaceBetween>
          <Table
            variant="embedded"
            items={rows}
            trackBy="call_ref"
            columnDefinitions={[
              { id: 'ref', header: 'Call', cell: (r) => r.call_ref },
              { id: 'vessel', header: 'Vessel', cell: (r) => <Link onFollow={() => onOpenEntity(r.vessel_id)}>{r.vessel}</Link> },
              { id: 'berth', header: 'Berth', cell: (r) => <Link onFollow={() => onOpenEntity(r.berth_id)}>{r.berth}</Link> },
              { id: 'etb', header: 'ETB (IST)', cell: (r) => fmtIst(r.etb) },
              { id: 'etd', header: 'ETD (IST)', cell: (r) => fmtIst(r.etd) },
              { id: 'moves', header: 'Moves', cell: (r) => r.moves_planned.toLocaleString('en-IN') },
              { id: 'status', header: 'Status', cell: (r) => r.status },
            ]}
            empty={
              <Box color="text-body-secondary" padding="s">
                No calls in the next 24 h window.
              </Box>
            }
          />
          <Box color="text-body-secondary" fontSize="body-s">{meta?.note}</Box>
        </SpaceBetween>
      )}
    </Container>
  );
}

function BackfillModal({
  inst, onClose, onStarted,
}: {
  inst: ConnectorInstanceView;
  onClose: () => void;
  onStarted: (job: BackfillJobView) => void;
}): JSX.Element {
  const { nowMs } = usePlatformClock();
  const [from, setFrom] = useState(new Date(nowMs - 24 * 3600_000).toISOString().slice(0, 16));
  const [to, setTo] = useState(new Date(nowMs).toISOString().slice(0, 16));
  const [job, setJob] = useState<BackfillJobView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!job) return;
    const off = liveBus.on('backfill-progress', (payload) => {
      const p = payload as { job_id: string; progress_pct: number; state: 'running' | 'completed' };
      if (p.job_id === job.job_id) setJob((prev) => (prev ? { ...prev, progress_pct: p.progress_pct, state: p.state } : prev));
    });
    return off;
  }, [job]);

  async function start(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const j = await api.post<BackfillJobView>('/api/v1/backfill', {
        instance_id: inst.instance_id,
        from: new Date(from).toISOString(),
        to: new Date(to).toISOString(),
      });
      setJob(j);
      onStarted(j);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      visible
      onDismiss={onClose}
      header={`Backfill — ${inst.name}`}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button onClick={onClose}>Close</Button>
            <Button variant="primary" onClick={() => void start()} loading={busy} disabled={job !== null}>
              Start backfill
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <Box color="text-body-secondary">
          Bounded, resumable replay of the source window through the mapping engine (FR-ING-004). Demo profile caps windows at 31 days.
        </Box>
        <ColumnLayout columns={2}>
          <FormField label="From (UTC)">
            <Input value={from} onChange={({ detail }) => setFrom(detail.value)} placeholder="2026-07-18T00:00" />
          </FormField>
          <FormField label="To (UTC)">
            <Input value={to} onChange={({ detail }) => setTo(detail.value)} placeholder="2026-07-19T00:00" />
          </FormField>
        </ColumnLayout>
        {error ? <StatusIndicator type="error">{error}</StatusIndicator> : null}
        {job ? (
          <SpaceBetween size="xs">
            <ProgressBar
              value={job.progress_pct}
              label={`Job ${job.job_id}`}
              description={job.state === 'completed' ? 'Completed' : 'Replaying window through validate → dedupe → enrich → route'}
              status={job.state === 'completed' ? 'success' : 'in-progress'}
            />
            <Box color="text-body-secondary" fontSize="body-s">{job.note}</Box>
          </SpaceBetween>
        ) : null}
      </SpaceBetween>
    </Modal>
  );
}
