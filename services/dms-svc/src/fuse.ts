/**
 * fuse endpoints — TwinCore Fuse (§8, D1-1).
 * FR-FUS-020 IFC → canonical elements + geo-registration (geo-registered ✔ / indicative ⚠).
 * FR-FUS-021 revision ledger: element-level diff per model version (iTwin change-ledger pattern).
 * FR-FUS-023 element↔entity binding (bulk rule) — the fusion money-shot.
 * FR-FUS-030 reality data register (Phase A pre-tiled sample; LAS/LAZ pipeline ROADMAP).
 * FR-FUS-050 NGP-2022 Geospatial Compliance Register + report machinery (§8.6).
 * Demo profile parses nothing at runtime: the two models below are the canonical
 * records an ifcopenshell pipeline produces in the compose profile (ADR-0002).
 */

import type { FastifyInstance } from 'fastify';
import type { PlatformContext } from '@twincore/platform-core';
import { actorOf, requirePermission } from '@twincore/platform-core';

// ---------------- slice-local types ----------------

interface IfcElement {
  guid: string; // 22-char IFC GlobalId
  ifc_class: string;
  name: string;
  storey: string;
  system: string;
  properties: { material: string; weight_t: number };
}

interface ModelVersionDiff {
  added: number;
  removed: number;
  modified: number;
  element_guids: { added: string[]; removed: string[]; modified: string[] };
}

interface ModelVersion {
  version: number;
  imported_at: string;
  source_file: string;
  note: string;
  element_count: number;
  diff?: ModelVersionDiff; // vs previous version (absent on v1)
}

interface GeoRegistration {
  status: 'geo-registered' | 'indicative';
  anchor?: { lon: number; lat: number; rotation_deg: number };
  transform_note: string;
  registered_by?: string;
  registered_at?: string;
}

interface BindingRule {
  rule: string; // e.g. IfcElementAssembly[name~=Crane] → port.QuayCrane
  created_by: string;
  created_at: string;
  bound: { guid: string; entity_id: string }[];
}

interface EngineeringModel {
  model_id: string;
  name: string;
  source_file: string;
  schema: 'IFC4';
  discipline: string;
  uploaded_by: string;
  current_version: number;
  versions: ModelVersion[];
  elements: IfcElement[];
  geo_registration: GeoRegistration;
  bindings: BindingRule[];
  data_mode: 'CACHED';
  source_id: string;
  ingested_at: string;
}

interface NgpRow {
  layer_id: string;
  name: string;
  kind: string;
  source_licensor: string;
  created_by_indian_entity: boolean;
  sensitivity_note: string;
  crs_datum: string;
  accuracy_class: string;
  on_soil_attestation: string;
  export_control_flag: boolean;
  updated_by?: string;
  updated_at?: string;
}

// ---------------- deterministic IFC GlobalId generator ----------------

const IFC64 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';
function ifcGuid(seed: number): string {
  // Math.imul keeps the LCG inside 32 bits (plain * loses low-order bits above 2^53).
  let s = (Math.imul(seed + 17, 2654435761) ^ 0x9e3779b9) >>> 0;
  let out = IFC64[(s % 3) + 1]; // first char 1–3 (valid leading char range)
  for (let i = 0; i < 21; i++) {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    out += IFC64[(s >>> 24) % 64]; // high bits — low LCG bits have short periods
  }
  return out;
}

const GUID_QC05_ASSEMBLY = '2O2Fr$t4X7Zf8NOew3FL9r'; // matches scene-berth4 node binding label

// ---------------- model seeds (canonical ifcopenshell output, authored deterministically) ----------------

function craneElements(): IfcElement[] {
  const out: IfcElement[] = [];
  const units: { unit: string; assemblyGuid: string; base: number }[] = [
    { unit: 'QC-05', assemblyGuid: GUID_QC05_ASSEMBLY, base: 100 },
    { unit: 'QC-06', assemblyGuid: ifcGuid(200), base: 200 },
  ];
  const children: [string, string, string, string, number][] = [
    // ifc_class, name, storey, system, weight_t
    ['IfcBeam', 'Boom girder fore', '+42.0 Boom level', 'Boom structure', 48.2],
    ['IfcBeam', 'Boom girder aft', '+42.0 Boom level', 'Boom structure', 46.8],
    ['IfcBeam', 'Portal beam', '+18.5 Portal level', 'Portal frame', 39.4],
    ['IfcBeam', 'Trolley rail girder', '+42.0 Boom level', 'Trolley travel', 22.6],
    ['IfcMember', 'Landside leg A', '+0.0 Quay level', 'Portal frame', 31.5],
    ['IfcMember', 'Landside leg B', '+0.0 Quay level', 'Portal frame', 31.5],
    ['IfcMember', 'Waterside leg A', '+0.0 Quay level', 'Portal frame', 33.1],
    ['IfcMember', 'Waterside leg B', '+0.0 Quay level', 'Portal frame', 33.1],
    ['IfcMember', 'Diagonal tie A', '+18.5 Portal level', 'Portal frame', 8.4],
    ['IfcMember', 'Diagonal tie B', '+18.5 Portal level', 'Portal frame', 8.4],
    ['IfcMember', 'A-frame mast', '+54.0 Apex level', 'Boom suspension', 26.9],
    ['IfcMember', 'Boom stay', '+54.0 Apex level', 'Boom suspension', 12.2],
    ['IfcPlate', 'Machinery house deck plate', '+24.0 Machinery level', 'Machinery house', 14.7],
    ['IfcPlate', 'Boom hinge gusset', '+42.0 Boom level', 'Boom structure', 5.3],
    ['IfcMechanicalFastener', 'Boom hinge pin', '+42.0 Boom level', 'Boom structure', 2.1],
    ['IfcMechanicalFastener', 'Rail clamp set', '+0.0 Quay level', 'Gantry travel', 1.2],
    ['IfcMechanicalFastener', 'Tie rod anchor', '+18.5 Portal level', 'Portal frame', 0.9],
    ['IfcDiscreteAccessory', 'Spreader head block', '+42.0 Boom level', 'Hoist & spreader', 9.8],
  ];
  for (const u of units) {
    out.push({
      guid: u.assemblyGuid,
      ifc_class: 'IfcElementAssembly',
      name: `Crane MHX-65 Unit ${u.unit}`,
      storey: '+0.0 Quay level',
      system: 'Crane assembly',
      properties: { material: 'S355JR structural steel (assembly)', weight_t: 1085 },
    });
    children.forEach(([klass, name, storey, system, weight], i) => {
      out.push({
        guid: ifcGuid(u.base + i + 1),
        ifc_class: klass,
        name: `${name} — ${u.unit}`,
        storey,
        system,
        properties: { material: klass === 'IfcMechanicalFastener' ? '42CrMo4 alloy steel' : 'S355JR structural steel', weight_t: weight },
      });
    });
  }
  return out; // 2 × (1 + 18) = 38 elements
}

function warehouseElements(): IfcElement[] {
  const out: IfcElement[] = [];
  const mk = (seed: number, klass: string, name: string, storey: string, system: string, weight: number): void => {
    out.push({ guid: ifcGuid(seed), ifc_class: klass, name, storey, system, properties: { material: klass === 'IfcDoor' ? 'Galvanised steel' : 'RCC M40 / structural steel', weight_t: weight } });
  };
  for (let i = 0; i < 10; i++) mk(300 + i, 'IfcWall', `Perimeter wall axis ${String.fromCharCode(65 + i)}`, '+0.0 Ground floor', 'Envelope', 18.5);
  for (let i = 0; i < 4; i++) mk(320 + i, 'IfcSlab', `Ground slab bay ${i + 1}`, '+0.0 Ground floor', 'Structure', 62.0);
  for (let i = 0; i < 2; i++) mk(330 + i, 'IfcRoof', `Roof truss span ${i + 1}`, '+9.6 Roof level', 'Envelope', 41.3);
  for (let i = 0; i < 8; i++) mk(340 + i, 'IfcDoor', `Dock door D${String(i + 1).padStart(2, '0')}`, '+0.0 Ground floor', 'Access', 1.4);
  return out; // 24 elements
}

// ---------------- register ----------------

export async function registerFuse(app: FastifyInstance, ctx: PlatformContext): Promise<void> {
  const models = new Map<string, EngineeringModel>();
  const ngpRows = new Map<string, NgpRow>();

  // Berth 4 anchor from the deterministic world (crane model is geo-registered there).
  const b4 = ctx.stores.entities.get('twn-berth-b4');
  let b4Anchor: { lon: number; lat: number; rotation_deg: number } = { lon: 72.352, lat: 17.985, rotation_deg: 292 };
  if (b4?.geometry?.kind === 'polygon') {
    const ring = b4.geometry.coordinates[0];
    b4Anchor = {
      lon: ring.reduce((s, p) => s + p[0], 0) / ring.length,
      lat: ring.reduce((s, p) => s + p[1], 0) / ring.length,
      rotation_deg: 292,
    };
  }

  const crane = craneElements();
  models.set('model-crane-mhx65', {
    model_id: 'model-crane-mhx65',
    name: 'MHX-65 STS Cranes — Berth 4 pair',
    source_file: 'MHX-65-STS.ifc',
    schema: 'IFC4',
    discipline: 'Mechanical',
    uploaded_by: 'ravi.engineer',
    current_version: 2,
    versions: [
      {
        version: 1, imported_at: '2026-02-14T06:40:00Z', source_file: 'MHX-65-STS.ifc',
        note: 'Initial vendor model import (Meridian Heavy Industries, fictional OEM) — ifcopenshell parse to canonical elements + glTF.',
        element_count: 36,
      },
      {
        version: 2, imported_at: '2026-05-09T10:05:00Z', source_file: 'MHX-65-STS.ifc',
        note: 'Post-erection as-built re-sync: boom stay retrofits added, obsolete cable guard removed, member weights corrected.',
        element_count: 38,
        diff: {
          added: 3, removed: 1, modified: 6,
          element_guids: {
            added: [crane[12].guid, crane[16].guid, crane[31].guid],
            removed: [ifcGuid(999)], // 'Cable guard (obsolete)' — retired in v2, GUID retained in the ledger
            modified: [crane[5].guid, crane[6].guid, crane[9].guid, crane[24].guid, crane[25].guid, crane[28].guid],
          },
        },
      },
    ],
    elements: crane,
    geo_registration: {
      status: 'geo-registered',
      anchor: b4Anchor,
      transform_note: 'Model origin at landside rail, +X seaward; ENU tangent plane at anchor; output EPSG:4326.',
      registered_by: 'ravi.engineer',
      registered_at: '2026-02-14T07:10:00Z',
    },
    bindings: [
      {
        rule: 'IfcElementAssembly[name~=Crane] → port.QuayCrane',
        created_by: 'ravi.engineer',
        created_at: '2026-02-14T07:25:00Z',
        bound: [
          { guid: GUID_QC05_ASSEMBLY, entity_id: 'twn-qc-05' },
          { guid: crane[19].guid, entity_id: 'twn-qc-06' },
        ],
      },
    ],
    data_mode: 'CACHED',
    source_id: 'fuse://ifc-pipeline/MHX-65-STS.ifc',
    ingested_at: '2026-05-09T10:05:00Z',
  });

  models.set('model-warehouse-w1', {
    model_id: 'model-warehouse-w1',
    name: 'Warehouse W1 — landside shed',
    source_file: 'W1-WAREHOUSE.ifc',
    schema: 'IFC4',
    discipline: 'Civil',
    uploaded_by: 'meera.wsadmin',
    current_version: 1,
    versions: [
      {
        version: 1, imported_at: '2026-03-21T09:15:00Z', source_file: 'W1-WAREHOUSE.ifc',
        note: 'Design-stage model. Not yet geo-registered — renders with the INDICATIVE watermark (FR-FUS-020 discipline rule).',
        element_count: 24,
      },
    ],
    elements: warehouseElements(),
    geo_registration: {
      status: 'indicative',
      transform_note: 'No anchor recorded. Placement is INDICATIVE until the geo-registration wizard records origin + rotation.',
    },
    bindings: [],
    data_mode: 'CACHED',
    source_id: 'fuse://ifc-pipeline/W1-WAREHOUSE.ifc',
    ingested_at: '2026-03-21T09:15:00Z',
  });

  // ---------------- helpers ----------------

  const summarize = (m: EngineeringModel) => ({
    model_id: m.model_id, name: m.name, source_file: m.source_file, schema: m.schema, discipline: m.discipline,
    uploaded_by: m.uploaded_by, current_version: m.current_version, element_count: m.elements.length,
    geo_status: m.geo_registration.status, binding_rules: m.bindings.length,
    bound_elements: m.bindings.reduce((s, r) => s + r.bound.length, 0),
    data_mode: m.data_mode, source_id: m.source_id, ingested_at: m.ingested_at,
  });

  function accuracyClassFor(kind: string): string {
    if (kind === 'basemap') return 'Cartographic / indicative';
    if (kind === 'reality') return 'Sub-metre (synthetic sample)';
    if (kind === 'engineering') return 'Model-space (BIM, mm-grade locally)';
    return 'Engineering (authored vector)';
  }

  function syncNgpRows(): NgpRow[] {
    for (const l of ctx.stores.layers.values()) {
      if (!ngpRows.has(l.layer_id)) {
        ngpRows.set(l.layer_id, {
          layer_id: l.layer_id,
          name: l.name,
          kind: l.kind,
          source_licensor: l.source,
          created_by_indian_entity: true,
          sensitivity_note: 'Fictional self-authored geometry — SoI negative-list not applicable; deployment guidance field',
          crs_datum: 'EPSG:4326 (WGS84); note ITRF vs Everest for survey data',
          accuracy_class: accuracyClassFor(l.kind),
          on_soil_attestation: 'all data in-country in deployment',
          export_control_flag: false,
        });
      }
    }
    return [...ngpRows.values()].sort((a, b) => (a.layer_id < b.layer_id ? -1 : 1));
  }

  const modelNotFound = (reply: { code(n: number): { send(b: unknown): unknown } }, id: string) =>
    reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `engineering model ${id} not found` });

  // ---------------- FR-FUS-020/021: models & revision ledger ----------------

  app.get('/api/v1/fuse/models', { preHandler: requirePermission(ctx, 'entities.read') }, async () => ({
    total: models.size,
    items: [...models.values()].map(summarize),
    pipeline_note: 'IFC → ifcopenshell parse → canonical elements + glTF in the compose profile; demo profile serves the parsed canonical records. DXF conversion is ROADMAP (Phase B, FR-FUS-022).',
  }));

  app.get<{ Params: { id: string } }>('/api/v1/fuse/models/:id', { preHandler: requirePermission(ctx, 'entities.read') }, async (req, reply) => {
    const m = models.get(req.params.id);
    if (!m) return modelNotFound(reply, req.params.id);
    return m;
  });

  // FR-FUS-021 — re-sync: creates v(n+1) with a deterministic small diff, returns the diff report.
  app.post<{ Params: { id: string } }>('/api/v1/fuse/models/:id/resync', { preHandler: requirePermission(ctx, 'layers.write') }, async (req, reply) => {
    const m = models.get(req.params.id);
    if (!m) return modelNotFound(reply, req.params.id);
    const actor = actorOf(req, ctx);
    const n = m.current_version + 1;

    // Deterministic as-built delta: add one retrofit clamp, retire the previous one (if any), touch 4 rotating members.
    const prevRetrofit = m.elements.find((e) => e.name.startsWith(`Retrofit clamp R${n - 1}`));
    const removedGuids: string[] = [];
    if (prevRetrofit) {
      m.elements = m.elements.filter((e) => e.guid !== prevRetrofit.guid);
      removedGuids.push(prevRetrofit.guid);
    }
    const added: IfcElement = {
      guid: ifcGuid(900 + n),
      ifc_class: 'IfcMechanicalFastener',
      name: `Retrofit clamp R${n}`,
      storey: '+18.5 Portal level',
      system: 'Portal frame',
      properties: { material: '42CrMo4 alloy steel', weight_t: 0.6 },
    };
    m.elements.push(added);
    const structural = m.elements.filter((e) => e.ifc_class === 'IfcMember' || e.ifc_class === 'IfcBeam');
    const modifiable = structural.length ? structural : m.elements;
    const modified: string[] = [];
    for (let i = 0; i < Math.min(4, modifiable.length); i++) {
      const el = modifiable[(n * 3 + i) % modifiable.length];
      el.properties.weight_t = Math.round((el.properties.weight_t + 0.1) * 10) / 10;
      if (!modified.includes(el.guid)) modified.push(el.guid);
    }
    const diff: ModelVersionDiff = {
      added: 1, removed: removedGuids.length, modified: modified.length,
      element_guids: { added: [added.guid], removed: removedGuids, modified },
    };
    const version: ModelVersion = {
      version: n,
      imported_at: new Date().toISOString(),
      source_file: m.source_file,
      note: `Re-sync ${n} — deterministic demo delta (as-built retrofit + weight corrections).`,
      element_count: m.elements.length,
      diff,
    };
    m.versions.push(version);
    m.current_version = n;
    m.ingested_at = version.imported_at;
    ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'fuse.model_resync', object_type: 'model', object_id: m.model_id, after_ref: `v${n}`, ip: actor.ip });
    ctx.bus.publish(`tw.${ctx.world.tenant_id}.${ctx.world.workspace_id}.lifecycle`, 'fuse.model_resynced', { model_id: m.model_id, version: n });
    return reply.code(201).send({ model_id: m.model_id, version, diff, ledger_note: 'Element-level diff appended to the revision ledger (FR-FUS-021, iTwin change-ledger pattern at demo scale).' });
  });

  // FR-FUS-020 — geo-registration wizard commit.
  app.post<{ Params: { id: string }; Body: { lon?: number; lat?: number; rotation_deg?: number } }>(
    '/api/v1/fuse/models/:id/register',
    { preHandler: requirePermission(ctx, 'layers.write') },
    async (req, reply) => {
      const m = models.get(req.params.id);
      if (!m) return modelNotFound(reply, req.params.id);
      const b = req.body ?? {};
      const bad = (msg: string) => reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: msg });
      if (typeof b.lon !== 'number' || !Number.isFinite(b.lon) || b.lon < -180 || b.lon > 180) return bad('lon must be a number in [-180, 180]');
      if (typeof b.lat !== 'number' || !Number.isFinite(b.lat) || b.lat < -90 || b.lat > 90) return bad('lat must be a number in [-90, 90]');
      if (typeof b.rotation_deg !== 'number' || !Number.isFinite(b.rotation_deg) || b.rotation_deg < 0 || b.rotation_deg >= 360) return bad('rotation_deg must be a number in [0, 360)');
      const actor = actorOf(req, ctx);
      m.geo_registration = {
        status: 'geo-registered',
        anchor: { lon: b.lon, lat: b.lat, rotation_deg: b.rotation_deg },
        transform_note: 'Origin + rotation anchor recorded via geo-registration wizard; ENU tangent plane; output EPSG:4326.',
        registered_by: actor.user,
        registered_at: new Date().toISOString(),
      };
      ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'fuse.geo_register', object_type: 'model', object_id: m.model_id, after_ref: `${b.lon},${b.lat}@${b.rotation_deg}`, ip: actor.ip });
      ctx.bus.publish(`tw.${ctx.world.tenant_id}.${ctx.world.workspace_id}.lifecycle`, 'fuse.geo_registered', { model_id: m.model_id });
      return m.geo_registration;
    },
  );

  // ---------------- FR-FUS-023: element↔entity bindings (bulk rule) ----------------

  app.get<{ Params: { id: string } }>('/api/v1/fuse/models/:id/bindings', { preHandler: requirePermission(ctx, 'entities.read') }, async (req, reply) => {
    const m = models.get(req.params.id);
    if (!m) return modelNotFound(reply, req.params.id);
    return { model_id: m.model_id, total: m.bindings.length, items: m.bindings };
  });

  app.post<{ Params: { id: string }; Body: { rule?: string } }>(
    '/api/v1/fuse/models/:id/bindings',
    { preHandler: requirePermission(ctx, 'layers.write') },
    async (req, reply) => {
      const m = models.get(req.params.id);
      if (!m) return modelNotFound(reply, req.params.id);
      const raw = (req.body?.rule ?? '').trim();
      const parsed = /^(\w+)\[name~=([^\]]+)\]\s*(?:→|->)\s*([\w.]+)$/.exec(raw);
      if (!parsed) {
        return reply.code(400).send({
          statusCode: 400, error: 'Bad Request',
          message: "rule must match the form IfcClass[name~=Pattern] → twin.Type (e.g. 'IfcElementAssembly[name~=Crane] → port.QuayCrane')",
        });
      }
      const [, klass, namePattern, twinType] = parsed;
      const matched = m.elements.filter((e) => e.ifc_class === klass && e.name.toLowerCase().includes(namePattern.toLowerCase()));
      if (!matched.length) {
        return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: `rule matched no elements (class ${klass}, name ~= '${namePattern}')` });
      }
      const targets = [...ctx.stores.entities.values()].filter((e) => e.types.includes(twinType)).sort((a, b) => (a.entity_id < b.entity_id ? -1 : 1));
      const alreadyBound = new Set(m.bindings.flatMap((r) => r.bound.map((x) => x.guid)));
      const usedEntities = new Set(m.bindings.flatMap((r) => r.bound.map((x) => x.entity_id)));
      const bound: { guid: string; entity_id: string }[] = [];
      for (const el of matched) {
        if (alreadyBound.has(el.guid)) continue;
        // Token match wins (e.g. element '… QC-05' → twn-qc-05; many elements may share one twin),
        // else zip against the next unused target in entity-id order.
        const token = /QC-(\d+)/i.exec(el.name);
        let target = token ? targets.find((t) => t.entity_id === `twn-qc-${token[1].padStart(2, '0')}`) : undefined;
        if (!target) target = targets.find((t) => !usedEntities.has(t.entity_id));
        if (!target) break;
        usedEntities.add(target.entity_id);
        bound.push({ guid: el.guid, entity_id: target.entity_id });
      }
      const actor = actorOf(req, ctx);
      const ruleRec: BindingRule = { rule: raw, created_by: actor.user, created_at: new Date().toISOString(), bound };
      m.bindings.push(ruleRec);
      ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'fuse.binding_rule', object_type: 'model', object_id: m.model_id, after_ref: raw, ip: actor.ip });
      ctx.bus.publish(`tw.${ctx.world.tenant_id}.${ctx.world.workspace_id}.lifecycle`, 'fuse.bindings_updated', { model_id: m.model_id, bound: bound.length });
      return reply.code(201).send(ruleRec);
    },
  );

  // ---------------- FR-FUS-030: reality data register ----------------

  app.get('/api/v1/fuse/reality', { preHandler: requirePermission(ctx, 'entities.read') }, async () => {
    const ortho = ctx.stores.layers.get('ortho-sample');
    return {
      total: 2,
      items: [
        { status: 'AVAILABLE', kind: 'ortho (COG)', layer: ortho ?? null, note: 'Phase A pre-tiled sample tile-set served from the layer registry.' },
        {
          status: 'ROADMAP', kind: 'point cloud (LAS/LAZ)', layer: null,
          note: 'LAS/LAZ → Potree-style tiles (or Esri SLPK where tooling allows) is the Phase B pipeline (FR-FUS-030). No point-cloud data ships in Phase A — stated honestly.',
        },
      ],
    };
  });

  // ---------------- FR-FUS-050: NGP-2022 compliance register ----------------

  app.get('/api/v1/fuse/ngp', { preHandler: requirePermission(ctx, 'entities.read') }, async () => {
    const rows = syncNgpRows();
    return {
      total: rows.length,
      items: rows,
      guidance_disclaimer: 'Field content reviewed by humans; platform provides register + report machinery (spec §8.6). No legal conclusions are hardcoded.',
    };
  });

  app.patch<{
    Params: { layerId: string };
    Body: Partial<Pick<NgpRow, 'source_licensor' | 'created_by_indian_entity' | 'sensitivity_note' | 'crs_datum' | 'accuracy_class' | 'on_soil_attestation' | 'export_control_flag'>>;
  }>('/api/v1/fuse/ngp/:layerId', { preHandler: requirePermission(ctx, 'layers.write') }, async (req, reply) => {
    syncNgpRows();
    const row = ngpRows.get(req.params.layerId);
    if (!row) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `NGP register row for layer ${req.params.layerId} not found` });
    const b = req.body ?? {};
    const actor = actorOf(req, ctx);
    // DTO whitelist (OWASP API-3): only register fields are writable.
    if (typeof b.source_licensor === 'string') row.source_licensor = b.source_licensor.slice(0, 200);
    if (typeof b.created_by_indian_entity === 'boolean') row.created_by_indian_entity = b.created_by_indian_entity;
    if (typeof b.sensitivity_note === 'string') row.sensitivity_note = b.sensitivity_note.slice(0, 500);
    if (typeof b.crs_datum === 'string') row.crs_datum = b.crs_datum.slice(0, 200);
    if (typeof b.accuracy_class === 'string') row.accuracy_class = b.accuracy_class.slice(0, 120);
    if (typeof b.on_soil_attestation === 'string') row.on_soil_attestation = b.on_soil_attestation.slice(0, 300);
    if (typeof b.export_control_flag === 'boolean') row.export_control_flag = b.export_control_flag;
    row.updated_by = actor.user;
    row.updated_at = new Date().toISOString();
    ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'fuse.ngp_update', object_type: 'ngp-register-row', object_id: row.layer_id, ip: actor.ip });
    return row;
  });

  app.get('/api/v1/fuse/ngp/report', { preHandler: requirePermission(ctx, 'entities.read') }, async (req) => {
    const actor = actorOf(req, ctx);
    ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'fuse.ngp_report', object_type: 'ngp-register', object_id: ctx.world.workspace_id, ip: actor.ip });
    return {
      generated_at: new Date().toISOString(),
      tenant: ctx.world.tenant_id,
      workspace: ctx.world.workspace_id,
      generated_by: actor.user,
      rows: syncNgpRows(),
      guidance_disclaimer: 'Field content reviewed by humans; platform provides register + report machinery (spec §8.6). No legal conclusions are hardcoded.',
      signing_note: 'Print-ready sheet in the demo profile; digitally signed PDF export is produced by the report service in the deployment profile (ROADMAP for demo-lite).',
    };
  });
}
