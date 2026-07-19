/**
 * SBOM & Credits (FR-LIC-004, §0.2.2) — the honesty requirement made visible:
 * open-source components, versions, licenses, purposes, CycloneDX SBOM download,
 * and explicit acknowledgements.
 */

import { useEffect, useState } from 'react';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table from '@cloudscape-design/components/table';
import { api } from '../../api/client';

interface CreditRow {
  name: string;
  version: string;
  license: string;
  purpose: string;
  scope: 'runtime' | 'dev' | 'python-sim';
}

const SCOPE_COLOR: Record<CreditRow['scope'], 'blue' | 'grey' | 'severity-neutral'> = {
  runtime: 'blue',
  dev: 'grey',
  'python-sim': 'severity-neutral',
};

export default function CreditsPage(): JSX.Element {
  const [rows, setRows] = useState<CreditRow[]>([]);
  const [statement, setStatement] = useState('');
  const [acks, setAcks] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    api.get<{ honesty_statement: string; items: CreditRow[]; acknowledgements: string[] }>('/api/v1/credits')
      .then((r) => {
        setStatement(r.honesty_statement);
        setRows(r.items);
        setAcks(r.acknowledgements);
      })
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, []);

  async function downloadSbom(): Promise<void> {
    setDownloading(true);
    try {
      const sbom = await api.get<Record<string, unknown>>('/api/v1/sbom');
      const blob = new Blob([JSON.stringify(sbom, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'ia-twincore-sbom.cdx.json';
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setDownloading(false);
    }
  }

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="What this platform is built from, stated plainly. The SBOM ships in CycloneDX 1.5 with every build artifact."
          actions={
            <Button variant="primary" loading={downloading} onClick={() => void downloadSbom()}>
              Download SBOM (CycloneDX JSON)
            </Button>
          }
        >
          SBOM & Credits
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Container header={<Header variant="h2">Honest positioning</Header>}>
          <Box fontSize="body-m">{statement || 'The platform uses and adapts open-source components; the value claim is integration, domain packs, workflow design, security hardening, and delivery capability.'}</Box>
        </Container>

        <Table
          header={<Header variant="h2" counter={`(${rows.length})`} description="Versions resolved from the actual package manifests at boot — not a marketing list.">Open-source components</Header>}
          items={rows}
          trackBy="name"
          loading={loading}
          columnDefinitions={[
            { id: 'name', header: 'Component', cell: (r) => <Box variant="code">{r.name}</Box> },
            { id: 'version', header: 'Version', cell: (r) => r.version },
            { id: 'license', header: 'License', cell: (r) => <Badge color={r.license === 'Apache-2.0' ? 'green' : 'blue'}>{r.license}</Badge> },
            { id: 'purpose', header: 'Purpose', cell: (r) => r.purpose },
            { id: 'scope', header: 'Scope', cell: (r) => <Badge color={SCOPE_COLOR[r.scope]}>{r.scope}</Badge> },
          ]}
          empty={
            <Box textAlign="center" color="text-body-secondary" padding="l">
              Credits unavailable — check the admin service.
            </Box>
          }
        />

        <Container header={<Header variant="h2">Acknowledgements</Header>}>
          <ul style={{ margin: 0, paddingInlineStart: '1.2em' }}>
            {(acks.length
              ? acks
              : [
                  'Cloudscape Design System (Apache-2.0) — the console design language.',
                  'three.js (MIT) — 3D twin scenes.',
                  'uPlot (MIT) — telemetry charts.',
                  'Powered by Grafana in the compose profile for platform observability dashboards.',
                ]
            ).map((a) => (
              <li key={a}>
                <Box display="inline">{a}</Box>
              </li>
            ))}
          </ul>
        </Container>
      </SpaceBetween>
    </ContentLayout>
  );
}
