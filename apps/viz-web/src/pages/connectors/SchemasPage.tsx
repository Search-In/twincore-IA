/**
 * Schema Registry — FR-ING-002 (D1-1). Every mapped source schema is versioned;
 * incompatible changes quarantine to the DLQ with a diff view — never a silent drop.
 */

import { useEffect, useMemo, useState } from 'react';
import Alert from '@cloudscape-design/components/alert';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import Modal from '@cloudscape-design/components/modal';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table from '@cloudscape-design/components/table';
import { useNavigate } from 'react-router-dom';
import { ApiError, api } from '../../api/client';
import { PermissionNote, fmtIst, type SchemaDiffView, type SchemaRegistryEntry } from './shared';

interface VersionRow {
  schema_id: string;
  instance_name: string;
  connector_id: string;
  version: number;
  current: boolean;
  registered_at: string;
  compatible_with_prev: boolean;
  field_count: number;
  note: string;
}

export default function SchemasPage(): JSX.Element {
  const [entries, setEntries] = useState<SchemaRegistryEntry[] | null>(null);
  const [denied, setDenied] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [diff, setDiff] = useState<SchemaDiffView | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    api.get<{ items: SchemaRegistryEntry[] }>('/api/v1/schemas')
      .then((r) => setEntries(r.items))
      .catch((e: ApiError) => {
        if (e.statusCode === 403) setDenied(e.message);
        else setError(e.message);
        setEntries([]);
      });
  }, []);

  const rows = useMemo<VersionRow[]>(
    () =>
      (entries ?? []).flatMap((s) =>
        s.versions
          .map((v) => ({
            schema_id: s.schema_id,
            instance_name: s.instance_name,
            connector_id: s.connector_id,
            version: v.version,
            current: v.version === s.current_version,
            registered_at: v.registered_at,
            compatible_with_prev: v.compatible_with_prev,
            field_count: v.fields.length,
            note: v.note,
          }))
          .sort((a, b) => b.version - a.version),
      ),
    [entries],
  );

  async function openDiff(row: VersionRow): Promise<void> {
    setDiffLoading(true);
    try {
      setDiff(await api.get<SchemaDiffView>(`/api/v1/schemas/${row.schema_id}/diff?from=${row.version - 1}&to=${row.version}`));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setDiffLoading(false);
    }
  }

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Versioned source schemas per connector instance. Compatible changes register in place; breaking changes quarantine in-flight payloads to the DLQ with a field-level diff (FR-ING-002)."
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button onClick={() => navigate('/connectors')}>Connectors</Button>
              <Button onClick={() => navigate('/connectors/dlq')}>Dead-letter queue</Button>
            </SpaceBetween>
          }
        >
          Schema Registry
        </Header>
      }
    >
      <SpaceBetween size="l">
        {error ? <StatusIndicator type="error">{error}</StatusIndicator> : null}
        <Table<VersionRow>
          header={
            <Header variant="h2" counter={entries ? `(${rows.length})` : ''}
              description="One row per registered version — the diff opens against the previous version.">
              Registered versions
            </Header>
          }
          items={rows}
          loading={entries === null}
          loadingText="Loading schema registry"
          trackBy={(r) => `${r.schema_id}@${r.version}`}
          variant="container"
          columnDefinitions={[
            { id: 'schema', header: 'Schema', cell: (r) => <span className="twc-mono">{r.schema_id}</span> },
            { id: 'instance', header: 'Connector instance', cell: (r) => r.instance_name },
            {
              id: 'version', header: 'Version',
              cell: (r) => (
                <SpaceBetween direction="horizontal" size="xs">
                  <span>v{r.version}</span>
                  {r.current ? <Badge color="blue">current</Badge> : null}
                </SpaceBetween>
              ),
            },
            { id: 'fields', header: 'Fields', cell: (r) => r.field_count.toLocaleString('en-IN') },
            { id: 'registered', header: 'Registered (IST)', cell: (r) => fmtIst(r.registered_at) },
            {
              id: 'compat', header: 'Compatibility',
              cell: (r) =>
                r.version === 1 ? (
                  <Badge color="grey">initial</Badge>
                ) : r.compatible_with_prev ? (
                  <Badge color="green">backward-compatible</Badge>
                ) : (
                  <Badge color="red">breaking — quarantined</Badge>
                ),
            },
            {
              id: 'diff', header: 'Diff',
              cell: (r) =>
                r.version > 1 ? (
                  <Button variant="inline-link" onClick={() => void openDiff(r)} loading={diffLoading}>
                    v{r.version - 1} → v{r.version}
                  </Button>
                ) : (
                  '—'
                ),
            },
          ]}
          empty={
            denied ? (
              <PermissionNote message={denied} />
            ) : (
              <Box textAlign="center" color="text-body-secondary" padding="l">
                <b>No schemas registered yet</b>
                <Box color="text-body-secondary" padding={{ bottom: 's' }}>
                  A schema registers automatically the first time a connector instance maps a source — run the wizard to create one.
                </Box>
                <Button onClick={() => navigate('/connectors/wizard')}>Add connector</Button>
              </Box>
            )
          }
        />
        <Alert type="info" header="Quarantine policy (FR-ING-002)">
          {entries?.[0]?.quarantine_policy ??
            'Incompatible payloads are quarantined to the DLQ with the failing schema ref — never silently dropped.'}
        </Alert>
      </SpaceBetween>

      {diff ? (
        <Modal
          visible
          size="large"
          onDismiss={() => setDiff(null)}
          header={`Schema diff — ${diff.schema_id} v${diff.from_version} → v${diff.to_version}`}
          footer={
            <Box float="right">
              <Button variant="primary" onClick={() => setDiff(null)}>Close</Button>
            </Box>
          }
        >
          <SpaceBetween size="m">
            <SpaceBetween direction="horizontal" size="xs">
              {diff.compatible ? (
                <Badge color="green">backward-compatible</Badge>
              ) : (
                <Badge color="red">breaking — quarantine engaged</Badge>
              )}
            </SpaceBetween>
            <ColumnLayout columns={3} variant="text-grid">
              <div>
                <Box variant="h4" padding={{ bottom: 'xs' }}>Added</Box>
                {diff.added.length === 0 ? <Box color="text-body-secondary">None</Box> : null}
                <SpaceBetween size="xxs">
                  {diff.added.map((f) => (
                    <div key={f.name}>
                      <Badge color="green">+ {f.name}</Badge>{' '}
                      <Box display="inline" fontSize="body-s" color="text-body-secondary">
                        {f.type}{f.unit ? `, ${f.unit}` : ''}
                      </Box>
                    </div>
                  ))}
                </SpaceBetween>
              </div>
              <div>
                <Box variant="h4" padding={{ bottom: 'xs' }}>Removed</Box>
                {diff.removed.length === 0 ? <Box color="text-body-secondary">None</Box> : null}
                <SpaceBetween size="xxs">
                  {diff.removed.map((f) => (
                    <div key={f.name}>
                      <Badge color="red">- {f.name}</Badge>{' '}
                      <Box display="inline" fontSize="body-s" color="text-body-secondary">{f.type}</Box>
                    </div>
                  ))}
                </SpaceBetween>
              </div>
              <div>
                <Box variant="h4" padding={{ bottom: 'xs' }}>Renamed / changed</Box>
                {diff.renamed.length + diff.changed.length === 0 ? <Box color="text-body-secondary">None</Box> : null}
                <SpaceBetween size="xxs">
                  {diff.renamed.map((r) => (
                    <div key={r.from}>
                      <Badge color="severity-medium">{r.from} → {r.to}</Badge>
                      <Box fontSize="body-s" color="text-body-secondary">{r.note}</Box>
                    </div>
                  ))}
                  {diff.changed.map((c) => (
                    <div key={c.name}>
                      <Badge color="severity-medium">~ {c.name}</Badge>{' '}
                      <Box display="inline" fontSize="body-s" color="text-body-secondary">{c.notes.join('; ')}</Box>
                    </div>
                  ))}
                </SpaceBetween>
              </div>
            </ColumnLayout>
            <Box fontSize="body-s">{diff.change_note}</Box>
            <Alert type="warning" header="Quarantine behaviour">{diff.quarantine}</Alert>
          </SpaceBetween>
        </Modal>
      ) : null}
    </ContentLayout>
  );
}
