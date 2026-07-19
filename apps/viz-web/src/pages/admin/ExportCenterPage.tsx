/**
 * Export Center (FR-INT-001, §15.3) — entities CSV/GeoJSON/JSON, graph JSON,
 * telemetry CSV, scene glTF structure export, IFC-subset SPF. Every export
 * downloads with its provenance manifest (sources, DATA_MODE mix, assumptions).
 */

import { useEffect, useState } from 'react';
import Alert from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Modal from '@cloudscape-design/components/modal';
import Select, { type SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { channelsFor } from '@twincore/shared';
import { api, ApiError } from '../../api/client';
import { usePlatformClock } from '../../state/live';

interface ExportEnvelope {
  provenance: {
    exported_at: string;
    workspace: string;
    sources: string[];
    data_mode_mix: Record<string, number>;
    assumption_ids: string[];
    generator: string;
  };
  filename: string;
  media_type: string;
  content: string;
}

type Opt = SelectProps.Option;

function download(env: ExportEnvelope): void {
  const blob = new Blob([env.content], { type: env.media_type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = env.filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function ExportCenterPage(): JSX.Element {
  const [entityOpts, setEntityOpts] = useState<Opt[]>([]);
  const [sceneOpts, setSceneOpts] = useState<Opt[]>([]);
  const [modelOpts, setModelOpts] = useState<Opt[]>([]);

  const [entFormat, setEntFormat] = useState<Opt>({ value: 'csv', label: 'CSV' });
  const [telEntity, setTelEntity] = useState<Opt | null>(null);
  const [telChannel, setTelChannel] = useState<Opt | null>(null);
  const [telWindow, setTelWindow] = useState<Opt>({ value: '24', label: 'Last 24 h' });
  const [scene, setScene] = useState<Opt | null>(null);
  const [model, setModel] = useState<Opt | null>(null);

  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [manifest, setManifest] = useState<ExportEnvelope | null>(null);
  const { nowMs } = usePlatformClock(); // platform clock, not wall clock — replay-coherent export windows

  useEffect(() => {
    api.get<{ items: { entity_id: string; display_name: string }[] }>('/api/v1/entities?limit=500')
      .then((r) => {
        const withChannels = r.items.filter((e) => channelsFor(e.entity_id).length > 0);
        setEntityOpts(withChannels.map((e) => ({ value: e.entity_id, label: `${e.display_name} (${e.entity_id})` })));
        const first = withChannels[0];
        if (first) {
          setTelEntity({ value: first.entity_id, label: `${first.display_name} (${first.entity_id})` });
          const ch = channelsFor(first.entity_id)[0];
          if (ch) setTelChannel({ value: ch, label: ch });
        }
      })
      .catch(() => undefined);
    api.get<{ items: { scene_id: string; name: string }[] }>('/api/v1/scenes')
      .then((r) => {
        setSceneOpts(r.items.map((s) => ({ value: s.scene_id, label: s.name })));
        if (r.items[0]) setScene({ value: r.items[0].scene_id, label: r.items[0].name });
      })
      .catch(() => undefined);
    api.get<{ items: { model_id: string; name: string; bound_elements: number }[] }>('/api/v1/fuse/models')
      .then((r) => {
        setModelOpts(r.items.map((m) => ({ value: m.model_id, label: `${m.name} — ${m.bound_elements} bound elements` })));
        if (r.items[0]) setModel({ value: r.items[0].model_id, label: r.items[0].name });
      })
      .catch(() => undefined);
  }, []);

  async function run(kind: string, path: string): Promise<void> {
    setBusy(kind);
    setError('');
    try {
      const env = await api.get<ExportEnvelope>(path);
      download(env);
      setManifest(env);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'export failed');
    } finally {
      setBusy(null);
    }
  }

  const telChannels: Opt[] = telEntity?.value ? channelsFor(telEntity.value).map((c) => ({ value: c, label: c })) : [];

  return (
    <ContentLayout
      header={
        <Header variant="h1" description="Open-format exit ramps for every dataset — GeoJSON, CSV, JSON, glTF, IFC-subset. Every export bundles a provenance manifest: sources, DATA_MODE mix, and assumption ids (FR-INT-001).">
          Export Center
        </Header>
      }
    >
      <SpaceBetween size="l">
        {error ? <Alert type="error" header="Export failed">{error}</Alert> : null}

        <ColumnLayout columns={2}>
          <Container header={<Header variant="h2" description="Full registry — attributes, types, lifecycle; GeoJSON carries entity geometry.">Entities</Header>}>
            <SpaceBetween size="s">
              <FormField label="Format">
                <Select
                  selectedOption={entFormat}
                  onChange={({ detail }) => setEntFormat(detail.selectedOption)}
                  options={[{ value: 'csv', label: 'CSV' }, { value: 'geojson', label: 'GeoJSON' }, { value: 'json', label: 'JSON' }]}
                />
              </FormField>
              <Button loading={busy === 'entities'} onClick={() => void run('entities', `/api/v1/export/entities?format=${entFormat.value}`)}>
                Export entities
              </Button>
            </SpaceBetween>
          </Container>

          <Container header={<Header variant="h2" description="Knowledge graph — nodes and typed, directional edges.">Graph</Header>}>
            <SpaceBetween size="s">
              <Box color="text-body-secondary">Nodes (entity id, name, types) + all relationships as JSON.</Box>
              <Button loading={busy === 'graph'} onClick={() => void run('graph', '/api/v1/export/graph?format=json')}>
                Export graph JSON
              </Button>
            </SpaceBetween>
          </Container>

          <Container header={<Header variant="h2" description="History window for one entity/channel as CSV rows with DATA_MODE stamps.">Telemetry</Header>}>
            <SpaceBetween size="s">
              <FormField label="Entity">
                <Select
                  selectedOption={telEntity}
                  onChange={({ detail }) => {
                    setTelEntity(detail.selectedOption);
                    const ch = detail.selectedOption.value ? channelsFor(detail.selectedOption.value)[0] : undefined;
                    setTelChannel(ch ? { value: ch, label: ch } : null);
                  }}
                  options={entityOpts}
                  filteringType="auto"
                  placeholder="Choose an entity"
                />
              </FormField>
              <FormField label="Channel">
                <Select selectedOption={telChannel} onChange={({ detail }) => setTelChannel(detail.selectedOption)} options={telChannels} placeholder="Choose a channel" />
              </FormField>
              <FormField label="Window">
                <Select
                  selectedOption={telWindow}
                  onChange={({ detail }) => setTelWindow(detail.selectedOption)}
                  options={[{ value: '6', label: 'Last 6 h' }, { value: '24', label: 'Last 24 h' }, { value: '72', label: 'Last 72 h' }]}
                />
              </FormField>
              <Button
                loading={busy === 'telemetry'}
                disabled={!telEntity?.value || !telChannel?.value}
                onClick={() => {
                  const to = new Date(nowMs).toISOString();
                  const from = new Date(nowMs - parseInt(telWindow.value ?? '24', 10) * 3600_000).toISOString();
                  void run('telemetry', `/api/v1/export/telemetry?entity=${telEntity!.value}&channel=${telChannel!.value}&from=${from}&to=${to}&format=csv`);
                }}
              >
                Export telemetry CSV
              </Button>
            </SpaceBetween>
          </Container>

          <Container header={<Header variant="h2" description="glTF 2.0 structure export — node graph and transforms; mesh geometry travels in the full asset pipeline (stated honestly in the file).">Scene (glTF)</Header>}>
            <SpaceBetween size="s">
              <FormField label="Scene">
                <Select selectedOption={scene} onChange={({ detail }) => setScene(detail.selectedOption)} options={sceneOpts} placeholder="Choose a scene" />
              </FormField>
              <Button loading={busy === 'scene'} disabled={!scene?.value} onClick={() => void run('scene', `/api/v1/export/scene/${scene!.value}?format=gltf`)}>
                Export scene glTF
              </Button>
            </SpaceBetween>
          </Container>

          <Container header={<Header variant="h2" description="ISO-10303-21 (SPF) subset of bound BIM elements with twin bindings annotated (§15.3 IFC-subset).">IFC-subset</Header>}>
            <SpaceBetween size="s">
              <FormField label="Engineering model">
                <Select selectedOption={model} onChange={({ detail }) => setModel(detail.selectedOption)} options={modelOpts} placeholder="Choose a model" />
              </FormField>
              <Button loading={busy === 'ifc'} disabled={!model?.value} onClick={() => void run('ifc', `/api/v1/export/ifc-subset/${model!.value}`)}>
                Export IFC-subset
              </Button>
            </SpaceBetween>
          </Container>

          <Container header={<Header variant="h2">Provenance guarantee</Header>}>
            <Box color="text-body-secondary">
              Each download is accompanied by a manifest naming its sources, DATA_MODE mix, and assumption ids where simulated data is involved — an export is
              never detached from its provenance. The manifest opens automatically after each export.
            </Box>
          </Container>
        </ColumnLayout>
      </SpaceBetween>

      <Modal
        visible={manifest !== null}
        onDismiss={() => setManifest(null)}
        header="Provenance manifest"
        size="medium"
        footer={
          <Box float="right">
            <Button variant="primary" onClick={() => setManifest(null)}>Close</Button>
          </Box>
        }
      >
        {manifest ? (
          <SpaceBetween size="m">
            <KeyValuePairs
              columns={2}
              items={[
                { label: 'File', value: <Box variant="code">{manifest.filename}</Box> },
                { label: 'Exported at', value: new Date(manifest.provenance.exported_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: false }) + ' IST' },
                { label: 'Workspace', value: manifest.provenance.workspace },
                { label: 'Generator', value: manifest.provenance.generator },
                { label: 'Sources', value: manifest.provenance.sources.join('; ') },
                {
                  label: 'DATA_MODE mix',
                  value: Object.entries(manifest.provenance.data_mode_mix).map(([k, n]) => `${k}: ${n.toLocaleString('en-IN')} records`).join(', ') || '—',
                },
                { label: 'Assumptions', value: manifest.provenance.assumption_ids.join(', ') || 'none' },
              ]}
            />
            <pre className="twc-mono" style={{ maxHeight: 200, overflow: 'auto' }}>{JSON.stringify(manifest.provenance, null, 2)}</pre>
          </SpaceBetween>
        ) : null}
      </Modal>
    </ContentLayout>
  );
}
