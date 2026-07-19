/**
 * Dashboards gallery (§9.6 FR-VIZ-030, D1-2): Port Pack templates + user
 * dashboards as a Cards grid, create-from-template modal, open/delete actions.
 */

import { useEffect, useState } from 'react';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Cards from '@cloudscape-design/components/cards';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Flashbar, { type FlashbarProps } from '@cloudscape-design/components/flashbar';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import Modal from '@cloudscape-design/components/modal';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useNavigate } from 'react-router-dom';
import { ApiError, api } from '../../api/client';

interface DashSummary {
  dashboard_id: string;
  name: string;
  description: string;
  template: boolean;
  widget_count: number;
  updated_at: string;
  updated_by: string;
}

export default function DashboardsPage(): JSX.Element {
  const [items, setItems] = useState<DashSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<DashSummary[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<DashSummary | null>(null);
  const [name, setName] = useState('');
  const [fromTemplate, setFromTemplate] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<FlashbarProps.MessageDefinition[]>([]);
  const navigate = useNavigate();

  const load = (): void => {
    api.get<{ items: DashSummary[] }>('/api/v1/dashboards')
      .then((r) => { setItems(r.items); setLoading(false); })
      .catch((e: unknown) => {
        setLoading(false);
        setFlash([{ type: 'error', content: e instanceof ApiError ? e.message : 'Failed to load dashboards', dismissible: true, onDismiss: () => setFlash([]), id: 'load' }]);
      });
  };
  useEffect(load, []);

  const create = (): void => {
    setBusy(true);
    api.post<{ dashboard_id: string }>('/api/v1/dashboards', { name: name.trim(), ...(fromTemplate ? { from_template: fromTemplate } : {}) })
      .then((d) => navigate(`/dashboards/${d.dashboard_id}`))
      .catch((e: unknown) => {
        setBusy(false);
        setFlash([{ type: 'error', content: e instanceof ApiError ? e.message : 'Create failed', dismissible: true, onDismiss: () => setFlash([]), id: 'create' }]);
        setCreateOpen(false);
      });
  };

  const doDelete = (d: DashSummary): void => {
    setBusy(true);
    api.del(`/api/v1/dashboards/${d.dashboard_id}`)
      .then(() => {
        setFlash([{ type: 'success', content: `Dashboard "${d.name}" deleted.`, dismissible: true, onDismiss: () => setFlash([]), id: 'del' }]);
        setSelected([]);
        load();
      })
      .catch((e: unknown) => setFlash([{ type: 'error', content: e instanceof ApiError ? e.message : 'Delete failed', dismissible: true, onDismiss: () => setFlash([]), id: 'delerr' }]))
      .finally(() => { setBusy(false); setConfirmDelete(null); });
  };

  const templates = items.filter((i) => i.template);
  const sel = selected[0];

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          counter={`(${items.length})`}
          description="Native dashboard builder (FR-VIZ-030). Five Port Pack templates ship read-only — copy one, or compose from scratch; Grafana runs alongside for ops/SLO views."
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button disabled={!sel} onClick={() => sel && navigate(`/dashboards/${sel.dashboard_id}`)}>Open</Button>
              <Button disabled={!sel || sel.template} onClick={() => sel && setConfirmDelete(sel)}>Delete</Button>
              <Button variant="primary" onClick={() => { setName(''); setFromTemplate(''); setCreateOpen(true); }}>Create dashboard</Button>
            </SpaceBetween>
          }
        >
          Dashboards
        </Header>
      }
    >
      <SpaceBetween size="m">
        <Flashbar items={flash} />
        <Cards
          items={items}
          loading={loading}
          loadingText="Loading dashboards"
          trackBy="dashboard_id"
          selectionType="single"
          selectedItems={selected}
          onSelectionChange={({ detail }) => setSelected(detail.selectedItems as DashSummary[])}
          cardDefinition={{
            header: (d) => (
              <SpaceBetween direction="horizontal" size="xs">
                <Button variant="inline-link" onClick={() => navigate(`/dashboards/${d.dashboard_id}`)}>{d.name}</Button>
                {d.template ? <Badge color="blue">template</Badge> : null}
              </SpaceBetween>
            ),
            sections: [
              { id: 'desc', content: (d) => <Box color="text-body-secondary">{d.description || '—'}</Box> },
              {
                id: 'meta',
                content: (d) => (
                  <Box fontSize="body-s" color="text-body-secondary">
                    {d.widget_count.toLocaleString('en-IN')} widgets · updated{' '}
                    {new Date(d.updated_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })}{' '}
                    IST by {d.updated_by}
                  </Box>
                ),
              },
            ],
          }}
          cardsPerRow={[{ cards: 1 }, { minWidth: 560, cards: 2 }, { minWidth: 992, cards: 3 }]}
          empty={
            <Box textAlign="center" padding="xxl">
              <SpaceBetween size="s">
                <Box fontWeight="bold">No dashboards yet</Box>
                <Box color="text-body-secondary">Create your first from a Port Pack template — Port Overview is the golden-path start.</Box>
                <Button variant="primary" onClick={() => setCreateOpen(true)}>Create dashboard</Button>
              </SpaceBetween>
            </Box>
          }
        />
      </SpaceBetween>

      <Modal
        visible={createOpen}
        onDismiss={() => setCreateOpen(false)}
        header="Create dashboard"
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button variant="primary" loading={busy} disabled={!name.trim()} onClick={create}>Create</Button>
            </SpaceBetween>
          </Box>
        }
      >
        <SpaceBetween size="m">
          <FormField label="Name" description="Shown in the gallery and the dashboard header.">
            <Input value={name} autoFocus placeholder="e.g. Morning shift — marine ops" onChange={({ detail }) => setName(detail.value)} />
          </FormField>
          <FormField label="Start from template" description="Copies the template's widgets into an editable dashboard.">
            <Select
              selectedOption={
                fromTemplate
                  ? { value: fromTemplate, label: templates.find((t) => t.dashboard_id === fromTemplate)?.name ?? fromTemplate }
                  : { value: '', label: 'Blank dashboard' }
              }
              options={[{ value: '', label: 'Blank dashboard' }, ...templates.map((t) => ({ value: t.dashboard_id, label: t.name, description: `${t.widget_count} widgets` }))]}
              onChange={({ detail }) => setFromTemplate(detail.selectedOption.value ?? '')}
            />
          </FormField>
        </SpaceBetween>
      </Modal>

      <Modal
        visible={confirmDelete !== null}
        onDismiss={() => setConfirmDelete(null)}
        header="Delete dashboard"
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button onClick={() => setConfirmDelete(null)}>Cancel</Button>
              <Button variant="primary" loading={busy} onClick={() => confirmDelete && doDelete(confirmDelete)}>Delete</Button>
            </SpaceBetween>
          </Box>
        }
      >
        Delete “{confirmDelete?.name}” permanently? Template dashboards cannot be deleted; user dashboards are removed from the workspace and the action is audited.
      </Modal>
    </ContentLayout>
  );
}
