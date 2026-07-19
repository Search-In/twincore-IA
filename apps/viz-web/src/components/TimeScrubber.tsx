/**
 * Global time scrubber (FR-VIZ-040) — LIVE ↔ REPLAY control driving the platform
 * clock; every widget derives time from the clock channel (single clock doctrine).
 */

import { useState } from 'react';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ButtonDropdown from '@cloudscape-design/components/button-dropdown';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { api } from '../api/client';
import { useLive, usePlatformClock } from '../state/live';

const SPEEDS = [10, 60, 240, 960];

export function TimeScrubber(): JSX.Element {
  const { nowMs, clock } = usePlatformClock();
  const connected = useLive((s) => s.connected);
  const [busy, setBusy] = useState(false);

  const mode = clock?.mode ?? 'LIVE';
  const platformDate = new Date(nowMs);
  const timeStr = platformDate.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short', day: '2-digit', month: 'short',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  });

  async function setReplay(hoursBack: number, windowH: number, speed: number): Promise<void> {
    setBusy(true);
    try {
      const to = Date.now() - (hoursBack - windowH) * 3600_000;
      const from = Date.now() - hoursBack * 3600_000;
      await api.put('/api/v1/clock', { mode: 'REPLAY', from: new Date(from).toISOString(), to: new Date(to).toISOString(), speed });
    } finally {
      setBusy(false);
    }
  }

  async function backToLive(): Promise<void> {
    setBusy(true);
    try {
      await api.put('/api/v1/clock', { mode: 'LIVE' });
    } finally {
      setBusy(false);
    }
  }

  async function setSpeed(speed: number): Promise<void> {
    if (!clock || clock.mode !== 'REPLAY') return;
    setBusy(true);
    try {
      await api.put('/api/v1/clock', {
        mode: 'REPLAY',
        from: new Date(nowMs).toISOString(),
        to: new Date(clock.to_ms ?? nowMs + 3600_000).toISOString(),
        speed,
      });
    } finally {
      setBusy(false);
    }
  }

  const replayPct =
    clock?.mode === 'REPLAY' && clock.from_ms && clock.to_ms
      ? Math.min(100, Math.max(0, ((nowMs - clock.from_ms) / (clock.to_ms - clock.from_ms)) * 100))
      : null;

  return (
    <div className="twc-scrubber" role="toolbar" aria-label="Platform time control">
      <Badge color={mode === 'LIVE' ? 'green' : mode === 'REPLAY' ? 'blue' : 'severity-medium'}>{mode}</Badge>
      <span className="twc-scrubber-time">{timeStr} IST</span>
      {replayPct !== null ? (
        <Box fontSize="body-s" color="text-body-secondary">
          window {new Date(clock!.from_ms!).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false })}
          {' → '}
          {new Date(clock!.to_ms!).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false })}
          {` · ${replayPct.toFixed(0)}% · ×${clock!.speed}`}
        </Box>
      ) : (
        <Box fontSize="body-s" color="text-body-secondary">
          platform clock — all views, charts and scenes derive time from this single source
        </Box>
      )}
      <div style={{ marginLeft: 'auto' }}>
        <SpaceBetween direction="horizontal" size="xs">
          <ButtonDropdown
            items={[
              { id: 'r-y-morning', text: 'Yesterday 06:00–10:00 ×60 (golden path)' },
              { id: 'r-24h', text: 'Last 24 h ×240' },
              { id: 'r-7d', text: 'Last 7 days ×960' },
              ...SPEEDS.map((s) => ({ id: `s-${s}`, text: `Speed ×${s}`, disabled: mode !== 'REPLAY' })),
            ]}
            onItemClick={({ detail }) => {
              if (detail.id === 'r-y-morning') {
                const now = new Date();
                const y6 = new Date(now); y6.setDate(y6.getDate() - 1); y6.setHours(6, 0, 0, 0);
                const y10 = new Date(y6); y10.setHours(10);
                void api.put('/api/v1/clock', { mode: 'REPLAY', from: y6.toISOString(), to: y10.toISOString(), speed: 60 });
              } else if (detail.id === 'r-24h') void setReplay(24, 24, 240);
              else if (detail.id === 'r-7d') void setReplay(168, 168, 960);
              else if (detail.id.startsWith('s-')) void setSpeed(parseInt(detail.id.slice(2), 10));
            }}
            disabled={busy || !connected}
          >
            Replay
          </ButtonDropdown>
          <Button variant={mode === 'LIVE' ? 'normal' : 'primary'} onClick={() => void backToLive()} disabled={busy || mode === 'LIVE'}>
            Back to live
          </Button>
        </SpaceBetween>
      </div>
    </div>
  );
}
