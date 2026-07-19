/**
 * OWASP API Security Top-10 — living control matrix (§12 FR-API-006, D1-3).
 * Each row: implemented control → where to observe it in THIS running platform
 * → CI test id. Statuses are honest: partial and roadmap items say so.
 */

import { useEffect, useState } from 'react';
import Alert from '@cloudscape-design/components/alert';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table from '@cloudscape-design/components/table';
import { useNavigate } from 'react-router-dom';
import { api } from '../../api/client';

interface OwaspRow {
  id: string;
  name: string;
  control_implemented: string;
  where_to_see: string;
  test_id: string;
  status: 'implemented' | 'partial' | 'roadmap';
}

interface OwaspResponse {
  standard: string;
  note: string;
  rows: OwaspRow[];
  ci_note: string;
}

/** In-app surfaces where each control can be observed live. */
const OBSERVE_LINKS: Record<string, { to: string; label: string }> = {
  API1: { to: '/shield/audit', label: 'Audit ledger (authz.deny records)' },
  API2: { to: '/portal/keys', label: 'API keys (revoke → 401)' },
  API3: { to: '/registry/entities', label: 'Registry (whitelisted PATCH, plate masking)' },
  API4: { to: '/portal/keys', label: 'API keys (throttled counter)' },
  API5: { to: '/shield/rbac', label: 'Role matrix' },
  API6: { to: '/shield/dpdp', label: 'DPDP masking controls' },
  API7: { to: '/portal/webhooks', label: 'Webhooks (egress-deny on create)' },
  API9: { to: '/portal', label: 'Developer portal (rendered OpenAPI)' },
  API10: { to: '/connectors/dlq', label: 'Connector DLQ' },
};

const STATUS_BADGE: Record<OwaspRow['status'], JSX.Element> = {
  implemented: <StatusIndicator type="success">implemented</StatusIndicator>,
  partial: <StatusIndicator type="warning">partial</StatusIndicator>,
  roadmap: <StatusIndicator type="pending">roadmap</StatusIndicator>,
};

export default function OwaspPage(): JSX.Element {
  const [data, setData] = useState<OwaspResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    api.get<OwaspResponse>('/api/v1/portal/owasp').then(setData).catch((e: Error) => setError(e.message));
  }, []);

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="D1-3 requires API security provisions that an evaluator can probe, not a compliance paragraph. This matrix is served by the platform itself: each OWASP API Top-10 item names its implemented control, the in-product place to watch it work, and the CI test that exercises it."
          actions={<Button onClick={() => navigate('/portal')}>Developer portal</Button>}
        >
          OWASP API Security Top-10 — control matrix
        </Header>
      }
    >
      <SpaceBetween size="l">
        {error && (
          <Alert type="error" header="Failed to load the control matrix">
            {error}
          </Alert>
        )}
        <Table
          header={
            <Header variant="h2" counter={data ? `(${data.rows.length})` : undefined} description={data?.note}>
              {data?.standard ?? 'OWASP API Security Top-10 (2023)'}
            </Header>
          }
          variant="container"
          items={data?.rows ?? []}
          trackBy="id"
          loading={!data && !error}
          loadingText="Loading control matrix"
          wrapLines
          columnDefinitions={[
            { id: 'id', header: 'Item', cell: (r: OwaspRow) => <Badge color="grey">{r.id}</Badge> },
            { id: 'name', header: 'Risk', cell: (r: OwaspRow) => <Box variant="strong">{r.name}</Box> },
            { id: 'control', header: 'Implemented control', cell: (r: OwaspRow) => r.control_implemented },
            {
              id: 'where',
              header: 'Where to see it',
              cell: (r: OwaspRow) => (
                <SpaceBetween size="xxs">
                  <Box fontSize="body-s">{r.where_to_see}</Box>
                  {OBSERVE_LINKS[r.id] && (
                    <Link onFollow={(e) => { e.preventDefault(); navigate(OBSERVE_LINKS[r.id].to); }} href={OBSERVE_LINKS[r.id].to}>
                      {OBSERVE_LINKS[r.id].label}
                    </Link>
                  )}
                </SpaceBetween>
              ),
            },
            { id: 'test', header: 'CI test', cell: (r: OwaspRow) => <span className="twc-mono">{r.test_id}</span> },
            { id: 'status', header: 'Status', cell: (r: OwaspRow) => STATUS_BADGE[r.status] },
          ]}
          empty={
            <Box textAlign="center" color="text-body-secondary" padding="l">
              Control matrix unavailable — check the portal service.
            </Box>
          }
        />
        {data && (
          <Alert type="info" header="Continuous verification">
            {data.ci_note} A control without a failing test when broken is a claim, not a control — the matrix links every row to its
            test id for that reason.
          </Alert>
        )}
      </SpaceBetween>
    </ContentLayout>
  );
}
