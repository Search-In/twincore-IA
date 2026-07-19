/**
 * DMS console (§6.6, D1-1) — FR-DMS-001 spaces/folders + versioning + check-in/out
 * + metadata + full-text search; FR-DMS-002 link-to-twin; FR-DMS-003 retention &
 * legal hold with audited access; FR-DMS-004 preview (text excerpt demo profile).
 * Deep-link: /dms?doc=doc-004 selects that document.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import Alert from '@cloudscape-design/components/alert';
import Autosuggest from '@cloudscape-design/components/autosuggest';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Flashbar, { type FlashbarProps } from '@cloudscape-design/components/flashbar';
import FormField from '@cloudscape-design/components/form-field';
import Grid from '@cloudscape-design/components/grid';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Link from '@cloudscape-design/components/link';
import Modal from '@cloudscape-design/components/modal';
import Select, { type SelectProps } from '@cloudscape-design/components/select';
import SideNavigation from '@cloudscape-design/components/side-navigation';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table from '@cloudscape-design/components/table';
import Textarea from '@cloudscape-design/components/textarea';
import Toggle from '@cloudscape-design/components/toggle';
import { useSearchParams } from 'react-router-dom';
import type { DocumentMeta } from '@twincore/shared';
import { api, ApiError } from '../../api/client';
import { useSelection } from '../../state/session';

interface DocList {
  total: number;
  items: DocumentMeta[];
  search_note: string;
}
interface Preview {
  kind: string;
  doc_id: string;
  content: string;
  note: string;
}
interface EntityOption {
  entity_id: string;
  display_name: string;
  types: string[];
}

const ANY = { label: 'Any', value: '' };
const RETENTION_OPTIONS: SelectProps.Option[] = [
  { label: 'standard-7y', value: 'standard-7y' },
  { label: 'statutory-10y', value: 'statutory-10y' },
  { label: 'project-lifetime', value: 'project-lifetime' },
];

function istTime(iso: string): string {
  return new Date(iso).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  });
}

let flashId = 0;

export default function DmsPage(): JSX.Element {
  const [docs, setDocs] = useState<DocumentMeta[]>([]);
  const [searchNote, setSearchNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [classFilter, setClassFilter] = useState<SelectProps.Option>(ANY);
  const [discFilter, setDiscFilter] = useState<SelectProps.Option>(ANY);
  const [folderFilter, setFolderFilter] = useState<string | null>(null);
  const [selected, setSelected] = useState<DocumentMeta | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [flash, setFlash] = useState<FlashbarProps.MessageDefinition[]>([]);
  const [params, setParams] = useSearchParams();

  // Modals
  const [uploadOpen, setUploadOpen] = useState(false);
  const [upTitle, setUpTitle] = useState('');
  const [upClass, setUpClass] = useState<SelectProps.Option | null>(null);
  const [upDisc, setUpDisc] = useState('');
  const [upFolder, setUpFolder] = useState('');
  const [upFile, setUpFile] = useState('');
  const [upSizeKb, setUpSizeKb] = useState('480');
  const [checkinOpen, setCheckinOpen] = useState(false);
  const [checkinNote, setCheckinNote] = useState('');
  const [retentionOpen, setRetentionOpen] = useState(false);
  const [retClass, setRetClass] = useState<SelectProps.Option>(RETENTION_OPTIONS[0]);
  const [retHold, setRetHold] = useState(false);
  const [linkValue, setLinkValue] = useState('');
  const [entities, setEntities] = useState<EntityOption[]>([]);
  const [busy, setBusy] = useState(false);
  const select = useSelection((s) => s.select);

  const pushFlash = useCallback((type: FlashbarProps.Type, content: string, action?: React.ReactNode) => {
    const id = `f-${++flashId}`;
    setFlash((prev) => [
      { id, type, content, action, dismissible: true, onDismiss: () => setFlash((p) => p.filter((m) => m.id !== id)) },
      ...prev.slice(0, 2),
    ]);
  }, []);

  const load = useCallback(
    async (selectId?: string) => {
      setLoading(true);
      const qs = new URLSearchParams();
      if (q) qs.set('q', q);
      if (classFilter.value) qs.set('doc_class', classFilter.value);
      if (discFilter.value) qs.set('discipline', discFilter.value);
      if (folderFilter) qs.set('folder', folderFilter);
      try {
        const r = await api.get<DocList>(`/api/v1/dms/documents?${qs.toString()}`);
        setDocs(r.items);
        setSearchNote(r.search_note);
        setError(null);
        if (selectId) {
          const hit = r.items.find((d) => d.doc_id === selectId);
          if (hit) openDoc(hit, false);
        }
      } catch (e) {
        setError(e instanceof ApiError ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [q, classFilter, discFilter, folderFilter],
  );

  useEffect(() => {
    void load(params.get('doc') ?? undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classFilter, discFilter, folderFilter]);

  useEffect(() => {
    api
      .get<{ items: EntityOption[] }>('/api/v1/entities?limit=500')
      .then((r) => setEntities(r.items))
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** GET /:id is the audited access (FR-DMS-003) — always fetch on open. */
  function openDoc(doc: DocumentMeta, updateUrl = true): void {
    api.get<DocumentMeta>(`/api/v1/dms/documents/${doc.doc_id}`).then((full) => {
      setSelected(full);
      setRetClass(RETENTION_OPTIONS.find((o) => o.value === full.retention_class) ?? { label: full.retention_class, value: full.retention_class });
      setRetHold(full.legal_hold);
      if (updateUrl) setParams({ doc: full.doc_id }, { replace: true });
      api.get<Preview>(`/api/v1/dms/documents/${full.doc_id}/preview`).then(setPreview).catch(() => setPreview(null));
    }).catch((e: Error) => pushFlash('error', e.message));
  }

  function refreshSelected(updated: DocumentMeta): void {
    setSelected(updated);
    setDocs((prev) => prev.map((d) => (d.doc_id === updated.doc_id ? updated : d)));
  }

  async function doUpload(): Promise<void> {
    if (!upTitle || !upClass?.value) return;
    setBusy(true);
    try {
      const created = await api.post<DocumentMeta>('/api/v1/dms/documents', {
        title: upTitle, doc_class: upClass.value, discipline: upDisc || undefined,
        folder: upFolder || undefined, filename: upFile || undefined,
        size_bytes: Math.max(0, Math.round(parseFloat(upSizeKb || '0') * 1024)),
      });
      setUploadOpen(false);
      setUpTitle(''); setUpDisc(''); setUpFolder(''); setUpFile(''); setUpClass(null);
      pushFlash('success', `Document ${created.doc_id} created (v1, revision A). Metadata registered; the binary lands in the MinIO object store in the compose profile.`);
      await load(created.doc_id);
    } catch (e) {
      pushFlash('error', e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function doCheckout(): Promise<void> {
    if (!selected) return;
    try {
      refreshSelected(await api.post<DocumentMeta>(`/api/v1/dms/documents/${selected.doc_id}/checkout`));
      pushFlash('success', `${selected.doc_id} checked out — audited as dms.checkout.`);
    } catch (e) {
      pushFlash('error', e instanceof ApiError ? e.message : String(e));
    }
  }

  async function doCheckin(): Promise<void> {
    if (!selected) return;
    setBusy(true);
    try {
      const updated = await api.post<DocumentMeta>(`/api/v1/dms/documents/${selected.doc_id}/checkin`, { note: checkinNote });
      refreshSelected(updated);
      setCheckinOpen(false);
      setCheckinNote('');
      pushFlash('success', `${updated.doc_id} checked in — now v${updated.version}, revision ${updated.revision}.`);
    } catch (e) {
      pushFlash('error', e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function doLink(): Promise<void> {
    if (!selected || !linkValue) return;
    const target = entities.find((e) => e.display_name === linkValue || e.entity_id === linkValue);
    const entityId = target?.entity_id ?? linkValue;
    try {
      refreshSelected(await api.post<DocumentMeta>(`/api/v1/dms/documents/${selected.doc_id}/link`, { entity_id: entityId }));
      setLinkValue('');
      pushFlash(
        'success',
        `Linked to ${entityId} — the twin card now lists this document (FR-DMS-002).`,
        <Button onClick={() => select(entityId)}>View twin card</Button>,
      );
    } catch (e) {
      pushFlash('error', e instanceof ApiError ? e.message : String(e));
    }
  }

  async function doUnlink(entityId: string): Promise<void> {
    if (!selected) return;
    try {
      refreshSelected(await api.del<DocumentMeta>(`/api/v1/dms/documents/${selected.doc_id}/link/${entityId}`));
      pushFlash('success', `Unlinked ${entityId}.`);
    } catch (e) {
      pushFlash('error', e instanceof ApiError ? e.message : String(e));
    }
  }

  async function doRetention(): Promise<void> {
    if (!selected) return;
    setBusy(true);
    try {
      const updated = await api.patch<DocumentMeta>(`/api/v1/dms/documents/${selected.doc_id}`, {
        retention_class: retClass.value, legal_hold: retHold,
      });
      refreshSelected(updated);
      setRetentionOpen(false);
      pushFlash('success', `Retention updated: ${updated.retention_class}, legal hold ${updated.legal_hold ? 'ON' : 'off'} — audited as dms.retention_update.`);
    } catch (e) {
      pushFlash('error', e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  // Folder tree (spaces → folders) derived from the corpus (FR-DMS-001).
  const tree = useMemo(() => {
    const bySpace = new Map<string, Map<string, number>>();
    for (const d of docs) {
      if (!bySpace.has(d.space)) bySpace.set(d.space, new Map());
      const f = bySpace.get(d.space)!;
      f.set(d.folder, (f.get(d.folder) ?? 0) + 1);
    }
    return bySpace;
  }, [docs]);

  const classes = useMemo(() => [...new Set(docs.map((d) => d.doc_class))].sort(), [docs]);
  const disciplines = useMemo(() => [...new Set(docs.map((d) => d.discipline))].sort(), [docs]);

  const classOptions: SelectProps.Option[] = [ANY, ...classes.map((c) => ({ label: c, value: c }))];
  const discOptions: SelectProps.Option[] = [ANY, ...disciplines.map((c) => ({ label: c, value: c }))];

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Controlled documents for Sagarpur Port (fictional) — versioned, check-in/out, linked to twins, retention-governed. Every document access is audited into the tamper-evident ledger."
          actions={<Button variant="primary" iconName="upload" onClick={() => setUploadOpen(true)}>Upload document</Button>}
        >
          Documents
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Flashbar items={flash} />
        {error && <Alert type="error" header="Document service unavailable">{error}</Alert>}

        <Grid gridDefinition={[{ colspan: { default: 12, s: 3, m: 2 } }, { colspan: { default: 12, s: 9, m: 10 } }]}>
          {/* Folder tree */}
          <Container header={<Header variant="h2" counter={`(${docs.length})`}>Spaces</Header>}>
            <SideNavigation
              activeHref={folderFilter ? `#${folderFilter}` : '#all'}
              onFollow={(e) => {
                e.preventDefault();
                setFolderFilter(e.detail.href === '#all' ? null : e.detail.href.slice(1));
              }}
              items={[
                { type: 'link', text: 'All documents', href: '#all' },
                ...[...tree.entries()].map(([space, folders]) => ({
                  type: 'section' as const,
                  text: space,
                  items: [...folders.entries()].sort().map(([folder, count]) => ({
                    type: 'link' as const,
                    text: `${folder} (${count})`,
                    href: `#${folder}`,
                  })),
                })),
              ]}
            />
          </Container>

          <SpaceBetween size="l">
            <Table<DocumentMeta>
              header={
                <Header
                  variant="h2"
                  counter={`(${docs.length})`}
                  description={searchNote || 'Full-text over title and indexed text; metadata filters per template fields.'}
                >
                  Document register
                </Header>
              }
              filter={
                <Grid gridDefinition={[{ colspan: { default: 12, s: 6 } }, { colspan: { default: 6, s: 3 } }, { colspan: { default: 6, s: 3 } }]}>
                  <Input
                    type="search"
                    placeholder="Full-text search — title and document text"
                    value={q}
                    onChange={(e) => setQ(e.detail.value)}
                    onKeyDown={(e) => {
                      if (e.detail.key === 'Enter') void load();
                    }}
                  />
                  <Select options={classOptions} selectedOption={classFilter} onChange={(e) => setClassFilter(e.detail.selectedOption)} placeholder="Doc class" />
                  <Select options={discOptions} selectedOption={discFilter} onChange={(e) => setDiscFilter(e.detail.selectedOption)} placeholder="Discipline" />
                </Grid>
              }
              loading={loading}
              loadingText="Loading documents"
              items={docs}
              trackBy="doc_id"
              selectionType="single"
              selectedItems={selected ? docs.filter((d) => d.doc_id === selected.doc_id) : []}
              onSelectionChange={(e) => {
                const d = e.detail.selectedItems[0];
                if (d) openDoc(d);
              }}
              variant="container"
              stickyHeader
              resizableColumns
              columnDefinitions={[
                { id: 'title', header: 'Title', minWidth: 220, cell: (d) => <Link onFollow={() => openDoc(d)}>{d.title}</Link> },
                { id: 'class', header: 'Class', cell: (d) => d.doc_class },
                { id: 'disc', header: 'Discipline', cell: (d) => d.discipline },
                { id: 'rev', header: 'Rev', cell: (d) => <Badge color="blue">{d.revision}</Badge> },
                { id: 'status', header: 'Status', cell: (d) => (d.checked_out_by ? <StatusIndicator type="in-progress">checked out</StatusIndicator> : <StatusIndicator type={d.status === 'issued' ? 'success' : 'pending'}>{d.status}</StatusIndicator>) },
                { id: 'ver', header: 'Ver', cell: (d) => `v${d.version}` },
                { id: 'size', header: 'Size (KB)', cell: (d) => Math.round(d.size_bytes / 1024).toLocaleString('en-IN') },
                { id: 'hold', header: 'Legal hold', cell: (d) => (d.legal_hold ? <StatusIndicator type="warning">hold</StatusIndicator> : <Box color="text-body-secondary">—</Box>) },
                { id: 'links', header: 'Linked twins', cell: (d) => d.linked_entities.length.toLocaleString('en-IN') },
                { id: 'up', header: 'Uploaded (IST)', cell: (d) => istTime(d.uploaded_at) },
              ]}
              empty={
                <Box textAlign="center" color="text-body-secondary" padding="l">
                  <SpaceBetween size="xs">
                    <Box variant="strong">No documents match</Box>
                    <Box>Clear the search or filters, or upload the first controlled document for this workspace.</Box>
                    <Button onClick={() => setUploadOpen(true)}>Upload document</Button>
                  </SpaceBetween>
                </Box>
              }
            />

            {/* Detail panel */}
            {selected && (
              <Container
                header={
                  <Header
                    variant="h2"
                    description="Every view, preview, check-out and retention change on this document is written to the audit ledger (FR-DMS-003, §13.6)."
                    actions={
                      <SpaceBetween direction="horizontal" size="xs">
                        {selected.checked_out_by ? (
                          <Button iconName="upload" onClick={() => setCheckinOpen(true)}>Check in</Button>
                        ) : (
                          <Button iconName="download" onClick={() => void doCheckout()}>Check out</Button>
                        )}
                        <Button onClick={() => setRetentionOpen(true)}>Retention / legal hold</Button>
                      </SpaceBetween>
                    }
                  >
                    {selected.doc_id} — {selected.title}
                  </Header>
                }
              >
                <SpaceBetween size="l">
                  <KeyValuePairs
                    columns={4}
                    items={[
                      { label: 'Class', value: selected.doc_class },
                      { label: 'Discipline', value: selected.discipline },
                      { label: 'Revision', value: `${selected.revision} (v${selected.version})` },
                      { label: 'Status', value: selected.checked_out_by ? `checked out by ${selected.checked_out_by}` : selected.status },
                      { label: 'Space / folder', value: `${selected.space} / ${selected.folder}` },
                      { label: 'File', value: `${selected.filename} · ${Math.round(selected.size_bytes / 1024).toLocaleString('en-IN')} KB` },
                      { label: 'Retention', value: selected.retention_class },
                      { label: 'Legal hold', value: selected.legal_hold ? <StatusIndicator type="warning">active</StatusIndicator> : 'none' },
                      { label: 'Uploaded', value: `${istTime(selected.uploaded_at)} IST by ${selected.uploaded_by}` },
                    ]}
                  />

                  <ColumnLayout columns={2}>
                    <SpaceBetween size="s">
                      <Header variant="h3" counter={`(${selected.versions.length})`}>Version history</Header>
                      <Table
                        variant="embedded"
                        items={[...selected.versions].reverse()}
                        trackBy={(v) => String(v.version)}
                        columnDefinitions={[
                          { id: 'v', header: 'Ver', cell: (v) => `v${v.version}` },
                          { id: 'rev', header: 'Rev', cell: (v) => <Badge color="blue">{v.revision}</Badge> },
                          { id: 'at', header: 'Uploaded (IST)', cell: (v) => istTime(v.uploaded_at) },
                          { id: 'by', header: 'By', cell: (v) => v.uploaded_by },
                          { id: 'note', header: 'Note', cell: (v) => v.note },
                        ]}
                        empty={<Box color="text-body-secondary" padding="s">No versions recorded.</Box>}
                      />
                      <Header variant="h3" counter={`(${selected.linked_entities.length})`} description="Documents attach to twin entities; the twin card lists them (FR-DMS-002).">
                        Linked twins
                      </Header>
                      <SpaceBetween size="xs">
                        {selected.linked_entities.length === 0 && (
                          <Box color="text-body-secondary">Not linked yet — attach this document to an asset so it appears on the twin card.</Box>
                        )}
                        {selected.linked_entities.map((id) => (
                          <SpaceBetween key={id} direction="horizontal" size="xs" alignItems="center">
                            <Link onFollow={() => select(id)}>{entities.find((e) => e.entity_id === id)?.display_name ?? id}</Link>
                            <Badge color="grey">{id}</Badge>
                            <Button variant="inline-link" onClick={() => void doUnlink(id)}>Unlink</Button>
                          </SpaceBetween>
                        ))}
                        <Grid gridDefinition={[{ colspan: 8 }, { colspan: 4 }]}>
                          <Autosuggest
                            placeholder="Link to twin — search entities"
                            value={linkValue}
                            onChange={(e) => setLinkValue(e.detail.value)}
                            options={entities.map((e) => ({ value: e.display_name, label: e.display_name, description: e.entity_id, tags: e.types.slice(0, 2) }))}
                            enteredTextLabel={(v) => `Use entity id: ${v}`}
                            empty="No matching entities"
                          />
                          <Button onClick={() => void doLink()} disabled={!linkValue}>Link</Button>
                        </Grid>
                      </SpaceBetween>
                    </SpaceBetween>

                    <SpaceBetween size="s">
                      <Header variant="h3" description="Demo profile previews the indexed text excerpt.">Preview</Header>
                      <div style={{ border: '1px solid rgba(128, 128, 128, 0.35)', borderRadius: 8, padding: 12 }}>
                        <Box fontSize="body-s">
                          {preview ? preview.content : <StatusIndicator type="loading">Fetching preview</StatusIndicator>}
                        </Box>
                      </div>
                      <Alert type="info">
                        PDF and image previews render in-browser from the object store in the compose profile; office documents are
                        download-only in Phase A (FR-DMS-004). This access was audited as dms.preview.
                      </Alert>
                    </SpaceBetween>
                  </ColumnLayout>
                </SpaceBetween>
              </Container>
            )}
          </SpaceBetween>
        </Grid>
      </SpaceBetween>

      {/* Upload modal (metadata; binary → object store in compose profile) */}
      <Modal
        visible={uploadOpen}
        onDismiss={() => setUploadOpen(false)}
        header="Upload document"
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" onClick={() => setUploadOpen(false)}>Cancel</Button>
              <Button variant="primary" loading={busy} disabled={!upTitle || !upClass} onClick={() => void doUpload()}>Create v1</Button>
            </SpaceBetween>
          </Box>
        }
      >
        <SpaceBetween size="m">
          <Alert type="info">
            Demo profile registers metadata and versioning; the drag-drop binary (5 GB max per file) lands in the MinIO object store in
            the compose profile. Metadata templates: class, discipline, revision, status (FR-DMS-001).
          </Alert>
          <FormField label="Title">
            <Input value={upTitle} onChange={(e) => setUpTitle(e.detail.value)} placeholder="e.g. QC-07 Load Test Certificate 2026" />
          </FormField>
          <FormField label="Document class">
            <Select
              options={['O&M manual', 'drawing', 'procedure', 'report', 'certificate', 'specification'].map((c) => ({ label: c, value: c }))}
              selectedOption={upClass}
              onChange={(e) => setUpClass(e.detail.selectedOption)}
              placeholder="Select class"
            />
          </FormField>
          <ColumnLayout columns={2}>
            <FormField label="Discipline">
              <Input value={upDisc} onChange={(e) => setUpDisc(e.detail.value)} placeholder="Mechanical" />
            </FormField>
            <FormField label="Folder">
              <Input value={upFolder} onChange={(e) => setUpFolder(e.detail.value)} placeholder="equipment/cranes" />
            </FormField>
            <FormField label="Filename">
              <Input value={upFile} onChange={(e) => setUpFile(e.detail.value)} placeholder="auto from title if empty" />
            </FormField>
            <FormField label="Size (KB)">
              <Input type="number" value={upSizeKb} onChange={(e) => setUpSizeKb(e.detail.value)} />
            </FormField>
          </ColumnLayout>
        </SpaceBetween>
      </Modal>

      {/* Check-in modal */}
      <Modal
        visible={checkinOpen}
        onDismiss={() => setCheckinOpen(false)}
        header={`Check in ${selected?.doc_id ?? ''}`}
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" onClick={() => setCheckinOpen(false)}>Cancel</Button>
              <Button variant="primary" loading={busy} onClick={() => void doCheckin()}>Check in — bump revision</Button>
            </SpaceBetween>
          </Box>
        }
      >
        <SpaceBetween size="m">
          <Box>Check-in clears the lock and creates the next version and revision letter automatically (FR-DMS-001).</Box>
          <FormField label="Change note">
            <Textarea value={checkinNote} onChange={(e) => setCheckinNote(e.detail.value)} placeholder="What changed in this revision?" rows={3} />
          </FormField>
        </SpaceBetween>
      </Modal>

      {/* Retention / legal hold modal */}
      <Modal
        visible={retentionOpen}
        onDismiss={() => setRetentionOpen(false)}
        header={`Retention & legal hold — ${selected?.doc_id ?? ''}`}
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" onClick={() => setRetentionOpen(false)}>Cancel</Button>
              <Button variant="primary" loading={busy} onClick={() => void doRetention()}>Apply — audited</Button>
            </SpaceBetween>
          </Box>
        }
      >
        <SpaceBetween size="m">
          <Alert type="warning">
            Legal hold suspends disposal regardless of retention class. The change is written to the audit ledger and feeds the
            compliance evidence view (FR-DMS-003, §13.6).
          </Alert>
          <FormField label="Retention class">
            <Select options={RETENTION_OPTIONS} selectedOption={retClass} onChange={(e) => setRetClass(e.detail.selectedOption)} />
          </FormField>
          <Toggle checked={retHold} onChange={(e) => setRetHold(e.detail.checked)}>Legal hold</Toggle>
        </SpaceBetween>
      </Modal>
    </ContentLayout>
  );
}
