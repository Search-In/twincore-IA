/**
 * GIS layer registry (§8.1, FR-FUS-001, D1-1) — every spatial layer with source,
 * CRS, transform, license, DATA_MODE, refresh policy and its NGP-2022 register
 * linkage (§8.6). ArcGIS is the mandated GIS OEM in the deployment profile; the
 * demo profile serves the same registry from the offline map engine.
 */

import { useEffect, useMemo, useState } from 'react';
import Alert from '@cloudscape-design/components/alert';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table from '@cloudscape-design/components/table';
import { useNavigate } from 'react-router-dom';
import { api, ApiError } from '../../api/client';
import { KpiTile } from '../../components/KpiTile';
import { MODE_BADGE, type LayerRow } from './types';

const KIND_BADGE: Record<LayerRow['kind'], 'blue' | 'green' | 'severity-medium' | 'grey'> = {
  basemap: 'grey',
  operational: 'blue',
  reality: 'severity-medium',
  engineering: 'green',
};

interface RealityItem {
  status: 'AVAILABLE' | 'ROADMAP';
  kind: string;
  layer: LayerRow | null;
  note: string;
}

export default function LayersPage(): JSX.Element {
  const [layers, setLayers] = useState<LayerRow[]>([]);
  const [reality, setReality] = useState<RealityItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    Promise.all([
      api.get<{ items: LayerRow[] }>('/api/v1/layers'),
      api.get<{ items: RealityItem[] }>('/api/v1/fuse/reality'),
    ])
      .then(([l, r]) => {
        setLayers(l.items);
        setReality(r.items);
        setError(null);
      })
      .catch((e) => setError(e instanceof ApiError ? e.message : String(e)))
      .finally(() => setLoading(false));
  }, []);

  const counts = useMemo(() => {
    const c: Record<string, number> = { basemap: 0, operational: 0, reality: 0, engineering: 0 };
    for (const l of layers) c[l.kind] = (c[l.kind] ?? 0) + 1;
    return c;
  }, [layers]);

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Registry of every spatial layer in the workspace: basemaps, operational vectors, reality data and converted engineering models — each with provenance, CRS, license and its NGP-2022 compliance row."
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button onClick={() => navigate('/fuse/ngp')}>NGP compliance register</Button>
              <Button variant="primary" onClick={() => navigate('/map')}>View on map</Button>
            </SpaceBetween>
          }
        >
          Layer Registry
        </Header>
      }
    >
      <SpaceBetween size="l">
        {error && <Alert type="error" header="Layer registry unavailable">{error}</Alert>}

        <Container>
          <ColumnLayout columns={4} variant="text-grid">
            <KpiTile title="Basemaps" value={counts.basemap} dataMode="CACHED" precision={0} />
            <KpiTile title="Operational layers" value={counts.operational} dataMode="SIMULATED" precision={0} />
            <KpiTile title="Reality layers" value={counts.reality} dataMode="CACHED" precision={0} />
            <KpiTile title="Engineering layers" value={counts.engineering} dataMode="CACHED" precision={0} />
          </ColumnLayout>
        </Container>

        <Table<LayerRow>
          header={
            <Header
              variant="h2"
              counter={`(${layers.length})`}
              description="Esri ArcGIS is the mandated GIS OEM: basemaps and Feature/Scene services render through the ArcGIS Maps SDK in the deployment profile. The demo profile serves the identical registry offline."
            >
              Registered layers
            </Header>
          }
          loading={loading}
          loadingText="Loading layer registry"
          items={layers}
          trackBy="layer_id"
          variant="container"
          stickyHeader
          resizableColumns
          columnDefinitions={[
            { id: 'name', header: 'Layer', minWidth: 180, cell: (l) => <Link onFollow={() => navigate('/map')}>{l.name}</Link> },
            { id: 'kind', header: 'Kind', cell: (l) => <Badge color={KIND_BADGE[l.kind]}>{l.kind}</Badge> },
            { id: 'source', header: 'Source', minWidth: 200, cell: (l) => l.source },
            { id: 'crs', header: 'Source CRS', cell: (l) => <span className="twc-mono">{l.source_crs}</span> },
            { id: 'transform', header: 'Transform', cell: (l) => l.transform_applied },
            { id: 'license', header: 'License note', minWidth: 160, cell: (l) => l.license_note },
            { id: 'mode', header: 'DATA_MODE', cell: (l) => <Badge color={MODE_BADGE[l.data_mode]}>{l.data_mode}</Badge> },
            { id: 'refresh', header: 'Refresh', cell: (l) => l.refresh_policy },
            { id: 'ngp', header: 'NGP-2022 class', minWidth: 180, cell: (l) => <Link onFollow={() => navigate('/fuse/ngp')}>{l.ngp_classification}</Link> },
            {
              id: 'visible', header: 'Default visible',
              cell: (l) => (l.visible_default ? <StatusIndicator type="success">on</StatusIndicator> : <StatusIndicator type="stopped">off</StatusIndicator>),
            },
          ]}
          empty={
            <Box textAlign="center" color="text-body-secondary" padding="l">
              <SpaceBetween size="xs">
                <Box variant="strong">No layers registered</Box>
                <Box>Import a GeoJSON, Shapefile or ArcGIS Feature Service through the connector catalog to populate the registry.</Box>
                <Button onClick={() => navigate('/connectors')}>Open connector catalog</Button>
              </SpaceBetween>
            </Box>
          }
        />

        <Container
          header={
            <Header
              variant="h2"
              counter={`(${reality.length})`}
              description="FR-FUS-030 — Phase A ships a pre-tiled orthophoto sample; the LAS/LAZ point-cloud pipeline is an honest Phase B roadmap item."
            >
              Reality data
            </Header>
          }
        >
          <SpaceBetween size="s">
            {reality.map((r, i) => (
              <SpaceBetween key={i} direction="horizontal" size="xs" alignItems="center">
                {r.status === 'AVAILABLE' ? (
                  <StatusIndicator type="success">available</StatusIndicator>
                ) : (
                  <StatusIndicator type="pending">ROADMAP</StatusIndicator>
                )}
                <Badge color="grey">{r.kind}</Badge>
                <Box fontSize="body-s">{r.layer ? `${r.layer.name} — ${r.note}` : r.note}</Box>
              </SpaceBetween>
            ))}
            {!loading && reality.length === 0 && <Box color="text-body-secondary">No reality layers registered.</Box>}
          </SpaceBetween>
        </Container>
      </SpaceBetween>
    </ContentLayout>
  );
}
