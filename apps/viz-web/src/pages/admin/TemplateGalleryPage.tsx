/**
 * Template Gallery (FR-LIC-005, §16) — workspace templates: Blank, Port Accelerator,
 * and explicit ROADMAP cards for Airport/Rail/Campus. Entry point of the
 * 15-minute instantiation test (§0.3): pick a template → wizard → live workspace.
 */

import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Cards from '@cloudscape-design/components/cards';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useNavigate } from 'react-router-dom';

interface TemplateCard {
  id: string;
  name: string;
  status: 'installed' | 'available' | 'roadmap';
  description: string;
  contents: string[];
  packs: string;
}

const TEMPLATES: TemplateCard[] = [
  {
    id: 'blank',
    name: 'Blank',
    status: 'available',
    description: 'Domain-neutral workspace: core ontology, empty registry, no sample data. The honest starting point for any vertical.',
    contents: ['Ontology: core@1.0.0', 'No dashboards, scenes, or scenarios pre-installed', 'Sample data: off'],
    packs: 'core@1.0.0',
  },
  {
    id: 'port',
    name: 'Port Accelerator',
    status: 'installed',
    description: 'Sea-port vertical template — the pack this demo workspace (Sagarpur Port, fictional) was instantiated from.',
    contents: [
      'Ontology: port@1.0.0 (berths, cranes, yard, gates, corridor, stations, vessels)',
      '5 dashboard templates',
      '2 3D scenes (Port Overview, Berth 4 close-up)',
      '6 scenario types (berth allocation … monsoon disruption chain)',
      'Optional sample data (fictional Sagarpur seed)',
    ],
    packs: 'core@1.0.0 + port@1.0.0',
  },
  {
    id: 'airport',
    name: 'Airport Accelerator',
    status: 'roadmap',
    description: 'Airside/landside operations pack — planned on the same substrate. Not yet shipped; no claims made.',
    contents: ['Ontology: airport (planned)', 'Stand/runway/baggage twins (planned)'],
    packs: 'ROADMAP',
  },
  {
    id: 'rail',
    name: 'Rail Accelerator',
    status: 'roadmap',
    description: 'Rail network and terminal operations pack — planned. Not yet shipped; no claims made.',
    contents: ['Ontology: rail (planned)', 'Corridor/yard/rolling-stock twins (planned)'],
    packs: 'ROADMAP',
  },
  {
    id: 'campus',
    name: 'Campus Accelerator',
    status: 'roadmap',
    description: 'Buildings/energy/utilities campus pack — planned. Not yet shipped; no claims made.',
    contents: ['Ontology: campus (planned)', 'BIM-first building twins (planned)'],
    packs: 'ROADMAP',
  },
];

export default function TemplateGalleryPage(): JSX.Element {
  const navigate = useNavigate();

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Instantiate a client workspace from a template — domain-neutral core, vertical accelerator packs. Every ROADMAP card is labelled; nothing is claimed that is not in software."
          actions={
            <Button variant="primary" onClick={() => navigate('/admin/templates/new')}>
              Create workspace
            </Button>
          }
        >
          Template Gallery
        </Header>
      }
    >
      <Cards
        items={TEMPLATES}
        trackBy="id"
        cardsPerRow={[{ cards: 1 }, { minWidth: 700, cards: 2 }, { minWidth: 1100, cards: 3 }]}
        cardDefinition={{
          header: (t) => (
            <SpaceBetween direction="horizontal" size="xs">
              <Box variant="h2" display="inline">{t.name}</Box>
              {t.status === 'installed' ? <Badge color="green">Installed</Badge> : null}
              {t.status === 'roadmap' ? <Badge color="grey">ROADMAP</Badge> : null}
            </SpaceBetween>
          ),
          sections: [
            { id: 'desc', content: (t) => t.description },
            {
              id: 'contents',
              header: 'Contents',
              content: (t) => (
                <ul style={{ margin: 0, paddingInlineStart: '1.2em' }}>
                  {t.contents.map((c) => (
                    <li key={c}>
                      <Box variant="small" display="inline">{c}</Box>
                    </li>
                  ))}
                </ul>
              ),
            },
            { id: 'packs', header: 'Ontology packs', content: (t) => <Box variant="code">{t.packs}</Box> },
            {
              id: 'action',
              content: (t) =>
                t.status === 'roadmap' ? (
                  <Box color="text-body-secondary" variant="small">
                    Planned pack — the substrate (registry, ingest, viz, rules, simulate) is identical; only the vertical content is pending.
                  </Box>
                ) : (
                  <Button onClick={() => navigate(`/admin/templates/new?template=${t.id}`)}>Create workspace from {t.name}</Button>
                ),
            },
          ],
        }}
      />
    </ContentLayout>
  );
}
