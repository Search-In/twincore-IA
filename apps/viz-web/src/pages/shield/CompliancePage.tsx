/**
 * Shield — Regulatory compliance mapping (FR-SEC-030 compliance module, FR-API-007, D1-4).
 * Control ↔ evidence mapping grouped by framework (DPDP, CERT-In, OWASP API,
 * ISO 27001-informational). Every row links to the in-app screen where the
 * control can be seen working; includes the CERT-In incident-report template.
 */

import { useEffect, useState } from 'react';
import Alert from '@cloudscape-design/components/alert';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import ExpandableSection from '@cloudscape-design/components/expandable-section';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Spinner from '@cloudscape-design/components/spinner';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table from '@cloudscape-design/components/table';
import { useNavigate } from 'react-router-dom';
import { api, ApiError } from '../../api/client';

interface ControlRow {
  framework: string;
  control: string;
  implemented_by: string;
  evidence_route: string;
  status: 'implemented' | 'partial' | 'informational' | 'roadmap';
}

interface ControlsPayload {
  log_retention_days: number;
  note: string;
  total: number;
  items: ControlRow[];
}

const FRAMEWORK_META: Record<string, { title: string; blurb: string }> = {
  DPDP: { title: 'DPDP Act', blurb: 'Digital Personal Data Protection — register, masking, purge, requests, notices' },
  'CERT-In': { title: 'CERT-In / MeitY', blurb: 'Log retention, time sync, incident reporting, audit immutability' },
  'OWASP-API': { title: 'OWASP API Security Top-10', blurb: 'Living control matrix with mapped tests in the developer portal' },
  'ISO27001-informational': { title: 'ISO 27001 — informational', blurb: 'Control-family alignment shown for orientation; no certification claim' },
};

function statusCell(s: ControlRow['status']): JSX.Element {
  switch (s) {
    case 'implemented':
      return <StatusIndicator type="success">implemented</StatusIndicator>;
    case 'partial':
      return <StatusIndicator type="pending">partial</StatusIndicator>;
    case 'roadmap':
      return <StatusIndicator type="in-progress">ROADMAP</StatusIndicator>;
    default:
      return <StatusIndicator type="info">informational</StatusIndicator>;
  }
}

export default function CompliancePage(): JSX.Element {
  const navigate = useNavigate();
  const [payload, setPayload] = useState<ControlsPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [template, setTemplate] = useState<Record<string, unknown> | null>(null);

  useEffect(() => {
    api
      .get<ControlsPayload>('/api/v1/compliance/controls')
      .then(setPayload)
      .catch((e: unknown) => setError(e instanceof ApiError ? e.message : 'Compliance mapping unavailable'));
  }, []);

  const frameworks = payload ? [...new Set(payload.items.map((i) => i.framework))] : [];
  const counts = (fw: string): number => payload?.items.filter((i) => i.framework === fw).length ?? 0;
  const implemented = payload?.items.filter((i) => i.status === 'implemented').length ?? 0;
  const informational = payload?.items.filter((i) => i.status === 'informational').length ?? 0;

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Control-to-evidence mapping — every compliance claim on this screen links to the place in the product where the mechanism can be watched working. Text is a template reviewed by humans; the platform ships the mechanisms."
        >
          Compliance
        </Header>
      }
    >
      <SpaceBetween size="l">
        {error ? <StatusIndicator type="error">{error}</StatusIndicator> : null}
        {!payload && !error ? <Spinner size="large" /> : null}

        {payload ? (
          <>
            <Container>
              <ColumnLayout columns={4} variant="text-grid">
                <div>
                  <Box variant="awsui-key-label">Mapped controls</Box>
                  <Box fontSize="display-l" fontWeight="bold">{payload.total.toLocaleString('en-IN')}</Box>
                  <Box color="text-body-secondary" fontSize="body-s">{`across ${frameworks.length} frameworks`}</Box>
                </div>
                <div>
                  <Box variant="awsui-key-label">Implemented</Box>
                  <Box fontSize="display-l" fontWeight="bold" color="text-status-success">{implemented.toLocaleString('en-IN')}</Box>
                  <Box color="text-body-secondary" fontSize="body-s">mechanism live in this build</Box>
                </div>
                <div>
                  <Box variant="awsui-key-label">Informational</Box>
                  <Box fontSize="display-l" fontWeight="bold">{informational.toLocaleString('en-IN')}</Box>
                  <Box color="text-body-secondary" fontSize="body-s">alignment shown, no certification claim</Box>
                </div>
                <div>
                  <Box variant="awsui-key-label">Security-log retention</Box>
                  <Box fontSize="display-l" fontWeight="bold">{`${payload.log_retention_days} d`}</Box>
                  <Box color="text-body-secondary" fontSize="body-s">configured — CERT-In requires &ge; 180 d</Box>
                </div>
              </ColumnLayout>
            </Container>

            {frameworks.map((fw) => {
              const meta = FRAMEWORK_META[fw] ?? { title: fw, blurb: '' };
              return (
                <Table
                  key={fw}
                  header={
                    <Header variant="h2" counter={`(${counts(fw)})`} description={meta.blurb}>
                      {meta.title}
                    </Header>
                  }
                  items={payload.items.filter((i) => i.framework === fw)}
                  trackBy={(i) => `${i.framework}:${i.control}`}
                  variant="container"
                  wrapLines
                  columnDefinitions={[
                    { id: 'control', header: 'Control', cell: (i) => <Box fontWeight="bold">{i.control}</Box> },
                    { id: 'impl', header: 'Implemented by', cell: (i) => i.implemented_by },
                    {
                      id: 'evidence',
                      header: 'Evidence',
                      width: 190,
                      cell: (i) => (
                        <Link onFollow={(e) => { e.preventDefault(); navigate(i.evidence_route); }}>
                          {i.evidence_route}
                        </Link>
                      ),
                    },
                    { id: 'status', header: 'Status', width: 150, cell: (i) => statusCell(i.status) },
                  ]}
                  empty={
                    <Box textAlign="center" color="text-body-secondary" padding="l">
                      No controls mapped for this framework yet.
                    </Box>
                  }
                />
              );
            })}

            <Container
              header={
                <Header
                  variant="h2"
                  description="FR-API-007 — export-ready field set aligned to the CERT-In reporting format; attach the audit-ledger export and verify output as evidence"
                  actions={<Badge color="grey">template</Badge>}
                >
                  CERT-In incident-report template
                </Header>
              }
            >
              <ExpandableSection
                headerText="View template JSON (GET /api/v1/compliance/incident-template)"
                onChange={({ detail }) => {
                  if (detail.expanded && !template) {
                    api
                      .get<Record<string, unknown>>('/api/v1/compliance/incident-template')
                      .then(setTemplate)
                      .catch(() => setTemplate({ error: 'template unavailable' }));
                  }
                }}
              >
                {template ? (
                  <pre className="twc-mono" style={{ margin: 0 }}>{JSON.stringify(template, null, 2)}</pre>
                ) : (
                  <Spinner />
                )}
              </ExpandableSection>
            </Container>

            <Alert type="info" header="Honesty note">
              {payload.note}
            </Alert>
          </>
        ) : null}
      </SpaceBetween>
    </ContentLayout>
  );
}
