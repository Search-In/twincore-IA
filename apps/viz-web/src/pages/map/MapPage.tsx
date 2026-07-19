/**
 * Map Workspace (§9.2 2D MapView, §8.2 spatial analytics; D1-1 / D1-2;
 * FR-FUS-001 layer registry, FR-FUS-010 in-map spatial tools).
 *
 * Flagship 2D spatial console on the offline Canvas-2D engine (./engine.ts —
 * ArcGIS Maps SDK is the deployment-profile engine per ADR; the demo runs
 * offline per §23.2). Layer tree from GET /api/v1/layers with per-layer
 * DATA_MODE badges; live entity states from WS channels `telemetry-slow` and
 * `ais`; every spatial tool is also callable via POST /api/v1/graph/query.
 */

import { useEffect, useRef, useState } from 'react';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ButtonDropdown from '@cloudscape-design/components/button-dropdown';
import Checkbox from '@cloudscape-design/components/checkbox';
import ExpandableSection from '@cloudscape-design/components/expandable-section';
import Flashbar from '@cloudscape-design/components/flashbar';
import type { FlashbarProps } from '@cloudscape-design/components/flashbar';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import Modal from '@cloudscape-design/components/modal';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Spinner from '@cloudscape-design/components/spinner';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import { useNavigate } from 'react-router-dom';
import { create } from 'zustand';
import type { Entity, GeoJSONFeatureCollection, LayerDef } from '@twincore/shared';
import { api } from '../../api/client';
import { liveBus, usePlatformClock } from '../../state/live';
import { useSelection, useSession } from '../../state/session';
import type { AisVessel, DataMode, LivePoint } from '../../state/types';
import {
  circlePolygon, distM, fmtDistance, scaleBarFor, toWorld,
  MapEngine, LOS_COLORS, PHASE_COLORS, yardFill,
  type LayerRow, type LonLat, type RenderState, type ToolId,
} from './engine';

const VP_KEY = 'twincore-map-viewpoints';
const AIS_LERP_MS = 1900; // ais frames arrive every 2 s; lerp just under

interface Viewpoint {
  name: string;
  x: number;
  y: number;
  scale: number;
  saved_at: string;
}

/** High-frequency status/tooltip state kept out of the page component tree. */
interface MapStatusState {
  lon: number;
  lat: number;
  scaleMetres: number;
  scalePx: number;
  features: number;
  clusters: number;
  vessels: number;
  measureTotalM: number;
  tooltip: { x: number; y: number; title: string; sub?: string } | null;
}
const useMapStatus = create<MapStatusState>(() => ({
  lon: 72.36, lat: 17.98, scaleMetres: 0, scalePx: 0,
  features: 0, clusters: 0, vessels: 0, measureTotalM: 0, tooltip: null,
}));

const MODE_BADGE: Record<DataMode, 'green' | 'blue' | 'severity-medium'> = {
  LIVE: 'green', CACHED: 'blue', SIMULATED: 'severity-medium',
};

const KIND_LABEL: Record<string, string> = {
  basemap: 'Basemap', operational: 'Operational', engineering: 'Engineering (BIM/CAD)', reality: 'Reality',
};

function emptyRenderState(dark: boolean): RenderState {
  return {
    dark,
    layers: new Map(),
    live: {
      berthOccupancy: new Map(), yardUtilization: new Map(), gateQueue: new Map(),
      corridorSpeed: new Map(), corridorLos: new Map(), corridorFlow: new Map(),
    },
    vessels: [], cranes: [],
    selectedId: null, hoverId: null, highlights: new Set(),
    measurePts: [], measureCursor: null, polygonPts: [], polygonCursor: null,
    radiusProbe: null, heatmap: false, activeTool: 'none',
  };
}

export default function MapPage(): JSX.Element {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<MapEngine | null>(null);
  const stateRef = useRef<RenderState>(emptyRenderState(true));
  const dirtyRef = useRef(true);
  const animUntilRef = useRef(0);
  const vesselAnimRef = useRef(new Map<string, { from: LonLat; to: LonLat; t0: number; v: AisVessel }>());
  const latestRef = useRef(new Map<string, Map<string, LivePoint>>());
  const fittedRef = useRef(false);
  const toolRef = useRef<ToolId>('none');
  const radiusRef = useRef(500);

  const [layerRows, setLayerRows] = useState<LayerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(true);
  const [tool, setTool] = useState<ToolId>('none');
  const [radiusM, setRadiusM] = useState('500');
  const [heatmap, setHeatmap] = useState(false);
  const [flash, setFlash] = useState<FlashbarProps.MessageDefinition[]>([]);
  const [busyQuery, setBusyQuery] = useState(false);
  const [viewpoints, setViewpoints] = useState<Viewpoint[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(VP_KEY) ?? '[]') as Viewpoint[];
    } catch {
      return [];
    }
  });
  const [vpModal, setVpModal] = useState(false);
  const [vpName, setVpName] = useState('');

  const dark = useSession((s) => s.dark);
  const select = useSelection((s) => s.select);
  const selectedEntity = useSelection((s) => s.selectedEntity);
  const navigate = useNavigate();

  const markDirty = (): void => {
    dirtyRef.current = true;
  };

  // ---------- flash helper ----------
  const flashSeq = useRef(0);
  function pushFlash(type: 'success' | 'error' | 'info', content: string): void {
    const id = `f-${++flashSeq.current}`;
    setFlash((cur) => [
      { id, type, content, dismissible: true, onDismiss: () => setFlash((c) => c.filter((m) => m.id !== id)) },
      ...cur.slice(0, 2),
    ]);
  }

  // ---------- spatial queries (FR-FUS-010 — same contract as the API) ----------
  async function runNearQuery(entityId: string, name: string | undefined, radius: number): Promise<void> {
    setBusyQuery(true);
    try {
      const r = await api.post<{ nodes: { entity_id: string }[]; count: number }>('/api/v1/graph/query', {
        language: 'path-dsl',
        near: { entity_id: entityId, radius_m: radius },
      });
      stateRef.current.highlights = new Set(r.nodes.map((n) => n.entity_id));
      pushFlash('success', `${r.count} entities within ${fmtDistance(radius)} of ${name ?? entityId} — highlighted. API: POST /api/v1/graph/query near{entity_id, radius_m}.`);
    } catch (e) {
      pushFlash('error', `Radius query failed — ${(e as Error).message}`);
    } finally {
      setBusyQuery(false);
      markDirty();
    }
  }

  async function runSpatialQuery(polygon: [number, number][], what: string): Promise<void> {
    setBusyQuery(true);
    try {
      const r = await api.post<{ nodes: { entity_id: string }[]; count: number }>('/api/v1/graph/query', {
        language: 'path-dsl',
        spatial: { polygon },
      });
      stateRef.current.highlights = new Set(r.nodes.map((n) => n.entity_id));
      pushFlash('success', `${r.count} entities ${what} — highlighted. API: POST /api/v1/graph/query spatial{polygon}.`);
    } catch (e) {
      pushFlash('error', `Spatial query failed — ${(e as Error).message}`);
    } finally {
      setBusyQuery(false);
      markDirty();
    }
  }

  // ---------- pointer handlers (kept in refs so the engine binds once) ----------
  const clickRef = useRef<(px: number, py: number) => void>(() => undefined);
  const dblRef = useRef<(px: number, py: number) => void>(() => undefined);
  const hoverRef = useRef<(px: number, py: number) => void>(() => undefined);

  clickRef.current = (px, py) => {
    const engine = engineRef.current;
    if (!engine) return;
    const st = stateRef.current;
    const lonlat = engine.screenToLonLat(px, py);
    const activeTool = toolRef.current;

    if (activeTool === 'measure') {
      st.measurePts.push(lonlat);
      useMapStatus.setState({ measureTotalM: totalDistance(st.measurePts) });
      markDirty();
      return;
    }
    if (activeTool === 'polygon') {
      st.polygonPts.push(lonlat);
      markDirty();
      return;
    }
    if (activeTool === 'radius') {
      const picked = engine.pick(st, px, py);
      const radius = radiusRef.current;
      if (picked && picked.kind !== 'cluster' && picked.entityId) {
        st.radiusProbe = { center: picked.lonlat, radiusM: radius };
        void runNearQuery(picked.entityId, picked.name, radius);
      } else {
        st.radiusProbe = { center: lonlat, radiusM: radius };
        void runSpatialQuery(circlePolygon(lonlat, radius), `within ${fmtDistance(radius)} of dropped point`);
      }
      markDirty();
      return;
    }

    const picked = engine.pick(st, px, py);
    if (!picked) return;
    if (picked.kind === 'cluster' && picked.memberBounds) {
      const [minX, minY, maxX, maxY] = picked.memberBounds;
      engine.fitWorldBounds([minX - 250, minY - 250, maxX + 250, maxY + 250], 80);
      markDirty();
      return;
    }
    if (picked.entityId) select(picked.entityId); // opens the universal twin card
  };

  dblRef.current = () => {
    const st = stateRef.current;
    if (toolRef.current === 'measure') {
      st.measurePts = dedupeTail(st.measurePts);
      st.measureCursor = null;
      useMapStatus.setState({ measureTotalM: totalDistance(st.measurePts) });
      setTool('none');
      markDirty();
      return;
    }
    if (toolRef.current === 'polygon') {
      st.polygonPts = dedupeTail(st.polygonPts);
      st.polygonCursor = null;
      if (st.polygonPts.length >= 3) {
        void runSpatialQuery(st.polygonPts as [number, number][], 'inside drawn polygon');
      } else {
        st.polygonPts = [];
      }
      setTool('none');
      markDirty();
    }
  };

  hoverRef.current = (px, py) => {
    const engine = engineRef.current;
    if (!engine) return;
    const st = stateRef.current;
    const lonlat = engine.screenToLonLat(px, py);
    useMapStatus.setState({ lon: lonlat[0], lat: lonlat[1] });

    const activeTool = toolRef.current;
    if (activeTool === 'measure' && st.measurePts.length) {
      st.measureCursor = lonlat;
      useMapStatus.setState({ measureTotalM: totalDistance([...st.measurePts, lonlat]) });
      markDirty();
    }
    if (activeTool === 'polygon' && st.polygonPts.length) {
      st.polygonCursor = lonlat;
      markDirty();
    }

    const canvas = canvasRef.current;
    if (activeTool !== 'none') {
      if (canvas) canvas.style.cursor = 'crosshair';
      useMapStatus.setState({ tooltip: null });
      if (st.hoverId) {
        st.hoverId = null;
        markDirty();
      }
      return;
    }
    const picked = engine.pick(st, px, py);
    const nextHover = picked?.kind === 'cluster' ? null : picked?.entityId ?? null;
    if (nextHover !== st.hoverId) {
      st.hoverId = nextHover;
      markDirty();
    }
    if (canvas) canvas.style.cursor = picked ? 'pointer' : 'grab';
    if (picked) {
      useMapStatus.setState({
        tooltip: {
          x: px,
          y: py,
          title: picked.kind === 'cluster' ? `${picked.count} assets` : picked.name ?? picked.entityId ?? '',
          sub: picked.kind === 'cluster' ? 'Click to zoom in' : liveDetailFor(picked.entityId ?? '', stateRef.current, latestRef.current) ?? picked.detail,
        },
      });
    } else {
      useMapStatus.setState({ tooltip: null });
    }
  };

  // ---------- engine boot + render loop ----------
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const engine = new MapEngine(canvas);
    engineRef.current = engine;
    stateRef.current.dark = useSession.getState().dark;

    const updateScale = (): void => {
      const { metres, px } = scaleBarFor(engine.metresPerPixel());
      useMapStatus.setState({ scaleMetres: metres, scalePx: px });
    };
    engine.onViewChange = () => {
      markDirty();
      updateScale();
    };
    engine.onClick = (px, py) => clickRef.current(px, py);
    engine.onDblClick = (px, py) => dblRef.current(px, py);
    engine.onHover = (px, py) => hoverRef.current(px, py);

    const ro = new ResizeObserver(() => {
      const r = wrap.getBoundingClientRect();
      engine.setSize(Math.max(1, r.width), Math.max(1, r.height), window.devicePixelRatio || 1);
      markDirty();
      updateScale();
    });
    ro.observe(wrap);
    const r0 = wrap.getBoundingClientRect();
    engine.setSize(Math.max(1, r0.width), Math.max(1, r0.height), window.devicePixelRatio || 1);
    engine.fitHome();
    updateScale();

    let raf = 0;
    const loop = (): void => {
      raf = requestAnimationFrame(loop);
      const now = performance.now();
      const animating = now < animUntilRef.current;
      if (!dirtyRef.current && !animating) return; // FPS discipline: redraw only on change / vessel motion
      dirtyRef.current = false;
      const st = stateRef.current;
      st.vessels = [...vesselAnimRef.current.values()].map((a) => {
        const k = Math.min(1, (now - a.t0) / AIS_LERP_MS);
        return { v: a.v, pos: [a.from[0] + (a.to[0] - a.from[0]) * k, a.from[1] + (a.to[1] - a.from[1]) * k] as LonLat };
      });
      const stats = engine.render(st);
      const cur = useMapStatus.getState();
      if (cur.features !== stats.features || cur.clusters !== stats.clusters) {
        useMapStatus.setState({ features: stats.features, clusters: stats.clusters });
      }
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      engineRef.current = null;
    };
  }, []);

  // ---------- layer registry + payloads (FR-FUS-001) ----------
  useEffect(() => {
    let dead = false;
    (async () => {
      try {
        const reg = await api.get<{ items: LayerDef[] }>('/api/v1/layers');
        if (dead) return;
        const rows: LayerRow[] = reg.items.map((def) => ({ def, visible: def.visible_default, fc: null }));
        setLayerRows(rows);
        stateRef.current.layers = new Map(rows.map((row) => [row.def.layer_id, row]));
        setLoading(false);
        await Promise.all(
          rows.map(async (row) => {
            try {
              row.fc = await api.get<GeoJSONFeatureCollection>(`/api/v1/layers/${row.def.layer_id}/geojson`);
            } catch {
              row.fc = null; // basemap / engineering / reality layers carry no 2D vector payload
            }
          }),
        );
        if (dead) return;
        setLayerRows([...rows]);
        stateRef.current.layers = new Map(rows.map((row) => [row.def.layer_id, row]));
        const pb = rows.find((row) => row.def.layer_id === 'port_boundary')?.fc;
        const ring = pb?.features[0]?.geometry.type === 'Polygon' ? (pb.features[0].geometry.coordinates[0] as LonLat[]) : null;
        if (ring && engineRef.current) {
          let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
          for (const p of ring) {
            const [wx, wy] = toWorld(p);
            minX = Math.min(minX, wx); minY = Math.min(minY, wy);
            maxX = Math.max(maxX, wx); maxY = Math.max(maxY, wy);
          }
          engineRef.current.setHomeBounds([minX, minY, maxX, maxY]);
          if (!fittedRef.current) {
            engineRef.current.fitHome();
            fittedRef.current = true;
          }
        }
        markDirty();
        void prefetchLive(rows);
      } catch (e) {
        if (!dead) {
          setLoadError((e as Error).message);
          setLoading(false);
        }
      }
    })();
    // quay cranes are point entities (not a registry layer) — drawn with the berth layer
    api
      .get<{ items: Entity[] }>('/api/v1/entities?type=port.QuayCrane')
      .then((r) => {
        stateRef.current.cranes = r.items
          .filter((e) => e.geometry?.kind === 'point')
          .map((e) => ({ entity_id: e.entity_id, name: e.display_name, pos: (e.geometry as { coordinates: LonLat }).coordinates }));
        markDirty();
      })
      .catch(() => undefined);
    return () => {
      dead = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** First paint of occupancy/LOS colours without waiting for the 10 s slow tick. */
  async function prefetchLive(rows: LayerRow[]): Promise<void> {
    const st = stateRef.current;
    const idsOf = (layerId: string): string[] =>
      rows
        .find((row) => row.def.layer_id === layerId)
        ?.fc?.features.map((f) => String(f.properties.entity_id ?? ''))
        .filter(Boolean) ?? [];
    const fetchInto = (entity: string, channel: string, into: Map<string, number>): Promise<void> =>
      api
        .get<LivePoint>(`/api/v1/telemetry/latest?entity=${entity}&channel=${channel}`)
        .then((p) => {
          into.set(entity, Number(p.value));
        })
        .catch(() => undefined);
    await Promise.all([
      ...idsOf('berths').map((id) => fetchInto(id, 'occupancy', st.live.berthOccupancy)),
      ...idsOf('gate_lanes').map((id) => fetchInto(id, 'queue_len', st.live.gateQueue)),
      ...idsOf('corridor').flatMap((id) => [
        fetchInto(id, 'los_class', st.live.corridorLos),
        fetchInto(id, 'avg_speed', st.live.corridorSpeed),
      ]),
    ]);
    markDirty();
  }

  // ---------- live channels: telemetry-slow (entity states) + ais (vessels) ----------
  useEffect(() => {
    const st = stateRef.current;
    const offSlow = liveBus.on('telemetry-slow', (payload) => {
      const pts = (payload as { points?: LivePoint[] }).points ?? [];
      for (const p of pts) {
        const v = typeof p.value === 'number' ? p.value : Number(p.value);
        if (Number.isNaN(v)) continue;
        if (p.channel === 'occupancy') st.live.berthOccupancy.set(p.entity_id, v);
        else if (p.channel === 'utilization') st.live.yardUtilization.set(p.entity_id, v);
        else if (p.channel === 'queue_len') st.live.gateQueue.set(p.entity_id, v);
        else if (p.channel === 'avg_speed') st.live.corridorSpeed.set(p.entity_id, v);
        else if (p.channel === 'los_class') st.live.corridorLos.set(p.entity_id, v);
        else if (p.channel === 'flow') st.live.corridorFlow.set(p.entity_id, v);
      }
      markDirty();
    });
    const offFast = liveBus.on('telemetry', (payload) => {
      const pts = (payload as { points?: LivePoint[] }).points ?? [];
      for (const p of pts) {
        let m = latestRef.current.get(p.entity_id);
        if (!m) {
          m = new Map();
          latestRef.current.set(p.entity_id, m);
        }
        m.set(p.channel, p);
      }
    });
    const offAis = liveBus.on('ais', (payload) => {
      const vs = (payload as { vessels?: AisVessel[] }).vessels ?? [];
      const anim = vesselAnimRef.current;
      const now = performance.now();
      const seen = new Set<string>();
      for (const v of vs) {
        seen.add(v.vessel_id);
        const prev = anim.get(v.vessel_id);
        let from: LonLat = v.pos;
        if (prev) {
          const k = Math.min(1, (now - prev.t0) / AIS_LERP_MS);
          from = [prev.from[0] + (prev.to[0] - prev.from[0]) * k, prev.from[1] + (prev.to[1] - prev.from[1]) * k];
        }
        anim.set(v.vessel_id, { from, to: v.pos, t0: now, v });
      }
      for (const k of [...anim.keys()]) if (!seen.has(k)) anim.delete(k);
      animUntilRef.current = now + AIS_LERP_MS + 120;
      if (useMapStatus.getState().vessels !== vs.length) useMapStatus.setState({ vessels: vs.length });
      markDirty();
    });
    return () => {
      offSlow();
      offFast();
      offAis();
    };
  }, []);

  // ---------- cross-cutting state sync ----------
  useEffect(() => {
    stateRef.current.selectedId = selectedEntity;
    markDirty();
  }, [selectedEntity]);
  useEffect(() => {
    stateRef.current.dark = dark;
    markDirty();
  }, [dark]);
  useEffect(() => {
    toolRef.current = tool;
    stateRef.current.activeTool = tool;
    markDirty();
  }, [tool]);
  useEffect(() => {
    const r = parseInt(radiusM, 10);
    radiusRef.current = Number.isFinite(r) && r > 0 ? Math.min(r, 50_000) : 500;
  }, [radiusM]);
  useEffect(() => {
    stateRef.current.heatmap = heatmap;
    markDirty();
  }, [heatmap]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      const st = stateRef.current;
      st.measureCursor = null;
      st.polygonPts = [];
      st.polygonCursor = null;
      setTool('none');
      markDirty();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ---------- tool actions ----------
  function activateTool(next: ToolId): void {
    const st = stateRef.current;
    if (next !== 'measure') {
      st.measureCursor = null;
    }
    if (next !== 'polygon') {
      st.polygonPts = [];
      st.polygonCursor = null;
    }
    if (next === 'measure') {
      st.measurePts = [];
      useMapStatus.setState({ measureTotalM: 0 });
    }
    setTool((cur) => (cur === next ? 'none' : next));
    markDirty();
  }

  function clearOverlays(): void {
    const st = stateRef.current;
    st.measurePts = [];
    st.measureCursor = null;
    st.polygonPts = [];
    st.polygonCursor = null;
    st.radiusProbe = null;
    st.highlights = new Set();
    useMapStatus.setState({ measureTotalM: 0 });
    setTool('none');
    markDirty();
  }

  function toggleLayer(layerId: string, visible: boolean): void {
    setLayerRows((rows) => {
      const next = rows.map((row) => (row.def.layer_id === layerId ? { ...row, visible } : row));
      stateRef.current.layers = new Map(next.map((row) => [row.def.layer_id, row]));
      return next;
    });
    markDirty();
  }

  // ---------- viewpoints (bookmarkable camera states) ----------
  function persistViewpoints(next: Viewpoint[]): void {
    setViewpoints(next);
    try {
      localStorage.setItem(VP_KEY, JSON.stringify(next));
    } catch {
      /* storage full/blocked — viewpoints stay session-local */
    }
  }
  function saveViewpoint(): void {
    const engine = engineRef.current;
    if (!engine || !vpName.trim()) return;
    const cam = engine.getCamera();
    persistViewpoints([...viewpoints, { name: vpName.trim(), ...cam, saved_at: new Date().toISOString() }]);
    setVpName('');
    setVpModal(false);
  }

  const grouped = (['basemap', 'operational', 'engineering', 'reality'] as const).map((kind) => ({
    kind,
    rows: layerRows.filter((row) => row.def.kind === kind),
  }));

  const surfaceBg = dark ? 'rgba(15,20,26,0.92)' : 'rgba(255,255,255,0.95)';
  const surfaceBorder = dark ? '1px solid rgba(105,122,140,0.4)' : '1px solid rgba(125,137,152,0.4)';

  return (
    <div className="twc-canvas-page" ref={wrapRef}>
      <canvas ref={canvasRef} style={{ position: 'absolute', inset: 0, cursor: 'grab' }} />

      {/* loading / error / empty states */}
      {loading ? (
        <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>
          <SpaceBetween size="xs" alignItems="center">
            <Spinner size="large" />
            <Box color="text-body-secondary">Loading layer registry from /api/v1/layers…</Box>
          </SpaceBetween>
        </div>
      ) : null}
      {loadError ? (
        <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>
          <SpaceBetween size="s" alignItems="center">
            <StatusIndicator type="error">Layer registry unavailable — {loadError}</StatusIndicator>
            <Button onClick={() => window.location.reload()}>Retry</Button>
          </SpaceBetween>
        </div>
      ) : null}
      {!loading && !loadError && layerRows.length === 0 ? (
        <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>
          <Box textAlign="center" color="text-body-secondary">
            <Box variant="strong">No spatial layers registered</Box>
            <Box padding={{ top: 'xs' }}>Register GIS layers in the Fuse module, or instantiate the Port Accelerator Pack to seed the Sagarpur demo world.</Box>
          </Box>
        </div>
      ) : null}

      {/* flash results */}
      <div style={{ position: 'absolute', top: 8, left: '50%', transform: 'translateX(-50%)', width: 'min(620px, 82%)', zIndex: 30 }}>
        <Flashbar items={flash} />
      </div>

      {/* layer tree (left panel) */}
      {panelOpen ? (
        <div
          style={{
            position: 'absolute', top: 8, left: 8, bottom: 40, width: 306, zIndex: 20,
            background: surfaceBg, border: surfaceBorder, borderRadius: 8,
            padding: '10px 14px', overflowY: 'auto', backdropFilter: 'blur(3px)',
          }}
        >
          <SpaceBetween size="s">
            <Header
              variant="h2"
              description="Sagarpur Port spatial console. Offline map engine; ArcGIS Maps SDK in the deployment profile. All entity states SIMULATED and labelled."
              actions={<Button iconName="angle-left" variant="icon" ariaLabel="Collapse layer panel" onClick={() => setPanelOpen(false)} />}
            >
              Map Workspace
            </Header>
            {grouped.map(({ kind, rows }) =>
              rows.length ? (
                <ExpandableSection
                  key={kind}
                  headerText={`${KIND_LABEL[kind]} (${rows.length})`}
                  defaultExpanded={kind === 'operational' || kind === 'basemap'}
                >
                  <SpaceBetween size="xxs">
                    {rows.map((row) => {
                      const drawable = row.fc !== null || row.def.layer_id === 'basemap-offline';
                      return (
                        <Checkbox
                          key={row.def.layer_id}
                          checked={row.visible}
                          disabled={!drawable}
                          onChange={({ detail }) => toggleLayer(row.def.layer_id, detail.checked)}
                          description={!drawable ? 'No 2D vector payload — view in the 3D scene workspace' : undefined}
                        >
                          {row.def.name} <Badge color={MODE_BADGE[row.def.data_mode]}>{row.def.data_mode}</Badge>
                        </Checkbox>
                      );
                    })}
                  </SpaceBetween>
                </ExpandableSection>
              ) : null,
            )}
            <ExpandableSection headerText="Legend" defaultExpanded={false}>
              <MapLegend dark={dark} />
            </ExpandableSection>
          </SpaceBetween>
        </div>
      ) : (
        <div style={{ position: 'absolute', top: 8, left: 8, zIndex: 20 }}>
          <Button iconName="angle-right" ariaLabel="Open layer panel" onClick={() => setPanelOpen(true)}>
            Layers
          </Button>
        </div>
      )}

      {/* spatial tools toolbar (FR-FUS-010) */}
      <div
        style={{
          position: 'absolute', top: 8, left: panelOpen ? 336 : 120, zIndex: 20,
          background: surfaceBg, border: surfaceBorder, borderRadius: 8, padding: '6px 10px', backdropFilter: 'blur(3px)',
        }}
      >
        <SpaceBetween direction="horizontal" size="xs" alignItems="center">
          <span title="Measure distance — click to add vertices, double-click to finish, Esc to cancel. 2D measure per FR-FUS-010.">
            <Button variant={tool === 'measure' ? 'primary' : 'normal'} onClick={() => activateTool('measure')}>
              Measure
            </Button>
          </span>
          <span title="Within-radius query — click an entity (graph near-query) or empty water (polygon query). Also via API: POST /api/v1/graph/query {language:'path-dsl', near:{entity_id, radius_m}}.">
            <Button variant={tool === 'radius' ? 'primary' : 'normal'} onClick={() => activateTool('radius')}>
              Within radius
            </Button>
          </span>
          <div style={{ width: 88 }} title="Radius in metres for the within-radius query">
            <Input type="number" value={radiusM} onChange={({ detail }) => setRadiusM(detail.value)} ariaLabel="Query radius in metres" />
          </div>
          <span title="Draw-polygon spatial query — click vertices, double-click to run. Also via API: POST /api/v1/graph/query {language:'path-dsl', spatial:{polygon}}.">
            <Button variant={tool === 'polygon' ? 'primary' : 'normal'} onClick={() => activateTool('polygon')}>
              Polygon query
            </Button>
          </span>
          <span title="Event-density heatmap from live gate queues and corridor flow (SIMULATED channels).">
            <Button variant={heatmap ? 'primary' : 'normal'} onClick={() => setHeatmap((h) => !h)}>
              Heatmap
            </Button>
          </span>
          <span title="Clear measurements, query results and probes">
            <Button onClick={clearOverlays}>Clear</Button>
          </span>
          {busyQuery ? <Spinner /> : null}
        </SpaceBetween>
      </div>

      {/* top-right: viewpoints, zoom, 3D */}
      <div style={{ position: 'absolute', top: 8, right: 8, zIndex: 20 }}>
        <SpaceBetween direction="horizontal" size="xs">
          <ButtonDropdown
            items={[
              { id: 'home', text: 'Home — fit port AOI' },
              { id: 'save', text: 'Save current viewpoint…' },
              ...(viewpoints.length
                ? [
                    {
                      id: 'saved',
                      text: `Saved viewpoints (${viewpoints.length})`,
                      items: viewpoints.map((v, i) => ({ id: `vp-${i}`, text: v.name })),
                    },
                    { id: 'clear-vps', text: 'Delete all saved viewpoints' },
                  ]
                : []),
            ]}
            onItemClick={({ detail }) => {
              const engine = engineRef.current;
              if (!engine) return;
              if (detail.id === 'home') engine.fitHome();
              else if (detail.id === 'save') setVpModal(true);
              else if (detail.id === 'clear-vps') persistViewpoints([]);
              else if (detail.id.startsWith('vp-')) {
                const vp = viewpoints[parseInt(detail.id.slice(3), 10)];
                if (vp) engine.setCamera({ x: vp.x, y: vp.y, scale: vp.scale });
              }
              markDirty();
            }}
          >
            Viewpoints
          </ButtonDropdown>
          <span title="Open this area in the 3D scene workspace (scene-port-overview)">
            <Button variant="primary" onClick={() => navigate('/scenes/view/scene-port-overview')}>
              3D
            </Button>
          </span>
        </SpaceBetween>
      </div>
      <div style={{ position: 'absolute', right: 8, bottom: 42, zIndex: 20 }}>
        <SpaceBetween size="xxs">
          <Button iconName="zoom-in" variant="icon" ariaLabel="Zoom in" onClick={() => { engineRef.current?.zoomBy(1.5); markDirty(); }} />
          <Button iconName="zoom-out" variant="icon" ariaLabel="Zoom out" onClick={() => { engineRef.current?.zoomBy(1 / 1.5); markDirty(); }} />
          <Button iconName="zoom-to-fit" variant="icon" ariaLabel="Fit port AOI" onClick={() => { engineRef.current?.fitHome(); markDirty(); }} />
        </SpaceBetween>
      </div>

      <MapTooltip dark={dark} />
      <MapStatusBar dark={dark} />

      {/* save-viewpoint modal */}
      <Modal
        visible={vpModal}
        onDismiss={() => setVpModal(false)}
        header="Save viewpoint"
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" onClick={() => setVpModal(false)}>
                Cancel
              </Button>
              <Button variant="primary" disabled={!vpName.trim()} onClick={saveViewpoint}>
                Save
              </Button>
            </SpaceBetween>
          </Box>
        }
      >
        <FormField label="Viewpoint name" description="Stores the current map centre and zoom in this browser (localStorage).">
          <Input value={vpName} onChange={({ detail }) => setVpName(detail.value)} placeholder="e.g. Quay 1 close-up" autoFocus />
        </FormField>
      </Modal>
    </div>
  );
}

// ---------------- overlay components (isolated: high-frequency state) ----------------

function MapTooltip({ dark }: { dark: boolean }): JSX.Element | null {
  const tooltip = useMapStatus((s) => s.tooltip);
  if (!tooltip) return null;
  return (
    <div
      style={{
        position: 'absolute', left: tooltip.x + 14, top: tooltip.y + 14, zIndex: 40, pointerEvents: 'none',
        background: dark ? 'rgba(15,20,26,0.94)' : 'rgba(255,255,255,0.96)',
        color: dark ? '#d5dbdb' : '#0f141a',
        border: dark ? '1px solid rgba(105,122,140,0.5)' : '1px solid rgba(125,137,152,0.5)',
        borderRadius: 6, padding: '5px 9px', fontSize: 12, maxWidth: 260, lineHeight: 1.4,
      }}
    >
      <div style={{ fontWeight: 700 }}>{tooltip.title}</div>
      {tooltip.sub ? <div style={{ opacity: 0.85 }}>{tooltip.sub}</div> : null}
    </div>
  );
}

function MapStatusBar({ dark }: { dark: boolean }): JSX.Element {
  const s = useMapStatus();
  const { clock } = usePlatformClock();
  const mode = clock?.mode ?? 'LIVE';
  const timeIst = clock
    ? new Date(clock.platform_time).toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
      })
    : '—';
  return (
    <div
      style={{
        position: 'absolute', left: 0, right: 0, bottom: 0, height: 32, zIndex: 25,
        display: 'flex', alignItems: 'center', gap: 16, padding: '0 12px',
        background: dark ? 'rgba(15,20,26,0.92)' : 'rgba(255,255,255,0.95)',
        borderTop: dark ? '1px solid rgba(105,122,140,0.4)' : '1px solid rgba(125,137,152,0.4)',
        fontSize: 11.5, whiteSpace: 'nowrap', overflow: 'hidden',
        color: dark ? '#aab7b8' : '#414d5c', fontVariantNumeric: 'tabular-nums',
      }}
    >
      <StatusIndicator type={mode === 'LIVE' ? 'success' : mode === 'REPLAY' ? 'info' : 'in-progress'}>
        {mode === 'REPLAY' ? `REPLAY ×${clock?.speed ?? 60}` : mode}
      </StatusIndicator>
      <span>{timeIst} IST</span>
      <span title="Provenance of live entity states on this map (INV-1)">
        <Badge color="severity-medium">SIMULATED</Badge> entity states
      </span>
      <span>
        {s.lat.toFixed(5)}° N, {s.lon.toFixed(5)}° E
      </span>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        <span
          style={{
            display: 'inline-block', width: Math.max(20, Math.min(220, s.scalePx)), height: 5,
            borderLeft: '2px solid currentColor', borderRight: '2px solid currentColor', borderBottom: '2px solid currentColor',
          }}
        />
        {fmtDistance(s.scaleMetres)}
      </span>
      <span>
        {s.features.toLocaleString('en-IN')} features · {s.vessels.toLocaleString('en-IN')} vessels · {s.clusters.toLocaleString('en-IN')} markers
      </span>
      {s.measureTotalM > 0 ? <span>Measure: {fmtDistance(s.measureTotalM)}</span> : null}
    </div>
  );
}

function MapLegend({ dark }: { dark: boolean }): JSX.Element {
  const sw = (color: string): JSX.Element => (
    <span style={{ display: 'inline-block', width: 12, height: 12, borderRadius: 2, background: color, marginRight: 6, verticalAlign: -1 }} />
  );
  const row: React.CSSProperties = { fontSize: 12, lineHeight: '20px' };
  return (
    <div>
      <div style={row}><Box variant="awsui-key-label">Berths</Box></div>
      <div style={row}>{sw('#037f0c')}Available {sw('#0972d3')}Occupied</div>
      <div style={row}><Box variant="awsui-key-label">Yard utilization</Box></div>
      <div style={row}>
        {sw(yardFill(30, dark))}&lt;50% {sw(yardFill(60, dark))}50–70% {sw(yardFill(78, dark))}70–85% {sw(yardFill(90, dark))}&ge;85%
      </div>
      <div style={row}><Box variant="awsui-key-label">Corridor LOS A–F</Box></div>
      <div style={row}>{LOS_COLORS.map((c) => <span key={c}>{sw(c)}</span>)}</div>
      <div style={row}><Box variant="awsui-key-label">Vessel phase</Box></div>
      <div style={row}>
        {sw(PHASE_COLORS.alongside)}Alongside {sw(PHASE_COLORS.inbound)}Inbound
      </div>
      <div style={row}>
        {sw(PHASE_COLORS.anchored)}Anchored {sw(PHASE_COLORS.departing)}Departing {sw(PHASE_COLORS.at_sea)}At sea
      </div>
    </div>
  );
}

// ---------------- helpers ----------------

function totalDistance(pts: LonLat[]): number {
  let m = 0;
  for (let i = 1; i < pts.length; i++) m += distM(pts[i - 1], pts[i]);
  return m;
}

/** Double-click fires after two click events — drop near-duplicate tail vertices. */
function dedupeTail(pts: LonLat[]): LonLat[] {
  const out = [...pts];
  while (out.length >= 2 && distM(out[out.length - 2], out[out.length - 1]) < 2) out.pop();
  return out;
}

/** Tooltip second line: the key live value for the hovered entity. */
function liveDetailFor(id: string, st: RenderState, latest: Map<string, Map<string, LivePoint>>): string | undefined {
  const num = (v: number | undefined, f: (n: number) => string): string | undefined => (v === undefined ? undefined : f(v));
  if (id.startsWith('twn-berth-')) {
    return num(st.live.berthOccupancy.get(id), (v) => (v >= 50 ? 'Occupied — vessel alongside' : 'Available'));
  }
  if (id.startsWith('twn-yard-')) return num(st.live.yardUtilization.get(id), (v) => `Utilization ${Math.round(v)}%`);
  if (id.startsWith('twn-gate-')) return num(st.live.gateQueue.get(id), (v) => `Queue ${Math.round(v)} trucks`);
  if (id.startsWith('twn-corridor-')) {
    const v = st.live.corridorSpeed.get(id);
    const los = st.live.corridorLos.get(id);
    if (v === undefined && los === undefined) return undefined;
    return `${v !== undefined ? `${Math.round(v)} km/h` : ''}${los !== undefined ? ` — LOS ${'ABCDEF'[Math.max(0, Math.min(5, Math.round(los) - 1))]}` : ''}`.trim();
  }
  if (id.startsWith('twn-vsl-') || id.startsWith('twn-tug-')) {
    const sprite = st.vessels.find((x) => x.v.vessel_id === id);
    if (!sprite) return undefined;
    return `${sprite.v.phase.replace('_', ' ')} — ${sprite.v.sog_kn.toFixed(1)} kn`;
  }
  const chans = latest.get(id);
  if (chans) {
    const prefer = ['water_level', 'wind_speed', 'aqi_pm25', 'moves_count', 'spreader_height'];
    for (const c of prefer) {
      const p = chans.get(c);
      if (p) return `${c.replace(/_/g, ' ')}: ${typeof p.value === 'number' ? p.value.toLocaleString('en-IN') : String(p.value)}${p.unit && p.unit !== '1' ? ` ${p.unit}` : ''}`;
    }
  }
  return undefined;
}
