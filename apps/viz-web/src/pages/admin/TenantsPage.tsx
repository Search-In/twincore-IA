/**
 * Tenants & Workspaces (FR-LIC-001, §16/§17) — tenancy records with theme swatches
 * and the workspace table (status, template, CRS, packs, sample-data flag).
 * Live-refreshes on the workspace-ready channel.
 */

import { useCallback, useEffect, useState } from 'react';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table from '@cloudscape-design/components/table';
import { useNavigate } from 'react-router-dom';
import type { Tenant, Workspace } from '@twincore/shared';
import { api } from '../../api/client';
import { liveBus } from '../../state/live';

const ist = (iso: string): string =>
  new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });

export default function TenantsPage(): JSX.Element {
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  const load = useCallback(() => {
    Promise.all([
      api.get<{ items: Tenant[] }>('/api/v1/tenants'),
      api.get<{ items: Workspace[] }>('/api/v1/workspaces'),
    ])
      .then(([t, w]) => {
        setTenants(t.items);
        setWorkspaces(w.items);
      })
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
    const off = liveBus.on('workspace-ready', () => load());
    return off;
  }, [load]);

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Hard row-level tenant isolation (INV-3), per-tenant themes and entitlements; workspaces instantiate from templates. Demo-lite serves live data from the seeded workspace — new workspaces are real records."
          actions={<Button variant="primary" onClick={() => navigate('/admin/templates')}>New workspace</Button>}
        >
          Tenants & Workspaces
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Table
          header={<Header variant="h2" counter={`(${tenants.length})`}>Tenants</Header>}
          items={tenants}
          trackBy="tenant_id"
          loading={loading}
          columnDefinitions={[
            { id: 'id', header: 'Tenant id', cell: (t) => <Box variant="code">{t.tenant_id}</Box> },
            { id: 'name', header: 'Display name', cell: (t) => t.display_name },
            {
              id: 'theme',
              header: 'Theme',
              cell: (t) => (
                <SpaceBetween direction="horizontal" size="xs">
                  <span style={{ display: 'inline-block', width: 14, height: 14, borderRadius: 3, background: t.theme.color_accent, verticalAlign: 'middle' }} />
                  <span>{t.theme.product_name}</span>
                  <Badge color="grey">{t.theme.theme_id}</Badge>
                </SpaceBetween>
              ),
            },
            { id: 'created', header: 'Created (IST)', cell: (t) => ist(t.created_at) },
          ]}
        />

        <Table
          header={
            <Header variant="h2" counter={`(${workspaces.length})`} description="Status flips live via the workspace-ready channel — no refresh needed during a provisioning demo.">
              Workspaces
            </Header>
          }
          items={workspaces}
          trackBy="workspace_id"
          loading={loading}
          columnDefinitions={[
            { id: 'id', header: 'Workspace id', cell: (w) => <Box variant="code">{w.workspace_id}</Box> },
            { id: 'name', header: 'Display name', cell: (w) => w.display_name },
            {
              id: 'status',
              header: 'Status',
              cell: (w) =>
                w.status === 'ready' ? <StatusIndicator type="success">ready</StatusIndicator> : <StatusIndicator type="in-progress">provisioning</StatusIndicator>,
            },
            { id: 'template', header: 'Template', cell: (w) => <Badge color={w.template === 'port' ? 'blue' : 'grey'}>{w.template}</Badge> },
            { id: 'crs', header: 'CRS', cell: (w) => w.crs },
            {
              id: 'packs',
              header: 'Ontology packs',
              cell: (w) => (
                <SpaceBetween direction="horizontal" size="xxs">
                  {w.ontology_packs.map((p) => (
                    <Badge key={p} color="grey">{p}</Badge>
                  ))}
                </SpaceBetween>
              ),
            },
            {
              id: 'sample',
              header: 'Sample data',
              cell: (w) => (w.sample_data ? <Badge color="severity-medium">sample data</Badge> : <Box color="text-body-secondary">clean</Box>),
            },
            { id: 'created', header: 'Created (IST)', cell: (w) => ist(w.created_at) },
          ]}
          empty={
            <Box textAlign="center" color="text-body-secondary" padding="l">
              No workspaces yet — create the first one from the Template Gallery.
            </Box>
          }
        />
      </SpaceBetween>
    </ContentLayout>
  );
}
