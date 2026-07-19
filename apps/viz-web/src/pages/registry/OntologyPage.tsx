/**
 * Ontology Packs — installed packs + roadmap templates (§5.1, FR-REG-003, D1-5).
 * Installed cards come from GET /api/v1/ontology/packs; roadmap templates are
 * explicitly badged ROADMAP (honesty gate — no fake capability). The install
 * flow itself runs live inside the workspace-instantiation wizard.
 */

import { useEffect, useState } from 'react';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Cards from '@cloudscape-design/components/cards';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Link from '@cloudscape-design/components/link';
import Modal from '@cloudscape-design/components/modal';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useNavigate } from 'react-router-dom';
import { api } from '../../api/client';

interface PackMeta {
  pack_id: string;
  version: string;
  display_name: string;
  description: string;
  relationship_types: string[];
  migration_notes?: string[];
  type_count: number;
}

interface RoadmapPack {
  pack_id: string;
  display_name: string;
  description: string;
  planned_types: string;
}

const ROADMAP_PACKS: RoadmapPack[] = [
  {
    pack_id: 'airport',
    display_name: 'Airport Ops',
    description: 'Runway, stand, gate, baggage line and airside-vehicle twin types for airport operations. Template definition only — no runtime capability shipped in this build.',
    planned_types: 'Runway · Stand · Gate · BaggageLine · AirsideVehicle',
  },
  {
    pack_id: 'rail-terminal',
    display_name: 'Rail Terminal',
    description: 'Siding, wagon, rake, loading gantry and interchange yard types for rail-served terminals. Template definition only — no runtime capability shipped in this build.',
    planned_types: 'Siding · Wagon · Rake · LoadingGantry · InterchangeYard',
  },
  {
    pack_id: 'campus',
    display_name: 'Campus / Facilities',
    description: 'Building, floor, room, HVAC plant and meter types for campus and facility management. Template definition only — no runtime capability shipped in this build.',
    planned_types: 'Building · Floor · Room · AHU · Meter',
  },
];

export default function OntologyPage(): JSX.Element {
  const [packs, setPacks] = useState<PackMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [installOpen, setInstallOpen] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    api
      .get<PackMeta[]>('/api/v1/ontology/packs')
      .then(setPacks)
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Versioned bundles of twin types, relationship vocabularies and defaults. Installed packs define this workspace's schema; template packs on the roadmap are labelled as such and claim no capability."
          actions={
            <Button iconName="add-plus" onClick={() => setInstallOpen(true)}>
              Install pack
            </Button>
          }
        >
          Ontology Packs
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Cards
          items={packs}
          trackBy="pack_id"
          loading={loading}
          loadingText="Loading installed packs"
          cardsPerRow={[{ cards: 1 }, { minWidth: 700, cards: 2 }]}
          header={<Header variant="h2" counter={`(${packs.length})`}>Installed in sagarpur-port</Header>}
          cardDefinition={{
            header: (p) => (
              <SpaceBetween direction="horizontal" size="xs" alignItems="center">
                <Box variant="h3">{p.display_name}</Box>
                <Badge color="green">installed</Badge>
                <Badge color="grey">{`${p.pack_id}@${p.version}`}</Badge>
              </SpaceBetween>
            ),
            sections: [
              { id: 'desc', content: (p) => <Box color="text-body-secondary">{p.description}</Box> },
              {
                id: 'stats',
                content: (p) => (
                  <KeyValuePairs
                    columns={3}
                    items={[
                      { label: 'Twin types', value: p.type_count.toLocaleString('en-IN') },
                      { label: 'Relationship types', value: p.relationship_types.length.toLocaleString('en-IN') },
                      { label: 'Semver', value: <span className="twc-mono">{p.version}</span> },
                    ]}
                  />
                ),
              },
              {
                id: 'rels',
                header: 'Relationship vocabulary',
                content: (p) => (
                  <SpaceBetween direction="horizontal" size="xxs">
                    {p.relationship_types.map((r) => (
                      <Badge key={r} color="grey">{r}</Badge>
                    ))}
                  </SpaceBetween>
                ),
              },
              {
                id: 'actions',
                content: () => <Link onFollow={() => navigate('/registry/types')}>View types</Link>,
              },
            ],
          }}
          empty={
            error ? (
              <StatusIndicator type="error">{error}</StatusIndicator>
            ) : (
              <Box textAlign="center" color="text-body-secondary" padding="l">
                No packs installed — run the workspace-instantiation wizard to install core@1.x and a vertical pack.
              </Box>
            )
          }
        />

        <Cards
          items={ROADMAP_PACKS}
          trackBy="pack_id"
          cardsPerRow={[{ cards: 1 }, { minWidth: 700, cards: 3 }]}
          header={
            <Header
              variant="h2"
              counter={`(${ROADMAP_PACKS.length})`}
              description="Planned vertical templates — shown for the platform roadmap only; nothing here is installed or claimed as working."
            >
              Template packs — ROADMAP
            </Header>
          }
          cardDefinition={{
            header: (p) => (
              <SpaceBetween direction="horizontal" size="xs" alignItems="center">
                <Box variant="h3">{p.display_name}</Box>
                <Badge color="grey">ROADMAP</Badge>
              </SpaceBetween>
            ),
            sections: [
              { id: 'desc', content: (p) => <Box color="text-body-secondary">{p.description}</Box> },
              { id: 'types', header: 'Planned types', content: (p) => <Box fontSize="body-s">{p.planned_types}</Box> },
            ],
          }}
        />
      </SpaceBetween>

      <Modal
        visible={installOpen}
        onDismiss={() => setInstallOpen(false)}
        header="How pack installation works (FR-REG-003)"
        footer={
          <Box float="right">
            <Button variant="primary" onClick={() => setInstallOpen(false)}>
              Close
            </Button>
          </Box>
        }
      >
        <SpaceBetween size="m">
          <Box>
            Ontology packs install, upgrade and uninstall with <strong>semantic versioning</strong>. An upgrade from
            <span className="twc-mono"> port@1.0.0</span> to <span className="twc-mono">port@1.1.0</span> is additive;
            a major-version bump ships <strong>migration notes</strong> that list breaking schema changes and the
            entity migrations the platform will apply.
          </Box>
          <KeyValuePairs
            columns={1}
            items={[
              { label: 'Step 1 — Select', value: 'Choose a pack and a semver range; the registry resolves the highest compatible version.' },
              { label: 'Step 2 — Review', value: 'The wizard shows the type diff and migration notes before anything is written.' },
              { label: 'Step 3 — Apply', value: 'Types and relationship vocabularies are registered; default dashboards are offered as an option.' },
            ]}
          />
          <StatusIndicator type="info">
            The live install runs inside the workspace-instantiation wizard — installing port@1.x into a fresh workspace is part of the 15-minute instantiation demo.
          </StatusIndicator>
        </SpaceBetween>
      </Modal>
    </ContentLayout>
  );
}
