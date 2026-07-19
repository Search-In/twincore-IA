/**
 * registry-svc — Twin Registry & Knowledge Graph (§5, D1-1, D1-5).
 * Entities, twin types (TDL), relationships, graph queries (FR-REG-010/011),
 * universal twin card (FR-REG-013), NGSI-LD compat endpoint (§15.1),
 * DTDL/TwinMaker export converters (FR-REG-002).
 */

import type { FastifyInstance } from 'fastify';
import {
  ONTOLOGY_PACKS, callStatusAt, channelsFor, maskPlate, pointInPolygon, vesselStateAt,
  type Entity, type LonLat, type TwinCard, type TwinTypeDef,
} from '@twincore/shared';
import type { PlatformContext } from '@twincore/platform-core';
import { actorOf, requirePermission } from '@twincore/platform-core';

export async function registerRegistry(app: FastifyInstance, ctx: PlatformContext): Promise<void> {
  const { stores } = ctx;

  // ---------- Ontology / twin types ----------
  app.get('/api/v1/ontology/packs', async () => ONTOLOGY_PACKS.map(({ types, ...meta }) => ({ ...meta, type_count: types.length })));

  app.get('/api/v1/types', async () => ONTOLOGY_PACKS.flatMap((p) => p.types.map((t) => ({ ...t, pack: `${p.pack_id}@${p.version}` }))));

  app.get<{ Params: { typeId: string } }>('/api/v1/types/:typeId', async (req, reply) => {
    const t = ONTOLOGY_PACKS.flatMap((p) => p.types).find((t) => t.type_id === req.params.typeId);
    if (!t) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `Twin type ${req.params.typeId} not found` });
    return t;
  });

  // FR-REG-002 — converters (documented best-effort mappings; D1-5 proof point).
  app.get<{ Params: { typeId: string }; Querystring: { format?: string } }>(
    '/api/v1/types/:typeId/export',
    async (req, reply) => {
      const t = ONTOLOGY_PACKS.flatMap((p) => p.types).find((t) => t.type_id === req.params.typeId);
      if (!t) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: 'type not found' });
      const format = req.query.format ?? 'dtdl';
      if (format === 'dtdl') return toDtdl(t);
      if (format === 'twinmaker') return toTwinMaker(t);
      return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: `unknown format '${format}' (dtdl|twinmaker)` });
    },
  );

  // ---------- Entities ----------
  app.get<{ Querystring: { type?: string; tag?: string; q?: string; limit?: string; offset?: string } }>(
    '/api/v1/entities',
    { preHandler: requirePermission(ctx, 'entities.read') },
    async (req) => {
      let list = [...stores.entities.values()];
      const { type, tag, q } = req.query;
      if (type) list = list.filter((e) => e.types.some((t) => t === type || t.startsWith(`${type}`)));
      if (tag) list = list.filter((e) => e.tags.includes(tag));
      if (q) {
        const needle = q.toLowerCase();
        list = list.filter((e) => e.display_name.toLowerCase().includes(needle) || e.entity_id.includes(needle));
      }
      const offset = parseInt(req.query.offset ?? '0', 10);
      const limit = Math.min(parseInt(req.query.limit ?? '500', 10), 2000);
      return {
        total: list.length,
        offset,
        items: list.slice(offset, offset + limit).map((e) => presentEntity(e, ctx, actorOf(req, ctx).role)),
      };
    },
  );

  app.get<{ Params: { id: string } }>('/api/v1/entities/:id', { preHandler: requirePermission(ctx, 'entities.read') }, async (req, reply) => {
    const e = stores.entities.get(req.params.id);
    if (!e) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `entity ${req.params.id} not found` });
    return presentEntity(e, ctx, actorOf(req, ctx).role);
  });

  app.patch<{ Params: { id: string }; Body: Partial<Entity> }>(
    '/api/v1/entities/:id',
    { preHandler: requirePermission(ctx, 'entities.write') },
    async (req, reply) => {
      const e = stores.entities.get(req.params.id);
      if (!e) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: 'entity not found' });
      const actor = actorOf(req, ctx);
      // DTO whitelist (OWASP API-3 mass-assignment guard): only these fields are writable.
      const allowed: (keyof Entity)[] = ['display_name', 'tags', 'properties', 'lifecycle'];
      for (const k of allowed) {
        if (req.body[k] !== undefined) (e as Record<string, unknown>)[k] = req.body[k];
      }
      e.updated_at = new Date().toISOString();
      ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'entity.update', object_type: 'entity', object_id: e.entity_id, ip: actor.ip });
      ctx.bus.publish(`tw.${e.tenant_id}.${e.workspace_id}.lifecycle`, 'entity.updated', { entity_id: e.entity_id });
      return presentEntity(e, ctx, actor.role);
    },
  );

  // ---------- Twin card (FR-REG-013) — the universal inspector ----------
  app.get<{ Params: { id: string } }>('/api/v1/entities/:id/card', { preHandler: requirePermission(ctx, 'entities.read') }, async (req, reply) => {
    const e = stores.entities.get(req.params.id);
    if (!e) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: 'entity not found' });
    const role = actorOf(req, ctx).role;
    const live: TwinCard['live'] = [];
    for (const ch of channelsFor(e.entity_id)) {
      const p = ctx.telemetry.latest(e.entity_id, ch);
      if (p) live.push({ channel: ch, value: p.value, unit: p.unit, ts: p.ts, data_mode: p.data_mode, quality: p.quality ?? 'good' });
    }
    const rels: TwinCard['relationships'] = [];
    for (const r of stores.relationships.values()) {
      const peerId = r.from_entity === e.entity_id ? r.to_entity : r.to_entity === e.entity_id ? r.from_entity : null;
      if (!peerId) continue;
      const peer = stores.entities.get(peerId);
      if (peer) rels.push({ relationship: r, peer: { entity_id: peer.entity_id, display_name: peer.display_name, types: peer.types } });
    }
    // vessel calls surface as recent events on the card
    const recent: TwinCard['recent_events'] = [];
    const now = ctx.clock.nowMs();
    for (const c of ctx.world.calls) {
      if (c.vessel_id === e.entity_id || c.berth_id === e.entity_id) {
        if (Math.abs(c.etb - now) < 72 * 3600_000) {
          recent.push({ ts: new Date(c.etb).toISOString(), type: 'vessel-call', summary: `${c.call_ref} ${callStatusAt(c, now)} — berth ${c.berth_id.slice(-2).toUpperCase()}` });
        }
      }
    }
    const card: TwinCard = {
      entity: presentEntity(e, ctx, role),
      live,
      relationships: rels.slice(0, 40),
      documents: [...stores.documents.values()]
        .filter((d) => d.linked_entities.includes(e.entity_id))
        .map((d) => ({ doc_id: d.doc_id, title: d.title, doc_class: d.doc_class, revision: d.revision })),
      open_alerts: [...stores.alerts.values()]
        .filter((a) => a.entity_id === e.entity_id && a.state !== 'resolved')
        .map((a) => ({ alert_id: a.alert_id, severity: a.severity, title: a.title, raised_at: a.raised_at, state: a.state })),
      recent_events: recent.sort((a, b) => (a.ts < b.ts ? 1 : -1)).slice(0, 10),
    };
    return card;
  });

  // ---------- Relationships ----------
  app.get<{ Querystring: { entity?: string; type?: string } }>('/api/v1/relationships', { preHandler: requirePermission(ctx, 'entities.read') }, async (req) => {
    let list = [...stores.relationships.values()];
    if (req.query.entity) list = list.filter((r) => r.from_entity === req.query.entity || r.to_entity === req.query.entity);
    if (req.query.type) list = list.filter((r) => r.type === req.query.type);
    return { total: list.length, items: list.slice(0, 2000) };
  });

  // ---------- Graph queries (FR-REG-010/011) ----------
  // Contract-frozen endpoint: cypher-subset parsing OR structured path-dsl.
  app.post<{
    Body: {
      language: 'cypher-subset' | 'path-dsl';
      query?: string;
      neighborhood?: { entity_id: string; hops: number; relationship_types?: string[] };
      path?: { from: string; to: string; max_hops?: number };
      impact?: { entity_id: string; via: string[]; direction?: 'down' | 'up' };
      spatial?: { polygon: [number, number][]; types?: string[] };
      near?: { entity_id: string; radius_m: number; types?: string[] };
    };
  }>('/api/v1/graph/query', { preHandler: requirePermission(ctx, 'entities.read') }, async (req, reply) => {
    const b = req.body;
    const role = actorOf(req, ctx).role;
    const present = (ids: Set<string>) => {
      const nodes = [...ids].map((id) => stores.entities.get(id)).filter((e): e is Entity => !!e).map((e) => presentEntity(e, ctx, role));
      const edges = [...stores.relationships.values()].filter((r) => ids.has(r.from_entity) && ids.has(r.to_entity));
      return { nodes, edges, count: nodes.length };
    };

    if (b.language === 'cypher-subset' && b.query) {
      const parsed = parseCypherSubset(b.query);
      if (!parsed) return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'Unsupported cypher-subset form. Supported: MATCH (n:Type) [WHERE n.prop op value] RETURN n [LIMIT k]; MATCH (a)-[r:TYPE*1..k]->(b) …' });
      return present(executeParsed(parsed, ctx));
    }
    if (b.neighborhood) return present(neighborhood(ctx, b.neighborhood.entity_id, b.neighborhood.hops, b.neighborhood.relationship_types));
    if (b.path) {
      const p = shortestPath(ctx, b.path.from, b.path.to, b.path.max_hops ?? 6);
      return { path: p, nodes: p ? present(new Set(p.nodes)).nodes : [], edges: p?.edges ?? [], count: p?.nodes.length ?? 0 };
    }
    if (b.impact) return present(impactSet(ctx, b.impact.entity_id, b.impact.via, b.impact.direction ?? 'down'));
    if (b.spatial) return present(spatialFilter(ctx, b.spatial.polygon, b.spatial.types));
    if (b.near) return present(nearFilter(ctx, b.near.entity_id, b.near.radius_m, b.near.types));
    return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'Provide query|neighborhood|path|impact|spatial|near' });
  });

  // ---------- Vessel calls (port-call timeline, Rotterdam pattern) ----------
  app.get<{ Querystring: { window_h?: string } }>('/api/v1/port-calls', { preHandler: requirePermission(ctx, 'entities.read') }, async (req) => {
    const now = ctx.clock.nowMs();
    const windowH = parseInt(req.query.window_h ?? '96', 10);
    const items = ctx.world.calls
      .filter((c) => c.etd > now - (windowH / 2) * 3600_000 && c.eta < now + (windowH / 2) * 3600_000)
      .map((c) => ({
        ...c,
        eta: new Date(c.eta).toISOString(),
        etb: new Date(c.etb).toISOString(),
        etd: new Date(c.etd).toISOString(),
        status: callStatusAt(c, now),
        vessel: stores.entities.get(c.vessel_id)?.display_name,
        berth: stores.entities.get(c.berth_id)?.display_name,
        data_mode: 'SIMULATED',
      }));
    return { total: items.length, items, data_mode: 'SIMULATED', source_id: 'sim://port-schedule', ingested_at: new Date().toISOString() };
  });

  // ---------- NGSI-LD-style context API (§15.1, documented subset) ----------
  app.get<{ Querystring: { type?: string; options?: string; limit?: string } }>('/ngsi-ld/v1/entities', async (req) => {
    let list = [...stores.entities.values()];
    if (req.query.type) list = list.filter((e) => e.types.includes(req.query.type!));
    const limit = Math.min(parseInt(req.query.limit ?? '100', 10), 1000);
    const keyValues = req.query.options === 'keyValues';
    return list.slice(0, limit).map((e) => toNgsiLd(e, keyValues));
  });
}

// ---------------- helpers ----------------

function presentEntity(e: Entity, ctx: PlatformContext, role: Parameters<typeof maskPlate>[1]): Entity {
  // Live kinematics for vessels; DPDP plate masking for trucks (FR-SEC-011).
  const out: Entity = { ...e, properties: { ...e.properties } };
  if (e.entity_id.startsWith('twn-vsl-') || e.entity_id.startsWith('twn-tug-')) {
    const st = vesselStateAt(ctx.world, e.entity_id, ctx.clock.nowMs());
    out.geometry = { kind: 'point', coordinates: st.pos, crs: 'EPSG:4326' };
    out.properties.phase = st.phase;
    out.properties.sog_kn = st.sog_kn;
    out.properties.heading_deg = st.heading_deg;
    out.property_modes = { ...(out.property_modes ?? {}), phase: 'SIMULATED', sog_kn: 'SIMULATED', heading_deg: 'SIMULATED' };
  }
  if (typeof out.properties.plate === 'string') out.properties.plate = maskPlate(out.properties.plate, role);
  return out;
}

function neighborhood(ctx: PlatformContext, root: string, hops: number, relTypes?: string[]): Set<string> {
  const seen = new Set<string>([root]);
  let frontier = [root];
  for (let h = 0; h < Math.min(hops, 5); h++) {
    const next: string[] = [];
    for (const r of ctx.stores.relationships.values()) {
      if (relTypes?.length && !relTypes.includes(r.type)) continue;
      for (const id of frontier) {
        const peer = r.from_entity === id ? r.to_entity : r.to_entity === id ? r.from_entity : null;
        if (peer && !seen.has(peer)) {
          seen.add(peer);
          next.push(peer);
        }
      }
    }
    frontier = next;
    if (!frontier.length) break;
  }
  return seen;
}

function shortestPath(ctx: PlatformContext, from: string, to: string, maxHops: number): { nodes: string[]; edges: unknown[] } | null {
  const prev = new Map<string, { node: string; edge: unknown }>();
  const visited = new Set([from]);
  let frontier = [from];
  for (let h = 0; h < maxHops && frontier.length; h++) {
    const next: string[] = [];
    for (const r of ctx.stores.relationships.values()) {
      for (const id of frontier) {
        const peer = r.from_entity === id ? r.to_entity : r.to_entity === id ? r.from_entity : null;
        if (peer && !visited.has(peer)) {
          visited.add(peer);
          prev.set(peer, { node: id, edge: r });
          if (peer === to) {
            const nodes = [to];
            const edges: unknown[] = [];
            let cur = to;
            while (cur !== from) {
              const p = prev.get(cur)!;
              edges.unshift(p.edge);
              nodes.unshift(p.node);
              cur = p.node;
            }
            return { nodes, edges };
          }
          next.push(peer);
        }
      }
    }
    frontier = next;
  }
  return null;
}

function impactSet(ctx: PlatformContext, root: string, via: string[], direction: 'down' | 'up'): Set<string> {
  const seen = new Set<string>([root]);
  let frontier = [root];
  while (frontier.length) {
    const next: string[] = [];
    for (const r of ctx.stores.relationships.values()) {
      if (via.length && !via.includes(r.type)) continue;
      for (const id of frontier) {
        const peer = direction === 'down' ? (r.from_entity === id ? r.to_entity : null) : r.to_entity === id ? r.from_entity : null;
        if (peer && !seen.has(peer)) {
          seen.add(peer);
          next.push(peer);
        }
      }
    }
    frontier = next;
  }
  return seen;
}

function centroid(e: Entity): LonLat | null {
  if (!e.geometry) return null;
  if (e.geometry.kind === 'point') return e.geometry.coordinates;
  if (e.geometry.kind === 'line') return e.geometry.coordinates[Math.floor(e.geometry.coordinates.length / 2)];
  if (e.geometry.kind === 'polygon') {
    const ring = e.geometry.coordinates[0];
    return [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];
  }
  return null;
}

function spatialFilter(ctx: PlatformContext, polygon: [number, number][], types?: string[]): Set<string> {
  const out = new Set<string>();
  for (const e of ctx.stores.entities.values()) {
    if (types?.length && !e.types.some((t) => types.includes(t))) continue;
    const c = e.entity_id.startsWith('twn-vsl-') ? vesselStateAt(ctx.world, e.entity_id, ctx.clock.nowMs()).pos : centroid(e);
    if (c && pointInPolygon(c, polygon)) out.add(e.entity_id);
  }
  return out;
}

function nearFilter(ctx: PlatformContext, entityId: string, radiusM: number, types?: string[]): Set<string> {
  const root = ctx.stores.entities.get(entityId);
  const rc = root ? centroid(root) : null;
  const out = new Set<string>();
  if (!rc) return out;
  const degLat = radiusM / 110_574;
  for (const e of ctx.stores.entities.values()) {
    if (e.entity_id === entityId) continue;
    if (types?.length && !e.types.some((t) => types.includes(t))) continue;
    const c = e.entity_id.startsWith('twn-vsl-') ? vesselStateAt(ctx.world, e.entity_id, ctx.clock.nowMs()).pos : centroid(e);
    if (!c) continue;
    const dLat = (c[1] - rc[1]) * 110_574;
    const dLon = (c[0] - rc[0]) * 111_320 * Math.cos((rc[1] * Math.PI) / 180);
    if (Math.hypot(dLat, dLon) <= radiusM || Math.abs(c[1] - rc[1]) < degLat * 0) out.add(e.entity_id);
  }
  out.add(entityId);
  return out;
}

// --- cypher-subset parser: MATCH (n:port.Berth) WHERE n.status = 'available' RETURN n LIMIT 20
//     MATCH (a {id:'twn-berth-b4'})-[r:servedBy*1..2]-(b) RETURN b
interface ParsedQuery {
  kind: 'byType' | 'expand';
  type?: string;
  where?: { prop: string; op: string; value: string | number };
  rootId?: string;
  relTypes?: string[];
  hops?: number;
  limit?: number;
}

function parseCypherSubset(q: string): ParsedQuery | null {
  const query = q.trim().replace(/\s+/g, ' ');
  const expand = query.match(
    /^MATCH \((?:\w+)? ?\{ ?id: ?'([^']+)' ?\}\)-\[(?:\w+)?(?::(\w+(?:\|\w+)*))?(?:\*1\.\.(\d))?\]-(?:>)?\((?:\w+)?\) RETURN .+?(?: LIMIT (\d+))?$/i,
  );
  if (expand) {
    return {
      kind: 'expand',
      rootId: expand[1],
      relTypes: expand[2] ? expand[2].split('|') : undefined,
      hops: expand[3] ? parseInt(expand[3], 10) : 1,
      limit: expand[4] ? parseInt(expand[4], 10) : undefined,
    };
  }
  const byType = query.match(
    /^MATCH \((\w+):([\w.]+)\)(?: WHERE \1\.(\w+) ?(=|<|>|<=|>=|CONTAINS) ?'?([\w .-]+?)'?)? RETURN \1(?: LIMIT (\d+))?$/i,
  );
  if (byType) {
    return {
      kind: 'byType',
      type: byType[2],
      where: byType[3] ? { prop: byType[3], op: byType[4].toUpperCase(), value: isNaN(Number(byType[5])) ? byType[5] : Number(byType[5]) } : undefined,
      limit: byType[6] ? parseInt(byType[6], 10) : undefined,
    };
  }
  return null;
}

function executeParsed(p: ParsedQuery, ctx: PlatformContext): Set<string> {
  if (p.kind === 'expand' && p.rootId) {
    const set = neighborhood(ctx, p.rootId, p.hops ?? 1, p.relTypes);
    return p.limit ? new Set([...set].slice(0, p.limit)) : set;
  }
  const out = new Set<string>();
  for (const e of ctx.stores.entities.values()) {
    if (p.type && !e.types.includes(p.type)) continue;
    if (p.where) {
      const v = e.properties[p.where.prop];
      const w = p.where;
      const ok =
        w.op === '=' ? String(v) === String(w.value)
        : w.op === 'CONTAINS' ? String(v ?? '').toLowerCase().includes(String(w.value).toLowerCase())
        : typeof v === 'number' && typeof w.value === 'number'
          ? (w.op === '<' ? v < w.value : w.op === '>' ? v > w.value : w.op === '<=' ? v <= w.value : v >= w.value)
          : false;
      if (!ok) continue;
    }
    out.add(e.entity_id);
    if (p.limit && out.size >= p.limit) break;
  }
  return out;
}

// --- converters (FR-REG-002) ---
function toDtdl(t: TwinTypeDef): Record<string, unknown> {
  return {
    '@context': 'dtmi:dtdl:context;3',
    '@id': `dtmi:twincore:${t.type_id.replace('.', ':')};1`,
    '@type': 'Interface',
    displayName: t.display_name,
    description: t.description,
    extends: t.extends ? [`dtmi:twincore:${t.extends.replace('.', ':')};1`] : undefined,
    contents: [
      ...t.properties.map((p) => ({ '@type': 'Property', name: p.name, schema: p.type === 'number' ? 'double' : p.type === 'boolean' ? 'boolean' : p.type === 'datetime' ? 'dateTime' : 'string' })),
      ...t.telemetry.map((c) => ({ '@type': 'Telemetry', name: c.name, schema: 'double', unit: c.unit })),
      ...t.relationships.map((r) => ({ '@type': 'Relationship', name: r.name, target: `dtmi:twincore:${r.target_type.replace('.', ':')};1` })),
    ],
    'x-lossy-note': 'UCUM units and valid_range carried as annotations; DTDL semantic types mapped best-effort (documented in docs/INTEROP.md).',
  };
}

function toTwinMaker(t: TwinTypeDef): Record<string, unknown> {
  return {
    componentTypeId: (t['x-tm'] as { componentTypeId?: string } | undefined)?.componentTypeId ?? `com.twincore.${t.type_id.toLowerCase()}`,
    description: t.description,
    propertyDefinitions: Object.fromEntries([
      ...t.properties.map((p) => [p.name, { dataType: { type: p.type === 'number' ? 'DOUBLE' : 'STRING' }, isTimeSeries: false }]),
      ...t.telemetry.map((c) => [c.name, { dataType: { type: 'DOUBLE' }, isTimeSeries: true, unit: c.unit }]),
    ]),
  };
}

function toNgsiLd(e: Entity, keyValues: boolean): Record<string, unknown> {
  const base: Record<string, unknown> = {
    id: `urn:ngsi-ld:${e.types[0] ?? 'Entity'}:${e.entity_id}`,
    type: e.types[0] ?? 'Entity',
    '@context': 'https://uri.etsi.org/ngsi-ld/v1/ngsi-ld-core-context.jsonld',
  };
  if (keyValues) {
    return { ...base, name: e.display_name, ...e.properties };
  }
  const props = Object.fromEntries(
    Object.entries(e.properties).map(([k, v]) => [k, { type: 'Property', value: v }]),
  );
  return {
    ...base,
    name: { type: 'Property', value: e.display_name },
    ...props,
    ...(e.geometry?.kind === 'point'
      ? { location: { type: 'GeoProperty', value: { type: 'Point', coordinates: e.geometry.coordinates } } }
      : {}),
  };
}
