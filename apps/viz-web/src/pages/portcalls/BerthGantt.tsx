/**
 * Berth × time Gantt (§1.5 Rotterdam port-call pattern, D1-2) — custom SVG.
 * Rows are berths, x is platform time (replay-coherent: the caller passes nowMs
 * from usePlatformClock). Bars are vessel calls coloured by live status; a thin
 * leading bar marks the ETA→ETB approach phase. Click selects the vessel twin.
 */

import { useEffect, useRef, useState } from 'react';
import Box from '@cloudscape-design/components/box';

export interface GanttCall {
  call_id: string;
  call_ref: string;
  vessel: string;
  vessel_id: string;
  berth_id: string;
  eta_ms: number;
  etb_ms: number;
  etd_ms: number;
  status: string;
}

export const STATUS_FILL: Record<string, string> = {
  announced: '#8d99a8',
  anchored: '#ff9900',
  inbound: '#0972d3',
  alongside: '#037f0c',
  departed: '#8d99a8',
};

const AXIS = '#8d99a8';
const GRID = 'rgba(128,128,128,0.22)';
const ROW_H = 46;
const TOP = 30;
const GUTTER = 118;
const IST_MS = 5.5 * 3600_000;

function istLabel(t: number, withDay: boolean): string {
  const opts: Intl.DateTimeFormatOptions = withDay
    ? { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour12: false }
    : { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false };
  return new Date(t).toLocaleString('en-IN', opts);
}

export function BerthGantt({
  berths,
  calls,
  nowMs,
  windowH,
  onSelectVessel,
}: {
  berths: { id: string; name: string }[];
  calls: GanttCall[];
  nowMs: number;
  windowH: number;
  onSelectVessel: (vesselId: string) => void;
}): JSX.Element {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(900);

  useEffect(() => {
    const measure = (): void => setWidth(Math.max(560, rootRef.current?.clientWidth ?? 900));
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  const t0 = nowMs - (windowH / 2) * 3600_000;
  const t1 = nowMs + (windowH / 2) * 3600_000;
  const plotW = width - GUTTER - 8;
  const X = (t: number): number => GUTTER + ((t - t0) / (t1 - t0)) * plotW;
  const height = TOP + berths.length * ROW_H + 8;

  // Hour gridlines aligned to IST hour boundaries.
  const stepH = windowH <= 24 ? 3 : windowH <= 48 ? 6 : 12;
  const stepMs = stepH * 3600_000;
  const ticks: number[] = [];
  for (let t = Math.ceil((t0 + IST_MS) / stepMs) * stepMs - IST_MS; t <= t1; t += stepMs) ticks.push(t);

  return (
    <div ref={rootRef}>
      <svg width={width} height={height} role="img" aria-label="Berth occupancy timeline">
        {/* row bands + berth labels */}
        {berths.map((b, i) => (
          <g key={b.id}>
            <rect x={GUTTER} y={TOP + i * ROW_H} width={plotW} height={ROW_H} fill={i % 2 ? 'rgba(128,128,128,0.06)' : 'transparent'} />
            <line x1={GUTTER} x2={width - 8} y1={TOP + (i + 1) * ROW_H} y2={TOP + (i + 1) * ROW_H} stroke={GRID} strokeWidth={0.6} />
            <text x={GUTTER - 10} y={TOP + i * ROW_H + ROW_H / 2 + 4} textAnchor="end" fontSize={12} fill="currentColor">
              {b.name.length > 15 ? `${b.name.slice(0, 14)}…` : b.name}
            </text>
          </g>
        ))}

        {/* hour gridlines + IST labels */}
        {ticks.map((t) => {
          const isMidnight = (t + IST_MS) % 86_400_000 === 0;
          return (
            <g key={t}>
              <line x1={X(t)} x2={X(t)} y1={TOP} y2={height - 8} stroke={GRID} strokeWidth={isMidnight ? 1.2 : 0.6} />
              <text x={X(t)} y={12} textAnchor="middle" fontSize={10} fill={AXIS}>
                {istLabel(t, false)}
              </text>
              {isMidnight ? (
                <text x={X(t)} y={24} textAnchor="middle" fontSize={10} fontWeight={700} fill={AXIS}>
                  {istLabel(t, true)}
                </text>
              ) : null}
            </g>
          );
        })}

        {/* call bars */}
        {calls.map((c) => {
          const row = berths.findIndex((b) => b.id === c.berth_id);
          if (row < 0) return null;
          const y = TOP + row * ROW_H;
          const bx0 = Math.max(X(Math.max(c.etb_ms, t0)), GUTTER);
          const bx1 = Math.min(X(Math.min(c.etd_ms, t1)), width - 8);
          const ax0 = Math.max(X(Math.max(c.eta_ms, t0)), GUTTER);
          const fill = STATUS_FILL[c.status] ?? '#8d99a8';
          const departed = c.status === 'departed';
          return (
            <g key={c.call_id} onClick={() => onSelectVessel(c.vessel_id)} style={{ cursor: 'pointer' }}>
              <title>{`${c.call_ref} — ${c.vessel} · ${c.status}\nETB ${istLabel(c.etb_ms, false)} → ETD ${istLabel(c.etd_ms, false)} IST`}</title>
              {c.eta_ms < c.etb_ms && ax0 < bx0 ? (
                <rect x={ax0} y={y + ROW_H / 2 - 2.5} width={Math.max(0, bx0 - ax0)} height={5} rx={2} fill={c.status === 'anchored' || c.status === 'inbound' ? fill : '#8d99a8'} opacity={0.55} />
              ) : null}
              {bx1 > bx0 ? (
                <>
                  <rect x={bx0} y={y + 11} width={bx1 - bx0} height={24} rx={3} fill={fill} opacity={departed ? 0.35 : 0.92} />
                  {bx1 - bx0 > 74 ? (
                    <text x={bx0 + 6} y={y + 27} fontSize={10.5} fontWeight={600} fill="#ffffff" opacity={departed ? 0.8 : 1} pointerEvents="none">
                      {`${c.call_ref} ${c.vessel}`.slice(0, Math.floor((bx1 - bx0) / 7))}
                    </text>
                  ) : null}
                </>
              ) : null}
            </g>
          );
        })}

        {/* now line */}
        {nowMs >= t0 && nowMs <= t1 ? (
          <g>
            <line x1={X(nowMs)} x2={X(nowMs)} y1={TOP - 4} y2={height - 8} stroke="#d13212" strokeWidth={1.5} strokeDasharray="5 3" />
            <text x={X(nowMs) + 4} y={TOP + 8} fontSize={10} fontWeight={700} fill="#d13212">NOW</text>
          </g>
        ) : null}
      </svg>

      {/* legend */}
      <Box padding={{ top: 'xs' }}>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center' }}>
          {(['announced', 'anchored', 'inbound', 'alongside', 'departed'] as const).map((s) => (
            <span key={s} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
              <span style={{ width: 12, height: 12, borderRadius: 3, background: STATUS_FILL[s], opacity: s === 'departed' ? 0.35 : 0.92, display: 'inline-block' }} />
              {s}
            </span>
          ))}
          <Box variant="span" fontSize="body-s" color="text-body-secondary">thin bar = ETA→ETB approach · times IST</Box>
        </div>
      </Box>
    </div>
  );
}
