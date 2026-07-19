/**
 * DC-DR & BCP (FR-OPS-001, §14, D1-4) — the resilience design rendered in-product:
 * primary/DR topology, stated RPO/RTO targets with rationale, failover runbook,
 * backup schedule, and the on-India-soil hosting posture.
 */

import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import ExpandableSection from '@cloudscape-design/components/expandable-section';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table from '@cloudscape-design/components/table';
import { useNavigate } from 'react-router-dom';

const GREY = '#7d8998';
const BLUE = '#0972d3';
const GREEN = '#037f0c';

function TopologySvg(): JSX.Element {
  return (
    <svg viewBox="0 0 760 300" width="100%" role="img" aria-label="Primary DC to DR site replication topology">
      <text x="380" y="22" textAnchor="middle" fontSize="12" fill={GREY}>
        GSLB / DNS failover — health-checked A-records, TTL 60 s; clients re-resolve to the DR VIP on failover
      </text>
      <line x1="130" y1="30" x2="130" y2="52" stroke={GREY} strokeDasharray="3 3" />
      <line x1="630" y1="30" x2="630" y2="52" stroke={GREY} strokeDasharray="3 3" />

      <rect x="30" y="55" width="240" height="210" rx="8" fill="none" stroke={BLUE} strokeWidth="2" />
      <text x="150" y="78" textAnchor="middle" fontSize="14" fontWeight="bold" fill={BLUE}>Primary DC (India)</text>
      <rect x="50" y="95" width="200" height="40" rx="4" fill="none" stroke={GREY} />
      <text x="150" y="119" textAnchor="middle" fontSize="12" fill={GREY}>PostgreSQL primary (WAL)</text>
      <rect x="50" y="145" width="200" height="40" rx="4" fill="none" stroke={GREY} />
      <text x="150" y="169" textAnchor="middle" fontSize="12" fill={GREY}>MinIO object store</text>
      <rect x="50" y="195" width="200" height="40" rx="4" fill="none" stroke={GREY} />
      <text x="150" y="219" textAnchor="middle" fontSize="12" fill={GREY}>Kafka event backbone</text>

      <rect x="490" y="55" width="240" height="210" rx="8" fill="none" stroke={GREEN} strokeWidth="2" />
      <text x="610" y="78" textAnchor="middle" fontSize="14" fontWeight="bold" fill={GREEN}>DR site (India)</text>
      <rect x="510" y="95" width="200" height="40" rx="4" fill="none" stroke={GREY} />
      <text x="610" y="119" textAnchor="middle" fontSize="12" fill={GREY}>PostgreSQL streaming replica</text>
      <rect x="510" y="145" width="200" height="40" rx="4" fill="none" stroke={GREY} />
      <text x="610" y="169" textAnchor="middle" fontSize="12" fill={GREY}>MinIO site replication</text>
      <rect x="510" y="195" width="200" height="40" rx="4" fill="none" stroke={GREY} />
      <text x="610" y="219" textAnchor="middle" fontSize="12" fill={GREY}>Kafka mirror (MirrorMaker 2)</text>

      <defs>
        <marker id="arr" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
          <path d="M0,0 L8,4 L0,8 z" fill={BLUE} />
        </marker>
      </defs>
      <line x1="252" y1="115" x2="506" y2="115" stroke={BLUE} strokeWidth="1.5" markerEnd="url(#arr)" />
      <text x="380" y="108" textAnchor="middle" fontSize="11" fill={BLUE}>streaming replication (async, WAL)</text>
      <line x1="252" y1="165" x2="506" y2="165" stroke={BLUE} strokeWidth="1.5" markerEnd="url(#arr)" />
      <text x="380" y="158" textAnchor="middle" fontSize="11" fill={BLUE}>bucket site replication</text>
      <line x1="252" y1="215" x2="506" y2="215" stroke={BLUE} strokeWidth="1.5" markerEnd="url(#arr)" />
      <text x="380" y="208" textAnchor="middle" fontSize="11" fill={BLUE}>topic mirror</text>
      <text x="380" y="288" textAnchor="middle" fontSize="11" fill={GREY}>Demo profile: single host + live backup/restore drill; this topology is the documented scale profile (docs/DC_DR_BCP.md)</text>
    </svg>
  );
}

const FAILOVER_STEPS = [
  'Declare the DR event (incident commander) and freeze writes at the primary if reachable — audit entry logged.',
  'Verify replica currency: replication lag < RPO budget (15 min); note the exact WAL position in the drill log.',
  'Promote the PostgreSQL replica (pg_ctl promote) and re-point service configuration to the DR database VIP.',
  'Fail MinIO reads/writes to the DR site buckets (replication is bi-directionally resumable on failback).',
  'Start the service fleet at DR from the same container images; run make demo-check for a green readiness table.',
  'Switch GSLB/DNS to the DR VIP (TTL 60 s); confirm client re-resolution and WS reconnection.',
  'Run the smoke suite (entity read, telemetry latest, scene load, audit-chain verify) and publish the signed drill report.',
];

const FAILBACK_STEPS = [
  'Re-establish replication from DR back to the repaired primary; wait for catch-up.',
  'Schedule a maintenance window; repeat the promotion in reverse.',
  'Reconcile audit ledgers (append-only, hash-chained — divergence is detectable, not silent).',
];

export default function ResiliencePage(): JSX.Element {
  const navigate = useNavigate();
  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Primary + DR topology, stated recovery targets with rationale, and the failover runbook — resilience as product surface, not slideware. The live counterpart is the backup & restore drill."
          actions={<Button onClick={() => navigate('/ops/backup')}>Run the live drill</Button>}
        >
          DC-DR & BCP
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Container header={<Header variant="h2">Replication topology</Header>}>
          <TopologySvg />
        </Container>

        <Container header={<Header variant="h2" description="Targets are engineering commitments with stated rationale — not marketing numbers.">Stated recovery targets</Header>}>
          <ColumnLayout columns={2} variant="text-grid">
            <div>
              <Box variant="awsui-key-label">RPO — recovery point objective</Box>
              <Box fontSize="display-l" fontWeight="bold">≤ 15 min</Box>
              <Box variant="small" color="text-body-secondary">
                Async WAL streaming plus continuous archiving bounds data loss to the replication lag budget; telemetry is additionally replayable from the
                Kafka mirror, so measurement loss is typically far below the bound.
              </Box>
            </div>
            <div>
              <Box variant="awsui-key-label">RTO — recovery time objective</Box>
              <Box fontSize="display-l" fontWeight="bold">≤ 4 h</Box>
              <Box variant="small" color="text-body-secondary">
                Replica promotion and service start are minutes; the budget covers decision-making, DNS propagation, verification smoke tests, and the signed
                drill report — the honest end-to-end number, not just the database step.
              </Box>
            </div>
          </ColumnLayout>
        </Container>

        <Container header={<Header variant="h2">Failover runbook</Header>}>
          <SpaceBetween size="s">
            <ExpandableSection headerText="Failover — declared DR event (7 steps)" defaultExpanded>
              <ol style={{ margin: 0, paddingInlineStart: '1.4em' }}>
                {FAILOVER_STEPS.map((s) => (
                  <li key={s}>
                    <Box padding={{ bottom: 'xxs' }}>{s}</Box>
                  </li>
                ))}
              </ol>
            </ExpandableSection>
            <ExpandableSection headerText="Failback — returning to the primary">
              <ol style={{ margin: 0, paddingInlineStart: '1.4em' }}>
                {FAILBACK_STEPS.map((s) => (
                  <li key={s}>
                    <Box padding={{ bottom: 'xxs' }}>{s}</Box>
                  </li>
                ))}
              </ol>
            </ExpandableSection>
          </SpaceBetween>
        </Container>

        <Table
          header={<Header variant="h2" description="Restore testing is scheduled work, not an aspiration — the drill below is runnable on demand.">Backup schedule</Header>}
          items={[
            { what: 'PostgreSQL full backup', cadence: 'Nightly 01:30 IST', retention: '14 daily + 8 weekly', method: 'pg_basebackup to MinIO, checksummed' },
            { what: 'WAL archiving', cadence: 'Continuous', retention: '7 days', method: 'archive_command to object store (point-in-time recovery)' },
            { what: 'Object store (documents, models, exports)', cadence: 'Continuous', retention: 'Versioned buckets', method: 'MinIO site replication + versioning' },
            { what: 'Restore test (drill)', cadence: 'Monthly + before every evaluation', retention: 'Signed drill reports kept 24 months', method: 'Restore into parallel stack, 5 smoke assertions, signed report' },
          ]}
          trackBy="what"
          columnDefinitions={[
            { id: 'what', header: 'Artifact', cell: (r) => r.what },
            { id: 'cadence', header: 'Cadence', cell: (r) => r.cadence },
            { id: 'retention', header: 'Retention', cell: (r) => r.retention },
            { id: 'method', header: 'Method', cell: (r) => r.method },
          ]}
        />

        <Container header={<Header variant="h2">Hosting posture</Header>}>
          <Box>
            Both primary and DR sites are specified as India-domiciled data centres, aligned with the on-India-soil hosting narrative and the NGP/DPDP
            compliance registers (see Shield → Compliance). Demo profile runs on a single host; the drill on the Backup screen is the live, verifiable
            piece of this design.
          </Box>
        </Container>
      </SpaceBetween>
    </ContentLayout>
  );
}
