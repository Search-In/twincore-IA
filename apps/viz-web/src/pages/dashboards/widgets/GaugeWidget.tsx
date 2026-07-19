/**
 * Gauge widget (FR-VIZ-030): custom SVG semicircle arc, value/max from the
 * binding, green/orange/red thresholds, DATA_MODE chip. Text uses currentColor
 * so it reads in both Cloudscape themes.
 */

import Box from '@cloudscape-design/components/box';
import type { DashboardWidget } from '@twincore/shared';
import { DataModeChip, useBindingValue } from './common';

const GREEN = '#037f0c';
const ORANGE = '#ff9900';
const RED = '#d13212';

function arcPath(fraction: number): string {
  const f = Math.max(0.001, Math.min(1, fraction));
  const theta = Math.PI * (1 - f); // 180° → 0°
  const x = 100 + 78 * Math.cos(theta);
  const y = 100 - 78 * Math.sin(theta);
  return `M 22 100 A 78 78 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)}`;
}

export function GaugeWidget({ widget }: { widget: DashboardWidget }): JSX.Element {
  const { value, unit, mode } = useBindingValue(widget.binding);
  const max = typeof widget.options?.max === 'number' ? (widget.options.max as number) : 100;
  const thresholds = (widget.options?.thresholds as [number, number] | undefined) ?? [0.6, 0.85];
  const frac = value === null ? 0 : Math.max(0, Math.min(1, value / max));
  const color = frac < thresholds[0] ? GREEN : frac < thresholds[1] ? ORANGE : RED;
  const display = value === null ? '—' : value.toLocaleString('en-IN', { maximumFractionDigits: max <= 2 ? 2 : 1 });

  return (
    <div style={{ textAlign: 'center' }}>
      <svg viewBox="0 0 200 112" role="img" aria-label={`${widget.title} gauge`} style={{ width: '100%', maxWidth: 260, display: 'block', margin: '0 auto' }}>
        <path d={arcPath(1)} fill="none" stroke="rgba(128,128,128,0.25)" strokeWidth={13} strokeLinecap="round" />
        {value !== null ? <path d={arcPath(frac)} fill="none" stroke={color} strokeWidth={13} strokeLinecap="round" /> : null}
        <text x={100} y={86} textAnchor="middle" fontSize={30} fontWeight={700} fill="currentColor">
          {display}
        </text>
        <text x={100} y={106} textAnchor="middle" fontSize={12} fill="#8d99a8">
          {unit && unit !== '1' ? `${unit} · ` : ''}max {max.toLocaleString('en-IN')}
        </text>
      </svg>
      <Box padding={{ top: 'xxs' }}>
        <DataModeChip mode={mode ?? widget.data_mode} />
      </Box>
    </div>
  );
}
