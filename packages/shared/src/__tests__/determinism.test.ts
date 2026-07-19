import { describe, expect, it } from 'vitest';
import { Rng } from '../seed/rng.js';
import { buildWorld } from '../seed/world.js';
import { channelValue, tideLevel, vesselStateAt } from '../seed/signals.js';
import { maskPlate } from '../types/platform.js';

describe('seeded rng', () => {
  it('is deterministic for the same seed', () => {
    const a = new Rng('sagarpur-2026');
    const b = new Rng('sagarpur-2026');
    expect([a.next(), a.next(), a.int(0, 100)]).toEqual([b.next(), b.next(), b.int(0, 100)]);
  });
  it('diverges for different seeds', () => {
    expect(new Rng('a').next()).not.toEqual(new Rng('b').next());
  });
});

describe('world generator (§18)', () => {
  const world = buildWorld('sagarpur-2026');
  it('same seed ⇒ identical world', () => {
    const again = buildWorld('sagarpur-2026');
    expect(again.entities.map((e) => e.entity_id)).toEqual(world.entities.map((e) => e.entity_id));
    expect(again.calls.length).toBe(world.calls.length);
  });
  it('ships the §18 inventory: 6 berths, 30 yard blocks, 4 gate lanes, 12 corridor segments, 25 vessels', () => {
    const count = (prefix: string) => world.entities.filter((e) => e.entity_id.startsWith(prefix)).length;
    expect(count('twn-berth-')).toBe(6);
    expect(count('twn-yard-')).toBe(30);
    expect(count('twn-gate-')).toBe(4);
    expect(count('twn-corridor-')).toBe(12);
    expect(count('twn-vsl-')).toBe(25);
    expect(world.entities.length).toBeGreaterThan(150);
  });
  it('keeps every geometry in EPSG:4326 (INV-5)', () => {
    for (const e of world.entities) {
      if (e.geometry) expect(e.geometry.crs).toBe('EPSG:4326');
    }
  });
  it('schedules non-overlapping calls per vessel', () => {
    const byVessel = new Map<string, [number, number][]>();
    for (const c of world.calls) {
      const list = byVessel.get(c.vessel_id) ?? [];
      for (const [, end] of list) expect(c.eta).toBeGreaterThanOrEqual(end - 1);
      list.push([c.eta, c.etd]);
      byVessel.set(c.vessel_id, list);
    }
  });
});

describe('signal engine (single-clock coherence)', () => {
  const world = buildWorld('sagarpur-2026');
  const t = Date.parse('2026-07-10T06:30:00Z');
  it('pure functions of time: same t ⇒ same value', () => {
    expect(tideLevel(world, 'twn-tide-t1', t)).toBe(tideLevel(world, 'twn-tide-t1', t));
    expect(channelValue(world, 'twn-met-m1', 'wind_speed', t)).toBe(channelValue(world, 'twn-met-m1', 'wind_speed', t));
  });
  it('tide stays within physical range', () => {
    for (let h = 0; h < 48; h++) {
      const v = tideLevel(world, 'twn-tide-t1', t + h * 3600_000);
      expect(v).toBeGreaterThan(0);
      expect(v).toBeLessThan(6);
    }
  });
  it('vessel alongside during its call window', () => {
    const call = world.calls[0];
    const st = vesselStateAt(world, call.vessel_id, (call.etb + call.etd) / 2);
    expect(st.phase).toBe('alongside');
    expect(st.berth_id).toBe(call.berth_id);
  });
});

describe('DPDP plate masking (FR-SEC-011)', () => {
  it('masks for operator, reveals for auditor', () => {
    expect(maskPlate('MH 43 ZZ 1189', 'operator')).toBe('MH••••1189');
    expect(maskPlate('MH 43 ZZ 1189', 'auditor')).toBe('MH 43 ZZ 1189');
  });
});
