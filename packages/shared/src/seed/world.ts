/**
 * Sagarpur Port — fictional seeded world (§18).
 * Invented west-coast geography: 2 harbour arms, 6 berths, 2 anchorages, dredged
 * channel, 30 yard blocks, 4 gate lanes, 18 km access corridor (12 segments).
 * No real-port data or client names anywhere in this module (CI honesty scan).
 * Deterministic: identical seed ⇒ identical world, schedule, and telemetry.
 */

import { Rng } from './rng.js';
import { alongLine, offsetMetres, rectPolygon, type LonLat } from './geo.js';
import type { Entity, GeometryRef, Relationship } from '../types/core.js';

export const PORT_ORIGIN: LonLat = [72.36, 17.98]; // open sea off a fictional coastline
export const TENANT = 'intelligent-assist';
export const WORKSPACE = 'sagarpur-port';

const P = (dx: number, dy: number): LonLat => offsetMetres(PORT_ORIGIN, dx, dy);

export interface VesselCall {
  call_id: string;
  call_ref: string;
  vessel_id: string;
  berth_id: string;
  eta: number; // epoch ms
  etb: number;
  etd: number;
  moves_planned: number;
  status_hint: 'scheduled';
}

export interface World {
  tenant_id: string;
  workspace_id: string;
  seed: string;
  origin: LonLat;
  entities: Entity[];
  relationships: Relationship[];
  calls: VesselCall[];
  routes: {
    channel: LonLat[]; // sea → harbour entrance → basin
    corridor: LonLat[]; // gate → hinterland (18 km)
    berthApproach: Record<string, LonLat[]>; // basin entrance → each berth
  };
  layers: Record<string, GeoJSONFeatureCollection>;
}

export interface GeoJSONFeatureCollection {
  type: 'FeatureCollection';
  features: {
    type: 'Feature';
    id?: string;
    properties: Record<string, unknown>;
    geometry:
      | { type: 'Point'; coordinates: [number, number] }
      | { type: 'LineString'; coordinates: [number, number][] }
      | { type: 'Polygon'; coordinates: [number, number][][] };
  }[];
}

const VESSEL_NAMES = [
  'MV Sahyadri Star', 'MV Konkan Pearl', 'MV Malabar Crest', 'MV Arabian Dawn', 'MV Coral Monsoon',
  'MV Cyan Horizon', 'MV Basalt Trader', 'MV Laterite Coast', 'MV Mango Season', 'MV Cardamom Hills',
  'MV Teak Forest', 'MV Silver Pomfret', 'MV Blue Kingfisher', 'MV Saffron Route', 'MV Indigo Wake',
  'MV Granite Bay', 'MV Palm Meridian', 'MV Estuary Queen', 'MV Lighthouse Reach', 'MV Windward Spice',
  'MV Catamaran Cloud', 'MV Pepper Vine', 'MV Turmeric Sun', 'MV Jackfruit Grove', 'MV Casuarina Breeze',
];
const FLAGS = ['IN', 'SG', 'PA', 'LR', 'MT', 'HK', 'CY'];

let relSeq = 0;
const rel = (type: string, from: string, to: string, properties: Record<string, unknown> = {}): Relationship => ({
  relationship_id: `rel-${String(++relSeq).padStart(4, '0')}`,
  type,
  from_entity: from,
  to_entity: to,
  properties,
  tenant_id: TENANT,
  workspace_id: WORKSPACE,
  created_at: SEED_EPOCH_ISO,
});

// Fixed provenance timestamp for seeded records (INV-4: UTC).
const SEED_EPOCH_ISO = '2026-04-01T00:00:00.000Z';

interface EntitySpec {
  id: string;
  name: string;
  types: string[];
  tags?: string[];
  geometry?: GeometryRef;
  properties?: Record<string, unknown>;
  lifecycle?: Entity['lifecycle'];
}

const E = (s: EntitySpec): Entity => ({
  entity_id: s.id,
  display_name: s.name,
  types: s.types,
  tags: s.tags ?? [],
  geometry: s.geometry,
  lifecycle: s.lifecycle ?? 'operational',
  properties: s.properties ?? {},
  tenant_id: TENANT,
  workspace_id: WORKSPACE,
  created_at: SEED_EPOCH_ISO,
  updated_at: SEED_EPOCH_ISO,
});

const point = (p: LonLat): GeometryRef => ({ kind: 'point', coordinates: p, crs: 'EPSG:4326' });
const poly = (ring: LonLat[]): GeometryRef => ({ kind: 'polygon', coordinates: [ring], crs: 'EPSG:4326' });
const line = (pts: LonLat[]): GeometryRef => ({ kind: 'line', coordinates: pts, crs: 'EPSG:4326' });

export function buildWorld(seed: string): World {
  relSeq = 0;
  const rng = new Rng(`world:${seed}`);
  const entities: Entity[] = [];
  const relationships: Relationship[] = [];

  // ---------- Geography ----------
  // Coastline (land to the east). Purely invented shape.
  const coast: LonLat[] = [
    P(600, -9000), P(350, -6500), P(500, -4200), P(200, -2600), P(120, -1500),
    P(80, -300), P(150, 900), P(60, 2100), P(400, 3600), P(300, 5800), P(700, 9000),
  ];
  // Breakwater arms forming the harbour basin.
  const southArm: LonLat[] = [P(80, -1900), P(-700, -2050), P(-1600, -1900), P(-2400, -1450), P(-2850, -900)];
  const northArm: LonLat[] = [P(100, 1700), P(-800, 1750), P(-1700, 1500), P(-2300, 1050), P(-2600, 500)];
  // Dredged approach channel from open sea to the entrance gap.
  const channel: LonLat[] = [P(-11500, -2600), P(-8500, -1700), P(-5500, -900), P(-2700, -250), P(-1500, -150), P(-400, -100)];
  // Access corridor: gate → hinterland, ~18 km in 12 segments.
  const corridorPts: LonLat[] = [
    P(1750, -250), P(3100, -150), P(4500, 200), P(5900, 650), P(7300, 500), P(8700, 900),
    P(10100, 1500), P(11500, 1450), P(12900, 1900), P(14300, 2500), P(15700, 2450), P(17100, 3000), P(18500, 3300),
  ];

  const site = E({
    id: 'twn-site-sagarpur',
    name: 'Sagarpur Port',
    types: ['core.Site'],
    tags: ['site'],
    geometry: poly([P(-3200, -2400), P(2200, -2400), P(2200, 2200), P(-3200, 2200), P(-3200, -2400)]),
    properties: { code: 'INSGP', timezone: 'Asia/Kolkata' },
  });
  entities.push(site);

  // Channel / anchorages
  const channelEnt = E({
    id: 'twn-channel-main',
    name: 'Main Approach Channel',
    types: ['port.Channel'],
    tags: ['marine'],
    geometry: line(channel),
    properties: { declared_depth_m: 14.5 },
  });
  const anch1 = E({
    id: 'twn-anch-a1', name: 'Anchorage A1 (deep draft)', types: ['port.Anchorage'], tags: ['marine'],
    geometry: poly(rectPolygon(P(-9200, 1800), 2400, 1800, 15)),
    properties: { max_vessels: 8 },
  });
  const anch2 = E({
    id: 'twn-anch-a2', name: 'Anchorage A2 (general)', types: ['port.Anchorage'], tags: ['marine'],
    geometry: poly(rectPolygon(P(-11200, -4200), 3000, 2200, -10)),
    properties: { max_vessels: 12 },
  });
  entities.push(channelEnt, anch1, anch2);

  // Quays + berths. Quay 1 (container, shoreline N–S, 4 berths), Quay 2 (bulk/liquid on south arm, 2 berths).
  const quay1 = E({
    id: 'twn-quay-q1', name: 'Quay 1 — Container Terminal', types: ['port.Quay'], tags: ['quay'],
    geometry: poly([P(-60, -1350), P(90, -1350), P(90, 150), P(-60, 150), P(-60, -1350)]),
  });
  const quay2 = E({
    id: 'twn-quay-q2', name: 'Quay 2 — Bulk & Liquid', types: ['port.Quay'], tags: ['quay'],
    geometry: poly([P(-1450, -1850), P(-350, -1650), P(-320, -1520), P(-1420, -1720), P(-1450, -1850)]),
  });
  entities.push(quay1, quay2);

  interface BerthSpec { code: string; center: LonLat; rot: number; len: number; draft: number; kind: string }
  const berthSpecs: BerthSpec[] = [
    { code: 'B1', center: P(-25, -1150), rot: 0, len: 340, draft: 14.0, kind: 'container' },
    { code: 'B2', center: P(-25, -790), rot: 0, len: 340, draft: 14.0, kind: 'container' },
    { code: 'B3', center: P(-25, -430), rot: 0, len: 340, draft: 13.0, kind: 'container' },
    { code: 'B4', center: P(-25, -70), rot: 0, len: 340, draft: 12.5, kind: 'container' },
    { code: 'B5', center: P(-620, -1620), rot: 78, len: 300, draft: 11.5, kind: 'bulk' },
    { code: 'B6', center: P(-1100, -1710), rot: 78, len: 300, draft: 11.0, kind: 'liquid' },
  ];
  const berthApproach: Record<string, LonLat[]> = {};
  const berths = berthSpecs.map((b) => {
    berthApproach[`twn-berth-${b.code.toLowerCase()}`] = [P(-400, -100), P(-350, -400), b.center];
    const ent = E({
      id: `twn-berth-${b.code.toLowerCase()}`,
      name: `Berth ${b.code}`,
      types: ['port.Berth'],
      tags: ['berth', b.kind],
      geometry: poly(rectPolygon(b.center, 70, b.len, b.rot)),
      properties: { berth_no: b.code, length_m: b.len, design_draft_m: b.draft, status: 'available', cargo_kind: b.kind },
    });
    relationships.push(rel('partOf', ent.entity_id, b.code <= 'B4' ? quay1.entity_id : quay2.entity_id));
    return ent;
  });
  entities.push(...berths);

  // Quay cranes: 2 per container berth (8 total), OPC-UA simulated PLCs.
  const qcs: Entity[] = [];
  for (let i = 0; i < 8; i++) {
    const berth = berths[Math.floor(i / 2)];
    const along = i % 2 === 0 ? -80 : 80;
    const base = berthSpecs[Math.floor(i / 2)].center;
    const qc = E({
      id: `twn-qc-${String(i + 1).padStart(2, '0')}`,
      name: `QC-${String(i + 1).padStart(2, '0')}`,
      types: ['port.QuayCrane'],
      tags: ['crane', 'ot'],
      geometry: point(offsetMetres(base, 30, along)),
      properties: {
        asset_tag: `SGP-QC-${String(i + 1).padStart(2, '0')}`,
        manufacturer: 'Meridian Heavy Industries', // fictional OEM
        model: 'MHX-65 STS',
        sw_load_t: 65,
        outreach_m: 61,
        rated_moves_hr: 28,
        condition_index: 78 + (i % 4) * 4,
        commissioned: '2019-03-01T00:00:00Z',
      },
    });
    relationships.push(rel('servedBy', qc.entity_id, berth.entity_id));
    qcs.push(qc);
  }
  entities.push(...qcs);

  // Yard: 30 blocks (6 cols × 5 rows) east of Quay 1.
  const yardBlocks: Entity[] = [];
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 6; c++) {
      const idx = r * 6 + c;
      const code = `${String.fromCharCode(65 + r)}${c + 1}`; // A1…E6
      const center = P(260 + c * 250, -1080 + r * 240);
      yardBlocks.push(
        E({
          id: `twn-yard-${code.toLowerCase()}`,
          name: `Yard Block ${code}`,
          types: ['port.YardBlock'],
          tags: ['yard'],
          geometry: poly(rectPolygon(center, 220, 70, 0)),
          properties: { block_code: code, teu_capacity: 1200 + (idx % 3) * 200, reefer_slots: r === 4 ? 96 : 0 },
        }),
      );
    }
  }
  entities.push(...yardBlocks);

  // RTGs: 12, each serving 2–3 blocks.
  const rtgs: Entity[] = [];
  for (let i = 0; i < 12; i++) {
    const blk = yardBlocks[(i * 2) % yardBlocks.length];
    const rtg = E({
      id: `twn-rtg-${String(i + 1).padStart(2, '0')}`,
      name: `RTG-${String(i + 1).padStart(2, '0')}`,
      types: ['port.YardCrane'],
      tags: ['crane', 'yard'],
      geometry: blk.geometry?.kind === 'polygon' ? point(blk.geometry.coordinates[0][0]) : undefined,
      properties: { asset_tag: `SGP-RTG-${String(i + 1).padStart(2, '0')}`, condition_index: 70 + (i % 5) * 5 },
    });
    relationships.push(rel('stacksIn', rtg.entity_id, blk.entity_id));
    rtgs.push(rtg);
  }
  entities.push(...rtgs);

  // Gate complex: 4 lanes.
  const gates: Entity[] = [];
  for (let i = 0; i < 4; i++) {
    gates.push(
      E({
        id: `twn-gate-l${i + 1}`,
        name: `Gate Lane ${i + 1}`,
        types: ['port.GateLane'],
        tags: ['gate'],
        geometry: poly(rectPolygon(P(1650, -320 + i * 90), 120, 30, 0)),
        properties: { lane_no: `L${i + 1}`, direction: i < 2 ? 'in' : i === 2 ? 'out' : 'reversible' },
      }),
    );
  }
  entities.push(...gates);

  // Corridor: 12 segments along corridorPts.
  const corridorSegs: Entity[] = [];
  for (let i = 0; i < 12; i++) {
    const seg = E({
      id: `twn-corridor-s${String(i + 1).padStart(2, '0')}`,
      name: `Corridor Segment S${String(i + 1).padStart(2, '0')}`,
      types: ['port.Corridor'],
      tags: ['corridor', 'road'],
      geometry: line([corridorPts[i], corridorPts[i + 1]]),
      properties: { segment_no: i + 1, length_km: 1.5, lanes: i < 4 ? 6 : 4 },
    });
    if (i > 0) relationships.push(rel('connectsTo', corridorSegs[i - 1].entity_id, seg.entity_id));
    corridorSegs.push(seg);
  }
  entities.push(...corridorSegs);

  // Hydro-meteo stations (Rotterdam-pattern hydro/meteo layer).
  const tideStations = [
    E({ id: 'twn-tide-t1', name: 'Tide Station T1 (Entrance)', types: ['port.TideStation'], tags: ['marine', 'sensor'], geometry: point(P(-2500, -220)), properties: { asset_tag: 'SGP-TIDE-01', measurement: 'water_level', protocol: 'mqtt' } }),
    E({ id: 'twn-tide-t2', name: 'Tide Station T2 (Inner Basin)', types: ['port.TideStation'], tags: ['marine', 'sensor'], geometry: point(P(-150, 350)), properties: { asset_tag: 'SGP-TIDE-02', measurement: 'water_level', protocol: 'mqtt' } }),
  ];
  const metStations = [
    E({ id: 'twn-met-m1', name: 'Met Station M1 (Harbour)', types: ['port.MetStation'], tags: ['sensor'], geometry: point(P(350, 850)), properties: { asset_tag: 'SGP-MET-01', measurement: 'wind', protocol: 'mqtt' } }),
    E({ id: 'twn-met-m2', name: 'Met Station M2 (Gate)', types: ['port.MetStation'], tags: ['sensor'], geometry: point(P(1500, -450)), properties: { asset_tag: 'SGP-MET-02', measurement: 'wind', protocol: 'mqtt' } }),
    E({ id: 'twn-aq-a1', name: 'Air Quality Station AQ1', types: ['port.MetStation'], tags: ['sensor', 'environment'], geometry: point(P(850, -850)), properties: { asset_tag: 'SGP-AQ-01', measurement: 'aqi_pm25', protocol: 'mqtt' } }),
  ];
  entities.push(...tideStations, ...metStations);
  for (const s of [...tideStations, ...metStations]) relationships.push(rel('measuresAt', s.entity_id, site.entity_id));

  // AtoN: 14 channel buoys (port/starboard pairs) + 1 fairway.
  const atons: Entity[] = [];
  for (let i = 0; i < 7; i++) {
    const t = i / 6;
    const { pos } = alongLine(channel, 0.08 + t * 0.84);
    for (const side of [-1, 1] as const) {
      const p2 = offsetMetres(pos, side * 140 * Math.cos(0), side * 140);
      atons.push(
        E({
          id: `twn-aton-${i + 1}${side === -1 ? 'p' : 's'}`,
          name: `Buoy C${i + 1}${side === -1 ? ' (port)' : ' (stbd)'}`,
          types: ['port.AtoN'],
          tags: ['marine', 'aton'],
          geometry: point(p2),
          properties: { asset_tag: `SGP-ATON-${i + 1}${side === -1 ? 'P' : 'S'}`, light_char: side === -1 ? 'Fl.R.3s' : 'Fl.G.3s' },
        }),
      );
    }
  }
  const fairway = E({ id: 'twn-aton-fw', name: 'Fairway Buoy', types: ['port.AtoN'], tags: ['marine', 'aton'], geometry: point(alongLine(channel, 0.02).pos), properties: { asset_tag: 'SGP-ATON-FW', light_char: 'LFl.10s' } });
  entities.push(...atons, fairway);

  // Rail siding + cameras + OT zone.
  entities.push(
    E({ id: 'twn-rail-rs1', name: 'On-Dock Rail Siding', types: ['port.RailSiding'], tags: ['rail'], geometry: poly(rectPolygon(P(450, 650), 700, 60, 5)), lifecycle: 'commissioning' }),
    E({ id: 'twn-cam-gate1', name: 'ANPR Camera — Gate In', types: ['core.Camera'], tags: ['camera', 'gate'], geometry: point(P(1600, -300)), properties: { asset_tag: 'SGP-CAM-01', measurement: 'anpr_event', protocol: 'http' } }),
    E({ id: 'twn-cam-gate2', name: 'ANPR Camera — Gate Out', types: ['core.Camera'], tags: ['camera', 'gate'], geometry: point(P(1700, -140)), properties: { asset_tag: 'SGP-CAM-02', measurement: 'anpr_event', protocol: 'http' } }),
    E({ id: 'twn-zone-ot', name: 'OT Zone — Quay Automation', types: ['core.Zone'], tags: ['zone', 'ot'], geometry: poly([P(-80, -1400), P(150, -1400), P(150, 200), P(-80, 200), P(-80, -1400)]), properties: { zone_class: 'OT' } }),
  );

  // Reefer racks (yard row E) — rounds entity count towards §18 target.
  for (let i = 0; i < 6; i++) {
    const blk = yardBlocks[24 + i];
    entities.push(
      E({
        id: `twn-reefer-r${i + 1}`,
        name: `Reefer Rack R${i + 1}`,
        types: ['core.Asset'],
        tags: ['yard', 'reefer'],
        geometry: blk.geometry,
        properties: { asset_tag: `SGP-REEF-${i + 1}`, plugs: 96 },
      }),
    );
  }

  // ---------- Fleet ----------
  const vessels: Entity[] = VESSEL_NAMES.map((name, i) => {
    const vr = rng.child(`vessel:${i}`);
    const vtype = i < 15 ? 'container' : i < 21 ? 'bulk' : 'tanker';
    return E({
      id: `twn-vsl-${String(i + 1).padStart(2, '0')}`,
      name,
      types: ['port.Vessel'],
      tags: ['vessel', vtype],
      geometry: point(P(-13000 - vr.range(0, 4000), vr.range(-6000, 4000))),
      properties: {
        imo: `9${String(400000 + Math.floor(vr.range(0, 99999))).padStart(6, '0')}`,
        mmsi: `419${String(100000 + Math.floor(vr.range(0, 899999))).padStart(6, '0')}`,
        vessel_type: vtype,
        loa_m: vtype === 'container' ? Math.round(vr.range(180, 335)) : Math.round(vr.range(140, 240)),
        beam_m: vtype === 'container' ? Math.round(vr.range(28, 48)) : Math.round(vr.range(22, 36)),
        draft_m: Math.round(vr.range(90, 140)) / 10,
        flag: vr.pick(FLAGS),
      },
    });
  });
  const tugs = [1, 2, 3].map((i) =>
    E({
      id: `twn-tug-${i}`, name: `Tug Sagarpur-${i}`, types: ['port.Tug'], tags: ['vessel', 'tug'],
      geometry: point(P(-500, 400 + i * 120)),
      properties: { imo: `84021${i}0`, mmsi: `41988800${i}`, vessel_type: 'tug', loa_m: 32, bollard_pull_t: 60 },
    }),
  );
  const pilots = [1, 2].map((i) =>
    E({ id: `twn-pilot-${i}`, name: `Pilot Launch P${i}`, types: ['port.Pilot'], tags: ['vessel', 'pilot'], geometry: point(P(-650, 250 + i * 90)) }),
  );
  entities.push(...vessels, ...tugs, ...pilots);

  // Trucks (fictional MH-series plates → DPDP masking demo, FR-SEC-011).
  const trucks: Entity[] = [];
  for (let i = 0; i < 40; i++) {
    const tr = rng.child(`truck:${i}`);
    trucks.push(
      E({
        id: `twn-trk-${String(i + 1).padStart(2, '0')}`,
        name: `Truck ${String(i + 1).padStart(2, '0')}`,
        types: ['port.TruckTrip'],
        tags: ['truck'],
        properties: {
          plate: `MH ${String(tr.int(10, 48)).padStart(2, '0')} ${String.fromCharCode(65 + tr.int(0, 25))}${String.fromCharCode(65 + tr.int(0, 25))} ${tr.int(1000, 9999)}`,
          rfid: `RFID-${String(100000 + tr.int(0, 899999))}`,
          status: 'enroute',
        },
      }),
    );
  }
  entities.push(...trucks);
  for (const t of trucks) relationships.push(rel('entersVia', t.entity_id, gates[t.entity_id.charCodeAt(t.entity_id.length - 1) % 2].entity_id));

  // ---------- Vessel-call schedule (rolling, deterministic) ----------
  // Calls generated for [seed_epoch, seed_epoch + 120d] so 90-day history and the
  // live window both replay from the same schedule (single-clock doctrine, §10.4).
  const calls: VesselCall[] = [];
  const seedEpoch = Date.parse(SEED_EPOCH_ISO);
  const containerBerths = berths.slice(0, 4);
  const otherBerths = berths.slice(4);
  let callSeq = 0;
  for (const berth of berths) {
    const br = rng.child(`calls:${berth.entity_id}`);
    const isContainer = containerBerths.includes(berth);
    let t = seedEpoch + br.range(0, 20) * 3600_000;
    const eligible = vessels.filter((v) =>
      isContainer ? v.properties.vessel_type === 'container' : v.properties.vessel_type !== 'container',
    );
    while (t < seedEpoch + 120 * 24 * 3600_000) {
      const vessel = br.pick(eligible);
      const serviceH = isContainer ? br.range(16, 34) : br.range(30, 54);
      const gapH = br.range(3, isContainer ? 9 : 20);
      const etb = t;
      const etd = etb + serviceH * 3600_000;
      calls.push({
        call_id: `call-${String(++callSeq).padStart(4, '0')}`,
        call_ref: `SGP26${String(callSeq).padStart(4, '0')}`,
        vessel_id: vessel.entity_id,
        berth_id: berth.entity_id,
        eta: etb - br.range(4, 14) * 3600_000,
        etb,
        etd,
        moves_planned: isContainer ? Math.round(br.range(600, 2400)) : 0,
        status_hint: 'scheduled',
      });
      t = etd + gapH * 3600_000;
    }
  }
  calls.sort((a, b) => a.etb - b.etb);
  // De-conflict a vessel appearing at two berths simultaneously: keep first.
  const activeByVessel = new Map<string, number>();
  const cleanCalls = calls.filter((c) => {
    const busyUntil = activeByVessel.get(c.vessel_id) ?? 0;
    if (c.eta < busyUntil) return false;
    activeByVessel.set(c.vessel_id, c.etd + 12 * 3600_000);
    return true;
  });
  for (const c of cleanCalls) {
    relationships.push(
      rel('allocatedTo', c.call_id, c.berth_id, { window_from: new Date(c.etb).toISOString(), window_to: new Date(c.etd).toISOString() }),
    );
  }

  // ---------- Layers (FR-FUS-001 registry payloads) ----------
  const fc = (features: GeoJSONFeatureCollection['features']): GeoJSONFeatureCollection => ({ type: 'FeatureCollection', features });
  const polyF = (id: string, ring: LonLat[], props: Record<string, unknown>) => ({
    type: 'Feature' as const, id, properties: props, geometry: { type: 'Polygon' as const, coordinates: [ring.map((p) => p as [number, number])] },
  });
  const lineF = (id: string, pts: LonLat[], props: Record<string, unknown>) => ({
    type: 'Feature' as const, id, properties: props, geometry: { type: 'LineString' as const, coordinates: pts.map((p) => p as [number, number]) },
  });
  const pointF = (id: string, p: LonLat, props: Record<string, unknown>) => ({
    type: 'Feature' as const, id, properties: props, geometry: { type: 'Point' as const, coordinates: p as [number, number] },
  });

  const entityFeature = (e: Entity) => {
    if (!e.geometry) return null;
    const props = { entity_id: e.entity_id, name: e.display_name, types: e.types, ...e.properties };
    if (e.geometry.kind === 'point') return pointF(e.entity_id, e.geometry.coordinates, props);
    if (e.geometry.kind === 'line') return lineF(e.entity_id, e.geometry.coordinates, props);
    if (e.geometry.kind === 'polygon') return polyF(e.entity_id, e.geometry.coordinates[0], props);
    return null;
  };
  const featuresOf = (list: Entity[]) => list.map(entityFeature).filter((f): f is NonNullable<typeof f> => f !== null);

  const layers: Record<string, GeoJSONFeatureCollection> = {
    coastline: fc([lineF('coast', coast, { name: 'Coastline (fictional)' })]),
    breakwaters: fc([
      lineF('south-arm', southArm, { name: 'South Breakwater' }),
      lineF('north-arm', northArm, { name: 'North Breakwater' }),
    ]),
    port_boundary: fc([polyF('boundary', [P(-12500, -6500), P(2600, -6500), P(2600, 4500), P(-12500, 4500), P(-12500, -6500)], { name: 'Port Limits (fictional)' })]),
    channel: fc([lineF('channel', channel, { name: 'Main Approach Channel', declared_depth_m: 14.5 })]),
    anchorages: fc(featuresOf([anch1, anch2])),
    berths: fc(featuresOf(berths)),
    quays: fc(featuresOf([quay1, quay2])),
    yard_blocks: fc(featuresOf(yardBlocks)),
    gate_lanes: fc(featuresOf(gates)),
    corridor: fc(corridorSegs.map((s, i) => lineF(s.entity_id, [corridorPts[i], corridorPts[i + 1]], { entity_id: s.entity_id, name: s.display_name, segment_no: i + 1 }))),
    stations: fc(featuresOf([...tideStations, ...metStations])),
    atons: fc(featuresOf([...atons, fairway])),
    ot_zone: fc(featuresOf(entities.filter((e) => e.entity_id === 'twn-zone-ot'))),
  };

  return {
    tenant_id: TENANT,
    workspace_id: WORKSPACE,
    seed,
    origin: PORT_ORIGIN,
    entities,
    relationships,
    calls: cleanCalls,
    routes: { channel, corridor: corridorPts, berthApproach },
    layers,
  };
}

export const SEED_EPOCH_MS = Date.parse(SEED_EPOCH_ISO);
