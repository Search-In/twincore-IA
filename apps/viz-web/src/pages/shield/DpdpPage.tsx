/**
 * Shield — DPDP Act module (FR-SEC-010/011/012, D1-4).
 * A product module, not a paragraph: personal-data register, field-level masking
 * demo (live against the current session role), data-principal request log with
 * 30-day SLA countdown, retention purge with certificate of deletion, DPO/notice
 * management, and a breach-notification checklist template.
 */

import { useEffect, useState } from 'react';
import Alert from '@cloudscape-design/components/alert';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Flashbar, { type FlashbarProps } from '@cloudscape-design/components/flashbar';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Modal from '@cloudscape-design/components/modal';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table from '@cloudscape-design/components/table';
import Tabs from '@cloudscape-design/components/tabs';
import Textarea from '@cloudscape-design/components/textarea';
import { maskPlate, ROLES } from '@twincore/shared';
import { api, ApiError } from '../../api/client';
import { usePlatformClock } from '../../state/live';
import { useSession } from '../../state/session';

// ---------------------------------------------------------------- API shapes

interface RegisterRow {
  id: string;
  field: string;
  source: string;
  purpose: string;
  lawful_basis_note: string;
  retention: string;
  masking_rule: string;
  status: 'active' | 'under-review' | 'retired';
  updated_at: string;
}

interface DpRequest {
  request_id: string;
  type: 'access' | 'erasure';
  principal_ref: string;
  note?: string;
  received_at: string;
  due_at: string;
  status: 'received' | 'verifying' | 'in-progress' | 'completed' | 'rejected';
}

interface DpdpConfig {
  dpo_name: string;
  dpo_email: string;
  grievance_channel: string;
  grievance_sla: string;
  notice_gate: string;
  notice_visitor: string;
  updated_at: string;
  updated_by: string;
}

interface PurgeCertificate {
  purge_id: string;
  executed_at: string;
  executed_by: string;
  records_purged: number;
  scope: string;
  retention_class: string;
  manifest_sha256: string;
  audit_seq: number;
  note: string;
}

const fmtIst = (iso: string): string =>
  new Date(iso).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: false,
  });

const SAMPLE_PLATE = 'MH 12 AB 4321';

const RETENTION_CLASSES = [
  { cls: 'gate-events-90d', data: 'Gate events — plate text + RFID rows', retention: '90 days', job: 'Nightly purge 02:00 IST', register: 'pdr-001, pdr-002' },
  { cls: 'exports-180d', data: 'Analytics exports — pseudonymized driver tokens', retention: '180 days', job: 'Monthly sweep', register: 'pdr-002' },
  { cls: 'roster-365d', data: 'Crane operator shift roster', retention: '365 days', job: 'Annual review + purge', register: 'pdr-003' },
  { cls: 'visitor-30d', data: 'Visitor gate log', retention: '30 days', job: 'Nightly purge 02:00 IST', register: 'pdr-004' },
  { cls: 'security-logs-180d', data: 'Audit ledger & security logs (no personal data beyond actor ids)', retention: '180 days (CERT-In)', job: 'Rolling retention window', register: '—' },
];

const BREACH_STEPS = [
  { step: 1, title: 'Contain and assess scope', detail: 'Isolate affected zone/conduit; snapshot the audit ledger window for evidence.' },
  { step: 2, title: 'Notify the DPO and open an incident record', detail: 'Log receipt time — statutory clocks start from awareness.' },
  { step: 3, title: 'Map affected personal data', detail: 'Cross-reference the personal-data register rows touched by the affected streams.' },
  { step: 4, title: 'Notify the Data Protection Board and affected principals', detail: 'As required under DPDP; use the notice texts managed on the Notices tab.' },
  { step: 5, title: 'File the CERT-In incident report', detail: 'Use the CERT-In-aligned template (Compliance screen) within the mandated window.' },
  { step: 6, title: 'Post-incident review', detail: 'Update register rows, masking rules, retention classes and this checklist.' },
];

const OWNER_OPTIONS = [
  { label: 'DPO', value: 'DPO' },
  { label: 'Security officer', value: 'Security officer' },
  { label: 'Workspace admin', value: 'Workspace admin' },
  { label: 'Legal', value: 'Legal' },
];

const STEP_STATUS_OPTIONS = [
  { label: 'Pending', value: 'pending' },
  { label: 'In progress', value: 'in-progress' },
  { label: 'Done', value: 'done' },
];

const REQUEST_STATUS_OPTIONS: { label: string; value: DpRequest['status'] }[] = [
  { label: 'Received', value: 'received' },
  { label: 'Verifying', value: 'verifying' },
  { label: 'In progress', value: 'in-progress' },
  { label: 'Completed', value: 'completed' },
  { label: 'Rejected', value: 'rejected' },
];

let flashId = 0;

export default function DpdpPage(): JSX.Element {
  const role = useSession((s) => s.role);
  const { nowMs } = usePlatformClock();
  const [flash, setFlash] = useState<FlashbarProps.MessageDefinition[]>([]);

  const notify = (type: 'success' | 'error' | 'info', content: string): void => {
    const id = `f-${++flashId}`;
    setFlash((prev) => [
      ...prev.slice(-3),
      { id, type, content, dismissible: true, onDismiss: () => setFlash((p) => p.filter((m) => m.id !== id)) },
    ]);
  };

  const onApiError = (e: unknown, fallback: string): void => {
    if (e instanceof ApiError && e.statusCode === 403) {
      notify('error', `${e.message} Switch role from the top navigation (Tenant Admin or Platform Admin for DPDP administration).`);
    } else {
      notify('error', e instanceof ApiError ? e.message : fallback);
    }
  };

  // ---------------- register state ----------------
  const [register, setRegister] = useState<RegisterRow[]>([]);
  const [registerLoading, setRegisterLoading] = useState(true);
  const [registerModal, setRegisterModal] = useState<{ mode: 'add' | 'edit'; row: Partial<RegisterRow> } | null>(null);
  const [selectedRow, setSelectedRow] = useState<RegisterRow[]>([]);

  // ---------------- requests state ----------------
  const [requests, setRequests] = useState<DpRequest[]>([]);
  const [requestsLoading, setRequestsLoading] = useState(true);
  const [intakeModal, setIntakeModal] = useState(false);
  const [intake, setIntake] = useState<{ type: 'access' | 'erasure'; principal_ref: string; note: string }>({ type: 'access', principal_ref: '', note: '' });

  // ---------------- purge / config state ----------------
  const [certificate, setCertificate] = useState<PurgeCertificate | null>(null);
  const [purging, setPurging] = useState(false);
  const [config, setConfig] = useState<DpdpConfig | null>(null);
  const [configDraft, setConfigDraft] = useState<DpdpConfig | null>(null);
  const [savingConfig, setSavingConfig] = useState(false);

  // ---------------- breach checklist (session-local template state) ----------------
  const [breach, setBreach] = useState(
    BREACH_STEPS.map((s) => ({ ...s, owner: s.step <= 2 ? 'Security officer' : 'DPO', status: 'pending' })),
  );

  useEffect(() => {
    setRegisterLoading(true);
    api
      .get<{ items: RegisterRow[] }>('/api/v1/dpdp/register')
      .then((r) => setRegister(r.items))
      .catch((e: unknown) => onApiError(e, 'Register unavailable'))
      .finally(() => setRegisterLoading(false));
    setRequestsLoading(true);
    api
      .get<{ items: DpRequest[] }>('/api/v1/dpdp/requests')
      .then((r) => setRequests(r.items))
      .catch((e: unknown) => onApiError(e, 'Request log unavailable'))
      .finally(() => setRequestsLoading(false));
    api
      .get<DpdpConfig>('/api/v1/dpdp/config')
      .then((c) => {
        setConfig(c);
        setConfigDraft(c);
      })
      .catch((e: unknown) => onApiError(e, 'Config unavailable'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role]);

  const saveRegisterRow = (): void => {
    if (!registerModal) return;
    const body = {
      field: registerModal.row.field,
      source: registerModal.row.source,
      purpose: registerModal.row.purpose,
      lawful_basis_note: registerModal.row.lawful_basis_note,
      retention: registerModal.row.retention,
      masking_rule: registerModal.row.masking_rule,
      status: registerModal.row.status,
    };
    const req =
      registerModal.mode === 'add'
        ? api.post<RegisterRow>('/api/v1/dpdp/register', body)
        : api.patch<RegisterRow>(`/api/v1/dpdp/register/${registerModal.row.id}`, body);
    req
      .then((saved) => {
        setRegister((prev) => {
          const i = prev.findIndex((r) => r.id === saved.id);
          if (i >= 0) return prev.map((r) => (r.id === saved.id ? saved : r));
          return [...prev, saved];
        });
        notify('success', `Register row ${saved.id} ${registerModal.mode === 'add' ? 'added' : 'updated'} — audited as dpdp.register_${registerModal.mode === 'add' ? 'add' : 'update'}.`);
        setRegisterModal(null);
        setSelectedRow([]);
      })
      .catch((e: unknown) => onApiError(e, 'Save failed'));
  };

  const submitIntake = (): void => {
    api
      .post<DpRequest>('/api/v1/dpdp/requests', intake)
      .then((r) => {
        setRequests((prev) => [r, ...prev]);
        notify('success', `Request ${r.request_id} logged — due ${fmtIst(r.due_at)} (30-day SLA).`);
        setIntakeModal(false);
        setIntake({ type: 'access', principal_ref: '', note: '' });
      })
      .catch((e: unknown) => onApiError(e, 'Intake failed'));
  };

  const updateRequestStatus = (r: DpRequest, status: DpRequest['status']): void => {
    api
      .patch<DpRequest>(`/api/v1/dpdp/requests/${r.request_id}`, { status })
      .then((saved) => setRequests((prev) => prev.map((x) => (x.request_id === saved.request_id ? saved : x))))
      .catch((e: unknown) => onApiError(e, 'Status update failed'));
  };

  const runPurge = (): void => {
    setPurging(true);
    api
      .post<{ certificate: PurgeCertificate }>('/api/v1/dpdp/purge')
      .then((r) => setCertificate(r.certificate))
      .catch((e: unknown) => onApiError(e, 'Purge failed'))
      .finally(() => setPurging(false));
  };

  const dueBadge = (r: DpRequest): JSX.Element => {
    if (r.status === 'completed' || r.status === 'rejected') return <Badge color="grey">closed</Badge>;
    const daysLeft = Math.ceil((Date.parse(r.due_at) - nowMs) / 86_400_000);
    if (daysLeft < 0) return <Badge color="red">{`overdue ${Math.abs(daysLeft)} d`}</Badge>;
    if (daysLeft <= 7) return <Badge color="severity-medium">{`due in ${daysLeft} d`}</Badge>;
    return <Badge color="grey">{`due in ${daysLeft} d`}</Badge>;
  };

  const privileged = ROLES.find((r) => r.role_id === role)?.restrictions?.personal_data_unmasked === true;

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Digital Personal Data Protection module — the register knows every personal field on the platform, masking is enforced per role, purges emit certificates, and data-principal requests run on a 30-day SLA. All demo data is SIMULATED and fictional."
        >
          DPDP module
        </Header>
      }
    >
      <SpaceBetween size="m">
        <Flashbar items={flash} />
        <Tabs
          tabs={[
            // ------------------------------------------------ Register tab
            {
              id: 'register',
              label: 'Register',
              content: (
                <Table
                  header={
                    <Header
                      variant="h2"
                      counter={`(${register.length})`}
                      description="Personal-data inventory — every field/stream carrying personal data, with purpose, lawful basis, retention and masking rule (FR-SEC-010)"
                      actions={
                        <SpaceBetween direction="horizontal" size="xs">
                          <Button
                            disabled={selectedRow.length !== 1}
                            onClick={() => selectedRow[0] && setRegisterModal({ mode: 'edit', row: { ...selectedRow[0] } })}
                          >
                            Edit
                          </Button>
                          <Button
                            variant="primary"
                            onClick={() => setRegisterModal({ mode: 'add', row: { status: 'active', retention: '90 days' } })}
                          >
                            Add register row
                          </Button>
                        </SpaceBetween>
                      }
                    >
                      Personal-data register
                    </Header>
                  }
                  items={register}
                  trackBy="id"
                  loading={registerLoading}
                  loadingText="Loading register"
                  selectionType="single"
                  selectedItems={selectedRow}
                  onSelectionChange={(e) => setSelectedRow(e.detail.selectedItems)}
                  wrapLines
                  columnDefinitions={[
                    { id: 'id', header: 'Id', cell: (r) => r.id, width: 90 },
                    { id: 'field', header: 'Field', cell: (r) => <Box fontWeight="bold">{r.field}</Box> },
                    { id: 'source', header: 'Stream / source', cell: (r) => r.source },
                    { id: 'purpose', header: 'Purpose', cell: (r) => r.purpose },
                    { id: 'basis', header: 'Lawful basis', cell: (r) => r.lawful_basis_note },
                    { id: 'retention', header: 'Retention', cell: (r) => r.retention, width: 110 },
                    { id: 'masking', header: 'Masking rule', cell: (r) => <span className="twc-mono">{r.masking_rule}</span> },
                    {
                      id: 'status',
                      header: 'Status',
                      width: 130,
                      cell: (r) =>
                        r.status === 'active' ? (
                          <StatusIndicator type="success">active</StatusIndicator>
                        ) : r.status === 'under-review' ? (
                          <StatusIndicator type="pending">under review</StatusIndicator>
                        ) : (
                          <StatusIndicator type="stopped">retired</StatusIndicator>
                        ),
                    },
                  ]}
                  empty={
                    <Box textAlign="center" color="text-body-secondary" padding="l">
                      No personal-data fields registered yet — add the first row so masking and retention can be enforced against it.
                    </Box>
                  }
                />
              ),
            },
            // ------------------------------------------------ Controls tab
            {
              id: 'controls',
              label: 'Controls',
              content: (
                <SpaceBetween size="m">
                  <Container
                    header={
                      <Header
                        variant="h2"
                        description="The same maskPlate() runs server-side in every presenting service (registry, gate events) — this demo evaluates it live against your current session role (FR-SEC-011/012)"
                      >
                        Field-level masking — live demo
                      </Header>
                    }
                  >
                    <ColumnLayout columns={3} variant="text-grid">
                      <div>
                        <Box variant="awsui-key-label">Stored value (register row pdr-001)</Box>
                        <Box fontSize="display-l" fontWeight="bold">
                          <span className="twc-mono">{SAMPLE_PLATE}</span>
                        </Box>
                        <Badge color="severity-medium">SIMULATED</Badge>
                      </div>
                      <div>
                        <Box variant="awsui-key-label">{`Rendered for role: ${role}`}</Box>
                        <Box fontSize="display-l" fontWeight="bold">
                          <span className="twc-mono">{maskPlate(SAMPLE_PLATE, role)}</span>
                        </Box>
                        {privileged ? (
                          <Badge color="green">unmasked — privileged role</Badge>
                        ) : (
                          <Badge color="grey">masked — non-privileged role</Badge>
                        )}
                      </div>
                      <div>
                        <Box variant="awsui-key-label">Try it</Box>
                        <Box color="text-body-secondary">
                          Switch to Auditor or Platform Admin in the top navigation to see the unmasked value; switch back to Operator or Viewer and the mask returns. The role switch itself lands in the audit ledger.
                        </Box>
                      </div>
                    </ColumnLayout>
                  </Container>
                  <Container header={<Header variant="h2">Pseudonymization for exports</Header>}>
                    <Box color="text-body-secondary">
                      Exports never carry raw identifiers: driver RFID ids are replaced with a per-batch HMAC token, so rows join within one export but cannot be linked across exports or back to a principal without the batch key. Plate text follows the same masking rule as on screen. Purge jobs (next tab) close the loop with certificates of deletion.
                    </Box>
                  </Container>
                </SpaceBetween>
              ),
            },
            // ------------------------------------------------ Requests tab
            {
              id: 'requests',
              label: 'Requests',
              content: (
                <Table
                  header={
                    <Header
                      variant="h2"
                      counter={`(${requests.length})`}
                      description="Data-principal access/erasure request log — due dates count down on the platform clock against the 30-day SLA (FR-SEC-011)"
                      actions={
                        <Button variant="primary" onClick={() => setIntakeModal(true)}>
                          Log request
                        </Button>
                      }
                    >
                      Data-principal requests
                    </Header>
                  }
                  items={requests}
                  trackBy="request_id"
                  loading={requestsLoading}
                  loadingText="Loading requests"
                  wrapLines
                  columnDefinitions={[
                    { id: 'id', header: 'Id', cell: (r) => r.request_id, width: 100 },
                    {
                      id: 'type',
                      header: 'Type',
                      width: 110,
                      cell: (r) => <Badge color={r.type === 'erasure' ? 'red' : 'blue'}>{r.type}</Badge>,
                    },
                    { id: 'principal', header: 'Principal (pseudonymous ref)', cell: (r) => <span className="twc-mono">{r.principal_ref}</span> },
                    { id: 'received', header: 'Received (IST)', cell: (r) => fmtIst(r.received_at), width: 170 },
                    { id: 'due', header: 'Due (IST)', cell: (r) => fmtIst(r.due_at), width: 170 },
                    { id: 'countdown', header: 'SLA', cell: dueBadge, width: 130 },
                    {
                      id: 'status',
                      header: 'Status',
                      width: 170,
                      cell: (r) => (
                        <Select
                          selectedOption={REQUEST_STATUS_OPTIONS.find((o) => o.value === r.status) ?? null}
                          options={REQUEST_STATUS_OPTIONS}
                          onChange={(e) => updateRequestStatus(r, e.detail.selectedOption.value as DpRequest['status'])}
                          expandToViewport
                        />
                      ),
                    },
                    { id: 'note', header: 'Note', cell: (r) => r.note ?? '—' },
                  ]}
                  empty={
                    <Box textAlign="center" color="text-body-secondary" padding="l">
                      No requests logged — use “Log request” to record an access or erasure request received via the grievance channel.
                    </Box>
                  }
                />
              ),
            },
            // ------------------------------------------------ Purge tab
            {
              id: 'purge',
              label: 'Purge & retention',
              content: (
                <SpaceBetween size="m">
                  <Table
                    header={
                      <Header
                        variant="h2"
                        counter={`(${RETENTION_CLASSES.length})`}
                        description="Retention classes derive from the register — the purge job removes rows past their class window and issues a certificate of deletion (FR-SEC-012)"
                        actions={
                          <Button variant="primary" loading={purging} onClick={runPurge}>
                            Run retention purge
                          </Button>
                        }
                      >
                        Retention classes
                      </Header>
                    }
                    items={RETENTION_CLASSES}
                    trackBy="cls"
                    wrapLines
                    columnDefinitions={[
                      { id: 'cls', header: 'Class', cell: (r) => <span className="twc-mono">{r.cls}</span>, width: 180 },
                      { id: 'data', header: 'Data', cell: (r) => r.data },
                      { id: 'retention', header: 'Retention', cell: (r) => r.retention, width: 160 },
                      { id: 'job', header: 'Purge job', cell: (r) => r.job, width: 190 },
                      { id: 'register', header: 'Register rows', cell: (r) => r.register, width: 140 },
                    ]}
                  />
                  <Alert type="info">
                    The purge run targets expired demo gate events (SIMULATED dataset) — the certificate mechanism, manifest hash and audit trail are the product feature. Requires Tenant Admin or Platform Admin.
                  </Alert>
                </SpaceBetween>
              ),
            },
            // ------------------------------------------------ Notices tab
            {
              id: 'notices',
              label: 'Notices & DPO',
              content: configDraft ? (
                <SpaceBetween size="m">
                  <Container
                    header={
                      <Header
                        variant="h2"
                        description="Grievance and Data Protection Officer contact rendered on data-principal-facing surfaces — admin-gated, every change audited"
                        actions={
                          <Button
                            variant="primary"
                            loading={savingConfig}
                            onClick={() => {
                              setSavingConfig(true);
                              api
                                .put<DpdpConfig>('/api/v1/dpdp/config', configDraft)
                                .then((c) => {
                                  setConfig(c);
                                  setConfigDraft(c);
                                  notify('success', 'DPDP notices saved — audited as dpdp.config_update.');
                                })
                                .catch((e: unknown) => onApiError(e, 'Save failed'))
                                .finally(() => setSavingConfig(false));
                            }}
                          >
                            Save
                          </Button>
                        }
                      >
                        DPO & grievance contact
                      </Header>
                    }
                  >
                    <SpaceBetween size="m">
                      <ColumnLayout columns={2}>
                        <FormField label="DPO name">
                          <Input value={configDraft.dpo_name} onChange={(e) => setConfigDraft({ ...configDraft, dpo_name: e.detail.value })} />
                        </FormField>
                        <FormField label="DPO email">
                          <Input value={configDraft.dpo_email} onChange={(e) => setConfigDraft({ ...configDraft, dpo_email: e.detail.value })} />
                        </FormField>
                      </ColumnLayout>
                      <FormField label="Grievance channel" stretch>
                        <Input value={configDraft.grievance_channel} onChange={(e) => setConfigDraft({ ...configDraft, grievance_channel: e.detail.value })} />
                      </FormField>
                      <FormField label="Grievance SLA" stretch>
                        <Input value={configDraft.grievance_sla} onChange={(e) => setConfigDraft({ ...configDraft, grievance_sla: e.detail.value })} />
                      </FormField>
                      <FormField label="Gate notice (displayed at ANPR/RFID lanes)" stretch>
                        <Textarea rows={3} value={configDraft.notice_gate} onChange={(e) => setConfigDraft({ ...configDraft, notice_gate: e.detail.value })} />
                      </FormField>
                      <FormField label="Visitor notice (displayed at the visitor desk)" stretch>
                        <Textarea rows={3} value={configDraft.notice_visitor} onChange={(e) => setConfigDraft({ ...configDraft, notice_visitor: e.detail.value })} />
                      </FormField>
                      {config ? (
                        <Box color="text-body-secondary" fontSize="body-s">
                          {`Last updated ${fmtIst(config.updated_at)} by ${config.updated_by}`}
                        </Box>
                      ) : null}
                    </SpaceBetween>
                  </Container>
                </SpaceBetween>
              ) : (
                <StatusIndicator type="loading">Loading notice configuration</StatusIndicator>
              ),
            },
            // ------------------------------------------------ Breach tab
            {
              id: 'breach',
              label: 'Breach checklist',
              content: (
                <SpaceBetween size="m">
                  <Alert type="warning" header="Template — reviewed by humans">
                    This checklist is a workflow template, not legal advice. Owners and statuses set here are session-local for demo walkthroughs; the statutory steps must be executed and reviewed by the DPO and legal counsel.
                  </Alert>
                  <Table
                    header={
                      <Header variant="h2" counter={`(${breach.length})`} description="Breach-notification checklist template (FR-SEC-011)">
                        Checklist
                      </Header>
                    }
                    items={breach}
                    trackBy={(r) => String(r.step)}
                    wrapLines
                    columnDefinitions={[
                      { id: 'step', header: '#', cell: (r) => r.step, width: 60 },
                      { id: 'title', header: 'Step', cell: (r) => <Box fontWeight="bold">{r.title}</Box>, width: 280 },
                      { id: 'detail', header: 'Detail', cell: (r) => r.detail },
                      {
                        id: 'owner',
                        header: 'Owner',
                        width: 190,
                        cell: (r) => (
                          <Select
                            selectedOption={OWNER_OPTIONS.find((o) => o.value === r.owner) ?? null}
                            options={OWNER_OPTIONS}
                            onChange={(e) =>
                              setBreach((prev) => prev.map((x) => (x.step === r.step ? { ...x, owner: e.detail.selectedOption.value ?? x.owner } : x)))
                            }
                            expandToViewport
                          />
                        ),
                      },
                      {
                        id: 'status',
                        header: 'Status',
                        width: 170,
                        cell: (r) => (
                          <Select
                            selectedOption={STEP_STATUS_OPTIONS.find((o) => o.value === r.status) ?? null}
                            options={STEP_STATUS_OPTIONS}
                            onChange={(e) =>
                              setBreach((prev) => prev.map((x) => (x.step === r.step ? { ...x, status: e.detail.selectedOption.value ?? x.status } : x)))
                            }
                            expandToViewport
                          />
                        ),
                      },
                    ]}
                  />
                </SpaceBetween>
              ),
            },
          ]}
        />
      </SpaceBetween>

      {/* --------------------------- register add/edit modal --------------------------- */}
      <Modal
        visible={registerModal !== null}
        onDismiss={() => setRegisterModal(null)}
        header={registerModal?.mode === 'add' ? 'Add register row' : `Edit ${registerModal?.row.id ?? ''}`}
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" onClick={() => setRegisterModal(null)}>
                Cancel
              </Button>
              <Button variant="primary" onClick={saveRegisterRow} disabled={!registerModal?.row.field || !registerModal?.row.source || !registerModal?.row.purpose}>
                {registerModal?.mode === 'add' ? 'Add' : 'Save'}
              </Button>
            </SpaceBetween>
          </Box>
        }
      >
        {registerModal ? (
          <SpaceBetween size="m">
            <FormField label="Field" description="The personal-data field or attribute" stretch>
              <Input value={registerModal.row.field ?? ''} onChange={(e) => setRegisterModal({ ...registerModal, row: { ...registerModal.row, field: e.detail.value } })} />
            </FormField>
            <FormField label="Stream / source" stretch>
              <Input value={registerModal.row.source ?? ''} onChange={(e) => setRegisterModal({ ...registerModal, row: { ...registerModal.row, source: e.detail.value } })} />
            </FormField>
            <FormField label="Purpose" stretch>
              <Input value={registerModal.row.purpose ?? ''} onChange={(e) => setRegisterModal({ ...registerModal, row: { ...registerModal.row, purpose: e.detail.value } })} />
            </FormField>
            <FormField label="Lawful-basis note" stretch>
              <Textarea rows={2} value={registerModal.row.lawful_basis_note ?? ''} onChange={(e) => setRegisterModal({ ...registerModal, row: { ...registerModal.row, lawful_basis_note: e.detail.value } })} />
            </FormField>
            <ColumnLayout columns={2}>
              <FormField label="Retention">
                <Input value={registerModal.row.retention ?? ''} onChange={(e) => setRegisterModal({ ...registerModal, row: { ...registerModal.row, retention: e.detail.value } })} />
              </FormField>
              <FormField label="Status">
                <Select
                  selectedOption={
                    [
                      { label: 'Active', value: 'active' },
                      { label: 'Under review', value: 'under-review' },
                      { label: 'Retired', value: 'retired' },
                    ].find((o) => o.value === registerModal.row.status) ?? null
                  }
                  options={[
                    { label: 'Active', value: 'active' },
                    { label: 'Under review', value: 'under-review' },
                    { label: 'Retired', value: 'retired' },
                  ]}
                  onChange={(e) => setRegisterModal({ ...registerModal, row: { ...registerModal.row, status: e.detail.selectedOption.value as RegisterRow['status'] } })}
                />
              </FormField>
            </ColumnLayout>
            <FormField label="Masking rule" stretch>
              <Input value={registerModal.row.masking_rule ?? ''} onChange={(e) => setRegisterModal({ ...registerModal, row: { ...registerModal.row, masking_rule: e.detail.value } })} />
            </FormField>
          </SpaceBetween>
        ) : null}
      </Modal>

      {/* --------------------------- request intake modal --------------------------- */}
      <Modal
        visible={intakeModal}
        onDismiss={() => setIntakeModal(false)}
        header="Log data-principal request"
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" onClick={() => setIntakeModal(false)}>
                Cancel
              </Button>
              <Button variant="primary" onClick={submitIntake} disabled={!intake.principal_ref}>
                Log request
              </Button>
            </SpaceBetween>
          </Box>
        }
      >
        <SpaceBetween size="m">
          <FormField label="Request type">
            <Select
              selectedOption={intake.type === 'access' ? { label: 'Access — copy of personal data', value: 'access' } : { label: 'Erasure — delete personal data', value: 'erasure' }}
              options={[
                { label: 'Access — copy of personal data', value: 'access' },
                { label: 'Erasure — delete personal data', value: 'erasure' },
              ]}
              onChange={(e) => setIntake({ ...intake, type: e.detail.selectedOption.value as 'access' | 'erasure' })}
            />
          </FormField>
          <FormField label="Principal reference" description="Pseudonymous reference only — never enter a raw identifier here" stretch>
            <Input value={intake.principal_ref} onChange={(e) => setIntake({ ...intake, principal_ref: e.detail.value })} placeholder="principal-xxxx (driver, visitor…)" />
          </FormField>
          <FormField label="Note" stretch>
            <Textarea rows={2} value={intake.note} onChange={(e) => setIntake({ ...intake, note: e.detail.value })} />
          </FormField>
          <Box color="text-body-secondary" fontSize="body-s">
            Due date is set automatically to received + 30 days; the intake is audited as dpdp.request_intake.
          </Box>
        </SpaceBetween>
      </Modal>

      {/* --------------------------- purge certificate modal --------------------------- */}
      <Modal
        visible={certificate !== null}
        onDismiss={() => setCertificate(null)}
        size="large"
        header="Certificate of deletion"
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button onClick={() => window.print()} iconName="file">
                Print certificate
              </Button>
              <Button variant="primary" onClick={() => setCertificate(null)}>
                Close
              </Button>
            </SpaceBetween>
          </Box>
        }
      >
        {certificate ? (
          <SpaceBetween size="m">
            <KeyValuePairs
              columns={3}
              items={[
                { label: 'Purge id', value: certificate.purge_id },
                { label: 'Executed (IST)', value: fmtIst(certificate.executed_at) },
                { label: 'Executed by', value: certificate.executed_by },
                { label: 'Records purged', value: certificate.records_purged.toLocaleString('en-IN') },
                { label: 'Retention class', value: certificate.retention_class },
                { label: 'Audit ledger seq', value: String(certificate.audit_seq) },
              ]}
            />
            <FormField label="Manifest sha256" stretch>
              <span className="twc-mono">{certificate.manifest_sha256}</span>
            </FormField>
            <pre className="twc-mono">{JSON.stringify(certificate, null, 2)}</pre>
            <Alert type="info">{certificate.note}</Alert>
          </SpaceBetween>
        ) : null}
      </Modal>
    </ContentLayout>
  );
}
