/**
 * Graph Explorer — knowledge-graph query + force-directed canvas (§5.3, §9.5,
 * FR-REG-010/011/012, D1-1/D1-5). Five query modes against the frozen
 * POST /graph/query contract, saved queries, expand-on-double-click, drag-to-pin,
 * JSON/CSV/PNG export, cross-highlight to map/3D via the shared selection store.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Alert from '@cloudscape-design/components/alert';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ButtonDropdown from '@cloudscape-design/components/button-dropdown';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import Link from '@cloudscape-design/components/link';
import Multiselect from '@cloudscape-design/components/multiselect';
import Autosuggest from '@cloudscape-design/components/autosuggest';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table from '@cloudscape-design/components/table';
import Tabs from '@cloudscape-design/components/tabs';
import { useSearchParams } from 'react-router-dom';
import type { Entity, Relationship } from '@twincore/shared';
import { api } from '../../api/client';
import { useSelection, useSession } from '../../state/session';
import { ForceSim } from './force';

// ---------- types ----------

type Mode = 'cypher' | 'neighborhood' | 'path' | 'impact' | 'near';

interface GraphResponse {
  nodes?: Entity[];
  edges?: Relationship[];
  count?: number;
  path?: { nodes: string[]; edges: Relationship[] } | null;
}

interface QueryBody {
  language: 'cypher-subset' | 'path-dsl';
  query?: string;
  neighborhood?: { entity_id: string; hops: number; relationship_types?: string[] };
  path?: { from: string; to: string; max_hops?: number };
  impact?: { entity_id: string; via: string[]; direction?: 'down' | 'up' };
  near?: { entity_id: string; radius_m: number; types?: string[] };
}

interface Opt {
  label: string;
  value: string;
  description?: string;
}

// ---------- node families (legend + canvas colors, contract accent palette) ----------

const FAMILIES: { name: string; color: string; types: string[] }[] = [
  { name: 'Berth', color: '#0972d3', types: ['port.Berth', 'port.Quay'] },
  { name: 'Vessel', color: '#0d7d87', types: ['port.Vessel', 'port.Tug', 'port.Pilot', 'port.VesselCall'] },
  { name: 'Crane', color: '#ff9900', types: ['port.QuayCrane', 'port.YardCrane'] },
  { name: 'Yard', color: '#7d2e68', types: ['port.YardBlock', 'port.RailSiding'] },
  { name: 'Gate', color: '#037f0c', types: ['port.GateLane', 'port.TruckTrip'] },
  { name: 'Corridor', color: '#d13212', types: ['port.Corridor', 'port.Channel'] },
  { name: 'Sensor', color: '#5f6b7a', types: ['port.TideStation', 'port.MetStation', 'core.Sensor', 'core.Camera', 'port.AtoN'] },
];
const OTHER_COLOR = '#8d99a8';

function familyColor(types: string[]): string {
  for (const f of FAMILIES) if (types.some((t) => f.types.includes(t))) return f.color;
  return OTHER_COLOR;
}

// ---------- saved queries (6 presets, all resolvable against the seed world) ----------

interface Preset {
  value: string;
  label: string;
  mode: Mode;
  cypher?: string;
  neighborhood?: { entity_id: string; hops: number };
  path?: { from: string; to: string };
  impact?: { entity_id: string; via: string[]; direction: 'down' | 'up' };
  near?: { entity_id: string; radius_m: number };
}

const PRESETS: Preset[] = [
  { value: 'p1', label: 'Available berths (Cypher)', mode: 'cypher', cypher: "MATCH (n:port.Berth) WHERE n.status = 'available' RETURN n" },
  { value: 'p2', label: '2-hop expand — Berth B4 (Cypher)', mode: 'cypher', cypher: "MATCH ({id:'twn-berth-b4'})-[r*1..2]-(b) RETURN b" },
  { value: 'p3', label: 'Quay crane fleet (Cypher)', mode: 'cypher', cypher: 'MATCH (n:port.QuayCrane) RETURN n' },
  { value: 'p4', label: 'Path — QC-01 to QC-08', mode: 'path', path: { from: 'twn-qc-01', to: 'twn-qc-08' } },
  { value: 'p5', label: 'Impact set — Quay 1 outage', mode: 'impact', impact: { entity_id: 'twn-quay-q1', via: ['partOf', 'servedBy'], direction: 'up' } },
  { value: 'p6', label: 'Assets near Berth B2 (600 m)', mode: 'near', near: { entity_id: 'twn-berth-b2', radius_m: 600 } },
];

const MODE_OPTIONS: Opt[] = [
  { label: 'Cypher subset', value: 'cypher' },
  { label: 'Neighborhood', value: 'neighborhood' },
  { label: 'Path', value: 'path' },
  { label: 'Impact set', value: 'impact' },
  { label: 'Spatial near', value: 'near' },
];

const HOPS_OPTIONS: Opt[] = [1, 2, 3, 4].map((n) => ({ label: `${n} hop${n > 1 ? 's' : ''}`, value: String(n) }));

const LIFECYCLE_STATUS: Record<string, 'success' | 'in-progress' | 'warning' | 'stopped'> = {
  operational: 'success', commissioning: 'in-progress', maintenance: 'warning', decommissioned: 'stopped',
};

function downloadText(name: string, mime: string, content: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

// ---------- canvas ----------

interface CanvasProps {
  nodes: Entity[];
  edges: Relationship[];
  graphVersion: number;
  dark: boolean;
  selectedId: string | null;
  onSelect(id: string): void;
  onExpand(id: string): void;
  sim: ForceSim;
  canvasRef: React.RefObject<HTMLCanvasElement>;
}

function GraphCanvas(props: CanvasProps): JSX.Element {
  const { sim, canvasRef } = props;
  const wrapRef = useRef<HTMLDivElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const view = useRef({ x: 0, y: 0, k: 1 });
  const size = useRef({ w: 800, h: 520 });
  const drag = useRef<{ kind: 'node' | 'pan'; id?: string; sx: number; sy: number; moved: boolean } | null>(null);

  // Feed graph changes into the simulation (positions of surviving nodes kept).
  useEffect(() => {
    const deg = new Map<string, number>();
    for (const e of props.edges) {
      deg.set(e.from_entity, (deg.get(e.from_entity) ?? 0) + 1);
      deg.set(e.to_entity, (deg.get(e.to_entity) ?? 0) + 1);
    }
    sim.setGraph(
      props.nodes.map((n) => ({ id: n.entity_id, r: 6 + Math.min(9, (deg.get(n.entity_id) ?? 0) * 1.4) })),
      props.edges.map((e) => ({ source: e.from_entity, target: e.to_entity })),
      size.current.w,
      size.current.h,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.graphVersion]);

  // Resize + render loop + native wheel (non-passive so we can preventDefault).
  useEffect(() => {
    const canvas = canvasRef.current!;
    const wrap = wrapRef.current!;
    const ro = new ResizeObserver(() => {
      const dpr = window.devicePixelRatio || 1;
      size.current = { w: wrap.clientWidth, h: 520 };
      canvas.width = Math.max(1, Math.round(wrap.clientWidth * dpr));
      canvas.height = Math.round(520 * dpr);
    });
    ro.observe(wrap);

    const onWheel = (ev: WheelEvent): void => {
      ev.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const sx = ev.clientX - rect.left;
      const sy = ev.clientY - rect.top;
      const v = view.current;
      const factor = Math.exp(-ev.deltaY * 0.0012);
      const nk = Math.min(3, Math.max(0.25, v.k * factor));
      const wx = (sx - v.x) / v.k;
      const wy = (sy - v.y) / v.k;
      view.current = { k: nk, x: sx - wx * nk, y: sy - wy * nk };
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });

    let raf = 0;
    const frame = (): void => {
      const p = propsRef.current;
      const { w, h } = size.current;
      p.sim.tick(w, h);
      const ctx = canvas.getContext('2d');
      if (ctx) draw(ctx, p, view.current, w, h);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      canvas.removeEventListener('wheel', onWheel);
      ro.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toWorld = (clientX: number, clientY: number): { x: number; y: number } => {
    const rect = canvasRef.current!.getBoundingClientRect();
    const v = view.current;
    return { x: (clientX - rect.left - v.x) / v.k, y: (clientY - rect.top - v.y) / v.k };
  };

  const hitNode = (clientX: number, clientY: number): string | null => {
    const w = toWorld(clientX, clientY);
    for (let i = sim.nodes.length - 1; i >= 0; i--) {
      const n = sim.nodes[i];
      if (Math.hypot(n.x - w.x, n.y - w.y) <= n.r + 3) return n.id;
    }
    return null;
  };

  return (
    <div ref={wrapRef} style={{ position: 'relative', width: '100%', height: 520 }}>
      <canvas
        ref={canvasRef}
        style={{ width: '100%', height: 520, cursor: 'grab', borderRadius: 8, background: props.dark ? '#0f1b2a' : '#fbfbfd', border: `1px solid ${props.dark ? '#2a3b4d' : '#d5dbdb'}` }}
        onMouseDown={(ev) => {
          const id = hitNode(ev.clientX, ev.clientY);
          drag.current = { kind: id ? 'node' : 'pan', id: id ?? undefined, sx: ev.clientX, sy: ev.clientY, moved: false };
        }}
        onMouseMove={(ev) => {
          const d = drag.current;
          if (!d) return;
          if (Math.hypot(ev.clientX - d.sx, ev.clientY - d.sy) > 3) d.moved = true;
          if (d.kind === 'node' && d.id) {
            const n = sim.node(d.id);
            if (n) {
              const w = toWorld(ev.clientX, ev.clientY);
              n.x = w.x;
              n.y = w.y;
              n.pinned = true; // drag pins the node; Re-layout unpins
              sim.alpha = Math.max(sim.alpha, 0.35);
            }
          } else {
            view.current.x += ev.clientX - d.sx;
            view.current.y += ev.clientY - d.sy;
            d.sx = ev.clientX;
            d.sy = ev.clientY;
          }
        }}
        onMouseUp={(ev) => {
          const d = drag.current;
          drag.current = null;
          if (d && !d.moved && d.kind === 'node' && d.id) propsRef.current.onSelect(d.id);
        }}
        onMouseLeave={() => {
          drag.current = null;
        }}
        onDoubleClick={(ev) => {
          const id = hitNode(ev.clientX, ev.clientY);
          if (id) propsRef.current.onExpand(id);
        }}
      />
    </div>
  );
}

function draw(ctx: CanvasRenderingContext2D, p: CanvasProps, v: { x: number; y: number; k: number }, w: number, h: number): void {
  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.translate(v.x, v.y);
  ctx.scale(v.k, v.k);

  const byId = new Map(p.nodes.map((n) => [n.entity_id, n]));
  const labelColor = p.dark ? '#b6bec9' : '#414d5c';
  const edgeColor = p.dark ? 'rgba(125,137,152,0.45)' : 'rgba(95,107,122,0.4)';

  // Edges + relationship-type labels at zoom (§9.5).
  ctx.strokeStyle = edgeColor;
  ctx.lineWidth = 1 / v.k;
  for (const e of p.edges) {
    const a = p.sim.node(e.from_entity);
    const b = p.sim.node(e.to_entity);
    if (!a || !b) continue;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    if (v.k >= 1.1) {
      ctx.fillStyle = labelColor;
      ctx.font = `${10 / v.k}px "Amazon Ember", Helvetica, Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(e.type, (a.x + b.x) / 2, (a.y + b.y) / 2 - 3 / v.k);
    }
  }

  // Nodes: family color, degree-scaled radius, pin tick, selection ring, labels.
  for (const n of p.sim.nodes) {
    const ent = byId.get(n.id);
    if (!ent) continue;
    ctx.beginPath();
    ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
    ctx.fillStyle = familyColor(ent.types);
    ctx.fill();
    ctx.lineWidth = 1.5 / v.k;
    ctx.strokeStyle = p.dark ? '#0f1b2a' : '#ffffff';
    ctx.stroke();
    if (n.pinned) {
      ctx.beginPath();
      ctx.arc(n.x, n.y, 2 / v.k, 0, Math.PI * 2);
      ctx.fillStyle = p.dark ? '#0f1b2a' : '#ffffff';
      ctx.fill();
    }
    if (n.id === p.selectedId) {
      ctx.beginPath();
      ctx.arc(n.x, n.y, n.r + 4 / v.k, 0, Math.PI * 2);
      ctx.strokeStyle = p.dark ? '#539fe5' : '#0972d3';
      ctx.lineWidth = 2 / v.k;
      ctx.stroke();
    }
    if (v.k >= 0.7 || n.id === p.selectedId) {
      const label = ent.display_name.length > 22 ? `${ent.display_name.slice(0, 21)}…` : ent.display_name;
      ctx.fillStyle = labelColor;
      ctx.font = `${11 / v.k}px "Amazon Ember", Helvetica, Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(label, n.x, n.y + n.r + 12 / v.k);
    }
  }
}

// ---------- page ----------

export default function GraphExplorerPage(): JSX.Element {
  const [mode, setMode] = useState<Mode>('cypher');
  const [cypher, setCypher] = useState(PRESETS[0].cypher!);
  const [rootId, setRootId] = useState('twn-berth-b4');
  const [hops, setHops] = useState('2');
  const [pathFrom, setPathFrom] = useState('twn-qc-01');
  const [pathTo, setPathTo] = useState('twn-qc-08');
  const [impactVia, setImpactVia] = useState<readonly Opt[]>([]);
  const [impactDir, setImpactDir] = useState<'down' | 'up'>('down');
  const [nearRadius, setNearRadius] = useState('600');
  const [relTypeOptions, setRelTypeOptions] = useState<Opt[]>([]);
  const [entityOptions, setEntityOptions] = useState<Opt[]>([]);
  const [presetSel, setPresetSel] = useState<Opt | null>(null);

  const [graph, setGraph] = useState<{ nodes: Entity[]; edges: Relationship[] }>({ nodes: [], edges: [] });
  const [graphVersion, setGraphVersion] = useState(0);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState('canvas');

  const { nodes, edges } = graph;
  const dark = useSession((s) => s.dark);
  const select = useSelection((s) => s.select);
  const selectedEntity = useSelection((s) => s.selectedEntity);
  const [searchParams] = useSearchParams();
  const simRef = useRef(new ForceSim());
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bootRan = useRef(false);

  // Ontology relationship types (impact multiselect) + entity autosuggest corpus.
  useEffect(() => {
    api
      .get<{ pack_id: string; version: string; relationship_types: string[] }[]>('/api/v1/ontology/packs')
      .then((packs) => {
        const seen = new Set<string>();
        const opts: Opt[] = [];
        for (const p of packs) {
          for (const rt of p.relationship_types ?? []) {
            if (!seen.has(rt)) {
              seen.add(rt);
              opts.push({ label: rt, value: rt, description: `${p.pack_id}@${p.version}` });
            }
          }
        }
        setRelTypeOptions(opts);
      })
      .catch(() => undefined);
    api
      .get<{ items: Entity[] }>('/api/v1/entities?limit=2000')
      .then((r) => setEntityOptions(r.items.map((e) => ({ value: e.entity_id, label: e.display_name, description: e.entity_id }))))
      .catch(() => undefined);
  }, []);

  const runQuery = useCallback(
    async (body: QueryBody, merge: boolean): Promise<void> => {
      setRunning(true);
      setError(null);
      setStatus(null);
      try {
        const res = await api.post<GraphResponse>('/api/v1/graph/query', body);
        const newNodes = res.nodes ?? [];
        const newEdges = (res.edges ?? []) as Relationship[];
        if (body.path && !res.path) {
          setStatus('No path found within 6 hops — the entities are in disconnected graph components.');
        }
        setGraph((prev) => {
          const nodeMap = new Map((merge ? prev.nodes : []).map((n) => [n.entity_id, n]));
          for (const n of newNodes) nodeMap.set(n.entity_id, n);
          // Keep only edges whose endpoints are visible nodes (the API may return
          // edges to non-entity peers, e.g. vessel-call allocations).
          const ids = new Set(nodeMap.keys());
          const edgeMap = new Map<string, Relationship>();
          for (const e of [...(merge ? prev.edges : []), ...newEdges]) {
            if (ids.has(e.from_entity) && ids.has(e.to_entity)) edgeMap.set(e.relationship_id, e);
          }
          return { nodes: [...nodeMap.values()], edges: [...edgeMap.values()] };
        });
        setGraphVersion((x) => x + 1);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setRunning(false);
      }
    },
    [],
  );

  // Deep link: /graph?root=<id> → auto neighborhood(2) (twin card "Open in graph").
  useEffect(() => {
    if (bootRan.current) return;
    bootRan.current = true;
    const root = searchParams.get('root');
    if (root) {
      setMode('neighborhood');
      setRootId(root);
      setHops('2');
      void runQuery({ language: 'path-dsl', neighborhood: { entity_id: root, hops: 2 } }, false);
    }
  }, [searchParams, runQuery]);

  const execute = (): void => {
    if (mode === 'cypher') void runQuery({ language: 'cypher-subset', query: cypher }, false);
    else if (mode === 'neighborhood') void runQuery({ language: 'path-dsl', neighborhood: { entity_id: rootId, hops: parseInt(hops, 10) } }, false);
    else if (mode === 'path') void runQuery({ language: 'path-dsl', path: { from: pathFrom, to: pathTo, max_hops: 6 } }, false);
    else if (mode === 'impact') void runQuery({ language: 'path-dsl', impact: { entity_id: rootId, via: impactVia.map((o) => o.value), direction: impactDir } }, false);
    else void runQuery({ language: 'path-dsl', near: { entity_id: rootId, radius_m: parseInt(nearRadius, 10) || 500 } }, false);
  };

  const applyPreset = (value: string): void => {
    const p = PRESETS.find((x) => x.value === value);
    if (!p) return;
    setMode(p.mode);
    if (p.cypher) {
      setCypher(p.cypher);
      void runQuery({ language: 'cypher-subset', query: p.cypher }, false);
    } else if (p.path) {
      setPathFrom(p.path.from);
      setPathTo(p.path.to);
      void runQuery({ language: 'path-dsl', path: { ...p.path, max_hops: 6 } }, false);
    } else if (p.impact) {
      setRootId(p.impact.entity_id);
      setImpactVia(p.impact.via.map((v) => ({ label: v, value: v })));
      setImpactDir(p.impact.direction);
      void runQuery({ language: 'path-dsl', impact: p.impact }, false);
    } else if (p.near) {
      setRootId(p.near.entity_id);
      setNearRadius(String(p.near.radius_m));
      void runQuery({ language: 'path-dsl', near: p.near }, false);
    } else if (p.neighborhood) {
      setRootId(p.neighborhood.entity_id);
      setHops(String(p.neighborhood.hops));
      void runQuery({ language: 'path-dsl', neighborhood: p.neighborhood }, false);
    }
  };

  const expand = useCallback(
    (id: string): void => {
      void runQuery({ language: 'path-dsl', neighborhood: { entity_id: id, hops: 1 } }, true);
    },
    [runQuery],
  );

  const degree = useMemo(() => {
    const d = new Map<string, number>();
    for (const e of edges) {
      d.set(e.from_entity, (d.get(e.from_entity) ?? 0) + 1);
      d.set(e.to_entity, (d.get(e.to_entity) ?? 0) + 1);
    }
    return d;
  }, [edges]);

  const exportGraph = (format: string): void => {
    if (format === 'json') {
      downloadText('twincore-subgraph.json', 'application/json', JSON.stringify({ exported_at: new Date().toISOString(), nodes, edges }, null, 2));
    } else if (format === 'csv') {
      const esc = (s: unknown): string => `"${String(s ?? '').replace(/"/g, '""')}"`;
      const lines = ['# nodes', 'entity_id,display_name,types,tags,lifecycle'];
      for (const n of nodes) lines.push([n.entity_id, n.display_name, n.types.join('|'), n.tags.join('|'), n.lifecycle].map(esc).join(','));
      lines.push('', '# edges', 'relationship_id,type,from_entity,to_entity');
      for (const e of edges) lines.push([e.relationship_id, e.type, e.from_entity, e.to_entity].map(esc).join(','));
      downloadText('twincore-subgraph.csv', 'text/csv', lines.join('\n'));
    } else if (format === 'png' && canvasRef.current) {
      const a = document.createElement('a');
      a.href = canvasRef.current.toDataURL('image/png');
      a.download = 'twincore-graph.png';
      a.click();
    }
  };

  const entityField = (label: string, value: string, onChange: (v: string) => void): JSX.Element => (
    <FormField label={label}>
      <div style={{ minWidth: 260 }}>
        <Autosuggest
          value={value}
          onChange={({ detail }) => onChange(detail.value)}
          options={entityOptions}
          placeholder="twn-…"
          enteredTextLabel={(v) => `Use "${v}"`}
          empty="No matching entities"
        />
      </div>
    </FormField>
  );

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Query the twin knowledge graph — Cypher subset, neighborhood, path, impact-set and spatial modes against the frozen /graph/query contract. Double-click a node to expand one hop; drag to pin; click to open its twin card."
          actions={
            <Select
              selectedOption={presetSel}
              onChange={({ detail }) => {
                setPresetSel(null);
                applyPreset(detail.selectedOption.value ?? '');
              }}
              options={PRESETS.map((p) => ({ label: p.label, value: p.value }))}
              placeholder="Saved queries"
            />
          }
        >
          Graph Explorer
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Container header={<Header variant="h2" description="Pick a query mode; every mode maps to one POST /api/v1/graph/query body (FR-REG-011).">Query</Header>}>
          <SpaceBetween size="m">
            <SpaceBetween direction="horizontal" size="l" alignItems="end">
              <FormField label="Mode">
                <Select
                  selectedOption={MODE_OPTIONS.find((o) => o.value === mode) ?? null}
                  onChange={({ detail }) => setMode((detail.selectedOption.value ?? 'cypher') as Mode)}
                  options={MODE_OPTIONS}
                />
              </FormField>

              {mode === 'cypher' && (
                <FormField label="Cypher subset" description="MATCH (n:Type) WHERE n.prop = value RETURN n · MATCH ({id:'…'})-[r*1..2]-(b) RETURN b">
                  <div style={{ minWidth: 520 }}>
                    <Input value={cypher} onChange={({ detail }) => setCypher(detail.value)} placeholder="MATCH (n:port.Berth) WHERE n.status = 'available' RETURN n" />
                  </div>
                </FormField>
              )}

              {mode === 'neighborhood' && (
                <>
                  {entityField('Root entity', rootId, setRootId)}
                  <FormField label="Hops">
                    <Select selectedOption={HOPS_OPTIONS.find((o) => o.value === hops) ?? HOPS_OPTIONS[1]} onChange={({ detail }) => setHops(detail.selectedOption.value ?? '2')} options={HOPS_OPTIONS} />
                  </FormField>
                </>
              )}

              {mode === 'path' && (
                <>
                  {entityField('From', pathFrom, setPathFrom)}
                  {entityField('To', pathTo, setPathTo)}
                </>
              )}

              {mode === 'impact' && (
                <>
                  {entityField('Root entity', rootId, setRootId)}
                  <FormField label="Via relationship types" description="From installed ontology packs">
                    <div style={{ minWidth: 300 }}>
                      <Multiselect
                        selectedOptions={impactVia}
                        onChange={({ detail }) => setImpactVia(detail.selectedOptions as Opt[])}
                        options={relTypeOptions}
                        placeholder="Any relationship type"
                      />
                    </div>
                  </FormField>
                  <FormField label="Direction">
                    <Select
                      selectedOption={{ label: impactDir === 'down' ? 'Downstream' : 'Upstream', value: impactDir }}
                      onChange={({ detail }) => setImpactDir((detail.selectedOption.value ?? 'down') as 'down' | 'up')}
                      options={[{ label: 'Downstream', value: 'down' }, { label: 'Upstream', value: 'up' }]}
                    />
                  </FormField>
                </>
              )}

              {mode === 'near' && (
                <>
                  {entityField('Anchor entity', rootId, setRootId)}
                  <FormField label="Radius (m)">
                    <Input value={nearRadius} onChange={({ detail }) => setNearRadius(detail.value)} type="number" inputMode="numeric" />
                  </FormField>
                </>
              )}

              <Button variant="primary" onClick={execute} loading={running}>
                Execute
              </Button>
            </SpaceBetween>

            {error && <Alert type="error" header="Query rejected">{error}</Alert>}
            {status && <Alert type="warning">{status}</Alert>}
          </SpaceBetween>
        </Container>

        <Container
          header={
            <Header
              variant="h2"
              counter={`(${nodes.length.toLocaleString('en-IN')} nodes · ${edges.length.toLocaleString('en-IN')} edges)`}
              description="Force-directed layout, node radius scales with degree. Selecting a node publishes to the shared selection store — the map and 3D scene highlight the same entity via its twin card (FR-REG-012)."
              actions={
                <SpaceBetween direction="horizontal" size="xs">
                  <Button iconName="refresh" onClick={() => simRef.current.reheat(true)} disabled={nodes.length === 0}>
                    Re-layout
                  </Button>
                  <Button
                    onClick={() => {
                      setGraph({ nodes: [], edges: [] });
                      setGraphVersion((x) => x + 1);
                    }}
                    disabled={nodes.length === 0}
                  >
                    Clear
                  </Button>
                  <ButtonDropdown
                    items={[
                      { text: 'JSON (nodes + edges)', id: 'json' },
                      { text: 'CSV (nodes + edges)', id: 'csv' },
                      { text: 'PNG (canvas snapshot)', id: 'png' },
                    ]}
                    onItemClick={({ detail }) => exportGraph(detail.id)}
                    disabled={nodes.length === 0}
                  >
                    Export
                  </ButtonDropdown>
                </SpaceBetween>
              }
            >
              Subgraph
            </Header>
          }
        >
          <SpaceBetween size="s">
            <SpaceBetween direction="horizontal" size="l">
              {[...FAMILIES, { name: 'Other', color: OTHER_COLOR, types: [] }].map((f) => (
                <Box key={f.name} fontSize="body-s" color="text-body-secondary">
                  <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: '50%', background: f.color, marginRight: 6, verticalAlign: 'middle' }} />
                  {f.name}
                </Box>
              ))}
              <Badge color="grey">edge labels at zoom ≥ 1.1×</Badge>
            </SpaceBetween>

            <Tabs
              activeTabId={activeTab}
              onChange={({ detail }) => setActiveTab(detail.activeTabId)}
              tabs={[
                {
                  id: 'canvas',
                  label: 'Graph canvas',
                  content:
                    nodes.length === 0 ? (
                      <Box textAlign="center" color="text-body-secondary" padding="xxl">
                        <SpaceBetween size="s" alignItems="center">
                          <Box variant="strong" color="text-body-secondary">No subgraph loaded</Box>
                          <Box color="text-body-secondary">Run a saved query to draw the knowledge graph — start with the 2-hop expand around Berth B4, then double-click nodes to grow the view.</Box>
                          <Button onClick={() => applyPreset('p2')}>Run “2-hop expand — Berth B4”</Button>
                        </SpaceBetween>
                      </Box>
                    ) : (
                      <GraphCanvas
                        nodes={nodes}
                        edges={edges}
                        graphVersion={graphVersion}
                        dark={dark}
                        selectedId={selectedEntity}
                        onSelect={select}
                        onExpand={expand}
                        sim={simRef.current}
                        canvasRef={canvasRef}
                      />
                    ),
                },
                {
                  id: 'results',
                  label: `Results (${nodes.length})`,
                  content: (
                    <Table
                      variant="embedded"
                      items={nodes}
                      trackBy="entity_id"
                      columnDefinitions={[
                        { id: 'name', header: 'Name', cell: (n) => <Link onFollow={() => select(n.entity_id)}>{n.display_name}</Link> },
                        { id: 'id', header: 'Entity ID', cell: (n) => <span className="twc-mono">{n.entity_id}</span> },
                        { id: 'types', header: 'Types', cell: (n) => n.types.join(', ') },
                        { id: 'degree', header: 'Degree', cell: (n) => (degree.get(n.entity_id) ?? 0).toLocaleString('en-IN') },
                        {
                          id: 'lifecycle', header: 'Lifecycle',
                          cell: (n) => <StatusIndicator type={LIFECYCLE_STATUS[n.lifecycle] ?? 'info'}>{n.lifecycle}</StatusIndicator>,
                        },
                      ]}
                      empty={
                        <Box textAlign="center" color="text-body-secondary" padding="l">
                          No result rows — execute a query first.
                        </Box>
                      }
                    />
                  ),
                },
              ]}
            />

            <Box fontSize="body-s" color="text-body-secondary">
              <Badge color="blue">Cross-highlight</Badge>{' '}
              Node selection is workspace-wide: the twin card opens in the tools panel and the map/3D slices consume the same selection store, so the picked entity highlights on every surface (FR-REG-012, TwinMaker graph↔scene pattern).
            </Box>
          </SpaceBetween>
        </Container>
      </SpaceBetween>
    </ContentLayout>
  );
}
