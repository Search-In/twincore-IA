/** KPI stat tile with DATA_MODE chip and optional live channel binding. */

import { useEffect, useState } from 'react';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import { api } from '../api/client';
import { liveBus } from '../state/live';
import type { DataMode, LivePoint } from '../state/types';

export function KpiTile({
  title,
  entity,
  channel,
  value: staticValue,
  unit: staticUnit,
  dataMode = 'SIMULATED',
  assumptionIds,
  precision = 1,
}: {
  title: string;
  entity?: string;
  channel?: string;
  value?: number | string;
  unit?: string;
  dataMode?: DataMode;
  assumptionIds?: string[];
  precision?: number;
}): JSX.Element {
  const [point, setPoint] = useState<LivePoint | null>(null);

  useEffect(() => {
    if (!entity || !channel) return;
    api.get<LivePoint>(`/api/v1/telemetry/latest?entity=${entity}&channel=${channel}`).then(setPoint).catch(() => undefined);
    const apply = (payload: unknown): void => {
      const pts = (payload as { points?: LivePoint[] }).points ?? [];
      const mine = pts.find((p) => p.entity_id === entity && p.channel === channel);
      if (mine) setPoint(mine);
    };
    const off1 = liveBus.on('telemetry', apply);
    const off2 = liveBus.on('telemetry-slow', apply);
    return () => {
      off1();
      off2();
    };
  }, [entity, channel]);

  const raw = point ? point.value : staticValue;
  const display = typeof raw === 'number' ? raw.toLocaleString('en-IN', { maximumFractionDigits: precision }) : String(raw ?? '—');
  const unit = point?.unit && point.unit !== '1' ? point.unit : staticUnit;
  const mode = point?.data_mode ?? dataMode;

  return (
    <div>
      <Box variant="awsui-key-label">{title}</Box>
      <Box fontSize="display-l" fontWeight="bold" padding={{ top: 'xxs' }}>
        {display}
        {unit ? (
          <Box display="inline" fontSize="heading-s" color="text-body-secondary" fontWeight="normal">
            {' '}{unit}
          </Box>
        ) : null}
      </Box>
      <Box padding={{ top: 'xxs' }}>
        <Badge color={mode === 'LIVE' ? 'green' : mode === 'CACHED' ? 'blue' : 'severity-medium'}>{mode}</Badge>{' '}
        {assumptionIds?.map((a) => (
          <Badge key={a} color="grey">{a}</Badge>
        ))}
      </Box>
    </div>
  );
}
