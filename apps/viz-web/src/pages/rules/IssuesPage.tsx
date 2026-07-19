/**
 * Issues & Observations — §11 FR-RUL-003 (iTwin pattern), FR-RUL-004 audit feed.
 * User-raised issues pinned to twin entities and map locations, photo attachment
 * metadata, and a status workflow open → in_review → resolved → closed.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Autosuggest from '@cloudscape-design/components/autosuggest';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Cards from '@cloudscape-design/components/cards';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Flashbar from '@cloudscape-design/components/flashbar';
import type { FlashbarProps } from '@cloudscape-design/components/flashbar';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import Link from '@cloudscape-design/components/link';
import Modal from '@cloudscape-design/components/modal';
import SegmentedControl from '@cloudscape-design/components/segmented-control';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Textarea from '@cloudscape-design/components/textarea';
import { useNavigate } from 'react-router-dom';
import { api } from '../../api/client';
import { useSelection } from '../../state/session';

type IssueStatus = 'open' | 'in_review' | 'resolved' | 'closed';

interface IssueItem {
  issue_id: string;
  title: string;
  detail: string;
  entity_id?: string;
  location?: { kind: string; coordinates: [number, number] };
  status: IssueStatus;
  raised_by: string;
  raised_at: string;
  photos: string[];
}

const STATUS_LABEL: Record<IssueStatus, string> = { open: 'Open', in_review: 'In review', resolved: 'Resolved', closed: 'Closed' };
const STATUS_INDICATOR: Record<IssueStatus, 'warning' | 'in-progress' | 'success' | 'stopped'> = {
  open: 'warning', in_review: 'in-progress', resolved: 'success', closed: 'stopped',
};
const NEXT: Record<IssueStatus, { status: IssueStatus; label: string } | null> = {
  open: { status: 'in_review', label: 'Start review' },
  in_review: { status: 'resolved', label: 'Mark resolved' },
  resolved: { status: 'closed', label: 'Close issue' },
  closed: null,
};

function ist(iso: string): string {
  return new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
}

interface IssueForm {
  title: string;
  detail: string;
  entity: string; // entity_id (Autosuggest value)
  lon: string;
  lat: string;
  photo: string;
}

const BLANK: IssueForm = { title: '', detail: '', entity: '', lon: '', lat: '', photo: '' };

export default function IssuesPage(): JSX.Element {
  const [issues, setIssues] = useState<IssueItem[]>([]);
  const [entities, setEntities] = useState<{ entity_id: string; display_name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | IssueStatus>('all');
  const [messages, setMessages] = useState<FlashbarProps.MessageDefinition[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<IssueForm>(BLANK);
  const [formErr, setFormErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const select = useSelection((s) => s.select);
  const navigate = useNavigate();
  const msgSeq = useRef(0);

  const addFlash = useCallback((type: 'success' | 'error', content: string): void => {
    const id = `m${msgSeq.current++}`;
    setMessages((prev) => [
      { type, content, dismissible: true, id, onDismiss: () => setMessages((m) => m.filter((x) => x.id !== id)) },
      ...prev.slice(0, 3),
    ]);
  }, []);

  const refresh = useCallback((): void => {
    api.get<{ items: IssueItem[] }>('/api/v1/issues').then((r) => setIssues(r.items)).catch((e: Error) => addFlash('error', e.message)).finally(() => setLoading(false));
  }, [addFlash]);

  useEffect(() => {
    refresh();
    api.get<{ items: { entity_id: string; display_name: string }[] }>('/api/v1/entities?limit=1200')
      .then((r) => setEntities(r.items.map((e) => ({ entity_id: e.entity_id, display_name: e.display_name }))))
      .catch(() => undefined);
  }, [refresh]);

  const entityName = useCallback((id?: string): string | undefined => entities.find((e) => e.entity_id === id)?.display_name, [entities]);

  const counts = useMemo(() => {
    const c: Record<IssueStatus, number> = { open: 0, in_review: 0, resolved: 0, closed: 0 };
    for (const i of issues) c[i.status]++;
    return c;
  }, [issues]);

  const visible = useMemo(() => (statusFilter === 'all' ? issues : issues.filter((i) => i.status === statusFilter)), [issues, statusFilter]);

  const advance = (issue: IssueItem): void => {
    const next = NEXT[issue.status];
    if (!next) return;
    setBusy(true);
    api.patch<IssueItem>(`/api/v1/issues/${issue.issue_id}`, { status: next.status })
      .then((updated) => {
        setIssues((prev) => prev.map((x) => (x.issue_id === updated.issue_id ? updated : x)));
        addFlash('success', `${issue.title} — ${STATUS_LABEL[updated.status]}`);
      })
      .catch((e: Error) => addFlash('error', e.message))
      .finally(() => setBusy(false));
  };

  const submit = (): void => {
    const errs: Record<string, string> = {};
    if (!form.title.trim()) errs.title = 'Title is required.';
    if (!form.detail.trim()) errs.detail = 'Describe the observation.';
    const hasLon = form.lon.trim() !== '';
    const hasLat = form.lat.trim() !== '';
    if (hasLon !== hasLat) errs.location = 'Provide both longitude and latitude, or neither.';
    if (hasLon && hasLat && (Number.isNaN(Number(form.lon)) || Number.isNaN(Number(form.lat)))) errs.location = 'Longitude/latitude must be numeric (EPSG:4326).';
    setFormErr(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    const body: Record<string, unknown> = {
      title: form.title.trim(),
      detail: form.detail.trim(),
      entity_id: form.entity || undefined,
      location: hasLon && hasLat ? { lon: Number(form.lon), lat: Number(form.lat) } : undefined,
      photos: form.photo.trim() ? [form.photo.trim()] : [],
    };
    api.post<IssueItem>('/api/v1/issues', body)
      .then((created) => {
        setIssues((prev) => [created, ...prev]);
        setModalOpen(false);
        setForm(BLANK);
        addFlash('success', `Issue raised — ${created.title}`);
      })
      .catch((e: Error) => addFlash('error', e.message))
      .finally(() => setBusy(false));
  };

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Issues and observations pinned to the twin — field defects, damage reports and operational conflicts raised by users, tracked open → in review → resolved → closed. All content in this demo workspace is fictional."
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button iconName="refresh" onClick={refresh}>Refresh</Button>
              <Button onClick={() => navigate('/alerts')}>Alert queue</Button>
              <Button variant="primary" onClick={() => { setForm(BLANK); setFormErr({}); setModalOpen(true); }}>Raise issue</Button>
            </SpaceBetween>
          }
        >
          Issues & Observations
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Flashbar items={messages} />

        <SegmentedControl
          selectedId={statusFilter}
          onChange={({ detail }) => setStatusFilter(detail.selectedId as 'all' | IssueStatus)}
          label="Filter issues by status"
          options={[
            { id: 'all', text: `All (${issues.length})` },
            { id: 'open', text: `Open (${counts.open})` },
            { id: 'in_review', text: `In review (${counts.in_review})` },
            { id: 'resolved', text: `Resolved (${counts.resolved})` },
            { id: 'closed', text: `Closed (${counts.closed})` },
          ]}
        />

        <Cards
          loading={loading}
          loadingText="Loading issues"
          items={visible}
          trackBy="issue_id"
          cardsPerRow={[{ cards: 1 }, { minWidth: 640, cards: 2 }, { minWidth: 1100, cards: 3 }]}
          header={
            <Header
              variant="h2"
              counter={`(${visible.length})`}
              description="Observations carry entity pins, optional map locations and photo metadata — the twin-bound issue board (iTwin pattern)."
            >
              Issue board
            </Header>
          }
          cardDefinition={{
            header: (i) => (
              <SpaceBetween direction="horizontal" size="xs">
                <StatusIndicator type={STATUS_INDICATOR[i.status]}>{STATUS_LABEL[i.status]}</StatusIndicator>
                <Box variant="span" fontWeight="bold">{i.title}</Box>
              </SpaceBetween>
            ),
            sections: [
              {
                id: 'detail',
                content: (i) => <Box variant="p" fontSize="body-s">{i.detail}</Box>,
              },
              {
                id: 'meta',
                content: (i) => (
                  <ColumnLayout columns={2} variant="text-grid">
                    <div>
                      <Box variant="awsui-key-label">Pinned entity</Box>
                      {i.entity_id ? <Link onFollow={() => select(i.entity_id!)}>{entityName(i.entity_id) ?? i.entity_id}</Link> : <Box color="text-body-secondary">—</Box>}
                    </div>
                    <div>
                      <Box variant="awsui-key-label">Location</Box>
                      <Box fontSize="body-s">{i.location ? `${i.location.coordinates[1].toFixed(5)}° N, ${i.location.coordinates[0].toFixed(5)}° E` : '—'}</Box>
                    </div>
                    <div>
                      <Box variant="awsui-key-label">Raised by</Box>
                      <Box fontSize="body-s">{i.raised_by} · {ist(i.raised_at)} IST</Box>
                    </div>
                    <div>
                      <Box variant="awsui-key-label">Photos</Box>
                      {i.photos.length ? (
                        <SpaceBetween direction="horizontal" size="xxs">
                          {i.photos.map((p) => <Badge key={p} color="grey">{p}</Badge>)}
                        </SpaceBetween>
                      ) : (
                        <Box color="text-body-secondary" fontSize="body-s">none</Box>
                      )}
                    </div>
                  </ColumnLayout>
                ),
              },
              {
                id: 'actions',
                content: (i) => {
                  const next = NEXT[i.status];
                  return next ? (
                    <Button disabled={busy} onClick={() => advance(i)}>{next.label}</Button>
                  ) : (
                    <Box color="text-body-secondary" fontSize="body-s">Workflow complete</Box>
                  );
                },
              },
            ],
          }}
          empty={
            <Box textAlign="center" color="text-body-secondary" padding="xl">
              <b>No issues in this view.</b>
              <Box variant="p" color="text-body-secondary" padding={{ bottom: 's' }}>
                Raise the first observation pinned to a twin entity — a cracked fender, a failed lamp, a blocked lane. It lands here with full audit history.
              </Box>
              <Button onClick={() => { setForm(BLANK); setFormErr({}); setModalOpen(true); }}>Raise issue</Button>
            </Box>
          }
        />

        <Box fontSize="body-s" color="text-body-secondary">
          FR-RUL-004 — issue creation, status transitions and deletions emit tamper-evident audit events (Shield → Audit trail). Photo attachments are metadata-only in the demo profile; object storage (MinIO) lands in the compose profile.
        </Box>
      </SpaceBetween>

      {/* Raise-issue modal */}
      <Modal
        visible={modalOpen}
        onDismiss={() => setModalOpen(false)}
        header="Raise issue"
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" onClick={() => setModalOpen(false)}>Cancel</Button>
              <Button variant="primary" loading={busy} onClick={submit}>Raise issue</Button>
            </SpaceBetween>
          </Box>
        }
      >
        <SpaceBetween size="m">
          <FormField label="Title" errorText={formErr.title} stretch>
            <Input value={form.title} onChange={({ detail }) => setForm({ ...form, title: detail.value })} placeholder="Short, specific summary of the observation" />
          </FormField>
          <FormField label="Detail" errorText={formErr.detail} description="What was observed, where, and the operational impact." stretch>
            <Textarea value={form.detail} onChange={({ detail }) => setForm({ ...form, detail: detail.value })} rows={3} />
          </FormField>
          <FormField label="Pinned entity" description="Optional — bind the issue to a registered twin entity." stretch>
            <Autosuggest
              value={form.entity}
              onChange={({ detail }) => setForm({ ...form, entity: detail.value })}
              options={entities.map((e) => ({ value: e.entity_id, label: e.display_name }))}
              placeholder="Search entities, e.g. Berth B2"
              empty="No matching entities"
              enteredTextLabel={(v) => `Use "${v}"`}
            />
          </FormField>
          <FormField label="Map location (EPSG:4326)" errorText={formErr.location} description="Optional — pin to a coordinate when no single entity fits." stretch>
            <ColumnLayout columns={2}>
              <Input value={form.lon} inputMode="decimal" onChange={({ detail }) => setForm({ ...form, lon: detail.value })} placeholder="Longitude, e.g. 72.51" />
              <Input value={form.lat} inputMode="decimal" onChange={({ detail }) => setForm({ ...form, lat: detail.value })} placeholder="Latitude, e.g. 18.42" />
            </ColumnLayout>
          </FormField>
          <FormField label="Photo filename" description="Metadata only in the demo profile — binary upload to object storage (MinIO) ships in the compose profile." stretch>
            <Input value={form.photo} onChange={({ detail }) => setForm({ ...form, photo: detail.value })} placeholder="e.g. berth-b2-fender-043.jpg" />
          </FormField>
        </SpaceBetween>
      </Modal>
    </ContentLayout>
  );
}
