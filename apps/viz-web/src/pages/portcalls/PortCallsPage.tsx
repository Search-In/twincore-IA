/**
 * Port-Call timeline (§1.5 Rotterdam pattern, D1-2): berth × time Gantt over
 * the vessel-call schedule plus a PropertyFilter table. Everything derives from
 * the platform clock (usePlatformClock) so LIVE and REPLAY stay coherent —
 * statuses are recomputed client-side from the same schedule the server uses.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useCollection } from '@cloudscape-design/collection-hooks';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import PropertyFilter from '@cloudscape-design/components/property-filter';
import SegmentedControl from '@cloudscape-design/components/segmented-control';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table from '@cloudscape-design/components/table';
import { callStatusAt, type VesselCall } from '@twincore/shared';
import { api } from '../../api/client';
import { liveBus, usePlatformClock } from '../../state/live';
import { useSelection } from '../../state/session';
import { BerthGantt, STATUS_FILL, type GanttCall } from './BerthGantt';

interface ApiCall {
  call_id: string;
  call_ref: string;
  vessel: string;
  vessel_id: string;
  berth: string;
  berth_id: string;
  eta: string;
  etb: string;
  etd: string;
  moves_planned: number;
}

interface Row extends GanttCall {
  berth: string;
  moves_planned: number;
}

const STATUS_BADGE: Record<string, 'green' | 'blue' | 'grey' | 'severity-medium'> = {
  alongside: 'green', inbound: 'blue', anchored: 'severity-medium', announced: 'grey', departed: 'grey',
};

const istFull = (ms: number): string =>
  new Date(ms).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });

const PF_I18N = {
  filteringAriaLabel: 'Filter port calls',
  filteringPlaceholder: 'Filter by status, berth or vessel',
  clearFiltersText: 'Clear filters',
  applyActionText: 'Apply',
  cancelActionText: 'Cancel',
  operationAndText: 'and',
  operationOrText: 'or',
  operatorText: 'Operator',
  operatorsText: 'Operators',
  propertyText: 'Property',
  valueText: 'Value',
  allPropertiesLabel: 'All properties',
  groupPropertiesText: 'Properties',
  groupValuesText: 'Values',
  operatorContainsText: 'Contains',
  operatorEqualsText: 'Equals',
  operatorDoesNotEqualText: 'Does not equal',
  operatorDoesNotContainText: 'Does not contain',
  editTokenHeader: 'Edit filter',
  removeTokenButtonAriaLabel: () => 'Remove filter token',
  enteredTextLabel: (text: string) => `Use: "${text}"`,
};

export default function PortCallsPage(): JSX.Element {
  const [windowH, setWindowH] = useState(48);
  const [raw, setRaw] = useState<ApiCall[]>([]);
  const [berths, setBerths] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const { nowMs, clock } = usePlatformClock();
  const select = useSelection((s) => s.select);
  const lastFetchAnchor = useRef(0);

  const fetchCalls = (win: number): void => {
    api.get<{ items: ApiCall[] }>(`/api/v1/port-calls?window_h=${win * 2}`)
      .then((r) => { setRaw(r.items); setLoading(false); })
      .catch(() => setLoading(false));
    lastFetchAnchor.current = nowMs;
  };

  useEffect(() => {
    api.get<{ items: { entity_id: string; display_name: string }[] }>('/api/v1/entities?type=port.Berth&limit=20')
      .then((r) => setBerths(r.items.map((e) => ({ id: e.entity_id, name: e.display_name })).sort((a, b) => a.id.localeCompare(b.id))))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    setLoading(true);
    fetchCalls(windowH);
    const off = liveBus.on('port-calls', () => fetchCalls(windowH));
    return off;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [windowH, clock?.mode]);

  // Replay scrubs can jump the platform clock far outside the fetched window — refetch.
  useEffect(() => {
    if (lastFetchAnchor.current && Math.abs(nowMs - lastFetchAnchor.current) > (windowH / 4) * 3600_000) fetchCalls(windowH);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nowMs, windowH]);

  // Status recomputed from the platform clock every frame (single-clock doctrine).
  const rows: Row[] = useMemo(
    () =>
      raw.map((c) => {
        const eta_ms = Date.parse(c.eta);
        const etb_ms = Date.parse(c.etb);
        const etd_ms = Date.parse(c.etd);
        return {
          call_id: c.call_id,
          call_ref: c.call_ref,
          vessel: c.vessel ?? c.vessel_id,
          vessel_id: c.vessel_id,
          berth: c.berth ?? c.berth_id,
          berth_id: c.berth_id,
          eta_ms, etb_ms, etd_ms,
          moves_planned: c.moves_planned,
          status: callStatusAt({ eta: eta_ms, etb: etb_ms, etd: etd_ms } as VesselCall, nowMs),
        };
      }),
    [raw, nowMs],
  );

  const inWindow = useMemo(
    () => rows.filter((r) => r.etd_ms > nowMs - (windowH / 2) * 3600_000 && r.eta_ms < nowMs + (windowH / 2) * 3600_000),
    [rows, nowMs, windowH],
  );

  const { items, collectionProps, propertyFilterProps, filteredItemsCount } = useCollection(inWindow, {
    propertyFiltering: {
      filteringProperties: [
        { key: 'status', propertyLabel: 'Status', groupValuesLabel: 'Statuses', operators: ['=', '!='] },
        { key: 'berth', propertyLabel: 'Berth', groupValuesLabel: 'Berths', operators: ['=', '!='] },
        { key: 'vessel', propertyLabel: 'Vessel', groupValuesLabel: 'Vessels', operators: [':', '='] },
      ],
      empty: (
        <Box textAlign="center" color="text-body-secondary" padding="l">
          No calls in the ±{windowH / 2} h window — widen the window above or check the schedule connector.
        </Box>
      ),
      noMatch: (
        <Box textAlign="center" color="text-body-secondary" padding="l">
          No calls match the filter — clear tokens to see all {inWindow.length} calls.
        </Box>
      ),
    },
    sorting: { defaultState: { sortingColumn: { sortingField: 'etb_ms' } } },
  });

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Berth-window view of the vessel-call schedule (Rotterdam port-call pattern). SIMULATED schedule, replay-coherent: statuses and the NOW line follow the platform clock."
          actions={
            <SegmentedControl
              selectedId={String(windowH)}
              onChange={({ detail }) => setWindowH(Number(detail.selectedId))}
              label="Time window"
              options={[
                { id: '24', text: '24 h' },
                { id: '48', text: '48 h' },
                { id: '96', text: '96 h' },
              ]}
            />
          }
        >
          Port Calls
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Container
          header={
            <Header
              variant="h2"
              counter={`(${inWindow.length})`}
              description={`±${windowH / 2} h around platform time · clock mode ${clock?.mode ?? 'LIVE'} · click a bar to open the vessel twin card`}
              actions={<Badge color="severity-medium">SIMULATED</Badge>}
            >
              Berth timeline
            </Header>
          }
        >
          {berths.length === 0 ? (
            <Box textAlign="center" color="text-body-secondary" padding="l">Loading berth registry…</Box>
          ) : (
            <BerthGantt berths={berths} calls={inWindow} nowMs={nowMs} windowH={windowH} onSelectVessel={(id) => select(id)} />
          )}
        </Container>

        <Table
          {...collectionProps}
          items={items}
          trackBy="call_id"
          loading={loading}
          loadingText="Loading vessel calls"
          variant="container"
          stickyHeader
          header={
            <Header
              variant="h2"
              counter={filteredItemsCount !== undefined ? `(${filteredItemsCount}/${inWindow.length})` : `(${inWindow.length})`}
              description="Vessel-call schedule from sim://port-schedule — all times IST"
              actions={<Badge color="severity-medium">SIMULATED</Badge>}
            >
              Calls
            </Header>
          }
          filter={<PropertyFilter {...propertyFilterProps} i18nStrings={PF_I18N} countText={`${filteredItemsCount ?? inWindow.length} matches`} />}
          columnDefinitions={[
            { id: 'ref', header: 'Call', cell: (c: Row) => c.call_ref, sortingField: 'call_ref' },
            { id: 'vessel', header: 'Vessel', cell: (c: Row) => <Link onFollow={() => select(c.vessel_id)}>{c.vessel}</Link>, sortingField: 'vessel' },
            { id: 'berth', header: 'Berth', cell: (c: Row) => <Link onFollow={() => select(c.berth_id)}>{c.berth}</Link>, sortingField: 'berth' },
            { id: 'eta', header: 'ETA (IST)', cell: (c: Row) => istFull(c.eta_ms), sortingField: 'eta_ms' },
            { id: 'etb', header: 'ETB (IST)', cell: (c: Row) => istFull(c.etb_ms), sortingField: 'etb_ms' },
            { id: 'etd', header: 'ETD (IST)', cell: (c: Row) => istFull(c.etd_ms), sortingField: 'etd_ms' },
            { id: 'moves', header: 'Moves', cell: (c: Row) => (c.moves_planned ? c.moves_planned.toLocaleString('en-IN') : '—'), sortingField: 'moves_planned' },
            {
              id: 'status',
              header: 'Status',
              cell: (c: Row) => (
                <Badge color={STATUS_BADGE[c.status] ?? 'grey'}>{c.status}</Badge>
              ),
              sortingField: 'status',
            },
          ]}
        />

        <Box fontSize="body-s" color="text-body-secondary">
          Status colours match the Gantt: {Object.keys(STATUS_FILL).join(' · ')}. Departed calls stay visible (muted) for shift-handover context.
        </Box>
      </SpaceBetween>
    </ContentLayout>
  );
}
