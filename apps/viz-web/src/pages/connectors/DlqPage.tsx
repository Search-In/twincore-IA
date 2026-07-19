/**
 * Dead-Letter Queue — FR-ING-003 (D1-1). Quarantined events with payload
 * inspection and an audited reprocess action; per-connector filter.
 */

import { useCallback, useEffect, useState } from 'react';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Flashbar, { type FlashbarProps } from '@cloudscape-design/components/flashbar';
import Header from '@cloudscape-design/components/header';
import Modal from '@cloudscape-design/components/modal';
import Select, { type SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table from '@cloudscape-design/components/table';
import { useNavigate } from 'react-router-dom';
import { ApiError, api } from '../../api/client';
import { PermissionNote, fmtIst, type ConnectorInstanceView, type DlqItemView } from './shared';

const ALL: SelectProps.Option = { value: '', label: 'All connectors' };

export default function DlqPage(): JSX.Element {
  const [items, setItems] = useState<DlqItemView[] | null>(null);
  const [instances, setInstances] = useState<ConnectorInstanceView[]>([]);
  const [filter, setFilter] = useState<SelectProps.Option>(ALL);
  const [denied, setDenied] = useState<string | null>(null);
  const [payloadOf, setPayloadOf] = useState<DlqItemView | null>(null);
  const [flash, setFlash] = useState<FlashbarProps.MessageDefinition[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const navigate = useNavigate();

  const load = useCallback((): void => {
    const q = filter.value ? `?instance=${encodeURIComponent(filter.value)}` : '';
    api.get<{ items: DlqItemView[] }>(`/api/v1/dlq${q}`)
      .then((r) => {
        setItems(r.items);
        setDenied(null);
      })
      .catch((e: ApiError) => {
        if (e.statusCode === 403) setDenied(e.message);
        setItems([]);
      });
  }, [filter]);

  useEffect(() => {
    load();
    api.get<{ items: ConnectorInstanceView[] }>('/api/v1/connectors').then((r) => setInstances(r.items)).catch(() => undefined);
  }, [load]);

  async function reprocess(item: DlqItemView): Promise<void> {
    setBusyId(item.id);
    try {
      await api.post(`/api/v1/dlq/${item.id}/reprocess`);
      setFlash([{
        type: 'success',
        content: `${item.id} reprocessed through validate → dedupe → enrich → route. The action is in the audit ledger and the connector DLQ depth dropped by one.`,
        dismissible: true,
        id: item.id,
        onDismiss: () => setFlash([]),
      }]);
      load();
    } catch (e) {
      setFlash([{ type: 'error', content: e instanceof Error ? e.message : String(e), dismissible: true, id: `err-${item.id}`, onDismiss: () => setFlash([]) }]);
    } finally {
      setBusyId(null);
    }
  }

  const quarantined = (items ?? []).filter((i) => !i.reprocessed).length;

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Events that failed schema validation or deduplication land here with the failure reason — nothing is silently dropped. Reprocess pushes them back through the pipeline, audited (FR-ING-003)."
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button onClick={() => navigate('/connectors/schemas')}>Schema registry</Button>
              <Button onClick={() => navigate('/connectors')}>Connectors</Button>
            </SpaceBetween>
          }
        >
          Dead-Letter Queue
        </Header>
      }
    >
      <SpaceBetween size="l">
        {flash.length > 0 ? <Flashbar items={flash} /> : null}
        <Table<DlqItemView>
          header={
            <Header
              variant="h2"
              counter={items ? `(${quarantined} quarantined / ${items.length} total)` : ''}
              actions={
                <SpaceBetween direction="horizontal" size="xs">
                  <Select
                    selectedOption={filter}
                    onChange={({ detail }) => setFilter(detail.selectedOption)}
                    options={[ALL, ...instances.filter((i) => i.status !== 'roadmap').map((i) => ({ value: i.instance_id, label: i.name }))]}
                    ariaLabel="Filter by connector"
                  />
                  <Button iconName="refresh" onClick={load} ariaLabel="Refresh DLQ" />
                </SpaceBetween>
              }
            >
              Quarantined events
            </Header>
          }
          items={items ?? []}
          loading={items === null}
          loadingText="Loading dead-letter queue"
          trackBy="id"
          variant="container"
          columnDefinitions={[
            { id: 'id', header: 'Id', cell: (i) => <span className="twc-mono">{i.id}</span> },
            { id: 'conn', header: 'Connector', cell: (i) => i.instance_name },
            { id: 'ts', header: 'Quarantined (IST)', cell: (i) => fmtIst(i.ts) },
            { id: 'reason', header: 'Reason', minWidth: 320, cell: (i) => i.reason },
            {
              id: 'state', header: 'State',
              cell: (i) => (i.reprocessed ? <Badge color="green">reprocessed</Badge> : <Badge color="severity-medium">quarantined</Badge>),
            },
            {
              id: 'actions', header: 'Actions',
              cell: (i) => (
                <SpaceBetween direction="horizontal" size="xs">
                  <Button variant="inline-link" onClick={() => setPayloadOf(i)}>Payload</Button>
                  <Button
                    variant="inline-link"
                    disabled={i.reprocessed}
                    loading={busyId === i.id}
                    onClick={() => void reprocess(i)}
                  >
                    Reprocess
                  </Button>
                </SpaceBetween>
              ),
            },
          ]}
          empty={
            denied ? (
              <PermissionNote message={denied} />
            ) : (
              <Box textAlign="center" color="text-body-secondary" padding="l">
                <b>DLQ is empty</b>
                <Box color="text-body-secondary">
                  Incompatible or duplicate events are quarantined here instead of being dropped — an empty queue means every event passed validation.
                </Box>
              </Box>
            )
          }
        />
        {items && items.length > 0 ? (
          <Box color="text-body-secondary" fontSize="body-s">
            Payloads may contain personal data (vehicle plates) — DPDP field masking applies when the payload reaches a twin; raw quarantine
            records are visible to roles with connectors.read only and every reprocess is written to the audit ledger.
          </Box>
        ) : null}
      </SpaceBetween>

      {payloadOf ? (
        <Modal
          visible
          onDismiss={() => setPayloadOf(null)}
          header={`Payload — ${payloadOf.id}`}
          footer={
            <Box float="right">
              <Button variant="primary" onClick={() => setPayloadOf(null)}>Close</Button>
            </Box>
          }
        >
          <SpaceBetween size="s">
            <StatusIndicator type={payloadOf.reprocessed ? 'success' : 'warning'}>
              {payloadOf.reprocessed ? 'Reprocessed' : 'Quarantined'} — {payloadOf.reason}
            </StatusIndicator>
            <pre className="twc-mono" style={{ margin: 0, whiteSpace: 'pre-wrap', overflowX: 'auto' }}>
              {JSON.stringify(payloadOf.payload, null, 2)}
            </pre>
          </SpaceBetween>
        </Modal>
      ) : null}
    </ContentLayout>
  );
}
