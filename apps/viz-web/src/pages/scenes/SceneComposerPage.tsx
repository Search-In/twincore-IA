/**
 * SceneComposerPage — the flagship D1-2 editor (§9.4, FR-VIZ-020; 3D Scenes
 * Studio low-code pattern). Three panes: node tree, live 3D canvas with
 * selection highlight + ground-plane drag, and an inspector form (transform,
 * tag binding with entity autosuggest + thresholds, behavior rules). Save
 * issues the same PATCH the public API exposes — composer and curl are peers.
 */

import { useCallback, useEffect, useState } from 'react';
import AttributeEditor from '@cloudscape-design/components/attribute-editor';
import Autosuggest from '@cloudscape-design/components/autosuggest';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Checkbox from '@cloudscape-design/components/checkbox';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import ExpandableSection from '@cloudscape-design/components/expandable-section';
import Flashbar, { type FlashbarProps } from '@cloudscape-design/components/flashbar';
import Form from '@cloudscape-design/components/form';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Icon, { type IconProps } from '@cloudscape-design/components/icon';
import Input from '@cloudscape-design/components/input';
import Modal from '@cloudscape-design/components/modal';
import RadioGroup from '@cloudscape-design/components/radio-group';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Spinner from '@cloudscape-design/components/spinner';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useNavigate, useParams } from 'react-router-dom';
import { api, ApiError } from '../../api/client';
import { channelsFor, type SceneDef, type SceneNode } from '@twincore/shared';
import { ASSET_LIBRARY } from './assets';
import { SceneCanvas } from './SceneCanvas';

const KIND_ICON: Record<SceneNode['kind'], IconProps.Name> = {
  gltf: 'file-open',
  procedural: 'grid-view',
  tag: 'location-pin',
  light: 'status-info',
  group: 'folder-open',
  terrain: 'zoom-to-fit',
};

const COLOR_OPTIONS = [
  { value: '#037f0c', label: 'Green — nominal' },
  { value: '#ff9900', label: 'Orange — warning' },
  { value: '#d13212', label: 'Red — critical' },
  { value: '#0972d3', label: 'Blue — info' },
  { value: '#0d7d87', label: 'Teal' },
  { value: '#7d2e68', label: 'Purple' },
  { value: '#5f6b7a', label: 'Grey — neutral' },
];

interface ThresholdRow { op: 'gte' | 'lt'; value: string; color: string }
interface RuleRow { when: 'lt' | 'lte' | 'gt' | 'gte' | 'eq'; value: string; color: string; pulse: boolean; badge: string }
interface EntityOption { value: string; label: string }

interface DraftState {
  name: string;
  pos: [string, string, string];
  rot: [string, string, string];
  scl: [string, string, string];
  hasTag: boolean;
  tagEntity: string;
  tagChannel: string;
  tagLabel: string;
  thresholds: ThresholdRow[];
  hasBehavior: boolean;
  behName: string;
  behEntity: string;
  behChannel: string;
  rules: RuleRow[];
}

const s3 = (t: [number, number, number]): [string, string, string] => [String(t[0]), String(t[1]), String(t[2])];
const n3 = (t: [string, string, string]): [number, number, number] | null => {
  const nums = t.map((x) => Number(x));
  return nums.every((x) => Number.isFinite(x)) ? (nums as [number, number, number]) : null;
};

function draftFrom(node: SceneNode): DraftState {
  const b = node.behaviors?.[0];
  return {
    name: node.name,
    pos: s3(node.transform.position),
    rot: s3(node.transform.rotation_deg),
    scl: s3(node.transform.scale),
    hasTag: !!node.tag,
    tagEntity: node.tag?.entity_id ?? '',
    tagChannel: node.tag?.channel ?? '',
    tagLabel: node.tag?.label ?? '',
    thresholds: (node.tag?.thresholds ?? []).map((t) => ({
      op: typeof t.lt === 'number' ? 'lt' : 'gte',
      value: String(typeof t.lt === 'number' ? t.lt : t.gte ?? 0),
      color: t.color,
    })),
    hasBehavior: !!b,
    behName: b?.name ?? 'Rule set',
    behEntity: b?.binding.entity_id ?? '',
    behChannel: b?.binding.channel ?? '',
    rules: (b?.rules ?? []).map((r) => ({
      when: r.when,
      value: String(r.value),
      color: r.then.color ?? '#d13212',
      pulse: !!r.then.pulse,
      badge: r.then.badge ?? '',
    })),
  };
}

function flatNodes(nodes: SceneNode[], depth = 0): { node: SceneNode; depth: number }[] {
  return nodes.flatMap((n) => [{ node: n, depth }, ...(n.children?.length ? flatNodes(n.children, depth + 1) : [])]);
}

export default function SceneComposerPage(): JSX.Element {
  const { sceneId } = useParams<{ sceneId: string }>();
  const [scene, setScene] = useState<SceneDef | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<DraftState | null>(null);
  const [flash, setFlash] = useState<FlashbarProps.MessageDefinition[]>([]);
  const [saving, setSaving] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [addRef, setAddRef] = useState('crane-sts');
  const [addName, setAddName] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [entityOptions, setEntityOptions] = useState<EntityOption[]>([]);
  const navigate = useNavigate();

  const load = useCallback((): Promise<SceneDef | null> => {
    if (!sceneId) return Promise.resolve(null);
    return api.get<SceneDef>(`/api/v1/scenes/${sceneId}`)
      .then((s) => { setScene(s); setError(null); return s; })
      .catch((e: ApiError) => { setError(e.message); return null; });
  }, [sceneId]);
  useEffect(() => { void load(); }, [load]);

  const selectedNode = scene && selectedId ? flatNodes(scene.nodes).find((x) => x.node.node_id === selectedId)?.node ?? null : null;

  const selectNode = (id: string | null): void => {
    setSelectedId(id);
    if (!id || !scene) { setDraft(null); return; }
    const n = flatNodes(scene.nodes).find((x) => x.node.node_id === id)?.node;
    setDraft(n ? draftFrom(n) : null);
  };

  const notify = (item: Omit<FlashbarProps.MessageDefinition, 'id' | 'dismissible' | 'onDismiss'>): void => {
    const id = `f-${Date.now()}`;
    setFlash([{ ...item, id, dismissible: true, onDismiss: () => setFlash((cur) => cur.filter((x) => x.id !== id)) }]);
  };

  const searchEntities = (q: string): void => {
    api.get<{ items: { entity_id: string; display_name: string }[] }>(`/api/v1/entities?q=${encodeURIComponent(q)}&limit=15`)
      .then((r) => setEntityOptions(r.items.map((e) => ({ value: e.entity_id, label: `${e.display_name} (${e.entity_id})` }))))
      .catch(() => setEntityOptions([]));
  };

  const save = async (): Promise<void> => {
    if (!sceneId || !selectedId || !draft) return;
    const position = n3(draft.pos), rotation = n3(draft.rot), scale = n3(draft.scl);
    if (!position || !rotation || !scale) {
      notify({ type: 'error', header: 'Transform invalid', content: 'Position, rotation and scale must be numeric triples.' });
      return;
    }
    const patch: Record<string, unknown> = {
      name: draft.name.trim() || selectedNode?.name,
      transform: { position, rotation_deg: rotation, scale },
      tag: draft.hasTag && draft.tagEntity && draft.tagChannel
        ? {
            entity_id: draft.tagEntity,
            channel: draft.tagChannel,
            label: draft.tagLabel || draft.tagEntity,
            thresholds: draft.thresholds
              .filter((t) => Number.isFinite(Number(t.value)))
              .map((t) => (t.op === 'lt' ? { lt: Number(t.value), color: t.color } : { gte: Number(t.value), color: t.color })),
          }
        : null,
      behaviors: draft.hasBehavior && draft.behEntity && draft.behChannel
        ? [{
            behavior_id: selectedNode?.behaviors?.[0]?.behavior_id,
            name: draft.behName || 'Rule set',
            binding: { entity_id: draft.behEntity, channel: draft.behChannel },
            rules: draft.rules
              .filter((r) => Number.isFinite(Number(r.value)))
              .map((r) => ({
                when: r.when,
                value: Number(r.value),
                then: { color: r.color, pulse: r.pulse, ...(r.badge ? { badge: r.badge } : {}) },
              })),
          }]
        : [],
    };
    setSaving(true);
    try {
      const res = await api.patch<{ version: number }>(`/api/v1/scenes/${sceneId}/nodes/${selectedId}`, patch);
      notify({ type: 'success', header: `Node saved — scene v${res.version}`, content: 'Open viewers apply this change live (≤ 30 s via poll fallback).' });
      await load();
    } catch (e) {
      notify({ type: 'error', header: 'Save failed', content: e instanceof ApiError ? `${e.message}${e.statusCode === 403 ? ' Switch to the Engineer role to edit scenes.' : ''}` : String(e) });
    } finally {
      setSaving(false);
    }
  };

  const addNode = async (): Promise<void> => {
    if (!sceneId) return;
    const meta = ASSET_LIBRARY.find((a) => a.asset_ref === addRef);
    if (!meta) return;
    try {
      const res = await api.post<{ node: SceneNode; version: number }>(`/api/v1/scenes/${sceneId}/nodes`, {
        name: addName.trim() || meta.name,
        kind: meta.kind,
        asset_ref: meta.kind === 'tag' ? undefined : meta.asset_ref,
        transform: { position: [0, 0, 0], rotation_deg: [0, 0, 0], scale: [1, 1, 1] },
      });
      setAddOpen(false);
      setAddName('');
      notify({ type: 'success', header: `Added ${res.node.name}`, content: `Scene v${res.version}. Select it in the tree, then drag on the ground plane to place it.` });
      const s = await load();
      if (s) {
        setSelectedId(res.node.node_id);
        setDraft(draftFrom(res.node));
      }
    } catch (e) {
      setAddOpen(false);
      notify({ type: 'error', header: 'Add node failed', content: e instanceof ApiError ? e.message : String(e) });
    }
  };

  const deleteNode = async (): Promise<void> => {
    if (!sceneId || !selectedId) return;
    try {
      const res = await api.del<{ version: number }>(`/api/v1/scenes/${sceneId}/nodes/${selectedId}`);
      setDeleteOpen(false);
      notify({ type: 'success', header: 'Node deleted', content: `Scene v${res.version}.` });
      selectNode(null);
      await load();
    } catch (e) {
      setDeleteOpen(false);
      notify({ type: 'error', header: 'Delete failed', content: e instanceof ApiError ? e.message : String(e) });
    }
  };

  if (error) {
    return (
      <Box padding="xl">
        <SpaceBetween size="m">
          <StatusIndicator type="error">{error}</StatusIndicator>
          <Button onClick={() => navigate('/scenes')}>Back to scene library</Button>
        </SpaceBetween>
      </Box>
    );
  }
  if (!scene) return <Box textAlign="center" padding="xxl"><Spinner size="large" /></Box>;

  const nodeRows = flatNodes(scene.nodes);
  const tagChannels = draft?.tagEntity ? channelsFor(draft.tagEntity) : [];
  const behChannels = draft?.behEntity ? channelsFor(draft.behEntity) : [];

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Place assets, drag them on the ground plane, bind live tags and behavior rules — every save is the same PATCH the public API exposes."
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Badge color="severity-medium">SIMULATED</Badge>
              <Badge color="grey">v{scene.version}</Badge>
              <Button onClick={() => setAddOpen(true)}>Add node</Button>
              <Button onClick={() => navigate(`/scenes/view/${sceneId}`)}>Open viewer</Button>
              <Button onClick={() => navigate('/scenes')}>Library</Button>
            </SpaceBetween>
          }
        >
          Scene Composer — {scene.name}
        </Header>
      }
    >
      <SpaceBetween size="s">
        {flash.length > 0 && <Flashbar items={flash} />}
        <div style={{ display: 'flex', gap: 12, alignItems: 'stretch', minHeight: 520 }}>
          {/* Left: node tree */}
          <div style={{ width: 264, flexShrink: 0 }}>
            <Container header={<Header variant="h3" counter={`(${nodeRows.length})`}>Nodes</Header>}>
              <div style={{ maxHeight: 520, overflowY: 'auto' }}>
                {nodeRows.map(({ node, depth }) => (
                  <div
                    key={node.node_id}
                    onClick={() => selectNode(node.node_id)}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer',
                      padding: `5px 8px 5px ${8 + depth * 16}px`, borderRadius: 4,
                      background: node.node_id === selectedId ? 'rgba(9, 114, 211, 0.18)' : undefined,
                      outline: node.node_id === selectedId ? '1px solid #0972d3' : undefined,
                    }}
                  >
                    <Icon name={KIND_ICON[node.kind]} size="small" />
                    <Box fontSize="body-s">{node.name}</Box>
                    {node.tag && <Badge color="blue">tag</Badge>}
                    {node.behaviors?.length ? <Badge color="severity-medium">rules</Badge> : null}
                  </div>
                ))}
                {nodeRows.length === 0 && (
                  <Box color="text-body-secondary" fontSize="body-s" padding="s">
                    Empty scene — use Add node to place your first asset.
                  </Box>
                )}
              </div>
            </Container>
          </div>

          {/* Center: 3D canvas */}
          <div style={{ flex: 1, position: 'relative', minWidth: 380, border: '1px solid rgba(128,128,128,0.35)', borderRadius: 8, overflow: 'hidden', minHeight: 520 }}>
            <SceneCanvas
              scene={scene}
              mode="compose"
              selectedNodeId={selectedId}
              onSelectNode={selectNode}
              onNodeMove={(nodeId, position) => {
                if (nodeId === selectedId) setDraft((d) => (d ? { ...d, pos: s3(position) } : d));
              }}
            />
            <div style={{ position: 'absolute', bottom: 8, left: 10, zIndex: 5, background: 'rgba(22,25,31,0.78)', borderRadius: 5, padding: '4px 10px', color: '#d5dbdb', fontSize: 11 }}>
              Click selects — drag a selected node on the ground plane to move it. Save to persist.
            </div>
          </div>

          {/* Right: inspector */}
          <div style={{ width: 396, flexShrink: 0, maxHeight: 640, overflowY: 'auto' }}>
            <Container header={<Header variant="h3" description={selectedNode ? `${selectedNode.kind}${selectedNode.asset_ref ? ` — ${selectedNode.asset_ref}` : ''} · ${selectedNode.node_id}` : undefined}>Inspector</Header>}>
              {!selectedNode || !draft ? (
                <Box color="text-body-secondary" padding="s">
                  Select a node in the tree or canvas to edit its transform, tag binding and behaviors.
                </Box>
              ) : (
                <Form
                  actions={
                    <SpaceBetween direction="horizontal" size="xs">
                      <Button onClick={() => setDeleteOpen(true)} disabled={saving}>Delete node</Button>
                      <Button variant="primary" onClick={() => void save()} loading={saving}>Save</Button>
                    </SpaceBetween>
                  }
                >
                  <SpaceBetween size="m">
                    <FormField label="Name">
                      <Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.detail.value })} />
                    </FormField>

                    {(['pos', 'rot', 'scl'] as const).map((key) => (
                      <FormField
                        key={key}
                        label={key === 'pos' ? 'Position (m)' : key === 'rot' ? 'Rotation (deg)' : 'Scale'}
                      >
                        <ColumnLayout columns={3}>
                          {([0, 1, 2] as const).map((i) => (
                            <Input
                              key={i}
                              value={draft[key][i]}
                              inputMode="decimal"
                              onChange={(e) => {
                                const next = [...draft[key]] as [string, string, string];
                                next[i] = e.detail.value;
                                setDraft({ ...draft, [key]: next });
                              }}
                            />
                          ))}
                        </ColumnLayout>
                      </FormField>
                    ))}

                    <ExpandableSection headerText="Live tag" defaultExpanded={draft.hasTag}>
                      <SpaceBetween size="s">
                        <Checkbox checked={draft.hasTag} onChange={(e) => setDraft({ ...draft, hasTag: e.detail.checked })}>
                          Anchor a live telemetry chip on this node
                        </Checkbox>
                        {draft.hasTag && (
                          <>
                            <FormField label="Entity" description="Search the twin registry.">
                              <Autosuggest
                                value={draft.tagEntity}
                                onChange={(e) => setDraft({ ...draft, tagEntity: e.detail.value, tagChannel: '' })}
                                onLoadItems={(e) => searchEntities(e.detail.filteringText)}
                                options={entityOptions}
                                placeholder="twn-qc-05"
                                empty="No matching entities"
                              />
                            </FormField>
                            <FormField label="Channel">
                              <Select
                                selectedOption={draft.tagChannel ? { value: draft.tagChannel, label: draft.tagChannel } : null}
                                onChange={(e) => setDraft({ ...draft, tagChannel: e.detail.selectedOption.value ?? '' })}
                                options={tagChannels.map((c) => ({ value: c, label: c }))}
                                placeholder={tagChannels.length ? 'Select channel' : 'Pick an entity with telemetry first'}
                                disabled={tagChannels.length === 0}
                              />
                            </FormField>
                            <FormField label="Label">
                              <Input value={draft.tagLabel} onChange={(e) => setDraft({ ...draft, tagLabel: e.detail.value })} placeholder="QC-05 load" />
                            </FormField>
                            <FormField label="Thresholds" description="First matching row colors the chip (evaluation order = row order).">
                              <AttributeEditor
                                items={draft.thresholds}
                                addButtonText="Add threshold"
                                removeButtonText="Remove"
                                onAddButtonClick={() => setDraft({ ...draft, thresholds: [...draft.thresholds, { op: 'gte', value: '0', color: '#037f0c' }] })}
                                onRemoveButtonClick={(e) => setDraft({ ...draft, thresholds: draft.thresholds.filter((_, i) => i !== e.detail.itemIndex) })}
                                definition={[
                                  {
                                    label: 'Condition',
                                    control: (item, i) => (
                                      <Select
                                        selectedOption={{ value: item.op, label: item.op === 'gte' ? 'value ≥' : 'value <' }}
                                        onChange={(e) => setDraft((d) => d ? { ...d, thresholds: d.thresholds.map((t, j) => (j === i ? { ...t, op: (e.detail.selectedOption.value as 'gte' | 'lt') } : t)) } : d)}
                                        options={[{ value: 'gte', label: 'value ≥' }, { value: 'lt', label: 'value <' }]}
                                      />
                                    ),
                                  },
                                  {
                                    label: 'Value',
                                    control: (item, i) => (
                                      <Input
                                        value={item.value}
                                        inputMode="decimal"
                                        onChange={(e) => setDraft((d) => d ? { ...d, thresholds: d.thresholds.map((t, j) => (j === i ? { ...t, value: e.detail.value } : t)) } : d)}
                                      />
                                    ),
                                  },
                                  {
                                    label: 'Color',
                                    control: (item, i) => (
                                      <Select
                                        selectedOption={COLOR_OPTIONS.find((c) => c.value === item.color) ?? { value: item.color, label: item.color }}
                                        onChange={(e) => setDraft((d) => d ? { ...d, thresholds: d.thresholds.map((t, j) => (j === i ? { ...t, color: e.detail.selectedOption.value ?? t.color } : t)) } : d)}
                                        options={COLOR_OPTIONS}
                                      />
                                    ),
                                  },
                                ]}
                                empty="No thresholds — chip renders neutral grey."
                              />
                            </FormField>
                          </>
                        )}
                      </SpaceBetween>
                    </ExpandableSection>

                    <ExpandableSection headerText="Behaviors" defaultExpanded={draft.hasBehavior}>
                      <SpaceBetween size="s">
                        <Checkbox checked={draft.hasBehavior} onChange={(e) => setDraft({ ...draft, hasBehavior: e.detail.checked })}>
                          Drive color / badge / pulse from a bound channel
                        </Checkbox>
                        {draft.hasBehavior && (
                          <>
                            <FormField label="Rule set name">
                              <Input value={draft.behName} onChange={(e) => setDraft({ ...draft, behName: e.detail.value })} />
                            </FormField>
                            <FormField label="Binding entity">
                              <Autosuggest
                                value={draft.behEntity}
                                onChange={(e) => setDraft({ ...draft, behEntity: e.detail.value, behChannel: '' })}
                                onLoadItems={(e) => searchEntities(e.detail.filteringText)}
                                options={entityOptions}
                                placeholder="twn-qc-05"
                                empty="No matching entities"
                              />
                            </FormField>
                            <FormField label="Binding channel">
                              <Select
                                selectedOption={draft.behChannel ? { value: draft.behChannel, label: draft.behChannel } : null}
                                onChange={(e) => setDraft({ ...draft, behChannel: e.detail.selectedOption.value ?? '' })}
                                options={behChannels.map((c) => ({ value: c, label: c }))}
                                placeholder={behChannels.length ? 'Select channel' : 'Pick an entity with telemetry first'}
                                disabled={behChannels.length === 0}
                              />
                            </FormField>
                            <FormField label="Rules" description="Last matching rule wins each tick.">
                              <AttributeEditor
                                items={draft.rules}
                                addButtonText="Add rule"
                                removeButtonText="Remove"
                                onAddButtonClick={() => setDraft({ ...draft, rules: [...draft.rules, { when: 'gte', value: '1', color: '#d13212', pulse: true, badge: 'ALARM' }] })}
                                onRemoveButtonClick={(e) => setDraft({ ...draft, rules: draft.rules.filter((_, i) => i !== e.detail.itemIndex) })}
                                definition={[
                                  {
                                    label: 'When',
                                    control: (item, i) => (
                                      <Select
                                        selectedOption={{ value: item.when, label: item.when }}
                                        onChange={(e) => setDraft((d) => d ? { ...d, rules: d.rules.map((r, j) => (j === i ? { ...r, when: (e.detail.selectedOption.value as RuleRow['when']) } : r)) } : d)}
                                        options={(['lt', 'lte', 'gt', 'gte', 'eq'] as const).map((w) => ({ value: w, label: w }))}
                                      />
                                    ),
                                  },
                                  {
                                    label: 'Value',
                                    control: (item, i) => (
                                      <Input
                                        value={item.value}
                                        inputMode="decimal"
                                        onChange={(e) => setDraft((d) => d ? { ...d, rules: d.rules.map((r, j) => (j === i ? { ...r, value: e.detail.value } : r)) } : d)}
                                      />
                                    ),
                                  },
                                  {
                                    label: 'Color / badge / pulse',
                                    control: (item, i) => (
                                      <SpaceBetween size="xxs">
                                        <Select
                                          selectedOption={COLOR_OPTIONS.find((c) => c.value === item.color) ?? { value: item.color, label: item.color }}
                                          onChange={(e) => setDraft((d) => d ? { ...d, rules: d.rules.map((r, j) => (j === i ? { ...r, color: e.detail.selectedOption.value ?? r.color } : r)) } : d)}
                                          options={COLOR_OPTIONS}
                                        />
                                        <Input
                                          value={item.badge}
                                          placeholder="Badge text (optional)"
                                          onChange={(e) => setDraft((d) => d ? { ...d, rules: d.rules.map((r, j) => (j === i ? { ...r, badge: e.detail.value } : r)) } : d)}
                                        />
                                        <Checkbox
                                          checked={item.pulse}
                                          onChange={(e) => setDraft((d) => d ? { ...d, rules: d.rules.map((r, j) => (j === i ? { ...r, pulse: e.detail.checked } : r)) } : d)}
                                        >
                                          Pulse
                                        </Checkbox>
                                      </SpaceBetween>
                                    ),
                                  },
                                ]}
                                empty="No rules yet."
                              />
                            </FormField>
                          </>
                        )}
                      </SpaceBetween>
                    </ExpandableSection>
                  </SpaceBetween>
                </Form>
              )}
            </Container>
          </div>
        </div>
      </SpaceBetween>

      {/* Add-node modal — the Asset Library (FR-VIZ-020) */}
      <Modal
        visible={addOpen}
        onDismiss={() => setAddOpen(false)}
        header="Add node — Asset Library"
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" onClick={() => setAddOpen(false)}>Cancel</Button>
              <Button variant="primary" onClick={() => void addNode()}>Add to scene</Button>
            </SpaceBetween>
          </Box>
        }
      >
        <SpaceBetween size="m">
          <FormField label="Asset" stretch>
            <RadioGroup
              value={addRef}
              onChange={(e) => setAddRef(e.detail.value)}
              items={ASSET_LIBRARY.map((a) => ({ value: a.asset_ref, label: a.name, description: a.description }))}
            />
          </FormField>
          <FormField label="Node name" description="Defaults to the asset name.">
            <Input value={addName} onChange={(e) => setAddName(e.detail.value)} placeholder={ASSET_LIBRARY.find((a) => a.asset_ref === addRef)?.name} />
          </FormField>
          <Box color="text-body-secondary" fontSize="body-s">
            Nodes are added at the scene origin — select and drag on the ground plane to place them. glTF/GLB upload is the
            compose-profile path; the demo profile ships procedural equivalents so scenes stay self-contained.
          </Box>
        </SpaceBetween>
      </Modal>

      {/* Delete confirm */}
      <Modal
        visible={deleteOpen}
        onDismiss={() => setDeleteOpen(false)}
        header="Delete node"
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" onClick={() => setDeleteOpen(false)}>Cancel</Button>
              <Button variant="primary" onClick={() => void deleteNode()}>Delete</Button>
            </SpaceBetween>
          </Box>
        }
      >
        Delete {selectedNode?.name ?? 'this node'} from {scene.name}? The change is versioned and audited; open viewers
        update within 30 seconds.
      </Modal>
    </ContentLayout>
  );
}
