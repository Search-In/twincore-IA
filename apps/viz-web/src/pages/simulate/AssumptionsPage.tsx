/**
 * Assumptions Register (§10.6, FR-SIM-040, D1-2).
 * Workspace-level numbered register (A-001…): statement, rationale, source,
 * owner, status workflow draft→reviewed→approved(→retired), linked scenarios.
 * Every simulated KPI in the product displays these ids as chips; the register
 * exports to CSV and is embedded in Scenario Reports automatically.
 */

import { useCallback, useEffect, useState } from 'react';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ButtonDropdown from '@cloudscape-design/components/button-dropdown';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Flashbar, { type FlashbarProps } from '@cloudscape-design/components/flashbar';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import Modal from '@cloudscape-design/components/modal';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table from '@cloudscape-design/components/table';
import Textarea from '@cloudscape-design/components/textarea';
import { useNavigate } from 'react-router-dom';
import { api } from '../../api/client';
import { STATUS_BADGE, fmtIst, type AssumptionDto } from './simShared';

const STATUS_ACTIONS: Record<AssumptionDto['status'], { id: string; text: string; target: AssumptionDto['status'] }[]> = {
  draft: [{ id: 'reviewed', text: 'Mark reviewed', target: 'reviewed' }],
  reviewed: [
    { id: 'approved', text: 'Approve', target: 'approved' },
    { id: 'draft', text: 'Send back to draft', target: 'draft' },
  ],
  approved: [{ id: 'retired', text: 'Retire', target: 'retired' }],
  retired: [],
};

export default function AssumptionsPage(): JSX.Element {
  const [items, setItems] = useState<AssumptionDto[]>([]);
  const [selected, setSelected] = useState<AssumptionDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [flash, setFlash] = useState<FlashbarProps.MessageDefinition[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AssumptionDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [fStatement, setFStatement] = useState('');
  const [fRationale, setFRationale] = useState('');
  const [fSource, setFSource] = useState('');
  const [fOwner, setFOwner] = useState('');
  const navigate = useNavigate();

  const notify = useCallback((type: 'error' | 'success', content: string): void => {
    const id = `${Date.now()}-${Math.random()}`;
    setFlash((f) => [...f, { id, type, content, dismissible: true, onDismiss: () => setFlash((g) => g.filter((m) => m.id !== id)) }]);
  }, []);

  const refresh = useCallback(async (): Promise<void> => {
    try {
      const r = await api.get<{ items: AssumptionDto[] }>('/api/v1/sim/assumptions');
      setItems(r.items);
    } catch (e) {
      notify('error', e instanceof Error ? e.message : 'Failed to load register');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  function openCreate(): void {
    setEditing(null);
    setFStatement('');
    setFRationale('');
    setFSource('');
    setFOwner('');
    setModalOpen(true);
  }

  function openEdit(a: AssumptionDto): void {
    setEditing(a);
    setFStatement(a.statement);
    setFRationale(a.rationale);
    setFSource(a.source_ref);
    setFOwner(a.owner);
    setModalOpen(true);
  }

  async function save(): Promise<void> {
    setBusy(true);
    try {
      const body = { statement: fStatement, rationale: fRationale, source_ref: fSource, owner: fOwner };
      if (editing) await api.patch(`/api/v1/sim/assumptions/${editing.assumption_id}`, body);
      else await api.post('/api/v1/sim/assumptions', body);
      notify('success', editing ? `${editing.assumption_id} updated` : 'Assumption added to the register (status: draft)');
      setModalOpen(false);
      await refresh();
    } catch (e) {
      notify('error', e instanceof Error ? e.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  }

  async function transition(a: AssumptionDto, target: AssumptionDto['status']): Promise<void> {
    try {
      await api.post(`/api/v1/sim/assumptions/${a.assumption_id}/status`, { status: target });
      notify('success', `${a.assumption_id}: ${a.status} → ${target}`);
      await refresh();
      setSelected([]);
    } catch (e) {
      notify('error', e instanceof Error ? e.message : 'Status change failed');
    }
  }

  function exportCsv(): void {
    const esc = (s: string): string => `"${s.replace(/"/g, '""')}"`;
    const rows = [
      ['assumption_id', 'statement', 'rationale', 'source_ref', 'owner', 'status', 'linked_scenarios', 'updated_at'],
      ...items.map((a) => [a.assumption_id, a.statement, a.rationale, a.source_ref, a.owner, a.status, a.linked_scenarios.join('; '), a.updated_at]),
    ];
    const csv = rows.map((r) => r.map(esc).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'assumptions-register.csv';
    link.click();
    URL.revokeObjectURL(url);
  }

  const sel = selected[0];

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="First-class, numbered register (A-001…) — every simulated KPI in the product carries these ids as chips, and Scenario Reports embed the extract automatically (FR-SIM-040)."
          actions={<Button onClick={() => navigate('/simulate')}>Scenario Studio</Button>}
        >
          Assumptions Register
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Flashbar items={flash} />

        <Table
          header={
            <Header
              variant="h2"
              counter={`(${items.length})`}
              description="Status workflow: draft → reviewed → approved (→ retired). Mutations are analyst-guarded and audited."
              actions={
                <SpaceBetween direction="horizontal" size="xs">
                  <Button iconName="download" onClick={exportCsv}>Export CSV</Button>
                  <ButtonDropdown
                    disabled={!sel || STATUS_ACTIONS[sel.status].length === 0}
                    items={(sel ? STATUS_ACTIONS[sel.status] : []).map((x) => ({ id: x.id, text: x.text }))}
                    onItemClick={({ detail }) => {
                      const action = sel ? STATUS_ACTIONS[sel.status].find((x) => x.id === detail.id) : undefined;
                      if (sel && action) void transition(sel, action.target);
                    }}
                  >
                    Change status
                  </ButtonDropdown>
                  <Button disabled={!sel} onClick={() => sel && openEdit(sel)}>Edit</Button>
                  <Button variant="primary" onClick={openCreate}>Add assumption</Button>
                </SpaceBetween>
              }
            >
              Register
            </Header>
          }
          items={items}
          trackBy="assumption_id"
          loading={loading}
          loadingText="Loading assumptions"
          selectionType="single"
          selectedItems={selected}
          onSelectionChange={({ detail }) => setSelected(detail.selectedItems as AssumptionDto[])}
          wrapLines
          columnDefinitions={[
            { id: 'id', header: 'Id', cell: (a) => <Badge color="grey">{a.assumption_id}</Badge> },
            { id: 'statement', header: 'Statement', cell: (a) => a.statement, minWidth: 320 },
            { id: 'rationale', header: 'Rationale', cell: (a) => <Box fontSize="body-s" color="text-body-secondary">{a.rationale}</Box>, minWidth: 240 },
            { id: 'source', header: 'Source', cell: (a) => <span className="twc-mono">{a.source_ref || '—'}</span> },
            { id: 'owner', header: 'Owner', cell: (a) => a.owner },
            { id: 'status', header: 'Status', cell: (a) => <Badge color={STATUS_BADGE[a.status]}>{a.status}</Badge> },
            {
              id: 'linked', header: 'Linked scenarios',
              cell: (a) =>
                a.linked_scenarios.length
                  ? a.linked_scenarios.map((s) => <Badge key={s} color="grey">{s}</Badge>)
                  : <Box color="text-body-secondary">—</Box>,
            },
            { id: 'updated', header: 'Updated (IST)', cell: (a) => fmtIst(a.updated_at) },
          ]}
          empty={
            <Box textAlign="center" color="text-body-secondary" padding="l">
              <SpaceBetween size="xs">
                <Box>The register is empty — add the first assumption so scenario outputs stay reviewable.</Box>
                <Button onClick={openCreate}>Add assumption</Button>
              </SpaceBetween>
            </Box>
          }
        />

        <Box color="text-body-secondary" fontSize="body-s">
          FR-SIM-040 — the register is workspace-level and scored: statements are honest, reviewable inputs, not claims.
          Simulated KPIs anywhere in the console render their assumption ids as grey chips linking back to this page.
        </Box>
      </SpaceBetween>

      <Modal
        visible={modalOpen}
        onDismiss={() => setModalOpen(false)}
        header={editing ? `Edit ${editing.assumption_id}` : 'Add assumption'}
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" onClick={() => setModalOpen(false)}>Cancel</Button>
              <Button variant="primary" loading={busy} onClick={() => void save()}>{editing ? 'Save changes' : 'Add (as draft)'}</Button>
            </SpaceBetween>
          </Box>
        }
      >
        <SpaceBetween size="m">
          <FormField label="Statement" description="One falsifiable sentence, e.g. 'Gate lane capacity is 52 transactions/hour/lane.'" stretch>
            <Textarea rows={3} value={fStatement} onChange={({ detail }) => setFStatement(detail.value)} />
          </FormField>
          <FormField label="Rationale" stretch>
            <Textarea rows={2} value={fRationale} onChange={({ detail }) => setFRationale(detail.value)} />
          </FormField>
          <ColumnLayout columns={2}>
            <FormField label="Source reference" description="Document or dataset the value derives from">
              <Input value={fSource} onChange={({ detail }) => setFSource(detail.value)} placeholder="docs/ASSUMPTIONS.md#a-011" />
            </FormField>
            <FormField label="Owner">
              <Input value={fOwner} onChange={({ detail }) => setFOwner(detail.value)} placeholder="arjun.analyst" />
            </FormField>
          </ColumnLayout>
        </SpaceBetween>
      </Modal>
    </ContentLayout>
  );
}
