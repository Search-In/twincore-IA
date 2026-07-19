/**
 * Storage Tiers (FR-STO-002, §19.3) — the multi-TB lifecycle story: hot
 * hypertables → compressed warm chunks → Parquet cold tier, with labelled
 * estimates derived from live store sizes. SIMULATED-stamped throughout.
 */

import { useEffect, useState } from 'react';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useNavigate } from 'react-router-dom';
import { api } from '../../api/client';
import { KpiTile } from '../../components/KpiTile';

interface Tier {
  desc: string;
  est_mb: number;
  tech: string;
  policy: string;
  ratio?: string;
}

interface StorageResponse {
  tiers: { hot: Tier; warm: Tier; cold: Tier };
  lifecycle: string;
  channels_tracked: number;
  note: string;
}

export default function StoragePage(): JSX.Element {
  const [data, setData] = useState<StorageResponse | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    api.get<StorageResponse>('/api/v1/ops/storage').then(setData).catch(() => undefined);
  }, []);

  const tier = (name: string, t?: Tier): JSX.Element => (
    <Container header={<Header variant="h2" description={t?.desc}>{name}</Header>}>
      <SpaceBetween size="s">
        <KpiTile title="Estimated volume" value={t?.est_mb ?? '—'} unit="MB" dataMode="SIMULATED" precision={0} />
        {t?.ratio ? (
          <Box>
            <Badge color="severity-medium">{t.ratio}</Badge>
          </Box>
        ) : null}
        <KeyValuePairs
          columns={1}
          items={[
            { label: 'Technology', value: t?.tech ?? '—' },
            { label: 'Lifecycle policy', value: t?.policy ?? '—' },
          ]}
        />
      </SpaceBetween>
    </Container>
  );

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="The multi-TB lifecycle story (§19.3): tiering, compression, and retention are architecture facts shown live at demo scale — volumes here are labelled estimates, never claims."
          actions={<Button onClick={() => navigate('/ops/bench')}>Benchmark method & numbers</Button>}
        >
          Storage Tiers
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Container header={<Header variant="h2">Lifecycle flow</Header>}>
          <SpaceBetween size="s">
            <Box fontSize="heading-s">
              ingest <Box display="inline" color="text-status-info">→</Box> hot hypertables (7 d){' '}
              <Box display="inline" color="text-status-info">→</Box> compressed warm chunks (90 d){' '}
              <Box display="inline" color="text-status-info">→</Box> Parquet cold tier (object store){' '}
              <Box display="inline" color="text-status-info">→</Box> retention purge with certificate
            </Box>
            <Box variant="small" color="text-body-secondary">
              {data?.lifecycle ?? ''} — {data?.channels_tracked.toLocaleString('en-IN') ?? '…'} telemetry channels tracked in this workspace.
            </Box>
          </SpaceBetween>
        </Container>

        <ColumnLayout columns={3}>
          {tier('Hot', data?.tiers.hot)}
          {tier('Warm', data?.tiers.warm)}
          {tier('Cold', data?.tiers.cold)}
        </ColumnLayout>

        <Container header={<Header variant="h2">Retention policy</Header>}>
          <SpaceBetween size="s">
            <Box>
              Telemetry: 7 days uncompressed, 90 days compressed, then Parquet in the object store. Documents and certificates follow their DMS retention
              classes (7–10 years statutory). Purges issue a certificate of deletion and append to the audit ledger — retention is evidence, not policy text.
            </Box>
            <Box variant="small" color="text-body-secondary">{data?.note ?? ''}</Box>
          </SpaceBetween>
        </Container>
      </SpaceBetween>
    </ContentLayout>
  );
}
