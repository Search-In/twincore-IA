/**
 * Map Workspace — offline Canvas-2D map engine (§9.2 MapView, §8.2 spatial
 * analytics; D1-1 / D1-2; FR-FUS-001, FR-FUS-010).
 *
 * ADR note: ArcGIS Maps SDK for JS 5.x is the deployment-profile map engine.
 * The demo profile runs fully offline (§23.2), so this module implements the
 * same MapView responsibilities — equirectangular projection anchored at the
 * workspace origin, pan/zoom camera, ordered layer painting, grid clustering,
 * hit-testing — with zero external tiles or SDKs. The layer contract
 * (GET /api/v1/layers + /geojson) is identical in both profiles.
 */

import { DEG_LAT_M, PORT_ORIGIN, degLonM } from '@twincore/shared';
import type { GeoJSONFeatureCollection, LayerDef } from '@twincore/shared';
import type { AisVessel } from '../../state/types';

export type LonLat = [number, number];

// ---------------- projection (equirectangular around workspace origin) ----------------

const LON_M = degLonM(PORT_ORIGIN[1]);

export function toWorld(p: LonLat): [number, number] {
  return [(p[0] - PORT_ORIGIN[0]) * LON_M, (p[1] - PORT_ORIGIN[1]) * DEG_LAT_M];
}

export function toLonLat(x: number, y: number): LonLat {
  return [PORT_ORIGIN[0] + x / LON_M, PORT_ORIGIN[1] + y / DEG_LAT_M];
}

export function distM(a: LonLat, b: LonLat): number {
  const [ax, ay] = toWorld(a);
  const [bx, by] = toWorld(b);
  return Math.hypot(bx - ax, by - ay);
}

// ---------------- render state contract ----------------

export interface LayerRow {
  def: LayerDef;
  visible: boolean;
  fc: GeoJSONFeatureCollection | null;
}

export interface LiveEntityState {
  berthOccupancy: Map<string, number>;
  yardUtilization: Map<string, number>;
  gateQueue: Map<string, number>;
  corridorSpeed: Map<string, number>;
  corridorLos: Map<string, number>;
  corridorFlow: Map<string, number>;
}

export interface VesselSprite {
  v: AisVessel & { name?: string };
  pos: LonLat; // lerped display position
}

export interface CraneMarker {
  entity_id: string;
  name: string;
  pos: LonLat;
}

export type ToolId = 'none' | 'measure' | 'radius' | 'polygon';

export interface RenderState {
  dark: boolean;
  layers: Map<string, LayerRow>;
  live: LiveEntityState;
  vessels: VesselSprite[];
  cranes: CraneMarker[];
  selectedId: string | null;
  hoverId: string | null;
  highlights: Set<string>;
  measurePts: LonLat[];
  measureCursor: LonLat | null;
  polygonPts: LonLat[];
  polygonCursor: LonLat | null;
  radiusProbe: { center: LonLat; radiusM: number } | null;
  heatmap: boolean;
  activeTool: ToolId;
}

export interface RenderStats {
  features: number;
  clusters: number;
  vessels: number;
}

export interface PickResult {
  kind: 'entity' | 'vessel' | 'cluster';
  entityId?: string;
  name?: string;
  detail?: string; // tooltip second line built by caller or from feature props
  lonlat: LonLat;
  count?: number;
  memberBounds?: [number, number, number, number]; // world bbox of cluster members
}

// ---------------- palette (contract accent set; dual-theme) ----------------

export const LOS_COLORS = ['#037f0c', '#69ae34', '#d3b021', '#ff9900', '#e0641e', '#d13212'];

export const PHASE_COLORS: Record<string, string> = {
  alongside: '#037f0c',
  inbound: '#0972d3',
  anchored: '#ff9900',
  at_sea: '#7d8998',
  departing: '#0d7d87',
};

export function yardFill(u: number | undefined, dark: boolean): string {
  if (u === undefined) return dark ? 'rgba(65,77,92,0.45)' : 'rgba(154,166,178,0.35)';
  if (u >= 85) return 'rgba(209,50,18,0.62)';
  if (u >= 70) return 'rgba(255,153,0,0.55)';
  if (u >= 50) return 'rgba(9,114,211,0.55)';
  return 'rgba(9,114,211,0.28)';
}

interface Palette {
  water: string;
  land: string;
  coast: string;
  boundary: string;
  channel: string;
  channelCase: string;
  anchorage: string;
  quay: string;
  quayEdge: string;
  gate: string;
  gateEdge: string;
  neutral: string;
  label: string;
  labelHalo: string;
  ot: string;
  station: string;
  crane: string;
  breakwater: string;
  highlight: string;
  select: string;
  measure: string;
  cluster: string;
}

function paletteFor(dark: boolean): Palette {
  return dark
    ? {
        water: '#0b1622', land: '#1a2633', coast: '#3d5468', boundary: '#697a8c',
        channel: 'rgba(9,114,211,0.75)', channelCase: 'rgba(9,114,211,0.16)',
        anchorage: '#8496a9', quay: '#2c3a48', quayEdge: '#5b6d80',
        gate: '#31404f', gateEdge: '#6b7d90', neutral: '#414d5c',
        label: '#d5dbdb', labelHalo: 'rgba(11,22,34,0.9)',
        ot: '#b26aa2', station: '#2ea597', crane: '#e8a13c', breakwater: '#93a4b5',
        highlight: '#ff9900', select: '#539fe5', measure: '#2ea597', cluster: '#0972d3',
      }
    : {
        water: '#d6e6f5', land: '#eee9df', coast: '#a89f8d', boundary: '#7d8998',
        channel: 'rgba(9,114,211,0.8)', channelCase: 'rgba(9,114,211,0.14)',
        anchorage: '#5f6b7a', quay: '#c2cad2', quayEdge: '#7d8998',
        gate: '#b8c4ce', gateEdge: '#5f6b7a', neutral: '#9aa6b2',
        label: '#0f141a', labelHalo: 'rgba(255,255,255,0.88)',
        ot: '#7d2e68', station: '#0d7d87', crane: '#b86f0f', breakwater: '#5f6b7a',
        highlight: '#e07941', select: '#0972d3', measure: '#0d7d87', cluster: '#0972d3',
      };
}

// Home AOI (port limits bbox in workspace metres) — replaced by the
// port_boundary payload once loaded.
const DEFAULT_HOME: [number, number, number, number] = [-12500, -6500, 2600, 4500];

interface ClusterPoint {
  entityId: string;
  name: string;
  family: 'station' | 'aton' | 'crane';
  glyph: string;
  color: string;
  wx: number;
  wy: number;
  detail?: string;
}

interface Cluster {
  sx: number;
  sy: number;
  count: number;
  items: ClusterPoint[];
  bounds: [number, number, number, number];
}

interface PickablePoly {
  entityId: string;
  name: string;
  ring: LonLat[];
  cx: number;
  cy: number;
}

interface PickableSeg {
  entityId: string;
  name: string;
  pts: LonLat[];
}

// ---------------- engine ----------------

export class MapEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private cam = { x: -4500, y: -800, scale: 0.055 };
  private home: [number, number, number, number] = DEFAULT_HOME;
  private hatch: CanvasPattern | null = null;
  private hatchDark = true;

  // last-render pick caches
  private clusters: Cluster[] = [];
  private polys: PickablePoly[] = [];
  private segs: PickableSeg[] = [];
  private vesselScreens: { sprite: VesselSprite; sx: number; sy: number; r: number }[] = [];

  onViewChange: (() => void) | null = null;
  onClick: ((px: number, py: number) => void) | null = null;
  onDblClick: ((px: number, py: number) => void) | null = null;
  onHover: ((px: number, py: number) => void) | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    this.ctx = ctx;
    this.bindPointer();
  }

  // ---------- camera ----------

  setSize(cssW: number, cssH: number, dpr: number): void {
    this.w = cssW;
    this.h = cssH;
    this.canvas.width = Math.max(1, Math.round(cssW * dpr));
    this.canvas.height = Math.max(1, Math.round(cssH * dpr));
    this.canvas.style.width = `${cssW}px`;
    this.canvas.style.height = `${cssH}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  getCamera(): { x: number; y: number; scale: number } {
    return { ...this.cam };
  }

  setCamera(cam: { x: number; y: number; scale: number }): void {
    this.cam = { x: cam.x, y: cam.y, scale: clamp(cam.scale, 0.004, 12) };
    this.onViewChange?.();
  }

  setHomeBounds(b: [number, number, number, number]): void {
    this.home = b;
  }

  fitHome(): void {
    this.fitWorldBounds(this.home, 40);
  }

  fitWorldBounds(b: [number, number, number, number], padPx: number): void {
    const [minX, minY, maxX, maxY] = b;
    const sw = Math.max(1, this.w - padPx * 2);
    const sh = Math.max(1, this.h - padPx * 2);
    const scale = clamp(Math.min(sw / Math.max(1, maxX - minX), sh / Math.max(1, maxY - minY)), 0.004, 12);
    this.cam = { x: (minX + maxX) / 2, y: (minY + maxY) / 2, scale };
    this.onViewChange?.();
  }

  metresPerPixel(): number {
    return 1 / this.cam.scale;
  }

  screenToLonLat(px: number, py: number): LonLat {
    const wx = this.cam.x + (px - this.w / 2) / this.cam.scale;
    const wy = this.cam.y - (py - this.h / 2) / this.cam.scale;
    return toLonLat(wx, wy);
  }

  private sxy(p: LonLat): [number, number] {
    const [wx, wy] = toWorld(p);
    return [(wx - this.cam.x) * this.cam.scale + this.w / 2, this.h / 2 - (wy - this.cam.y) * this.cam.scale];
  }

  private zoomAt(px: number, py: number, factor: number): void {
    const next = clamp(this.cam.scale * factor, 0.004, 12);
    if (next === this.cam.scale) return;
    // keep the world point under the cursor fixed
    const wx = this.cam.x + (px - this.w / 2) / this.cam.scale;
    const wy = this.cam.y - (py - this.h / 2) / this.cam.scale;
    this.cam.scale = next;
    this.cam.x = wx - (px - this.w / 2) / next;
    this.cam.y = wy + (py - this.h / 2) / next;
    this.onViewChange?.();
  }

  zoomBy(factor: number): void {
    this.zoomAt(this.w / 2, this.h / 2, factor);
  }

  // ---------- pointer interaction (drag pan, wheel zoom cursor-anchored) ----------

  private bindPointer(): void {
    let down: { px: number; py: number; camX: number; camY: number } | null = null;
    let moved = false;

    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      down = { px: e.offsetX, py: e.offsetY, camX: this.cam.x, camY: this.cam.y };
      moved = false;
      this.canvas.setPointerCapture(e.pointerId);
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (down) {
        const dx = e.offsetX - down.px;
        const dy = e.offsetY - down.py;
        if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
        if (moved) {
          this.cam.x = down.camX - dx / this.cam.scale;
          this.cam.y = down.camY + dy / this.cam.scale;
          this.onViewChange?.();
        }
      }
      this.onHover?.(e.offsetX, e.offsetY);
    });
    this.canvas.addEventListener('pointerup', (e) => {
      if (down && !moved) this.onClick?.(e.offsetX, e.offsetY);
      down = null;
    });
    this.canvas.addEventListener('pointerleave', () => {
      down = null;
    });
    this.canvas.addEventListener('dblclick', (e) => {
      e.preventDefault();
      this.onDblClick?.(e.offsetX, e.offsetY);
    });
    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.zoomAt(e.offsetX, e.offsetY, Math.exp(-e.deltaY * 0.0016));
      },
      { passive: false },
    );
  }

  // ---------- render ----------

  render(state: RenderState): RenderStats {
    const g = this.ctx;
    const pal = paletteFor(state.dark);
    const cam = this.cam;
    let features = 0;

    this.polys = [];
    this.segs = [];
    this.clusters = [];
    this.vesselScreens = [];

    g.clearRect(0, 0, this.w, this.h);
    g.fillStyle = pal.water;
    g.fillRect(0, 0, this.w, this.h);

    const visible = (id: string): LayerRow | null => {
      const row = state.layers.get(id);
      return row && row.visible && row.fc ? row : null;
    };
    const fcOf = (id: string): GeoJSONFeatureCollection | null => state.layers.get(id)?.fc ?? null;

    // --- basemap: land mass east of the coastline + coast stroke ---
    const basemapOn = state.layers.get('basemap-offline')?.visible ?? true;
    const coastFc = fcOf('coastline');
    if (basemapOn && coastFc) {
      const coast = coastFc.features[0];
      if (coast && coast.geometry.type === 'LineString') {
        const pts = coast.geometry.coordinates as LonLat[];
        const first = toWorld(pts[0]);
        const last = toWorld(pts[pts.length - 1]);
        g.beginPath();
        this.tracePath(g, pts);
        // close far to the east (land side) to shade the landmass
        const eastX = Math.max(first[0], last[0]) + 45_000;
        g.lineTo(...this.wxy(eastX, last[1]));
        g.lineTo(...this.wxy(eastX, first[1]));
        g.closePath();
        g.fillStyle = pal.land;
        g.fill();
        g.strokeStyle = pal.coast;
        g.lineWidth = 1.5;
        g.stroke();
        features++;
      }
    }
    // explicit coastline layer toggle = emphasized coast stroke
    const coastRow = visible('coastline');
    if (coastRow) {
      for (const f of coastRow.fc!.features) {
        if (f.geometry.type !== 'LineString') continue;
        g.beginPath();
        this.tracePath(g, f.geometry.coordinates as LonLat[]);
        g.strokeStyle = pal.coast;
        g.lineWidth = 2.5;
        g.stroke();
        features++;
      }
    }

    // --- port boundary (dashed) ---
    const boundary = visible('port_boundary');
    if (boundary) {
      for (const f of boundary.fc!.features) {
        if (f.geometry.type !== 'Polygon') continue;
        g.beginPath();
        this.tracePath(g, f.geometry.coordinates[0] as LonLat[]);
        g.closePath();
        g.setLineDash([10, 6]);
        g.strokeStyle = pal.boundary;
        g.lineWidth = 1.2;
        g.stroke();
        g.setLineDash([]);
        features++;
        if (cam.scale > 0.02) {
          const ring = f.geometry.coordinates[0] as LonLat[];
          const [sx, sy] = this.sxy(ring[3]); // NW corner of the authored rectangle
          this.label(g, String(f.properties.name ?? 'Port Limits'), sx + 8, sy + 14, pal, 10);
        }
      }
    }

    // --- breakwaters ---
    const bw = visible('breakwaters');
    if (bw) {
      for (const f of bw.fc!.features) {
        if (f.geometry.type !== 'LineString') continue;
        g.beginPath();
        this.tracePath(g, f.geometry.coordinates as LonLat[]);
        g.strokeStyle = pal.breakwater;
        g.lineWidth = clamp(60 * cam.scale, 2.5, 9);
        g.lineCap = 'round';
        g.stroke();
        g.lineCap = 'butt';
        features++;
      }
    }

    // --- channel (dashed fairway) ---
    const channel = visible('channel');
    if (channel) {
      for (const f of channel.fc!.features) {
        if (f.geometry.type !== 'LineString') continue;
        const pts = f.geometry.coordinates as LonLat[];
        g.beginPath();
        this.tracePath(g, pts);
        g.strokeStyle = pal.channelCase;
        g.lineWidth = clamp(220 * cam.scale, 4, 34);
        g.stroke();
        g.beginPath();
        this.tracePath(g, pts);
        g.setLineDash([14, 10]);
        g.strokeStyle = pal.channel;
        g.lineWidth = 1.6;
        g.stroke();
        g.setLineDash([]);
        features++;
        this.segs.push({ entityId: 'twn-channel-main', name: String(f.properties.name ?? 'Channel'), pts });
        if (cam.scale > 0.03) {
          const [sx, sy] = this.sxy(pts[Math.floor(pts.length / 2)]);
          this.label(g, `${f.properties.name ?? 'Channel'} — ${f.properties.declared_depth_m ?? '—'} m`, sx, sy - 10, pal, 10);
        }
      }
    }

    // --- anchorages (hatched) ---
    const anch = visible('anchorages');
    if (anch) {
      const pattern = this.hatchPattern(state.dark, pal.anchorage);
      for (const f of anch.fc!.features) {
        if (f.geometry.type !== 'Polygon') continue;
        const ring = f.geometry.coordinates[0] as LonLat[];
        g.beginPath();
        this.tracePath(g, ring);
        g.closePath();
        if (pattern) {
          g.fillStyle = pattern;
          g.fill();
        }
        g.setLineDash([6, 5]);
        g.strokeStyle = pal.anchorage;
        g.lineWidth = 1.2;
        g.stroke();
        g.setLineDash([]);
        features++;
        this.registerPoly(f.properties, ring);
        if (cam.scale > 0.015) {
          const c = ringCentroid(ring);
          const [sx, sy] = this.sxy(c);
          this.label(g, String(f.properties.name ?? ''), sx, sy, pal, 10);
        }
      }
    }

    // --- quays ---
    const quays = visible('quays');
    if (quays) {
      for (const f of quays.fc!.features) {
        if (f.geometry.type !== 'Polygon') continue;
        const ring = f.geometry.coordinates[0] as LonLat[];
        g.beginPath();
        this.tracePath(g, ring);
        g.closePath();
        g.fillStyle = pal.quay;
        g.fill();
        g.strokeStyle = pal.quayEdge;
        g.lineWidth = 1;
        g.stroke();
        features++;
        this.registerPoly(f.properties, ring);
      }
    }

    // --- berths (occupancy: green available / blue occupied) ---
    const berths = visible('berths');
    if (berths) {
      for (const f of berths.fc!.features) {
        if (f.geometry.type !== 'Polygon') continue;
        const ring = f.geometry.coordinates[0] as LonLat[];
        const id = String(f.properties.entity_id ?? '');
        const occ = state.live.berthOccupancy.get(id);
        const fill = occ === undefined ? pal.neutral : occ >= 50 ? '#0972d3' : '#037f0c';
        g.beginPath();
        this.tracePath(g, ring);
        g.closePath();
        g.globalAlpha = 0.78;
        g.fillStyle = fill;
        g.fill();
        g.globalAlpha = 1;
        g.strokeStyle = pal.quayEdge;
        g.lineWidth = 1;
        g.stroke();
        features++;
        this.registerPoly(f.properties, ring);
        if (cam.scale > 0.05) {
          const c = ringCentroid(ring);
          const [sx, sy] = this.sxy(c);
          this.label(g, String(f.properties.berth_no ?? f.properties.name ?? ''), sx, sy, pal, 10);
        }
      }
    }

    // --- yard blocks (utilization choropleth) ---
    const yard = visible('yard_blocks');
    if (yard) {
      for (const f of yard.fc!.features) {
        if (f.geometry.type !== 'Polygon') continue;
        const ring = f.geometry.coordinates[0] as LonLat[];
        const id = String(f.properties.entity_id ?? '');
        g.beginPath();
        this.tracePath(g, ring);
        g.closePath();
        g.fillStyle = yardFill(state.live.yardUtilization.get(id), state.dark);
        g.fill();
        g.strokeStyle = pal.quayEdge;
        g.lineWidth = 0.6;
        g.stroke();
        features++;
        this.registerPoly(f.properties, ring);
        if (cam.scale > 0.11) {
          const c = ringCentroid(ring);
          const [sx, sy] = this.sxy(c);
          const u = state.live.yardUtilization.get(id);
          this.label(g, `${f.properties.block_code ?? ''}${u !== undefined ? ` ${u}%` : ''}`, sx, sy, pal, 9);
        }
      }
    }

    // --- gate lanes ---
    const gates = visible('gate_lanes');
    if (gates) {
      for (const f of gates.fc!.features) {
        if (f.geometry.type !== 'Polygon') continue;
        const ring = f.geometry.coordinates[0] as LonLat[];
        const id = String(f.properties.entity_id ?? '');
        const q = state.live.gateQueue.get(id);
        g.beginPath();
        this.tracePath(g, ring);
        g.closePath();
        g.fillStyle = q !== undefined && q > 60 ? 'rgba(209,50,18,0.6)' : q !== undefined && q > 25 ? 'rgba(255,153,0,0.55)' : pal.gate;
        g.fill();
        g.strokeStyle = pal.gateEdge;
        g.lineWidth = 0.8;
        g.stroke();
        features++;
        this.registerPoly(f.properties, ring);
        if (cam.scale > 0.12) {
          const c = ringCentroid(ring);
          const [sx, sy] = this.sxy(c);
          this.label(g, `${f.properties.lane_no ?? ''}${q !== undefined ? ` q${q}` : ''}`, sx, sy, pal, 9);
        }
      }
    }

    // --- corridor segments (LOS class 1–6 green→red) ---
    const corridor = visible('corridor');
    if (corridor) {
      for (const f of corridor.fc!.features) {
        if (f.geometry.type !== 'LineString') continue;
        const pts = f.geometry.coordinates as LonLat[];
        const id = String(f.properties.entity_id ?? '');
        const los = state.live.corridorLos.get(id);
        g.beginPath();
        this.tracePath(g, pts);
        g.strokeStyle = los === undefined ? pal.neutral : LOS_COLORS[clamp(Math.round(los), 1, 6) - 1];
        g.lineWidth = clamp(90 * cam.scale, 2.5, 8);
        g.lineCap = 'round';
        g.stroke();
        g.lineCap = 'butt';
        features++;
        this.segs.push({ entityId: id, name: String(f.properties.name ?? id), pts });
        if (cam.scale > 0.09) {
          const mid = pts[0] && pts[1] ? midpoint(pts[0], pts[1]) : pts[0];
          const [sx, sy] = this.sxy(mid);
          const v = state.live.corridorSpeed.get(id);
          this.label(g, `S${String(f.properties.segment_no ?? '')}${v !== undefined ? ` ${Math.round(v)} km/h` : ''}`, sx, sy - 8, pal, 9);
        }
      }
    }

    // --- OT zone overlay ---
    const ot = visible('ot_zone');
    if (ot) {
      for (const f of ot.fc!.features) {
        if (f.geometry.type !== 'Polygon') continue;
        const ring = f.geometry.coordinates[0] as LonLat[];
        g.beginPath();
        this.tracePath(g, ring);
        g.closePath();
        g.fillStyle = state.dark ? 'rgba(178,106,162,0.14)' : 'rgba(125,46,104,0.12)';
        g.fill();
        g.setLineDash([4, 4]);
        g.strokeStyle = pal.ot;
        g.lineWidth = 1.6;
        g.stroke();
        g.setLineDash([]);
        features++;
        this.registerPoly(f.properties, ring);
        if (cam.scale > 0.04) {
          const [sx, sy] = this.sxy(ring[3]);
          this.label(g, 'OT ZONE — IEC 62443', sx + 6, sy + 12, pal, 9, pal.ot);
        }
      }
    }

    // --- heatmap (gate + corridor event density from live values) ---
    if (state.heatmap) this.drawHeatmap(g, state, fcOf('gate_lanes'), fcOf('corridor'));

    // --- point markers: stations, AtoNs, cranes (grid-clustered) ---
    const points: ClusterPoint[] = [];
    const stations = visible('stations');
    if (stations) {
      for (const f of stations.fc!.features) {
        if (f.geometry.type !== 'Point') continue;
        const [wx, wy] = toWorld(f.geometry.coordinates as LonLat);
        const id = String(f.properties.entity_id ?? '');
        points.push({
          entityId: id,
          name: String(f.properties.name ?? id),
          family: 'station',
          glyph: id.startsWith('twn-tide') ? 'T' : id.startsWith('twn-aq') ? 'Q' : 'M',
          color: pal.station,
          wx,
          wy,
          detail: String(f.properties.measurement ?? ''),
        });
      }
    }
    const atons = visible('atons');
    if (atons) {
      for (const f of atons.fc!.features) {
        if (f.geometry.type !== 'Point') continue;
        const [wx, wy] = toWorld(f.geometry.coordinates as LonLat);
        const lightChar = String(f.properties.light_char ?? '');
        points.push({
          entityId: String(f.properties.entity_id ?? ''),
          name: String(f.properties.name ?? ''),
          family: 'aton',
          glyph: '',
          color: lightChar.includes('.R') ? '#d13212' : lightChar.includes('.G') ? '#037f0c' : '#d3b021',
          wx,
          wy,
          detail: lightChar,
        });
      }
    }
    if (berths) {
      for (const c of state.cranes) {
        const [wx, wy] = toWorld(c.pos);
        points.push({ entityId: c.entity_id, name: c.name, family: 'crane', glyph: '', color: pal.crane, wx, wy, detail: 'Quay crane' });
      }
    }
    this.clusters = this.buildClusters(points, 42);
    for (const cl of this.clusters) {
      if (cl.count === 1) {
        this.drawMarker(g, cl.items[0], pal, state);
      } else {
        const r = clamp(9 + Math.sqrt(cl.count) * 2.4, 11, 20);
        g.beginPath();
        g.arc(cl.sx, cl.sy, r, 0, Math.PI * 2);
        g.fillStyle = pal.cluster;
        g.globalAlpha = 0.85;
        g.fill();
        g.globalAlpha = 1;
        g.strokeStyle = '#ffffff';
        g.lineWidth = 1.4;
        g.stroke();
        g.fillStyle = '#ffffff';
        g.font = '600 10px system-ui, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(String(cl.count), cl.sx, cl.sy);
      }
    }

    // --- vessels (AIS) ---
    for (const sprite of state.vessels) {
      const [sx, sy] = this.sxy(sprite.pos);
      if (sx < -40 || sy < -40 || sx > this.w + 40 || sy > this.h + 40) continue;
      const size = clamp(7 + 210 * cam.scale * 0.06, 7, 22);
      this.vesselScreens.push({ sprite, sx, sy, r: size });
      const color = PHASE_COLORS[sprite.v.phase] ?? '#7d8998';
      const highlighted = state.highlights.has(sprite.v.vessel_id);
      const selected = state.selectedId === sprite.v.vessel_id;
      const hovered = state.hoverId === sprite.v.vessel_id;
      g.save();
      g.translate(sx, sy);
      g.rotate(((sprite.v.heading_deg ?? 0) * Math.PI) / 180);
      g.beginPath();
      g.moveTo(0, -size);
      g.lineTo(size * 0.62, size * 0.85);
      g.lineTo(0, size * 0.45);
      g.lineTo(-size * 0.62, size * 0.85);
      g.closePath();
      g.fillStyle = color;
      g.fill();
      g.strokeStyle = state.dark ? '#0b1622' : '#ffffff';
      g.lineWidth = 1.1;
      g.stroke();
      g.restore();
      if (selected || hovered || highlighted) {
        g.beginPath();
        g.arc(sx, sy, size + 5, 0, Math.PI * 2);
        g.strokeStyle = selected || hovered ? pal.select : pal.highlight;
        g.lineWidth = 2;
        g.stroke();
      }
      if (cam.scale > 0.11 && sprite.v.name) {
        this.label(g, sprite.v.name, sx + size + 4, sy - size, pal, 10);
      }
    }

    // --- selection / query highlights on geometry features ---
    if (state.highlights.size || state.selectedId || state.hoverId) {
      for (const p of this.polys) {
        const isSel = state.selectedId === p.entityId || state.hoverId === p.entityId;
        if (!state.highlights.has(p.entityId) && !isSel) continue;
        g.beginPath();
        this.tracePath(g, p.ring);
        g.closePath();
        g.strokeStyle = isSel ? pal.select : pal.highlight;
        g.lineWidth = 2.4;
        g.stroke();
      }
      for (const s of this.segs) {
        const isSel = state.selectedId === s.entityId || state.hoverId === s.entityId;
        if (!state.highlights.has(s.entityId) && !isSel) continue;
        g.beginPath();
        this.tracePath(g, s.pts);
        g.strokeStyle = isSel ? pal.select : pal.highlight;
        g.lineWidth = clamp(90 * cam.scale, 2.5, 8) + 3;
        g.globalAlpha = 0.55;
        g.stroke();
        g.globalAlpha = 1;
      }
      for (const cl of this.clusters) {
        for (const it of cl.items) {
          const isSel = state.selectedId === it.entityId || state.hoverId === it.entityId;
          if (!state.highlights.has(it.entityId) && !isSel) continue;
          const [sx, sy] = this.wxy(it.wx, it.wy);
          g.beginPath();
          g.arc(sx, sy, 11, 0, Math.PI * 2);
          g.strokeStyle = isSel ? pal.select : pal.highlight;
          g.lineWidth = 2;
          g.stroke();
        }
      }
    }

    // --- tool overlays ---
    this.drawTools(g, state, pal);

    return { features, clusters: this.clusters.length, vessels: state.vessels.length };
  }

  // ---------- hit-testing ----------

  pick(state: RenderState, px: number, py: number): PickResult | null {
    // vessels first
    let best: { d: number; r: PickResult } | null = null;
    for (const v of this.vesselScreens) {
      const d = Math.hypot(v.sx - px, v.sy - py);
      if (d <= Math.max(10, v.r + 3) && (!best || d < best.d)) {
        best = {
          d,
          r: { kind: 'vessel', entityId: v.sprite.v.vessel_id, name: v.sprite.v.name ?? v.sprite.v.vessel_id, lonlat: v.sprite.pos },
        };
      }
    }
    if (best) return best.r;

    // clusters / single point markers
    for (const cl of this.clusters) {
      const d = Math.hypot(cl.sx - px, cl.sy - py);
      const r = cl.count === 1 ? 11 : clamp(9 + Math.sqrt(cl.count) * 2.4, 11, 20);
      if (d <= r) {
        if (cl.count === 1) {
          const it = cl.items[0];
          return { kind: 'entity', entityId: it.entityId, name: it.name, detail: it.detail, lonlat: toLonLat(it.wx, it.wy) };
        }
        return {
          kind: 'cluster',
          count: cl.count,
          name: `${cl.count} assets`,
          lonlat: this.screenToLonLat(cl.sx, cl.sy),
          memberBounds: cl.bounds,
        };
      }
    }

    // line features (corridor segments, channel)
    const lonlat = this.screenToLonLat(px, py);
    const tolM = 8 / this.cam.scale;
    for (const s of this.segs) {
      if (distToPolylineM(lonlat, s.pts) <= Math.max(tolM, 50)) {
        return { kind: 'entity', entityId: s.entityId, name: s.name, lonlat };
      }
    }

    // polygons, topmost registered last → iterate in reverse
    for (let i = this.polys.length - 1; i >= 0; i--) {
      const p = this.polys[i];
      if (pointInRing(lonlat, p.ring)) {
        return { kind: 'entity', entityId: p.entityId, name: p.name, lonlat: toLonLat(p.cx, p.cy) };
      }
    }
    return null;
  }

  // ---------- internals ----------

  private wxy(wx: number, wy: number): [number, number] {
    return [(wx - this.cam.x) * this.cam.scale + this.w / 2, this.h / 2 - (wy - this.cam.y) * this.cam.scale];
  }

  private tracePath(g: CanvasRenderingContext2D, pts: LonLat[]): void {
    pts.forEach((p, i) => {
      const [sx, sy] = this.sxy(p);
      if (i === 0) g.moveTo(sx, sy);
      else g.lineTo(sx, sy);
    });
  }

  private registerPoly(props: Record<string, unknown>, ring: LonLat[]): void {
    const id = props.entity_id;
    if (typeof id !== 'string' || !id) return;
    const c = ringCentroid(ring);
    const [wx, wy] = toWorld(c);
    this.polys.push({ entityId: id, name: String(props.name ?? id), ring, cx: wx, cy: wy });
  }

  private label(
    g: CanvasRenderingContext2D,
    text: string,
    sx: number,
    sy: number,
    pal: Palette,
    size: number,
    color?: string,
  ): void {
    if (!text) return;
    g.font = `600 ${size}px system-ui, -apple-system, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 3;
    g.strokeStyle = pal.labelHalo;
    g.strokeText(text, sx, sy);
    g.fillStyle = color ?? pal.label;
    g.fillText(text, sx, sy);
  }

  private hatchPattern(dark: boolean, color: string): CanvasPattern | null {
    if (this.hatch && this.hatchDark === dark) return this.hatch;
    const off = document.createElement('canvas');
    off.width = 8;
    off.height = 8;
    const og = off.getContext('2d');
    if (!og) return null;
    og.strokeStyle = color;
    og.globalAlpha = 0.5;
    og.lineWidth = 1;
    og.beginPath();
    og.moveTo(-2, 6);
    og.lineTo(6, -2);
    og.moveTo(2, 10);
    og.lineTo(10, 2);
    og.stroke();
    this.hatch = this.ctx.createPattern(off, 'repeat');
    this.hatchDark = dark;
    return this.hatch;
  }

  private buildClusters(points: ClusterPoint[], cellPx: number): Cluster[] {
    const map = new Map<string, Cluster>();
    for (const p of points) {
      const [sx, sy] = this.wxy(p.wx, p.wy);
      if (sx < -60 || sy < -60 || sx > this.w + 60 || sy > this.h + 60) continue;
      const key = `${Math.floor(sx / cellPx)}:${Math.floor(sy / cellPx)}`;
      const cl = map.get(key);
      if (cl) {
        cl.items.push(p);
        cl.count++;
        cl.sx += (sx - cl.sx) / cl.count;
        cl.sy += (sy - cl.sy) / cl.count;
        cl.bounds = [
          Math.min(cl.bounds[0], p.wx),
          Math.min(cl.bounds[1], p.wy),
          Math.max(cl.bounds[2], p.wx),
          Math.max(cl.bounds[3], p.wy),
        ];
      } else {
        map.set(key, { sx, sy, count: 1, items: [p], bounds: [p.wx, p.wy, p.wx, p.wy] });
      }
    }
    return [...map.values()];
  }

  private drawMarker(g: CanvasRenderingContext2D, p: ClusterPoint, pal: Palette, state: RenderState): void {
    const [sx, sy] = this.wxy(p.wx, p.wy);
    if (p.family === 'aton') {
      g.save();
      g.translate(sx, sy);
      g.rotate(Math.PI / 4);
      g.fillStyle = p.color;
      g.fillRect(-3.4, -3.4, 6.8, 6.8);
      g.strokeStyle = state.dark ? '#0b1622' : '#ffffff';
      g.lineWidth = 1;
      g.strokeRect(-3.4, -3.4, 6.8, 6.8);
      g.restore();
      return;
    }
    if (p.family === 'crane') {
      g.fillStyle = p.color;
      g.fillRect(sx - 4, sy - 4, 8, 8);
      g.strokeStyle = state.dark ? '#0b1622' : '#ffffff';
      g.lineWidth = 1;
      g.strokeRect(sx - 4, sy - 4, 8, 8);
      if (this.cam.scale > 0.16) this.label(g, p.name, sx, sy - 10, pal, 9);
      return;
    }
    // station
    g.beginPath();
    g.arc(sx, sy, 6.5, 0, Math.PI * 2);
    g.fillStyle = p.color;
    g.fill();
    g.strokeStyle = '#ffffff';
    g.lineWidth = 1.3;
    g.stroke();
    g.fillStyle = '#ffffff';
    g.font = '700 8px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(p.glyph, sx, sy + 0.5);
    if (this.cam.scale > 0.09) this.label(g, p.name, sx, sy - 12, pal, 9);
  }

  private drawHeatmap(
    g: CanvasRenderingContext2D,
    state: RenderState,
    gatesFc: GeoJSONFeatureCollection | null,
    corridorFc: GeoJSONFeatureCollection | null,
  ): void {
    g.save();
    g.globalCompositeOperation = 'lighter';
    const blob = (lonlat: LonLat, intensity: number, radiusM: number): void => {
      const [sx, sy] = this.sxy(lonlat);
      const r = Math.max(10, radiusM * this.cam.scale);
      if (sx < -r || sy < -r || sx > this.w + r || sy > this.h + r) return;
      const grad = g.createRadialGradient(sx, sy, 0, sx, sy, r);
      const a = clamp(intensity, 0.06, 0.85);
      grad.addColorStop(0, `rgba(255,120,0,${a})`);
      grad.addColorStop(0.55, `rgba(230,60,20,${a * 0.4})`);
      grad.addColorStop(1, 'rgba(230,60,20,0)');
      g.fillStyle = grad;
      g.beginPath();
      g.arc(sx, sy, r, 0, Math.PI * 2);
      g.fill();
    };
    if (gatesFc) {
      for (const f of gatesFc.features) {
        if (f.geometry.type !== 'Polygon') continue;
        const id = String(f.properties.entity_id ?? '');
        const q = state.live.gateQueue.get(id) ?? 0;
        blob(ringCentroid(f.geometry.coordinates[0] as LonLat[]), q / 90, 420);
      }
    }
    if (corridorFc) {
      for (const f of corridorFc.features) {
        if (f.geometry.type !== 'LineString') continue;
        const id = String(f.properties.entity_id ?? '');
        const flow = state.live.corridorFlow.get(id) ?? 0;
        const pts = f.geometry.coordinates as LonLat[];
        if (pts.length >= 2) blob(midpoint(pts[0], pts[1]), flow / 1100, 620);
      }
    }
    g.restore();
  }

  private drawTools(g: CanvasRenderingContext2D, state: RenderState, pal: Palette): void {
    // measure polyline
    if (state.measurePts.length) {
      const pts = state.measureCursor ? [...state.measurePts, state.measureCursor] : state.measurePts;
      g.beginPath();
      this.tracePath(g, pts);
      g.strokeStyle = pal.measure;
      g.lineWidth = 2;
      g.setLineDash([7, 5]);
      g.stroke();
      g.setLineDash([]);
      let cum = 0;
      pts.forEach((p, i) => {
        const [sx, sy] = this.sxy(p);
        g.beginPath();
        g.arc(sx, sy, 3.4, 0, Math.PI * 2);
        g.fillStyle = pal.measure;
        g.fill();
        g.strokeStyle = '#ffffff';
        g.lineWidth = 1;
        g.stroke();
        if (i > 0) {
          cum += distM(pts[i - 1], p);
          this.label(g, fmtDistance(cum), sx + 8, sy - 10, pal, 10, pal.measure);
        }
      });
    }
    // polygon draft
    if (state.polygonPts.length) {
      const pts = state.polygonCursor ? [...state.polygonPts, state.polygonCursor] : state.polygonPts;
      g.beginPath();
      this.tracePath(g, pts);
      if (pts.length > 2) g.closePath();
      g.fillStyle = state.dark ? 'rgba(255,153,0,0.10)' : 'rgba(224,121,65,0.12)';
      g.fill();
      g.strokeStyle = pal.highlight;
      g.lineWidth = 1.8;
      g.setLineDash([6, 4]);
      g.stroke();
      g.setLineDash([]);
      for (const p of state.polygonPts) {
        const [sx, sy] = this.sxy(p);
        g.beginPath();
        g.arc(sx, sy, 3.2, 0, Math.PI * 2);
        g.fillStyle = pal.highlight;
        g.fill();
      }
    }
    // radius probe
    if (state.radiusProbe) {
      const { center, radiusM } = state.radiusProbe;
      const [sx, sy] = this.sxy(center);
      const r = radiusM * this.cam.scale;
      g.beginPath();
      g.arc(sx, sy, r, 0, Math.PI * 2);
      g.fillStyle = state.dark ? 'rgba(46,165,151,0.08)' : 'rgba(13,125,135,0.08)';
      g.fill();
      g.setLineDash([8, 6]);
      g.strokeStyle = pal.measure;
      g.lineWidth = 1.8;
      g.stroke();
      g.setLineDash([]);
      g.beginPath();
      g.arc(sx, sy, 3, 0, Math.PI * 2);
      g.fillStyle = pal.measure;
      g.fill();
      this.label(g, fmtDistance(radiusM), sx, sy - r - 10, pal, 10, pal.measure);
    }
  }
}

// ---------------- pure helpers ----------------

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function ringCentroid(ring: LonLat[]): LonLat {
  const n = Math.max(1, ring.length - 1); // authored rings repeat the first point
  let lon = 0;
  let lat = 0;
  for (let i = 0; i < n; i++) {
    lon += ring[i][0];
    lat += ring[i][1];
  }
  return [lon / n, lat / n];
}

function midpoint(a: LonLat, b: LonLat): LonLat {
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

function pointInRing(p: LonLat, ring: LonLat[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function distToPolylineM(p: LonLat, pts: LonLat[]): number {
  const [px, py] = toWorld(p);
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = toWorld(pts[i]);
    const [bx, by] = toWorld(pts[i + 1]);
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : clamp(((px - ax) * dx + (py - ay) * dy) / len2, 0, 1);
    best = Math.min(best, Math.hypot(px - (ax + dx * t), py - (ay + dy * t)));
  }
  return best;
}

export function fmtDistance(m: number): string {
  if (m >= 1000) return `${(m / 1000).toLocaleString('en-IN', { maximumFractionDigits: 2 })} km`;
  return `${Math.round(m).toLocaleString('en-IN')} m`;
}

/** Round-number scale bar for the status strip: returns {metres, px}. */
export function scaleBarFor(metresPerPx: number, targetPx = 110): { metres: number; px: number } {
  const raw = metresPerPx * targetPx;
  const pow = Math.pow(10, Math.floor(Math.log10(Math.max(1, raw))));
  const nice = [1, 2, 5, 10].map((k) => k * pow).reduce((a, b) => (Math.abs(b - raw) < Math.abs(a - raw) ? b : a));
  return { metres: nice, px: nice / metresPerPx };
}

/** Circle polygon (lon/lat ring) for spatial queries centred on a point. */
export function circlePolygon(center: LonLat, radiusM: number, steps = 36): [number, number][] {
  const [cx, cy] = toWorld(center);
  const out: [number, number][] = [];
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    out.push(toLonLat(cx + Math.cos(a) * radiusM, cy + Math.sin(a) * radiusM));
  }
  return out;
}
