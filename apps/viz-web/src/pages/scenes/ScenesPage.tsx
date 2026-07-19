/**
 * ScenesPage — scene library (§9.4, FR-VIZ-020/021; D1-2).
 * Cards over /api/v1/scenes, create-scene modal, and the TwinMaker-parity
 * "mutable via API" proof: a copy-pastable curl PATCH (§23.1 step 8) that moves
 * a node while the open viewer updates in ≤ 30 s.
 */

import { useCallback, useEffect, useState } from 'react';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Cards from '@cloudscape-design/components/cards';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import CopyToClipboard from '@cloudscape-design/components/copy-to-clipboard';
import ExpandableSection from '@cloudscape-design/components/expandable-section';
import Flashbar, { type FlashbarProps } from '@cloudscape-design/components/flashbar';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import Link from '@cloudscape-design/components/link';
import Modal from '@cloudscape-design/components/modal';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Spinner from '@cloudscape-design/components/spinner';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Textarea from '@cloudscape-design/components/textarea';
import { useNavigate } from 'react-router-dom';
import { api, ApiError } from '../../api/client';
import type { SceneDef } from '@twincore/shared';

interface SceneSummary {
  scene_id: string;
  name: string;
  description: string;
  kind: 'geo' | 'local';
  node_count: number;
  tag_count: number;
  behavior_count: number;
  version: number;
  updated_at: string;
  updated_by: string;
}

const CURL_EXAMPLE = `curl -X PATCH 'http://localhost:4400/api/v1/scenes/scene-berth4/nodes/n-qc-06' \\
  -H 'content-type: application/json' -H 'x-demo-role: engineer' \\
  -d '{"transform":{"position":[30,0,60],"rotation_deg":[0,270,0],"scale":[1,1,1]}}'`;

export default function ScenesPage(): JSX.Element {
  const [scenes, setScenes] = useState<SceneSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [kind, setKind] = useState<'geo' | 'local'>('geo');
  const [flash, setFlash] = useState<FlashbarProps.MessageDefinition[]>([]);
  const navigate = useNavigate();

  const load = useCallback((): void => {
    api.get<{ items: SceneSummary[] }>('/api/v1/scenes')
      .then((r) => { setScenes(r.items); setError(null); })
      .catch((e: ApiError) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  const create = async (): Promise<void> => {
    setCreating(true);
    try {
      const s = await api.post<SceneDef>('/api/v1/scenes', { name: name.trim(), description: description.trim(), kind });
      setCreateOpen(false);
      setName('');
      setDescription('');
      navigate(`/scenes/compose/${s.scene_id}`);
    } catch (e) {
      setFlash([{
        type: 'error',
        header: 'Scene creation failed',
        content: e instanceof ApiError ? e.message : String(e),
        dismissible: true,
        onDismiss: () => setFlash([]),
        id: 'create-err',
      }]);
      setCreateOpen(false);
    } finally {
      setCreating(false);
    }
  };

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Compose 3D scenes from the asset library, bind live tags and behaviors, and mutate them through the public API — the viewer picks up changes in under 30 seconds."
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button onClick={() => navigate('/map')}>2D map</Button>
              <Button variant="primary" onClick={() => setCreateOpen(true)}>Create scene</Button>
            </SpaceBetween>
          }
          counter={scenes ? `(${scenes.length})` : undefined}
        >
          3D Scenes
        </Header>
      }
    >
      <SpaceBetween size="l">
        {flash.length > 0 && <Flashbar items={flash} />}
        {error && <StatusIndicator type="error">{error}</StatusIndicator>}

        <Cards
          items={scenes ?? []}
          loading={scenes === null && !error}
          loadingText="Loading scenes"
          trackBy="scene_id"
          cardDefinition={{
            header: (s) => (
              <Link fontSize="heading-m" onFollow={() => navigate(`/scenes/view/${s.scene_id}`)}>{s.name}</Link>
            ),
            sections: [
              { id: 'desc', content: (s) => <Box color="text-body-secondary">{s.description}</Box> },
              {
                id: 'meta',
                content: (s) => (
                  <SpaceBetween direction="horizontal" size="xs">
                    <Badge color="grey">{s.kind === 'geo' ? 'geo-anchored' : 'local'}</Badge>
                    <Badge color="blue">{s.node_count} nodes</Badge>
                    <Badge color="blue">{s.tag_count} live tags</Badge>
                    {s.behavior_count > 0 && <Badge color="severity-medium">{s.behavior_count} behaviors</Badge>}
                    <Badge color="grey">v{s.version}</Badge>
                  </SpaceBetween>
                ),
              },
              {
                id: 'updated',
                header: 'Updated',
                content: (s) => `${new Date(s.updated_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })} IST — ${s.updated_by}`,
              },
              {
                id: 'actions',
                content: (s) => (
                  <SpaceBetween direction="horizontal" size="xs">
                    <Button onClick={() => navigate(`/scenes/view/${s.scene_id}`)}>Open viewer</Button>
                    <Button onClick={() => navigate(`/scenes/compose/${s.scene_id}`)}>Compose</Button>
                  </SpaceBetween>
                ),
              },
            ],
          }}
          cardsPerRow={[{ cards: 1 }, { minWidth: 700, cards: 2 }, { minWidth: 1100, cards: 3 }]}
          empty={
            <Box textAlign="center" color="text-body-secondary" padding="xl">
              <SpaceBetween size="s">
                <Box variant="strong" color="inherit">No scenes yet</Box>
                <Box color="inherit">Create your first scene, then place assets from the library and bind live tags to twins.</Box>
                <Button onClick={() => setCreateOpen(true)}>Create scene</Button>
              </SpaceBetween>
            </Box>
          }
        />

        <Container
          header={
            <Header
              variant="h2"
              description="Scenes are graph entities under $SCENES and mutable via plain REST — TwinMaker dynamic-scene parity. Tag values shown in scenes are SIMULATED telemetry."
            >
              API parity
            </Header>
          }
        >
          <ExpandableSection headerText="curl PATCH — move QC-06 in Berth 4 Close-up (demo §23.1 step 8)" defaultExpanded>
            <SpaceBetween size="s">
              <Box color="text-body-secondary">
                Open <Link onFollow={() => navigate('/scenes/view/scene-berth4')}>Berth 4 Close-up</Link> in another tab, run the
                command, and watch node <Box variant="code" display="inline">n-qc-06</Box> translate 50 m along the quay — the
                viewer applies the change live via the scene-update channel (fallback poll every 15 s, ≤ 30 s worst case).
              </Box>
              <pre className="twc-mono">{CURL_EXAMPLE}</pre>
              <CopyToClipboard
                copyButtonText="Copy curl"
                copyErrorText="Copy failed"
                copySuccessText="Copied"
                textToCopy={CURL_EXAMPLE}
              />
            </SpaceBetween>
          </ExpandableSection>
        </Container>
      </SpaceBetween>

      <Modal
        visible={createOpen}
        onDismiss={() => setCreateOpen(false)}
        header="Create scene"
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button variant="primary" onClick={() => void create()} disabled={!name.trim() || creating}>
                {creating ? <Spinner /> : 'Create'}
              </Button>
            </SpaceBetween>
          </Box>
        }
      >
        <SpaceBetween size="m">
          <FormField label="Name" description="Shown in the scene library and the viewer top bar.">
            <Input value={name} onChange={(e) => setName(e.detail.value)} placeholder="Berth 2 maintenance walk-through" autoFocus />
          </FormField>
          <FormField label="Description" stretch>
            <Textarea value={description} onChange={(e) => setDescription(e.detail.value)} rows={2} placeholder="Purpose of the scene, one sentence a narrator can read." />
          </FormField>
          <FormField label="Anchoring" description="Geo-anchored scenes place nodes in workspace metres; local scenes are free-standing.">
            <Select
              selectedOption={{ value: kind, label: kind === 'geo' ? 'Geo-anchored (workspace CRS)' : 'Local scene' }}
              onChange={(e) => setKind((e.detail.selectedOption.value as 'geo' | 'local') ?? 'geo')}
              options={[
                { value: 'geo', label: 'Geo-anchored (workspace CRS)' },
                { value: 'local', label: 'Local scene' },
              ]}
            />
          </FormField>
          <Box color="text-body-secondary" fontSize="body-s">
            New scenes start with a terrain and water stage; add assets in the composer. Creation requires the scenes.write
            permission (Engineer or Workspace Admin role).
          </Box>
        </SpaceBetween>
      </Modal>
    </ContentLayout>
  );
}
