/**
 * Fusion Inspector (§8.5, FR-FUS-040, D1-1) — THE fusion money-shot.
 * Split view: left = engineering context (IFC element, revision status,
 * geo-registration, 3D scene entry); right = the LIVE twin side via the
 * universal TwinCardPanel for the bound entity. One twin: BIM element +
 * GIS position + live PLC tags + O&M docs.
 */

import { useEffect, useMemo, useState } from 'react';
import Alert from '@cloudscape-design/components/alert';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import FormField from '@cloudscape-design/components/form-field';
import Grid from '@cloudscape-design/components/grid';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Select, { type SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Spinner from '@cloudscape-design/components/spinner';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useNavigate } from 'react-router-dom';
import { api, ApiError } from '../../api/client';
import { TwinCardPanel } from '../../components/TwinCardPanel';
import { MODE_BADGE, istTime, type ModelDetail, type ModelSummary } from './types';

const DEFAULT_ENTITY = 'twn-qc-05';

export default function FusionInspectorPage(): JSX.Element {
  const [models, setModels] = useState<ModelSummary[]>([]);
  const [model, setModel] = useState<ModelDetail | null>(null);
  const [elementGuid, setElementGuid] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    api
      .get<{ items: ModelSummary[] }>('/api/v1/fuse/models')
      .then((r) => {
        setModels(r.items);
        const first = r.items.find((m) => m.model_id === 'model-crane-mhx65') ?? r.items[0];
        if (first) return loadModel(first.model_id);
        setLoading(false);
        return undefined;
      })
      .catch((e) => {
        setError(e instanceof ApiError ? e.message : String(e));
        setLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function loadModel(id: string): Promise<void> {
    setLoading(true);
    try {
      const m = await api.get<ModelDetail>(`/api/v1/fuse/models/${id}`);
      setModel(m);
      // Default to the element bound to twn-qc-05, else the first bound element, else the first element.
      const bound = m.bindings.flatMap((r) => r.bound);
      const preferred = bound.find((b) => b.entity_id === DEFAULT_ENTITY) ?? bound[0];
      setElementGuid(preferred?.guid ?? m.elements[0]?.guid ?? null);
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }

  const element = useMemo(() => model?.elements.find((e) => e.guid === elementGuid) ?? null, [model, elementGuid]);
  const boundEntity = useMemo(() => {
    if (!model || !element) return null;
    for (const r of model.bindings) {
      const hit = r.bound.find((b) => b.guid === element.guid);
      if (hit) return { entity_id: hit.entity_id, rule: r.rule };
    }
    return null;
  }, [model, element]);

  const lastDiff = model?.versions[model.versions.length - 1]?.diff;

  const modelOptions: SelectProps.Option[] = models.map((m) => ({ label: m.name, value: m.model_id, description: m.source_file }));
  const elementOptions: SelectProps.Option[] = (model?.elements ?? []).map((e) => ({
    label: e.name, value: e.guid, description: `${e.ifc_class} · ${e.guid}`,
    tags: model?.bindings.some((r) => r.bound.some((b) => b.guid === e.guid)) ? ['bound'] : undefined,
  }));

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="One twin: BIM element + GIS position + live PLC tags + O&M docs. Left, the engineering record from the IFC pipeline; right, the same asset's live universal twin card — reachable in one click from map, scene, graph or search."
          actions={<Button onClick={() => navigate('/fuse/models')}>Engineering models</Button>}
        >
          Fusion Inspector
        </Header>
      }
    >
      <SpaceBetween size="l">
        {error && <Alert type="error" header="Fuse service unavailable">{error}</Alert>}

        <Grid gridDefinition={[{ colspan: { default: 12, m: 6 } }, { colspan: { default: 12, m: 6 } }]}>
          {/* Left: engineering context */}
          <Container
            header={
              <Header
                variant="h2"
                description="Canonical IFC record, revision status and geo-registration for the selected element."
                actions={model && <Badge color={MODE_BADGE[model.data_mode]}>{model.data_mode}</Badge>}
              >
                Engineering context
              </Header>
            }
          >
            <SpaceBetween size="m">
              <FormField label="Model" stretch>
                <Select
                  options={modelOptions}
                  selectedOption={model ? { label: model.name, value: model.model_id } : null}
                  onChange={(e) => {
                    if (e.detail.selectedOption.value) void loadModel(e.detail.selectedOption.value);
                  }}
                  placeholder="Select engineering model"
                  loadingText="Loading models"
                  statusType={loading ? 'loading' : 'finished'}
                />
              </FormField>
              <FormField label="IFC element" stretch>
                <Select
                  options={elementOptions}
                  selectedOption={element ? { label: element.name, value: element.guid } : null}
                  onChange={(e) => setElementGuid(e.detail.selectedOption.value ?? null)}
                  placeholder="Select element"
                  filteringType="auto"
                />
              </FormField>

              {loading && <Spinner size="large" />}

              {element && model && (
                <SpaceBetween size="m">
                  <KeyValuePairs
                    columns={2}
                    items={[
                      { label: 'GlobalId', value: <span className="twc-mono">{element.guid}</span> },
                      { label: 'IFC class', value: <Badge color="grey">{element.ifc_class}</Badge> },
                      { label: 'Storey', value: element.storey },
                      { label: 'System', value: element.system },
                      { label: 'Material', value: element.properties.material },
                      { label: 'Weight', value: `${element.properties.weight_t.toLocaleString('en-IN', { maximumFractionDigits: 1 })} t` },
                    ]}
                  />
                  <KeyValuePairs
                    columns={2}
                    items={[
                      {
                        label: 'BIM revision',
                        value: (
                          <SpaceBetween direction="horizontal" size="xs" alignItems="center">
                            <Badge color="green">v{model.current_version}</Badge>
                            <Box fontSize="body-s" color="text-body-secondary">
                              {lastDiff ? `last diff +${lastDiff.added}/−${lastDiff.removed}/~${lastDiff.modified}` : 'initial import'} · {istTime(model.ingested_at)} IST
                            </Box>
                          </SpaceBetween>
                        ),
                      },
                      {
                        label: 'Geo-registration',
                        value: model.geo_registration.status === 'geo-registered'
                          ? <StatusIndicator type="success">geo-registered</StatusIndicator>
                          : <StatusIndicator type="warning">INDICATIVE — watermark</StatusIndicator>,
                      },
                      {
                        label: 'Anchor',
                        value: model.geo_registration.anchor
                          ? `${model.geo_registration.anchor.lon.toFixed(5)}, ${model.geo_registration.anchor.lat.toFixed(5)} @ ${model.geo_registration.anchor.rotation_deg}°`
                          : 'not recorded',
                      },
                      {
                        label: 'Binding',
                        value: boundEntity
                          ? <span className="twc-mono">{boundEntity.rule}</span>
                          : <Box color="text-body-secondary" fontSize="body-s">element not bound — apply a bulk rule under Models → Bindings</Box>,
                      },
                    ]}
                  />
                  <SpaceBetween direction="horizontal" size="xs">
                    <Button variant="primary" onClick={() => navigate('/scenes/view/scene-berth4')}>Open 3D scene — Berth 4</Button>
                    <Button onClick={() => navigate('/fuse/models')}>Revision ledger</Button>
                  </SpaceBetween>
                </SpaceBetween>
              )}
              {!loading && !element && !error && (
                <Box color="text-body-secondary" textAlign="center" padding="m">
                  No engineering models registered yet — upload an IFC file via the connector catalog to populate this view.
                </Box>
              )}
            </SpaceBetween>
          </Container>

          {/* Right: live twin side */}
          <Container
            header={
              <Header
                variant="h2"
                description="Universal twin card for the bound entity — live telemetry via WebSocket, linked O&M documents, graph relationships and open alerts."
                actions={
                  boundEntity ? <Badge color="green">bound element</Badge> : <Badge color="grey">no binding</Badge>
                }
              >
                Live twin — {boundEntity?.entity_id ?? DEFAULT_ENTITY}
              </Header>
            }
          >
            <TwinCardPanel entityId={boundEntity?.entity_id ?? DEFAULT_ENTITY} />
          </Container>
        </Grid>
      </SpaceBetween>
    </ContentLayout>
  );
}
