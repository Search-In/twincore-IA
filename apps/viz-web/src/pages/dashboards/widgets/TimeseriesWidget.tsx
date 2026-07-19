/**
 * Time-series widget (FR-VIZ-030): thin adapter over the shell TimeseriesChart.
 * Series come from options.channels ([{entity_id, channel}]) or the single
 * binding; window from binding.window_s. Replay-coherent via the platform clock.
 */

import Box from '@cloudscape-design/components/box';
import type { DashboardWidget } from '@twincore/shared';
import { TimeseriesChart, type SeriesSpec } from '../../../components/TimeseriesChart';

export function TimeseriesWidget({ widget }: { widget: DashboardWidget }): JSX.Element {
  const b = widget.binding;
  const optChannels = widget.options?.channels as { entity_id: string; channel: string }[] | undefined;
  const specs: SeriesSpec[] = (optChannels?.length
    ? optChannels
    : b?.entity_id && b.channel
      ? [{ entity_id: b.entity_id, channel: b.channel }]
      : []
  ).map((c) => ({ entity: c.entity_id, channel: c.channel, label: `${c.entity_id.replace(/^twn-/, '')} ${c.channel}` }));

  if (!specs.length) {
    return (
      <Box color="text-body-secondary" textAlign="center" padding="l">
        No series bound — open widget settings and add an entity channel.
      </Box>
    );
  }
  const agg = b?.agg;
  return (
    <TimeseriesChart
      series={specs}
      windowS={b?.window_s ?? 86_400}
      height={Math.max(140, widget.grid.h * 90)}
      agg={agg === 'avg' || agg === 'min' || agg === 'max' ? agg : undefined}
    />
  );
}
