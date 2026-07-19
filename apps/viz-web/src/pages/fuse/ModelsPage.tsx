/**
 * Engineering models (§8.3, D1-1) — FR-FUS-020 IFC pipeline + geo-registration
 * wizard (geo-registered ✔ / INDICATIVE ⚠ watermark rule), FR-FUS-021 revision
 * ledger with element-level diff (iTwin change-ledger pattern), FR-FUS-023
 * element↔entity bulk-rule bindings (the fusion money-shot).
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import Alert from '@cloudscape-design/components/alert';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Cards from '@cloudscape-design/components/cards';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Flashbar, { type FlashbarProps } from '@cloudscape-design/components/flashbar';
import FormField from '@cloudscape-design/components/form-field';
import Grid from '@cloudscape-design/components/grid';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Link from '@cloudscape-design/components/link';
import Select, { type SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table from '@cloudscape-design/components/table';
import Tabs from '@cloudscape-design/components/tabs';
import { useNavigate } from 'react-router-dom';
import { api, ApiError } from '../../api/client';
import { useSelection } from '../../state/session';
import {
  MODE_BADGE, istTime,
  type IfcElement, type ModelDetail, type ModelSummary, type ModelVersion, type ModelVersionDiff,
} from './types';

const ANY = { label: 'Any', value: '' };
let flashId = 0;

export default function ModelsPage(): JSX.Element {
  const [models, setModels] = useState<ModelSummary[]>([]);
  const [pipelineNote, setPipelineNote] = useState('');
  const [detail, setDetail] = useState<ModelDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<FlashbarProps.MessageDefinition[]>([]);
  const navigate = useNavigate();

  const pushFlash = useCallback((type: FlashbarProps.Type, content: React.ReactNode) => {
    const id = `f-${++flashId}`;
    setFlash((prev) => [
      { id, type, content, dismissible: true, onDismiss: () => setFlash((p) => p.filter((m) => m.id !== id)) },
      ...prev.slice(0, 2),
    ]);
  }, []);

  const loadList = useCallback(async () => {
    try {
      const r = await api.get<{ items: ModelSummary[]; pipeline_note: string }>('/api/v1/fuse/models');
      setModels(r.items);
      setPipelineNote(r.pipeline_note);
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  async function openModel(id: string): Promise<void> {
    try {
      setDetail(await api.get<ModelDetail>(`/api/v1/fuse/models/${id}`));
    } catch (e) {
      pushFlash('error', e instanceof ApiError ? e.message : String(e));
    }
  }

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="IFC models parsed to canonical element records with GUID-level revision ledger, geo-registration and twin bindings — the iTwin iModel pattern at honest demo scale."
          actions={<Button onClick={() => navigate('/fuse/inspector')}>Fusion Inspector</Button>}
        >
          Engineering Models
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Flashbar items={flash} />
        {error && <Alert type="error" header="Fuse service unavailable">{error}</Alert>}
        {pipelineNote && <Alert type="info">{pipelineNote}</Alert>}

        <Cards<ModelSummary>
          cardDefinition={{
            header: (m) => (
              <Link fontSize="heading-m" onFollow={() => void openModel(m.model_id)}>{m.name}</Link>
            ),
            sections: [
              { id: 'src', header: 'Source file', content: (m) => <span className="twc-mono">{m.source_file} ({m.schema})</span> },
              { id: 'disc', header: 'Discipline', content: (m) => m.discipline },
              { id: 'elements', header: 'Elements', content: (m) => `${m.element_count.toLocaleString('en-IN')} — v${m.current_version}` },
              {
                id: 'geo', header: 'Geo-registration',
                content: (m) =>
                  m.geo_status === 'geo-registered' ? (
                    <StatusIndicator type="success">geo-registered</StatusIndicator>
                  ) : (
                    <StatusIndicator type="warning">INDICATIVE — watermark applies</StatusIndicator>
                  ),
              },
              {
                id: 'bind', header: 'Twin bindings',
                content: (m) => `${m.bound_elements.toLocaleString('en-IN')} bound via ${m.binding_rules.toLocaleString('en-IN')} rule(s)`,
              },
              { id: 'mode', header: 'DATA_MODE', content: (m) => <Badge color={MODE_BADGE[m.data_mode]}>{m.data_mode}</Badge> },
            ],
          }}
          cardsPerRow={[{ cards: 1 }, { minWidth: 640, cards: 2 }]}
          items={models}
          trackBy="model_id"
          loading={loading}
          loadingText="Loading engineering models"
          selectionType="single"
          selectedItems={detail ? models.filter((m) => m.model_id === detail.model_id) : []}
          onSelectionChange={(e) => {
            const m = e.detail.selectedItems[0];
            if (m) void openModel(m.model_id);
          }}
          header={<Header variant="h2" counter={`(${models.length})`}>Model registry</Header>}
          empty={
            <Box textAlign="center" color="text-body-secondary" padding="l">
              <SpaceBetween size="xs">
                <Box variant="strong">No engineering models yet</Box>
                <Box>Upload an IFC file through the connector catalog — the fuse pipeline parses it to canonical elements.</Box>
                <Button onClick={() => navigate('/connectors')}>Open connector catalog</Button>
              </SpaceBetween>
            </Box>
          }
        />

        {detail && (
          <ModelDetailView
            model={detail}
            onRefresh={() => {
              void openModel(detail.model_id);
              void loadList();
            }}
            pushFlash={pushFlash}
          />
        )}
        {!detail && !loading && models.length > 0 && (
          <Box color="text-body-secondary" textAlign="center" padding="m">
            Select a model card to open elements, the revision ledger, geo-registration and twin bindings.
          </Box>
        )}
      </SpaceBetween>
    </ContentLayout>
  );
}

// ---------------- detail view ----------------

function ModelDetailView({
  model, onRefresh, pushFlash,
}: {
  model: ModelDetail;
  onRefresh: () => void;
  pushFlash: (type: FlashbarProps.Type, content: React.ReactNode) => void;
}): JSX.Element {
  return (
    <Container
      header={
        <Header
          variant="h2"
          description={`Imported by ${model.uploaded_by} · last ingest ${istTime(model.ingested_at)} IST · source ${model.source_id}`}
          actions={<Badge color={MODE_BADGE[model.data_mode]}>{model.data_mode}</Badge>}
        >
          {model.name}
        </Header>
      }
    >
      <Tabs
        tabs={[
          { id: 'elements', label: `Elements (${model.elements.length})`, content: <ElementsTab elements={model.elements} /> },
          { id: 'revisions', label: `Revisions (${model.versions.length})`, content: <RevisionsTab model={model} onRefresh={onRefresh} pushFlash={pushFlash} /> },
          { id: 'geo', label: 'Geo-registration', content: <GeoTab model={model} onRefresh={onRefresh} pushFlash={pushFlash} /> },
          { id: 'bindings', label: `Bindings (${model.bindings.reduce((s, r) => s + r.bound.length, 0)})`, content: <BindingsTab model={model} onRefresh={onRefresh} pushFlash={pushFlash} /> },
        ]}
      />
    </Container>
  );
}

function ElementsTab({ elements }: { elements: IfcElement[] }): JSX.Element {
  const [classFilter, setClassFilter] = useState<SelectProps.Option>(ANY);
  const [storeyFilter, setStoreyFilter] = useState<SelectProps.Option>(ANY);

  const classes = useMemo(() => [...new Set(elements.map((e) => e.ifc_class))].sort(), [elements]);
  const storeys = useMemo(() => [...new Set(elements.map((e) => e.storey))].sort(), [elements]);
  const filtered = elements.filter(
    (e) => (!classFilter.value || e.ifc_class === classFilter.value) && (!storeyFilter.value || e.storey === storeyFilter.value),
  );

  return (
    <Table<IfcElement>
      variant="embedded"
      header={
        <Header variant="h3" counter={`(${filtered.length}/${elements.length})`} description="Canonical element records: GUID, IFC class, storey/system and parsed property set.">
          IFC elements
        </Header>
      }
      filter={
        <Grid gridDefinition={[{ colspan: 4 }, { colspan: 4 }]}>
          <Select options={[ANY, ...classes.map((c) => ({ label: c, value: c }))]} selectedOption={classFilter} onChange={(e) => setClassFilter(e.detail.selectedOption)} placeholder="IFC class" />
          <Select options={[ANY, ...storeys.map((s) => ({ label: s, value: s }))]} selectedOption={storeyFilter} onChange={(e) => setStoreyFilter(e.detail.selectedOption)} placeholder="Storey" />
        </Grid>
      }
      items={filtered}
      trackBy="guid"
      stickyHeader
      resizableColumns
      columnDefinitions={[
        { id: 'guid', header: 'GlobalId', cell: (e) => <span className="twc-mono">{e.guid}</span> },
        { id: 'class', header: 'IFC class', cell: (e) => <Badge color="grey">{e.ifc_class}</Badge> },
        { id: 'name', header: 'Name', minWidth: 200, cell: (e) => e.name },
        { id: 'storey', header: 'Storey', cell: (e) => e.storey },
        { id: 'system', header: 'System', cell: (e) => e.system },
        { id: 'material', header: 'Material', cell: (e) => e.properties.material },
        { id: 'weight', header: 'Weight (t)', cell: (e) => e.properties.weight_t.toLocaleString('en-IN', { maximumFractionDigits: 1 }) },
      ]}
      empty={<Box textAlign="center" color="text-body-secondary" padding="l">No elements match the filters.</Box>}
    />
  );
}

function DiffTiles({ diff }: { diff: ModelVersionDiff }): JSX.Element {
  return (
    <ColumnLayout columns={3} variant="text-grid">
      <div>
        <Box variant="awsui-key-label">Added</Box>
        <Box fontSize="display-l" fontWeight="bold">{diff.added.toLocaleString('en-IN')}</Box>
        <Badge color="green">new GUIDs</Badge>
      </div>
      <div>
        <Box variant="awsui-key-label">Removed</Box>
        <Box fontSize="display-l" fontWeight="bold">{diff.removed.toLocaleString('en-IN')}</Box>
        <Badge color="red">retired GUIDs</Badge>
      </div>
      <div>
        <Box variant="awsui-key-label">Modified</Box>
        <Box fontSize="display-l" fontWeight="bold">{diff.modified.toLocaleString('en-IN')}</Box>
        <Badge color="blue">property deltas</Badge>
      </div>
    </ColumnLayout>
  );
}

function RevisionsTab({
  model, onRefresh, pushFlash,
}: {
  model: ModelDetail;
  onRefresh: () => void;
  pushFlash: (type: FlashbarProps.Type, content: React.ReactNode) => void;
}): JSX.Element {
  const [busy, setBusy] = useState(false);
  const [selectedVersion, setSelectedVersion] = useState<ModelVersion | null>(model.versions[model.versions.length - 1] ?? null);
  const byGuid = useMemo(() => new Map(model.elements.map((e) => [e.guid, e])), [model.elements]);

  async function resync(): Promise<void> {
    setBusy(true);
    try {
      const r = await api.post<{ version: ModelVersion; diff: ModelVersionDiff }>(`/api/v1/fuse/models/${model.model_id}/resync`);
      pushFlash(
        'success',
        `Re-sync complete — v${r.version.version}: +${r.diff.added} added, −${r.diff.removed} removed, ~${r.diff.modified} modified. Element-level diff appended to the revision ledger (FR-FUS-021).`,
      );
      onRefresh();
    } catch (e) {
      pushFlash('error', e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const diffRows = selectedVersion?.diff
    ? ([
        ...selectedVersion.diff.element_guids.added.map((g) => ({ bucket: 'added' as const, guid: g })),
        ...selectedVersion.diff.element_guids.removed.map((g) => ({ bucket: 'removed' as const, guid: g })),
        ...selectedVersion.diff.element_guids.modified.map((g) => ({ bucket: 'modified' as const, guid: g })),
      ])
    : [];

  return (
    <SpaceBetween size="l">
      <Table<ModelVersion>
        variant="embedded"
        header={
          <Header
            variant="h3"
            counter={`(${model.versions.length})`}
            description="Re-uploading the same model creates the next version with a GUID-level diff — the iTwin change-ledger pattern at demo scale."
            actions={
              <Button variant="primary" loading={busy} onClick={() => void resync()}>
                Re-sync model
              </Button>
            }
          >
            Revision ledger
          </Header>
        }
        items={[...model.versions].reverse()}
        trackBy={(v) => String(v.version)}
        selectionType="single"
        selectedItems={selectedVersion ? [selectedVersion] : []}
        onSelectionChange={(e) => setSelectedVersion(e.detail.selectedItems[0] ?? null)}
        columnDefinitions={[
          { id: 'v', header: 'Version', cell: (v) => (v.version === model.current_version ? <Badge color="green">v{v.version} — current</Badge> : `v${v.version}`) },
          { id: 'at', header: 'Imported (IST)', cell: (v) => istTime(v.imported_at) },
          { id: 'count', header: 'Elements', cell: (v) => v.element_count.toLocaleString('en-IN') },
          {
            id: 'diff', header: 'Diff vs previous',
            cell: (v) => (v.diff ? `+${v.diff.added} / −${v.diff.removed} / ~${v.diff.modified}` : '— initial import'),
          },
          { id: 'note', header: 'Note', minWidth: 240, cell: (v) => v.note },
        ]}
      />

      {selectedVersion?.diff ? (
        <Container header={<Header variant="h3">Diff — v{selectedVersion.version - 1} → v{selectedVersion.version}</Header>}>
          <SpaceBetween size="m">
            <DiffTiles diff={selectedVersion.diff} />
            <Table
              variant="embedded"
              items={diffRows}
              trackBy={(r) => `${r.bucket}-${r.guid}`}
              columnDefinitions={[
                {
                  id: 'bucket', header: 'Change',
                  cell: (r) => <Badge color={r.bucket === 'added' ? 'green' : r.bucket === 'removed' ? 'red' : 'blue'}>{r.bucket}</Badge>,
                },
                { id: 'guid', header: 'GlobalId', cell: (r) => <span className="twc-mono">{r.guid}</span> },
                { id: 'name', header: 'Element', cell: (r) => byGuid.get(r.guid)?.name ?? '(no longer in current model)' },
                { id: 'class', header: 'IFC class', cell: (r) => byGuid.get(r.guid)?.ifc_class ?? '—' },
              ]}
              empty={<Box color="text-body-secondary" padding="s">No element changes recorded.</Box>}
            />
            <Box color="text-body-secondary" fontSize="body-s">
              Visual compare (colour overlay old/new in the 3D scene) accompanies this ledger in the scene viewer; the demo delta is
              deterministic so narration is repeatable.
            </Box>
          </SpaceBetween>
        </Container>
      ) : (
        <Box color="text-body-secondary">v{selectedVersion?.version ?? 1} is the initial import — no diff. Select a later version or run a re-sync.</Box>
      )}
    </SpaceBetween>
  );
}

function GeoTab({
  model, onRefresh, pushFlash,
}: {
  model: ModelDetail;
  onRefresh: () => void;
  pushFlash: (type: FlashbarProps.Type, content: React.ReactNode) => void;
}): JSX.Element {
  const g = model.geo_registration;
  const [lon, setLon] = useState(g.anchor ? g.anchor.lon.toFixed(6) : '72.352000');
  const [lat, setLat] = useState(g.anchor ? g.anchor.lat.toFixed(6) : '17.985000');
  const [rot, setRot] = useState(g.anchor ? String(g.anchor.rotation_deg) : '0');
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();

  async function register(): Promise<void> {
    setBusy(true);
    try {
      await api.post(`/api/v1/fuse/models/${model.model_id}/register`, {
        lon: parseFloat(lon), lat: parseFloat(lat), rotation_deg: parseFloat(rot),
      });
      pushFlash(
        'success',
        <SpaceBetween direction="horizontal" size="xs" alignItems="center">
          <span>{model.name} is now geo-registered — the INDICATIVE watermark is lifted (FR-FUS-020).</span>
          <Button onClick={() => navigate('/map')}>View on map</Button>
        </SpaceBetween>,
      );
      onRefresh();
    } catch (e) {
      pushFlash('error', e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SpaceBetween size="l">
      {g.status === 'geo-registered' ? (
        <Alert type="success" header="Geo-registered">
          Anchor recorded {g.registered_at ? `${istTime(g.registered_at)} IST` : ''} by {g.registered_by ?? '—'}. {g.transform_note}
        </Alert>
      ) : (
        <Alert type="warning" header="INDICATIVE — watermark applies">
          This model has no recorded anchor. Per the GIS discipline rule (FR-FUS-020) it renders with an INDICATIVE watermark on every
          map and scene until origin + rotation are registered below.
        </Alert>
      )}

      <ColumnLayout columns={2}>
        <KeyValuePairs
          columns={1}
          items={[
            {
              label: 'Status',
              value: g.status === 'geo-registered'
                ? <StatusIndicator type="success">geo-registered</StatusIndicator>
                : <StatusIndicator type="warning">indicative</StatusIndicator>,
            },
            { label: 'Anchor', value: g.anchor ? `${g.anchor.lon.toFixed(6)}, ${g.anchor.lat.toFixed(6)} @ ${g.anchor.rotation_deg}°` : 'not recorded' },
            { label: 'Transform', value: g.transform_note },
          ]}
        />
        <SpaceBetween size="s">
          <Header variant="h3" description="Enter origin + rotation (or pick anchor points on the map in the deployment profile).">
            Geo-registration wizard
          </Header>
          <ColumnLayout columns={3}>
            <FormField label="Longitude (EPSG:4326)">
              <Input type="number" value={lon} onChange={(e) => setLon(e.detail.value)} />
            </FormField>
            <FormField label="Latitude">
              <Input type="number" value={lat} onChange={(e) => setLat(e.detail.value)} />
            </FormField>
            <FormField label="Rotation (° from north)">
              <Input type="number" value={rot} onChange={(e) => setRot(e.detail.value)} />
            </FormField>
          </ColumnLayout>
          <Button variant="primary" loading={busy} onClick={() => void register()}>
            {g.status === 'geo-registered' ? 'Re-register anchor' : 'Register — lift watermark'}
          </Button>
        </SpaceBetween>
      </ColumnLayout>
    </SpaceBetween>
  );
}

function BindingsTab({
  model, onRefresh, pushFlash,
}: {
  model: ModelDetail;
  onRefresh: () => void;
  pushFlash: (type: FlashbarProps.Type, content: React.ReactNode) => void;
}): JSX.Element {
  const [rule, setRule] = useState('');
  const [busy, setBusy] = useState(false);
  const select = useSelection((s) => s.select);
  const navigate = useNavigate();
  const byGuid = useMemo(() => new Map(model.elements.map((e) => [e.guid, e])), [model.elements]);
  const boundRows = model.bindings.flatMap((r) => r.bound.map((b) => ({ ...b, rule: r.rule })));

  async function applyRule(): Promise<void> {
    setBusy(true);
    try {
      const r = await api.post<{ bound: { guid: string }[] }>(`/api/v1/fuse/models/${model.model_id}/bindings`, { rule });
      pushFlash('success', `Rule applied — ${r.bound.length} element(s) bound to twin entities (FR-FUS-023).`);
      setRule('');
      onRefresh();
    } catch (e) {
      pushFlash('error', e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SpaceBetween size="l">
      <Alert type="info" header="Bulk binding rules — the fusion money-shot (FR-FUS-023)">
        A rule maps IFC elements to twin entities by class + name pattern, so a crane&apos;s BIM element, GIS position and live PLC tags
        meet on one twin card. Bindings are evaluated in bulk — no element-by-element clicking.
      </Alert>

      <SpaceBetween size="s">
        <Header variant="h3" counter={`(${model.bindings.length})`}>Rules</Header>
        {model.bindings.map((r, i) => (
          <SpaceBetween key={i} direction="horizontal" size="xs" alignItems="center">
            <Badge color="blue">{r.bound.length} bound</Badge>
            <span className="twc-mono">{r.rule}</span>
            <Box color="text-body-secondary" fontSize="body-s">by {r.created_by} · {istTime(r.created_at)} IST</Box>
          </SpaceBetween>
        ))}
        {model.bindings.length === 0 && (
          <Box color="text-body-secondary">No rules yet — apply the first bulk rule below to bind elements to twins.</Box>
        )}
        <Grid gridDefinition={[{ colspan: 8 }, { colspan: 4 }]}>
          <Input
            value={rule}
            onChange={(e) => setRule(e.detail.value)}
            placeholder="IfcElementAssembly[name~=Crane] → port.QuayCrane"
          />
          <Button loading={busy} disabled={!rule} onClick={() => void applyRule()}>Apply rule</Button>
        </Grid>
      </SpaceBetween>

      <Table
        variant="embedded"
        header={
          <Header variant="h3" counter={`(${boundRows.length})`} description="Click an entity to open its universal twin card — live telemetry, docs and graph links beside the BIM element.">
            Bound elements
          </Header>
        }
        items={boundRows}
        trackBy={(r) => `${r.guid}-${r.entity_id}`}
        columnDefinitions={[
          { id: 'guid', header: 'IFC GlobalId', cell: (r) => <span className="twc-mono">{r.guid}</span> },
          { id: 'el', header: 'Element', cell: (r) => byGuid.get(r.guid)?.name ?? '—' },
          { id: 'class', header: 'IFC class', cell: (r) => byGuid.get(r.guid)?.ifc_class ?? '—' },
          { id: 'entity', header: 'Twin entity', cell: (r) => <Link onFollow={() => select(r.entity_id)}>{r.entity_id}</Link> },
          { id: 'rule', header: 'Via rule', minWidth: 240, cell: (r) => <span className="twc-mono">{r.rule}</span> },
        ]}
        empty={<Box color="text-body-secondary" padding="s">No elements bound yet.</Box>}
        footer={
          <Box textAlign="center">
            <Button onClick={() => navigate('/fuse/inspector')}>Open Fusion Inspector</Button>
          </Box>
        }
      />
    </SpaceBetween>
  );
}
