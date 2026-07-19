/**
 * Shield — Audit ledger (FR-SEC-030, §13.6, D1-4).
 * Hash-chained append-only ledger: PropertyFilter over records, live prepend from
 * the 'audit' WS channel, chain-integrity verify (tamper-evidence demo) and
 * SIEM export (JSON Lines | RFC5424 syslog).
 */

import { useEffect, useState } from 'react';
import { useCollection } from '@cloudscape-design/collection-hooks';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ButtonDropdown from '@cloudscape-design/components/button-dropdown';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import Pagination from '@cloudscape-design/components/pagination';
import Popover from '@cloudscape-design/components/popover';
import PropertyFilter from '@cloudscape-design/components/property-filter';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table from '@cloudscape-design/components/table';
import type { AuditRecord } from '@twincore/shared';
import { api, ApiError } from '../../api/client';
import { liveBus } from '../../state/live';
import { useSession } from '../../state/session';

const fmtIst = (iso: string): string =>
  new Date(iso).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  });

interface VerifyResult { ok: boolean; checked: number; broken_at?: number; total: number }

async function downloadExport(format: 'jsonl' | 'syslog'): Promise<void> {
  const { role, user } = useSession.getState();
  const res = await fetch(`/api/v1/audit/export?format=${format}`, {
    headers: { 'x-demo-role': role, 'x-demo-user': user },
  });
  if (!res.ok) {
    const j = (await res.json().catch(() => ({}))) as { message?: string };
    throw new ApiError(res.status, res.statusText, j.message ?? res.statusText);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `twincore-audit.${format === 'syslog' ? 'log' : 'jsonl'}`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function AuditPage(): JSX.Element {
  const role = useSession((s) => s.role);
  const [records, setRecords] = useState<AuditRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState<string | null>(null);
  const [verify, setVerify] = useState<VerifyResult | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    setDenied(null);
    setVerify(null);
    api
      .get<{ items: AuditRecord[] }>('/api/v1/audit?limit=1000')
      .then((r) => setRecords(r.items))
      .catch((e: unknown) => setDenied(e instanceof ApiError ? e.message : 'Audit service unreachable'))
      .finally(() => setLoading(false));
  }, [role]);

  useEffect(() => {
    const off = liveBus.on('audit', (payload) => {
      const rec = payload as AuditRecord;
      if (rec && typeof rec.seq === 'number') {
        setRecords((prev) => (prev.some((r) => r.seq === rec.seq) ? prev : [rec, ...prev]));
      }
    });
    return off;
  }, []);

  const { items, collectionProps, propertyFilterProps, paginationProps, filteredItemsCount } = useCollection(records, {
    propertyFiltering: {
      filteringProperties: [
        { key: 'actor', propertyLabel: 'Actor', groupValuesLabel: 'Actors', operators: ['=', ':'] },
        { key: 'actor_role', propertyLabel: 'Role', groupValuesLabel: 'Roles', operators: ['=', ':'] },
        { key: 'action', propertyLabel: 'Action', groupValuesLabel: 'Actions', operators: ['=', ':'] },
        { key: 'outcome', propertyLabel: 'Outcome', groupValuesLabel: 'Outcomes', operators: ['='] },
        { key: 'object_type', propertyLabel: 'Object type', groupValuesLabel: 'Object types', operators: ['=', ':'] },
      ],
      empty: <Box textAlign="center" color="text-body-secondary" padding="l">Ledger is empty — every mutation, role switch and authz denial appends a record here.</Box>,
      noMatch: <Box textAlign="center" color="text-body-secondary" padding="l">No records match the filter.</Box>,
    },
    sorting: { defaultState: { sortingColumn: { sortingField: 'seq' }, isDescending: true } },
    pagination: { pageSize: 25 },
  });

  const outcomeIndicator = (r: AuditRecord): JSX.Element =>
    r.outcome === 'success' ? (
      <StatusIndicator type="success">success</StatusIndicator>
    ) : r.outcome === 'denied' ? (
      <StatusIndicator type="error">denied</StatusIndicator>
    ) : (
      <StatusIndicator type="warning">error</StatusIndicator>
    );

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Append-only, hash-chained record of every actor action — each record commits to its predecessor via sha256, so any tampering breaks the chain at a verifiable sequence number."
          actions={
            <SpaceBetween direction="horizontal" size="xs" alignItems="center">
              {verify ? (
                verify.ok ? (
                  <StatusIndicator type="success">{`hash chain intact — ${verify.checked.toLocaleString('en-IN')} records verified`}</StatusIndicator>
                ) : (
                  <StatusIndicator type="error">{`chain broken at seq ${verify.broken_at} — ${verify.checked.toLocaleString('en-IN')} verified before break`}</StatusIndicator>
                )
              ) : null}
              <Button
                loading={verifying}
                onClick={() => {
                  setVerifying(true);
                  api
                    .get<VerifyResult>('/api/v1/audit/verify')
                    .then(setVerify)
                    .catch((e: unknown) => setDenied(e instanceof ApiError ? e.message : 'verify failed'))
                    .finally(() => setVerifying(false));
                }}
              >
                Verify chain integrity
              </Button>
              <ButtonDropdown
                items={[
                  { id: 'jsonl', text: 'JSON Lines (.jsonl)' },
                  { id: 'syslog', text: 'RFC5424 syslog (.log)' },
                ]}
                onItemClick={(e) => {
                  setExportError(null);
                  downloadExport(e.detail.id as 'jsonl' | 'syslog').catch((err: unknown) =>
                    setExportError(err instanceof ApiError ? err.message : 'export failed'),
                  );
                }}
              >
                Export
              </ButtonDropdown>
            </SpaceBetween>
          }
        >
          Audit ledger
        </Header>
      }
    >
      <SpaceBetween size="m">
        {exportError ? <StatusIndicator type="error">{exportError}</StatusIndicator> : null}
        <Table
          {...collectionProps}
          items={items}
          trackBy={(r) => String(r.seq)}
          loading={loading}
          loadingText="Loading ledger"
          resizableColumns
          stickyHeader
          variant="full-page"
          header={
            <Header
              variant="h2"
              counter={`(${(filteredItemsCount ?? records.length).toLocaleString('en-IN')})`}
              description="Newest first — live records prepend as they are appended (WS channel: audit)"
            >
              Records
            </Header>
          }
          filter={
            <PropertyFilter
              {...propertyFilterProps}
              filteringPlaceholder="Filter by actor, role, action, outcome or object type"
              countText={`${(filteredItemsCount ?? 0).toLocaleString('en-IN')} matches`}
            />
          }
          pagination={<Pagination {...paginationProps} />}
          columnDefinitions={[
            { id: 'seq', header: 'Seq', sortingField: 'seq', cell: (r) => r.seq, width: 80 },
            { id: 'ts', header: 'Time (IST)', sortingField: 'ts', cell: (r) => fmtIst(r.ts), width: 170 },
            { id: 'actor', header: 'Actor', sortingField: 'actor', cell: (r) => r.actor },
            { id: 'role', header: 'Role', sortingField: 'actor_role', cell: (r) => r.actor_role },
            { id: 'action', header: 'Action', sortingField: 'action', cell: (r) => <span className="twc-mono">{r.action}</span> },
            { id: 'object', header: 'Object', cell: (r) => `${r.object_type}/${r.object_id}` },
            { id: 'outcome', header: 'Outcome', sortingField: 'outcome', cell: outcomeIndicator, width: 110 },
            {
              id: 'hash',
              header: 'Hash (chained)',
              cell: (r) => (
                <Popover
                  dismissButton={false}
                  size="large"
                  content={
                    <div className="twc-mono">
                      {`hash  ${r.hash}\nprev  ${r.prev_hash}`}
                    </div>
                  }
                >
                  <span className="twc-mono">
                    {r.hash.slice(0, 12)}
                    <Box display="inline" color="text-body-secondary" fontSize="body-s">
                      {' '}&larr; {r.prev_hash.slice(0, 8)}
                    </Box>
                  </span>
                </Popover>
              ),
            },
          ]}
          empty={
            denied ? (
              <Box textAlign="center" padding="l">
                <SpaceBetween size="xs">
                  <StatusIndicator type="error">{denied}</StatusIndicator>
                  <Box color="text-body-secondary">
                    The audit ledger requires the Auditor or Platform Admin role — switch role from the identity menu in the top navigation. The denial you just caused is itself now a ledger record.
                  </Box>
                </SpaceBetween>
              </Box>
            ) : (
              <Box textAlign="center" color="text-body-secondary" padding="l">
                Ledger is empty — every mutation, role switch and authz denial appends a record here.
              </Box>
            )
          }
        />
      </SpaceBetween>
    </ContentLayout>
  );
}
