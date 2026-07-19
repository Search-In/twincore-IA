/**
 * NGP-2022 Geospatial Compliance Register (§8.6, FR-FUS-050, D1-1) — a visible
 * screen, not a paragraph. Per-layer register rows (source/licensor, Indian-entity
 * flag, sensitivity note, CRS/datum, accuracy class, on-soil attestation, export
 * control) with audited edits and a print-ready compliance sheet. Field content is
 * reviewed by humans; the platform provides register + report machinery only.
 */

import { useCallback, useEffect, useState } from 'react';
import Alert from '@cloudscape-design/components/alert';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Flashbar, { type FlashbarProps } from '@cloudscape-design/components/flashbar';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import Modal from '@cloudscape-design/components/modal';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table from '@cloudscape-design/components/table';
import Textarea from '@cloudscape-design/components/textarea';
import Toggle from '@cloudscape-design/components/toggle';
import { useNavigate } from 'react-router-dom';
import { api, ApiError } from '../../api/client';
import { istTime, type NgpReport, type NgpRow } from './types';

let flashId = 0;

/** Print isolation: only the compliance sheet is visible when window.print() runs. */
const PRINT_CSS = `
@media print {
  body * { visibility: hidden !important; }
  .twc-ngp-sheet, .twc-ngp-sheet * { visibility: visible !important; }
  .twc-ngp-sheet { position: absolute; inset: 0; padding: 24px; }
  .twc-ngp-sheet table { width: 100%; border-collapse: collapse; }
  .twc-ngp-sheet th, .twc-ngp-sheet td { border: 1px solid #444; padding: 4px 6px; font-size: 11px; text-align: left; }
}
.twc-ngp-sheet table { width: 100%; border-collapse: collapse; }
.twc-ngp-sheet th, .twc-ngp-sheet td { border: 1px solid rgba(128,128,128,0.45); padding: 4px 6px; font-size: 12px; text-align: left; vertical-align: top; }
`;

export default function NgpCompliancePage(): JSX.Element {
  const [rows, setRows] = useState<NgpRow[]>([]);
  const [disclaimer, setDisclaimer] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<FlashbarProps.MessageDefinition[]>([]);
  const [editRow, setEditRow] = useState<NgpRow | null>(null);
  const [report, setReport] = useState<NgpReport | null>(null);
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();

  const pushFlash = useCallback((type: FlashbarProps.Type, content: string) => {
    const id = `f-${++flashId}`;
    setFlash((prev) => [
      { id, type, content, dismissible: true, onDismiss: () => setFlash((p) => p.filter((m) => m.id !== id)) },
      ...prev.slice(0, 2),
    ]);
  }, []);

  const load = useCallback(async () => {
    try {
      const r = await api.get<{ items: NgpRow[]; guidance_disclaimer: string }>('/api/v1/fuse/ngp');
      setRows(r.items);
      setDisclaimer(r.guidance_disclaimer);
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveRow(): Promise<void> {
    if (!editRow) return;
    setBusy(true);
    try {
      const updated = await api.patch<NgpRow>(`/api/v1/fuse/ngp/${editRow.layer_id}`, {
        source_licensor: editRow.source_licensor,
        created_by_indian_entity: editRow.created_by_indian_entity,
        sensitivity_note: editRow.sensitivity_note,
        crs_datum: editRow.crs_datum,
        accuracy_class: editRow.accuracy_class,
        on_soil_attestation: editRow.on_soil_attestation,
        export_control_flag: editRow.export_control_flag,
      });
      setRows((prev) => prev.map((r) => (r.layer_id === updated.layer_id ? updated : r)));
      setEditRow(null);
      pushFlash('success', `Register row for ${updated.layer_id} updated — audited as fuse.ngp_update.`);
    } catch (e) {
      pushFlash('error', e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function generateSheet(): Promise<void> {
    setBusy(true);
    try {
      setReport(await api.get<NgpReport>('/api/v1/fuse/ngp/report'));
    } catch (e) {
      pushFlash('error', e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="National Geospatial Policy 2022 register — one compliance row per spatial layer, with guidance fields for human review and a print-ready compliance sheet. The platform provides the register and report machinery; it does not draw legal conclusions."
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button onClick={() => navigate('/fuse/layers')}>Layer registry</Button>
              <Button variant="primary" loading={busy} onClick={() => void generateSheet()}>Generate compliance sheet</Button>
            </SpaceBetween>
          }
        >
          Geospatial Compliance Register
        </Header>
      }
    >
      <style>{PRINT_CSS}</style>
      <SpaceBetween size="l">
        <Flashbar items={flash} />
        {error && <Alert type="error" header="NGP register unavailable">{error}</Alert>}
        {disclaimer && <Alert type="info" header="Guidance disclaimer">{disclaimer}</Alert>}

        <Table<NgpRow>
          header={
            <Header variant="h2" counter={`(${rows.length})`} description="All demo geometry is fictional and self-authored; the register demonstrates the machinery a deployment uses for real layers (SoI negative-list awareness, datum notes, on-soil storage).">
              Register — one row per layer
            </Header>
          }
          loading={loading}
          loadingText="Loading compliance register"
          items={rows}
          trackBy="layer_id"
          variant="container"
          stickyHeader
          resizableColumns
          columnDefinitions={[
            { id: 'layer', header: 'Layer', minWidth: 160, cell: (r) => r.name },
            { id: 'kind', header: 'Kind', cell: (r) => <Badge color="grey">{r.kind}</Badge> },
            { id: 'licensor', header: 'Source / licensor', minWidth: 180, cell: (r) => r.source_licensor },
            {
              id: 'indian', header: 'Indian entity',
              cell: (r) => (r.created_by_indian_entity ? <StatusIndicator type="success">yes</StatusIndicator> : <StatusIndicator type="warning">no</StatusIndicator>),
            },
            { id: 'sensitivity', header: 'Sensitivity note', minWidth: 220, cell: (r) => r.sensitivity_note },
            { id: 'crs', header: 'CRS + datum', minWidth: 180, cell: (r) => <span className="twc-mono">{r.crs_datum}</span> },
            { id: 'accuracy', header: 'Accuracy class', cell: (r) => r.accuracy_class },
            { id: 'soil', header: 'On-soil attestation', minWidth: 160, cell: (r) => r.on_soil_attestation },
            {
              id: 'export', header: 'Export control',
              cell: (r) => (r.export_control_flag ? <StatusIndicator type="warning">flagged</StatusIndicator> : <Box color="text-body-secondary">clear</Box>),
            },
            { id: 'updated', header: 'Last review', cell: (r) => (r.updated_at ? `${istTime(r.updated_at)} IST · ${r.updated_by}` : 'seed values') },
            { id: 'edit', header: 'Actions', cell: (r) => <Button variant="inline-link" onClick={() => setEditRow({ ...r })}>Edit</Button> },
          ]}
          empty={
            <Box textAlign="center" color="text-body-secondary" padding="l">
              <SpaceBetween size="xs">
                <Box variant="strong">No layers to govern yet</Box>
                <Box>Register a spatial layer and its compliance row appears here automatically.</Box>
                <Button onClick={() => navigate('/fuse/layers')}>Open layer registry</Button>
              </SpaceBetween>
            </Box>
          }
        />
      </SpaceBetween>

      {/* Row edit modal */}
      <Modal
        visible={!!editRow}
        onDismiss={() => setEditRow(null)}
        size="large"
        header={`Edit register row — ${editRow?.name ?? ''}`}
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" onClick={() => setEditRow(null)}>Cancel</Button>
              <Button variant="primary" loading={busy} onClick={() => void saveRow()}>Save — audited</Button>
            </SpaceBetween>
          </Box>
        }
      >
        {editRow && (
          <SpaceBetween size="m">
            <Alert type="info">
              These are guidance fields for human compliance review (FR-FUS-050). Edits are written to the audit ledger.
            </Alert>
            <FormField label="Source / licensor" stretch>
              <Input value={editRow.source_licensor} onChange={(e) => setEditRow({ ...editRow, source_licensor: e.detail.value })} />
            </FormField>
            <ColumnLayout columns={2}>
              <FormField label="CRS + datum note" stretch>
                <Input value={editRow.crs_datum} onChange={(e) => setEditRow({ ...editRow, crs_datum: e.detail.value })} />
              </FormField>
              <FormField label="Accuracy class" stretch>
                <Input value={editRow.accuracy_class} onChange={(e) => setEditRow({ ...editRow, accuracy_class: e.detail.value })} />
              </FormField>
            </ColumnLayout>
            <FormField label="Sensitivity note (SoI negative-list awareness)" stretch>
              <Textarea rows={2} value={editRow.sensitivity_note} onChange={(e) => setEditRow({ ...editRow, sensitivity_note: e.detail.value })} />
            </FormField>
            <FormField label="On-soil storage attestation" stretch>
              <Input value={editRow.on_soil_attestation} onChange={(e) => setEditRow({ ...editRow, on_soil_attestation: e.detail.value })} />
            </FormField>
            <ColumnLayout columns={2}>
              <Toggle checked={editRow.created_by_indian_entity} onChange={(e) => setEditRow({ ...editRow, created_by_indian_entity: e.detail.checked })}>
                Created by Indian entity
              </Toggle>
              <Toggle checked={editRow.export_control_flag} onChange={(e) => setEditRow({ ...editRow, export_control_flag: e.detail.checked })}>
                Export-control flag
              </Toggle>
            </ColumnLayout>
          </SpaceBetween>
        )}
      </Modal>

      {/* Compliance sheet modal (print-ready) */}
      <Modal
        visible={!!report}
        onDismiss={() => setReport(null)}
        size="max"
        header="NGP-2022 compliance sheet"
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" onClick={() => setReport(null)}>Close</Button>
              <Button variant="primary" iconName="file" onClick={() => window.print()}>Print / save as PDF</Button>
            </SpaceBetween>
          </Box>
        }
      >
        {report && (
          <div className="twc-ngp-sheet">
            <SpaceBetween size="m">
              <Box textAlign="center">
                <Box fontSize="heading-l" fontWeight="bold">Geospatial Compliance Sheet — National Geospatial Policy 2022</Box>
                <Box color="text-body-secondary">
                  Workspace {report.workspace} · tenant {report.tenant} · generated {istTime(report.generated_at)} IST by {report.generated_by}
                </Box>
              </Box>
              <Alert type="warning" header="Guidance disclaimer">{report.guidance_disclaimer}</Alert>
              <table>
                <thead>
                  <tr>
                    <th>Layer</th>
                    <th>Kind</th>
                    <th>Source / licensor</th>
                    <th>Indian entity</th>
                    <th>Sensitivity note</th>
                    <th>CRS + datum</th>
                    <th>Accuracy class</th>
                    <th>On-soil attestation</th>
                    <th>Export control</th>
                  </tr>
                </thead>
                <tbody>
                  {report.rows.map((r) => (
                    <tr key={r.layer_id}>
                      <td>{r.name}</td>
                      <td>{r.kind}</td>
                      <td>{r.source_licensor}</td>
                      <td>{r.created_by_indian_entity ? 'Yes' : 'No'}</td>
                      <td>{r.sensitivity_note}</td>
                      <td>{r.crs_datum}</td>
                      <td>{r.accuracy_class}</td>
                      <td>{r.on_soil_attestation}</td>
                      <td>{r.export_control_flag ? 'FLAGGED' : 'Clear'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Box color="text-body-secondary" fontSize="body-s">{report.signing_note}</Box>
            </SpaceBetween>
          </div>
        )}
      </Modal>
    </ContentLayout>
  );
}
