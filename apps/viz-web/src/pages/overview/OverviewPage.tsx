/**
 * Port Overview — golden-path step 1 (§23.1). Executive situational view fed
 * exclusively by public APIs and live WS channels. Narration starts at the
 * DATA_MODE banner; every tile carries its provenance chip.
 */

import { useEffect, useState } from 'react';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Grid from '@cloudscape-design/components/grid';
import Header from '@cloudscape-design/components/header';
import Link from '@cloudscape-design/components/link';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table from '@cloudscape-design/components/table';
import { useNavigate } from 'react-router-dom';
import { api } from '../../api/client';
import { KpiTile } from '../../components/KpiTile';
import { TimeseriesChart } from '../../components/TimeseriesChart';
import { liveBus } from '../../state/live';
import { useSelection } from '../../state/session';
import type { AisVessel } from '../../state/types';

interface PortCall {
  call_id: string;
  call_ref: string;
  vessel: string;
  vessel_id: string;
  berth: string;
  berth_id: string;
  etb: string;
  etd: string;
  status: string;
  moves_planned: number;
}

const STATUS_COLOR: Record<string, 'green' | 'blue' | 'grey' | 'severity-medium'> = {
  alongside: 'green', inbound: 'blue', anchored: 'severity-medium', announced: 'grey', departed: 'grey',
};

export default function OverviewPage(): JSX.Element {
  const [calls, setCalls] = useState<PortCall[]>([]);
  const [vessels, setVessels] = useState<AisVessel[]>([]);
  const select = useSelection((s) => s.select);
  const navigate = useNavigate();

  useEffect(() => {
    api.get<{ items: PortCall[] }>('/api/v1/port-calls?window_h=96').then((r) => setCalls(r.items)).catch(() => undefined);
    const off = liveBus.on('ais', (payload) => {
      setVessels((payload as { vessels: AisVessel[] }).vessels ?? []);
    });
    const offCalls = liveBus.on('port-calls', (payload) => {
      const p = payload as { calls: (PortCall & { etb: number; etd: number })[] };
      if (p.calls) {
        api.get<{ items: PortCall[] }>('/api/v1/port-calls?window_h=96').then((r) => setCalls(r.items)).catch(() => undefined);
      }
    });
    return () => {
      off();
      offCalls();
    };
  }, []);

  const alongside = vessels.filter((v) => v.phase === 'alongside').length;
  const anchored = vessels.filter((v) => v.phase === 'anchored').length;
  const moving = vessels.filter((v) => v.phase === 'inbound' || v.phase === 'departing').length;

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Sagarpur Port (fictional demo workspace) — instantiated from the Port Accelerator template. All marine and landside data on this screen is SIMULATED and labelled as such."
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button onClick={() => navigate('/map')}>Open map</Button>
              <Button onClick={() => navigate('/scenes')}>3D scenes</Button>
              <Button variant="primary" onClick={() => navigate('/dashboards')}>Dashboards</Button>
            </SpaceBetween>
          }
        >
          Port Overview
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Container>
          <ColumnLayout columns={4} variant="text-grid">
            <KpiTile title="Vessels alongside" value={alongside} dataMode="SIMULATED" precision={0} />
            <KpiTile title="At anchorage" value={anchored} dataMode="SIMULATED" precision={0} />
            <KpiTile title="Moving (in/out)" value={moving} dataMode="SIMULATED" precision={0} />
            <KpiTile title="Wind — harbour" entity="twn-met-m1" channel="wind_speed" />
          </ColumnLayout>
        </Container>

        <Grid gridDefinition={[{ colspan: { default: 12, m: 6 } }, { colspan: { default: 12, m: 6 } }]}>
          <Container header={<Header variant="h2" description="Entrance tide gauge and harbour anemometer — 24 h window, replay-coherent">Tide & wind</Header>}>
            <TimeseriesChart
              series={[
                { entity: 'twn-tide-t1', channel: 'water_level', label: 'Tide T1 (m)' },
                { entity: 'twn-met-m1', channel: 'wind_speed', label: 'Wind M1 (m/s)' },
              ]}
              windowS={24 * 3600}
              height={240}
            />
          </Container>
          <Container header={<Header variant="h2" description="Gate pressure and corridor speed drive the landside picture">Landside pulse</Header>}>
            <TimeseriesChart
              series={[
                { entity: 'twn-gate-l1', channel: 'queue_len', label: 'Gate L1 queue' },
                { entity: 'twn-corridor-s02', channel: 'avg_speed', label: 'Corridor S02 km/h' },
              ]}
              windowS={24 * 3600}
              height={240}
            />
          </Container>
        </Grid>

        <Container
          header={
            <Header
              variant="h2"
              counter={`(${calls.length})`}
              description="Rolling ±48 h window from the vessel-call schedule (SIMULATED)"
              actions={<Button onClick={() => navigate('/port-calls')}>Port-call timeline</Button>}
            >
              Port calls
            </Header>
          }
        >
          <Table
            variant="embedded"
            items={calls.slice(0, 8)}
            trackBy="call_id"
            columnDefinitions={[
              { id: 'ref', header: 'Call', cell: (c) => c.call_ref },
              {
                id: 'vessel', header: 'Vessel',
                cell: (c) => <Link onFollow={() => select(c.vessel_id)}>{c.vessel}</Link>,
              },
              {
                id: 'berth', header: 'Berth',
                cell: (c) => <Link onFollow={() => select(c.berth_id)}>{c.berth}</Link>,
              },
              {
                id: 'etb', header: 'ETB (IST)',
                cell: (c) => new Date(c.etb).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }),
              },
              { id: 'moves', header: 'Moves', cell: (c) => (c.moves_planned ? c.moves_planned.toLocaleString('en-IN') : '—') },
              { id: 'status', header: 'Status', cell: (c) => <Badge color={STATUS_COLOR[c.status] ?? 'grey'}>{c.status}</Badge> },
            ]}
            empty={
              <Box textAlign="center" color="text-body-secondary" padding="l">
                No calls in window — widen the window or check the schedule connector.
              </Box>
            }
          />
        </Container>

        <Container header={<Header variant="h2" description="Environment & marine station snapshot">Hydro-meteo layer</Header>}>
          <ColumnLayout columns={4} variant="text-grid">
            <KpiTile title="Tide — entrance" entity="twn-tide-t1" channel="water_level" />
            <KpiTile title="Current — entrance" entity="twn-tide-t1" channel="current_speed" />
            <KpiTile title="Visibility" entity="twn-met-m1" channel="visibility" />
            <KpiTile title="PM2.5" entity="twn-aq-a1" channel="aqi_pm25" precision={0} />
          </ColumnLayout>
        </Container>
      </SpaceBetween>
    </ContentLayout>
  );
}
