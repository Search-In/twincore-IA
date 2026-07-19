/**
 * Shield — Zones & conduits (FR-SEC-020, D1-4, IEC 62443 vocabulary).
 * Interactive diagram: four zones (OT, DMZ conduit, IT/platform, user) with their
 * components, conduit arrows carrying protocol/port/direction. Click a zone to
 * highlight its conduits and read its policy. Conduit table + docker-network
 * realization note below — zones are actually enforced as separate networks.
 */

import { useEffect, useState } from 'react';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Grid from '@cloudscape-design/components/grid';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Spinner from '@cloudscape-design/components/spinner';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table from '@cloudscape-design/components/table';
import { api, ApiError } from '../../api/client';

interface Zone {
  zone_id: string;
  name: string;
  docker_network: string;
  components: string[];
  policy: string;
}

interface Conduit {
  conduit_id: string;
  from: string;
  to: string;
  protocol: string;
  port: number;
  direction: string;
  control: string;
}

interface ZonesModel {
  model: string;
  zones: Zone[];
  conduits: Conduit[];
  compose_note: string;
  docker_network_sample: string;
}

const ZONE_COLOR: Record<string, string> = {
  ot: '#ff9900',
  dmz: '#7d2e68',
  it: '#0972d3',
  user: '#037f0c',
};

/** Fixed diagram geometry per zone (viewBox 1000 × 380). */
const ZONE_GEOM: Record<string, { x: number; y: number; w: number; h: number }> = {
  ot: { x: 16, y: 46, w: 216, h: 240 },
  dmz: { x: 268, y: 46, w: 216, h: 240 },
  it: { x: 520, y: 46, w: 216, h: 240 },
  user: { x: 772, y: 46, w: 216, h: 240 },
};

/** Conduit arrow geometry keyed by conduit_id. */
const CONDUIT_GEOM: Record<string, { x1: number; y1: number; x2: number; y2: number; labelY: number; loop?: boolean }> = {
  'cd-1': { x1: 60, y1: 286, x2: 190, y2: 286, labelY: 330, loop: true },
  'cd-2': { x1: 232, y1: 120, x2: 268, y2: 120, labelY: 108 },
  'cd-3': { x1: 484, y1: 120, x2: 520, y2: 120, labelY: 108 },
  'cd-4': { x1: 772, y1: 170, x2: 736, y2: 170, labelY: 158 },
  'cd-5': { x1: 736, y1: 226, x2: 772, y2: 226, labelY: 214 },
};

const NEUTRAL_TEXT = '#8d99a8';

export default function ZonesPage(): JSX.Element {
  const [model, setModel] = useState<ZonesModel | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<ZonesModel>('/api/v1/zones')
      .then(setModel)
      .catch((e: unknown) => setError(e instanceof ApiError ? e.message : 'Zone model unavailable'));
  }, []);

  const touches = (c: Conduit, zoneId: string): boolean => c.from === zoneId || c.to === zoneId;
  const highlighted = (c: Conduit): boolean => (selected ? touches(c, selected) : false);
  const selectedZone = model?.zones.find((z) => z.zone_id === selected) ?? null;

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="IEC 62443 zones-and-conduits reference architecture — OT traffic can only leave through the one-way DMZ conduit, and every crossing is a declared protocol on a declared port. Click a zone to inspect it."
        >
          Zones & conduits
        </Header>
      }
    >
      <SpaceBetween size="l">
        {error ? <StatusIndicator type="error">{error}</StatusIndicator> : null}
        {!model && !error ? <Spinner size="large" /> : null}

        {model ? (
          <>
            <Grid gridDefinition={[{ colspan: { default: 12, m: 8 } }, { colspan: { default: 12, m: 4 } }]}>
              <Container
                header={
                  <Header variant="h2" description="Arrows are conduits — protocol, port and direction are part of the security model, not an implementation detail">
                    Network architecture
                  </Header>
                }
              >
                <div style={{ overflowX: 'auto' }}>
                  <svg viewBox="0 0 1000 380" style={{ width: '100%', minWidth: 640, display: 'block' }} role="img" aria-label="Zones and conduits diagram">
                    <defs>
                      <marker id="twc-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                        <path d="M 0 0 L 10 5 L 0 10 z" fill={NEUTRAL_TEXT} />
                      </marker>
                      <marker id="twc-arrow-hl" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                        <path d="M 0 0 L 10 5 L 0 10 z" fill="#0972d3" />
                      </marker>
                    </defs>

                    {model.zones.map((z) => {
                      const g = ZONE_GEOM[z.zone_id];
                      if (!g) return null;
                      const color = ZONE_COLOR[z.zone_id] ?? NEUTRAL_TEXT;
                      const isSel = selected === z.zone_id;
                      return (
                        <g
                          key={z.zone_id}
                          style={{ cursor: 'pointer' }}
                          onClick={() => setSelected(isSel ? null : z.zone_id)}
                        >
                          <rect
                            x={g.x}
                            y={g.y}
                            width={g.w}
                            height={g.h}
                            rx={8}
                            fill={color}
                            fillOpacity={isSel ? 0.16 : 0.06}
                            stroke={color}
                            strokeWidth={isSel ? 3 : 1.6}
                          />
                          <text x={g.x + 12} y={g.y + 24} fill={color} fontSize={15} fontWeight={700}>
                            {z.name}
                          </text>
                          <text x={g.x + 12} y={g.y + 44} fill={NEUTRAL_TEXT} fontSize={11} fontFamily="monospace">
                            {z.docker_network}
                          </text>
                          {z.components.map((c, i) => (
                            <text key={c} x={g.x + 12} y={g.y + 70 + i * 20} fill={NEUTRAL_TEXT} fontSize={11.5}>
                              {c.length > 34 ? `${c.slice(0, 33)}…` : c}
                            </text>
                          ))}
                        </g>
                      );
                    })}

                    {model.conduits.map((c) => {
                      const g = CONDUIT_GEOM[c.conduit_id];
                      if (!g) return null;
                      const hl = highlighted(c);
                      const stroke = hl ? '#0972d3' : NEUTRAL_TEXT;
                      const label = `${c.protocol} ${c.port}`;
                      const midX = (g.x1 + g.x2) / 2;
                      return (
                        <g key={c.conduit_id}>
                          {g.loop ? (
                            <path
                              d={`M ${g.x1} ${g.y1} C ${g.x1} ${g.y1 + 44}, ${g.x2} ${g.y2 + 44}, ${g.x2} ${g.y2}`}
                              fill="none"
                              stroke={stroke}
                              strokeWidth={hl ? 3 : 1.6}
                              markerEnd={hl ? 'url(#twc-arrow-hl)' : 'url(#twc-arrow)'}
                            />
                          ) : (
                            <line
                              x1={g.x1}
                              y1={g.y1}
                              x2={g.x2}
                              y2={g.y2}
                              stroke={stroke}
                              strokeWidth={hl ? 3 : 1.6}
                              markerEnd={hl ? 'url(#twc-arrow-hl)' : 'url(#twc-arrow)'}
                            />
                          )}
                          <text
                            x={g.loop ? midX : midX}
                            y={g.labelY}
                            fill={hl ? '#0972d3' : NEUTRAL_TEXT}
                            fontSize={11}
                            fontFamily="monospace"
                            fontWeight={hl ? 700 : 400}
                            textAnchor="middle"
                          >
                            {label}
                          </text>
                        </g>
                      );
                    })}

                    {/* legend */}
                    <g>
                      {model.zones.map((z, i) => (
                        <g key={`lg-${z.zone_id}`}>
                          <rect x={16 + i * 150} y={352} width={12} height={12} rx={3} fill={ZONE_COLOR[z.zone_id] ?? NEUTRAL_TEXT} />
                          <text x={34 + i * 150} y={362} fill={NEUTRAL_TEXT} fontSize={11}>
                            {z.zone_id.toUpperCase()}
                          </text>
                        </g>
                      ))}
                      <line x1={640} y1={358} x2={676} y2={358} stroke={NEUTRAL_TEXT} strokeWidth={1.6} markerEnd="url(#twc-arrow)" />
                      <text x={684} y={362} fill={NEUTRAL_TEXT} fontSize={11}>
                        conduit (protocol/port, direction)
                      </text>
                    </g>
                  </svg>
                </div>
              </Container>

              <Container
                header={
                  <Header variant="h2" counter={selectedZone ? undefined : `(${model.zones.length} zones)`}>
                    {selectedZone ? selectedZone.name : 'Zone detail'}
                  </Header>
                }
              >
                {selectedZone ? (
                  <SpaceBetween size="s">
                    <div>
                      <Box variant="awsui-key-label">Docker network (demo realization)</Box>
                      <span className="twc-mono">{selectedZone.docker_network}</span>
                    </div>
                    <div>
                      <Box variant="awsui-key-label">Components</Box>
                      <SpaceBetween size="xxs">
                        {selectedZone.components.map((c) => (
                          <Box key={c}>{c}</Box>
                        ))}
                      </SpaceBetween>
                    </div>
                    <div>
                      <Box variant="awsui-key-label">Zone policy</Box>
                      <Box color="text-body-secondary">{selectedZone.policy}</Box>
                    </div>
                    <div>
                      <Box variant="awsui-key-label">Conduits touching this zone</Box>
                      <SpaceBetween size="xxs">
                        {model.conduits.filter((c) => touches(c, selectedZone.zone_id)).map((c) => (
                          <Box key={c.conduit_id}>
                            <span className="twc-mono">{`${c.protocol}:${c.port}`}</span>
                            {` — ${c.direction}`}
                          </Box>
                        ))}
                      </SpaceBetween>
                    </div>
                  </SpaceBetween>
                ) : (
                  <Box color="text-body-secondary" padding="m" textAlign="center">
                    Select a zone in the diagram to see its components, policy and the conduits that touch it. Everything not drawn here is unroutable by construction.
                  </Box>
                )}
              </Container>
            </Grid>

            <Table
              header={
                <Header
                  variant="h2"
                  counter={`(${model.conduits.length})`}
                  description="Every permitted crossing between zones — protocol, port, direction and the control that enforces it"
                >
                  Conduit table
                </Header>
              }
              items={model.conduits}
              trackBy="conduit_id"
              wrapLines
              onRowClick={({ detail }) => setSelected(detail.item.from)}
              columnDefinitions={[
                { id: 'id', header: 'Conduit', cell: (c) => c.conduit_id, width: 100 },
                {
                  id: 'fromto',
                  header: 'From → To',
                  width: 160,
                  cell: (c) => (
                    <SpaceBetween direction="horizontal" size="xxs">
                      <Badge color="grey">{c.from.toUpperCase()}</Badge>
                      <span>&rarr;</span>
                      <Badge color="grey">{c.to.toUpperCase()}</Badge>
                    </SpaceBetween>
                  ),
                },
                { id: 'protocol', header: 'Protocol', cell: (c) => <span className="twc-mono">{c.protocol}</span>, width: 110 },
                { id: 'port', header: 'Port', cell: (c) => c.port, width: 80 },
                { id: 'direction', header: 'Direction', cell: (c) => c.direction, width: 190 },
                { id: 'control', header: 'Control', cell: (c) => c.control },
              ]}
            />

            <Container
              header={
                <Header variant="h2" description="FR-SEC-020 — the demo profile does not merely draw this picture; the compose stack realizes each zone as a separate docker network with explicit bridge containers, so the segmentation is actually enforced">
                  Demo realization — docker networks
                </Header>
              }
            >
              <SpaceBetween size="s">
                <Box color="text-body-secondary">{model.compose_note}</Box>
                <pre className="twc-mono" style={{ margin: 0 }}>{`$ docker network ls\n${model.docker_network_sample}`}</pre>
              </SpaceBetween>
            </Container>
          </>
        ) : null}
      </SpaceBetween>
    </ContentLayout>
  );
}
