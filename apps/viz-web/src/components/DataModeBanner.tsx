/**
 * DATA_MODE provenance banner (§0.2.5, INV-1) — persistent, non-dismissable.
 * Shows the most degraded mode on screen + per-layer breakdown popover.
 * This is a platform primitive: it renders on every route, no exceptions.
 */

import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Popover from '@cloudscape-design/components/popover';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useLive } from '../state/live';
import type { DataMode } from '../state/types';

const MODE_COLOR: Record<DataMode, 'green' | 'blue' | 'severity-medium'> = {
  LIVE: 'green',
  CACHED: 'blue',
  SIMULATED: 'severity-medium',
};

const MODE_TEXT: Record<DataMode, string> = {
  LIVE: 'LIVE — real-time source data',
  CACHED: 'CACHED — last known values, source refresh pending',
  SIMULATED: 'SIMULATED — synthetic data under stated assumptions',
};

export function DataModeBanner(): JSX.Element {
  const dataMode = useLive((s) => s.dataMode);
  const connected = useLive((s) => s.connected);
  const transport = useLive((s) => s.transport);
  const clock = useLive((s) => s.clock);

  const overall = dataMode?.overall ?? 'SIMULATED';
  const grouped: Record<DataMode, string[]> = { LIVE: [], CACHED: [], SIMULATED: [] };
  for (const b of dataMode?.breakdown ?? []) grouped[b.data_mode]?.push(b.layer);

  return (
    <div className="twc-datamode-banner" role="status" aria-label={`Data provenance: ${overall}`}>
      <SpaceBetween direction="horizontal" size="s" alignItems="center">
        <Popover
          header="Data provenance by layer"
          size="large"
          triggerType="custom"
          content={
            <SpaceBetween size="s">
              {(['LIVE', 'CACHED', 'SIMULATED'] as DataMode[]).map((m) =>
                grouped[m].length ? (
                  <Box key={m}>
                    <Badge color={MODE_COLOR[m]}>{m}</Badge>
                    <Box variant="p" fontSize="body-s" padding={{ top: 'xxs' }}>
                      {grouped[m].join(' · ')}
                    </Box>
                  </Box>
                ) : null,
              )}
              <Box fontSize="body-s" color="text-body-secondary">
                Every payload carries data_mode + source_id + ingested_at (platform invariant INV-1). Simulated results
                are labelled with their assumption references — see Simulate → Assumptions Register.
              </Box>
            </SpaceBetween>
          }
        >
          <span className="twc-datamode-chip" tabIndex={0}>
            <Badge color={MODE_COLOR[overall]}>DATA: {overall}</Badge>
          </span>
        </Popover>
        <Box fontSize="body-s" color="text-body-secondary">
          {MODE_TEXT[overall]}
        </Box>
        {clock?.mode !== 'LIVE' && clock ? (
          <Badge color="grey">{clock.mode === 'REPLAY' ? `REPLAY ×${clock.speed}` : `SIM RUN ${clock.run_id ?? ''}`}</Badge>
        ) : null}
        {!connected ? (
          <StatusIndicator type="warning">reconnecting to live channel…</StatusIndicator>
        ) : transport === 'poll' ? (
          <StatusIndicator type="info">live channel: HTTP polling</StatusIndicator>
        ) : null}
      </SpaceBetween>
    </div>
  );
}
