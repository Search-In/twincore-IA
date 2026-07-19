/**
 * Entities — twin registry browser (§5.1, FR-REG-010, D1-1).
 * Server-side filtered listing over GET /api/v1/entities (type / tag / q),
 * PropertyFilter driven, client-side pagination, CSV export of current rows.
 */

import { useEffect, useMemo, useState } from 'react';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import Pagination from '@cloudscape-design/components/pagination';
import PropertyFilter from '@cloudscape-design/components/property-filter';
import type { PropertyFilterProps } from '@cloudscape-design/components/property-filter';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table from '@cloudscape-design/components/table';
import type { Entity } from '@twincore/shared';
import { api } from '../../api/client';
import { useSelection } from '../../state/session';

const PAGE_SIZE = 25;

const LIFECYCLE_STATUS: Record<string, 'success' | 'in-progress' | 'warning' | 'stopped'> = {
  operational: 'success', commissioning: 'in-progress', maintenance: 'warning', decommissioned: 'stopped',
};

const EMPTY_QUERY: PropertyFilterProps.Query = { tokens: [], operation: 'and' };

function istDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  });
}

export default function EntitiesPage(): JSX.Element {
  const [items, setItems] = useState<Entity[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState<PropertyFilterProps.Query>(EMPTY_QUERY);
  const [typeOptions, setTypeOptions] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const select = useSelection((s) => s.select);

  useEffect(() => {
    api
      .get<{ type_id: string }[]>('/api/v1/types')
      .then((ts) => setTypeOptions(ts.map((t) => t.type_id)))
      .catch(() => undefined);
  }, []);

  // Server query params from the PropertyFilter tokens (single type/tag supported by the API).
  const params = useMemo(() => {
    const p = new URLSearchParams({ limit: '200' });
    const free: string[] = [];
    for (const t of query.tokens) {
      if (t.propertyKey === 'type' && t.value) p.set('type', String(t.value));
      else if (t.propertyKey === 'tag' && t.value) p.set('tag', String(t.value));
      else if (t.value) free.push(String(t.value));
    }
    if (free.length) p.set('q', free[0]);
    return p.toString();
  }, [query]);

  useEffect(() => {
    let stale = false;
    setLoading(true);
    setError(null);
    api
      .get<{ total: number; items: Entity[] }>(`/api/v1/entities?${params}`)
      .then((r) => {
        if (stale) return;
        setItems(r.items);
        setTotal(r.total);
        setPage(1);
      })
      .catch((e: Error) => {
        if (!stale) setError(e.message);
      })
      .finally(() => {
        if (!stale) setLoading(false);
      });
    return () => {
      stale = true;
    };
  }, [params]);

  const tagOptions = useMemo(() => {
    const s = new Set<string>();
    for (const e of items) for (const t of e.tags) s.add(t);
    return [...s].sort();
  }, [items]);

  const pageItems = items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const exportCsv = (): void => {
    const esc = (s: unknown): string => `"${String(s ?? '').replace(/"/g, '""')}"`;
    const lines = ['entity_id,display_name,types,tags,lifecycle,updated_at'];
    for (const e of items) lines.push([e.entity_id, e.display_name, e.types.join('|'), e.tags.join('|'), e.lifecycle, e.updated_at].map(esc).join(','));
    const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'twincore-entities.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Every twin instance in the sagarpur-port workspace — filter by twin type, tag or free text; the query runs server-side against the registry API. Click a name to open its twin card."
        >
          Entities
        </Header>
      }
    >
      <Table
        items={pageItems}
        trackBy="entity_id"
        loading={loading}
        loadingText="Querying twin registry"
        header={
          <Header
            variant="h2"
            counter={`(${items.length.toLocaleString('en-IN')}/${total.toLocaleString('en-IN')})`}
            description="First 200 matches shown — narrow with filters. Registry demo-profile target: 50k entities (§5.4)."
            actions={
              <Button iconName="download" onClick={exportCsv} disabled={items.length === 0}>
                Export CSV
              </Button>
            }
          >
            Twin instances
          </Header>
        }
        filter={
          <PropertyFilter
            query={query}
            onChange={({ detail }) => setQuery(detail)}
            filteringProperties={[
              { key: 'type', propertyLabel: 'Type', groupValuesLabel: 'Twin types', operators: ['='] },
              { key: 'tag', propertyLabel: 'Tag', groupValuesLabel: 'Tags', operators: ['='] },
            ]}
            filteringOptions={[
              ...typeOptions.map((t) => ({ propertyKey: 'type', value: t })),
              ...tagOptions.map((t) => ({ propertyKey: 'tag', value: t })),
            ]}
            filteringPlaceholder="Filter by type, tag, or free text (name / entity id)"
            countText={`${items.length.toLocaleString('en-IN')} matches`}
          />
        }
        pagination={
          <Pagination
            currentPageIndex={page}
            pagesCount={Math.max(1, Math.ceil(items.length / PAGE_SIZE))}
            onChange={({ detail }) => setPage(detail.currentPageIndex)}
          />
        }
        columnDefinitions={[
          {
            id: 'name', header: 'Name', minWidth: 200,
            cell: (e) => <Link onFollow={() => select(e.entity_id)}>{e.display_name}</Link>,
          },
          { id: 'id', header: 'Entity ID', cell: (e) => <span className="twc-mono">{e.entity_id}</span> },
          { id: 'types', header: 'Types', cell: (e) => e.types.join(', ') },
          {
            id: 'tags', header: 'Tags',
            cell: (e) => (
              <SpaceBetween direction="horizontal" size="xxs">
                {e.tags.map((t) => (
                  <Badge key={t} color="grey">{t}</Badge>
                ))}
              </SpaceBetween>
            ),
          },
          {
            id: 'lifecycle', header: 'Lifecycle',
            cell: (e) => <StatusIndicator type={LIFECYCLE_STATUS[e.lifecycle] ?? 'info'}>{e.lifecycle}</StatusIndicator>,
          },
          { id: 'updated', header: 'Updated (IST)', cell: (e) => istDateTime(e.updated_at) },
        ]}
        empty={
          error ? (
            <StatusIndicator type="error">{error}</StatusIndicator>
          ) : (
            <Box textAlign="center" color="text-body-secondary" padding="l">
              <SpaceBetween size="s" alignItems="center">
                <Box variant="strong" color="text-body-secondary">No entities match</Box>
                <Box color="text-body-secondary">Clear the filters, or instantiate a workspace from the Port Accelerator template to seed twins.</Box>
                <Button onClick={() => setQuery(EMPTY_QUERY)}>Clear filters</Button>
              </SpaceBetween>
            </Box>
          )
        }
      />
    </ContentLayout>
  );
}
