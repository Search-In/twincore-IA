/**
 * Twin Types (TDL) — schema browser + interoperability exporters (§5.2,
 * FR-REG-001/002, D1-5). Left: all types from installed ontology packs.
 * Right: full TDL detail with DTDL v3 / TwinMaker export (the D1-5 demo moment).
 */

import { useEffect, useState } from 'react';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ButtonDropdown from '@cloudscape-design/components/button-dropdown';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Grid from '@cloudscape-design/components/grid';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Modal from '@cloudscape-design/components/modal';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table from '@cloudscape-design/components/table';
import type { TwinTypeDef } from '@twincore/shared';
import { api } from '../../api/client';

type PackedType = TwinTypeDef & { pack: string };

const EXPORT_LABEL: Record<string, string> = { dtdl: 'DTDL v3 interface', twinmaker: 'TwinMaker component type' };

export default function TypesPage(): JSX.Element {
  const [types, setTypes] = useState<PackedType[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<PackedType | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportFormat, setExportFormat] = useState('dtdl');
  const [exportJson, setExportJson] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    api
      .get<PackedType[]>('/api/v1/types')
      .then((ts) => {
        setTypes(ts);
        setSelected(ts[0] ?? null);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  const runExport = (typeId: string, format: string): void => {
    setExportFormat(format);
    setExportJson(null);
    setExportError(null);
    setCopied(false);
    setExportOpen(true);
    api
      .get<Record<string, unknown>>(`/api/v1/types/${typeId}/export?format=${format}`)
      .then((doc) => setExportJson(JSON.stringify(doc, null, 2)))
      .catch((e: Error) => setExportError(e.message));
  };

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="TDL twin type schemas from the installed ontology packs — properties, telemetry channels and typed relationships, exportable to DTDL v3 and TwinMaker component JSON (FR-REG-002, a D1-5 interoperability proof point)."
        >
          Twin Types (TDL)
        </Header>
      }
    >
      <Grid gridDefinition={[{ colspan: { default: 12, m: 5 } }, { colspan: { default: 12, m: 7 } }]}>
        <Table
          items={types}
          trackBy="type_id"
          loading={loading}
          loadingText="Loading twin types"
          selectionType="single"
          selectedItems={selected ? [selected] : []}
          onSelectionChange={({ detail }) => setSelected(detail.selectedItems[0] ?? null)}
          header={<Header variant="h2" counter={`(${types.length})`}>Types</Header>}
          columnDefinitions={[
            { id: 'id', header: 'Type ID', cell: (t) => <span className="twc-mono">{t.type_id}</span> },
            { id: 'name', header: 'Display name', cell: (t) => t.display_name },
            { id: 'pack', header: 'Pack', cell: (t) => <Badge color={t.pack.startsWith('port') ? 'blue' : 'grey'}>{t.pack}</Badge> },
            { id: 'telemetry', header: 'Telemetry', cell: (t) => t.telemetry.length.toLocaleString('en-IN') },
            { id: 'extends', header: 'Extends', cell: (t) => (t.extends ? <span className="twc-mono">{t.extends}</span> : '—') },
          ]}
          empty={
            error ? (
              <StatusIndicator type="error">{error}</StatusIndicator>
            ) : (
              <Box textAlign="center" color="text-body-secondary" padding="l">
                No twin types — install an ontology pack to define schemas.
              </Box>
            )
          }
        />

        {selected ? (
          <Container
            header={
              <Header
                variant="h2"
                description={selected.description}
                actions={
                  <ButtonDropdown
                    items={[
                      { text: 'DTDL v3 (Azure Digital Twins)', id: 'dtdl' },
                      { text: 'TwinMaker component JSON', id: 'twinmaker' },
                    ]}
                    onItemClick={({ detail }) => runExport(selected.type_id, detail.id)}
                  >
                    Export
                  </ButtonDropdown>
                }
              >
                {selected.display_name}
              </Header>
            }
          >
            <SpaceBetween size="l">
              <KeyValuePairs
                columns={3}
                items={[
                  { label: 'Type ID', value: <span className="twc-mono">{selected.type_id}</span> },
                  { label: 'Semantic URI', value: <span className="twc-mono">{selected.semantic_uri}</span> },
                  { label: 'Pack', value: selected.pack },
                  { label: 'Extends', value: selected.extends ? <span className="twc-mono">{selected.extends}</span> : '—' },
                  { label: 'Schema', value: <span className="twc-mono">tdl/v1 (JSON Schema 2020-12)</span> },
                ]}
              />

              <Table
                variant="embedded"
                header={<Header variant="h3" counter={`(${selected.properties.length})`}>Properties</Header>}
                items={selected.properties}
                trackBy="name"
                columnDefinitions={[
                  { id: 'name', header: 'Name', cell: (p) => <span className="twc-mono">{p.name}</span> },
                  { id: 'type', header: 'Type', cell: (p) => (p.enum ? `enum (${p.enum.join(' | ')})` : p.type) },
                  { id: 'unit', header: 'Unit (UCUM)', cell: (p) => p.unit ?? '—' },
                  { id: 'req', header: 'Required', cell: (p) => (p.required ? <Badge color="blue">required</Badge> : 'optional') },
                ]}
                empty={<Box textAlign="center" color="text-body-secondary" padding="s">No static properties declared.</Box>}
              />

              <Table
                variant="embedded"
                header={<Header variant="h3" counter={`(${selected.telemetry.length})`}>Telemetry channels</Header>}
                items={selected.telemetry}
                trackBy="name"
                columnDefinitions={[
                  { id: 'name', header: 'Channel', cell: (c) => <span className="twc-mono">{c.name}</span> },
                  { id: 'unit', header: 'Unit (UCUM)', cell: (c) => c.unit },
                  { id: 'cadence', header: 'Cadence', cell: (c) => `${c.expected_cadence_s.toLocaleString('en-IN')} s` },
                  { id: 'range', header: 'Valid range', cell: (c) => (c.valid_range ? `${c.valid_range[0]} – ${c.valid_range[1]}` : '—') },
                ]}
                empty={<Box textAlign="center" color="text-body-secondary" padding="s">No telemetry channels — static twin type.</Box>}
              />

              <Table
                variant="embedded"
                header={<Header variant="h3" counter={`(${selected.relationships.length})`}>Relationships</Header>}
                items={selected.relationships}
                trackBy="name"
                columnDefinitions={[
                  { id: 'name', header: 'Name', cell: (r) => <span className="twc-mono">{r.name}</span> },
                  { id: 'target', header: 'Target type', cell: (r) => <span className="twc-mono">{r.target_type}</span> },
                  { id: 'card', header: 'Cardinality', cell: (r) => <Badge color="grey">{r.cardinality}</Badge> },
                ]}
                empty={<Box textAlign="center" color="text-body-secondary" padding="s">No typed relationships declared.</Box>}
              />
            </SpaceBetween>
          </Container>
        ) : (
          <Container>
            <Box textAlign="center" color="text-body-secondary" padding="xxl">
              Select a type on the left to inspect its TDL schema.
            </Box>
          </Container>
        )}
      </Grid>

      <Modal
        visible={exportOpen}
        onDismiss={() => setExportOpen(false)}
        size="large"
        header={`${EXPORT_LABEL[exportFormat] ?? 'Export'} — ${selected?.type_id ?? ''}`}
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button
                iconName="copy"
                disabled={!exportJson}
                onClick={() => {
                  if (exportJson) {
                    void navigator.clipboard.writeText(exportJson);
                    setCopied(true);
                  }
                }}
              >
                {copied ? 'Copied' : 'Copy JSON'}
              </Button>
              <Button variant="primary" onClick={() => setExportOpen(false)}>
                Close
              </Button>
            </SpaceBetween>
          </Box>
        }
      >
        <SpaceBetween size="s">
          <Box fontSize="body-s" color="text-body-secondary">
            Best-effort mapping (FR-REG-002): UCUM units and telemetry valid ranges travel as annotations — DTDL semantic types and TwinMaker data bindings are documented lossy fields (docs/INTEROP.md).
          </Box>
          {exportError ? (
            <StatusIndicator type="error">{exportError}</StatusIndicator>
          ) : exportJson ? (
            <pre className="twc-mono" style={{ maxHeight: 480, overflow: 'auto', margin: 0 }}>{exportJson}</pre>
          ) : (
            <StatusIndicator type="loading">Converting TDL document</StatusIndicator>
          )}
        </SpaceBetween>
      </Modal>
    </ContentLayout>
  );
}
