/**
 * ingest-svc — Connector runtime, catalog, wizard endpoints, schema registry,
 * DLQ, backfill jobs, federated read example and broker console.
 * D1-1 (multi-source integration), D1-5 (middleware & brokers).
 * FR-ING-001 (wizard: test → discover → map → activate, live-wire moment),
 * FR-ING-002 (schema registry + quarantine diff), FR-ING-003 (DLQ + reprocess),
 * FR-ING-004 (backfill jobs), FR-ING-005 (federated read, data-in-place),
 * FR-STO-004 (broker/middleware console).
 */

import type { FastifyInstance } from 'fastify';
import { ulid } from 'ulid';
import {
  callStatusAt, channelValue, channelsFor, unitFor,
  type ConnectorInstance, type ConnectorMeta, type DataMode, type FieldMapping,
  type SchemaVersion, type TelemetryPoint,
} from '@twincore/shared';
import type { PlatformContext } from '@twincore/platform-core';
import { actorOf, requirePermission } from '@twincore/platform-core';

// ---------------------------------------------------------------------------
// Connector catalog (§6.2). Phase A ships; Phase B is an honest ROADMAP stub.
// ---------------------------------------------------------------------------

const CATALOG: ConnectorMeta[] = [
  {
    connector_id: 'mqtt', name: 'MQTT', category: 'IoT/Sensors', icon: 'mqtt', phase: 'A',
    description: 'Mosquitto/any MQTT 3.1.1-5 broker: TLS, topic templates, JSONPath mapping. Demo source: simulated sensor fleet (tide, met, air quality).',
    config_schema: {
      type: 'object',
      required: ['broker', 'topics'],
      properties: {
        broker: { type: 'string', title: 'Broker URL', description: 'e.g. mqtts://mosquitto:8883' },
        topics: { type: 'array', items: { type: 'string' }, title: 'Topics', description: 'Comma-separated topic filters, e.g. sagarpur/tide/+' },
        qos: { type: 'number', enum: [0, 1, 2], default: 1, title: 'QoS' },
        tls: { type: 'boolean', default: true, title: 'TLS' },
      },
    },
  },
  {
    connector_id: 'opcua', name: 'OPC UA', category: 'OT/SCADA', icon: 'opcua', phase: 'A',
    description: 'OPC UA client: browse address space, subscribe to nodes. Demo source: bundled server simulating quay-crane PLC tags.',
    config_schema: {
      type: 'object',
      required: ['endpoint', 'nodes'],
      properties: {
        endpoint: { type: 'string', title: 'Endpoint', description: 'opc.tcp://host:4840/path' },
        security: { type: 'string', enum: ['None', 'Basic256Sha256'], default: 'Basic256Sha256', title: 'Security policy' },
        nodes: { type: 'array', items: { type: 'string' }, title: 'Node ids', description: 'e.g. ns=2;s=QC*.SpreaderHeight' },
      },
    },
  },
  {
    connector_id: 'kafka', name: 'Kafka consumer', category: 'Streams', icon: 'kafka', phase: 'A',
    description: 'Consume an external Kafka topic into the mapping engine. Demo source: gate-event topic from the simulator.',
    config_schema: {
      type: 'object',
      required: ['brokers', 'topic'],
      properties: {
        brokers: { type: 'array', items: { type: 'string' }, title: 'Bootstrap brokers' },
        topic: { type: 'string', title: 'Topic' },
        group: { type: 'string', default: 'twincore-ingest', title: 'Consumer group' },
      },
    },
  },
  {
    connector_id: 'ais', name: 'AIS/NMEA', category: 'Maritime', icon: 'ais', phase: 'A',
    description: 'AIVDM sentence decoder (ITU-R M.1371): file replay + TCP. Demo source: synthetic AIS replay around the fictional port, SIMULATED-stamped.',
    config_schema: {
      type: 'object',
      required: ['mode', 'source'],
      properties: {
        mode: { type: 'string', enum: ['replay', 'tcp'], default: 'replay', title: 'Mode' },
        source: { type: 'string', title: 'Source', description: 'Replay file ref or tcp://host:port' },
        rate_hz: { type: 'number', default: 0.5, title: 'Replay rate (Hz)' },
      },
    },
  },
  {
    connector_id: 'http-pull', name: 'HTTP Pull', category: 'REST', icon: 'http', phase: 'A',
    description: 'Scheduled REST pull with backoff, pagination and JSONPath/JMESPath mapping. Demo sources: mock weather API, mock TOS schedule.',
    config_schema: {
      type: 'object',
      required: ['url', 'interval_s'],
      properties: {
        url: { type: 'string', title: 'URL' },
        interval_s: { type: 'number', default: 300, title: 'Poll interval (s)' },
        jsonpath: { type: 'string', title: 'JSONPath root', description: 'e.g. $.observations[*]' },
        auth_header: { type: 'string', title: 'Authorization header (optional)' },
      },
    },
  },
  {
    connector_id: 'webhook-push', name: 'Webhook Push', category: 'REST', icon: 'webhook', phase: 'A',
    description: 'Inbound webhook endpoint: the source POSTs envelopes to a signed platform URL.',
    config_schema: {
      type: 'object',
      required: ['path_suffix'],
      properties: {
        path_suffix: { type: 'string', title: 'Endpoint suffix', description: 'POST /api/v1/ingest/webhook/<suffix>' },
        secret: { type: 'string', title: 'HMAC secret (optional)' },
        content_type: { type: 'string', enum: ['application/json', 'text/csv'], default: 'application/json', title: 'Content type' },
      },
    },
  },
  {
    connector_id: 'file-drop', name: 'File Drop', category: 'Files/Batch', icon: 'file', phase: 'A',
    description: 'MinIO bucket / SFTP watch: CSV, Parquet, JSON, Excel with mapping wizard. Demo source: historical container-moves CSV.',
    config_schema: {
      type: 'object',
      required: ['bucket', 'prefix'],
      properties: {
        bucket: { type: 'string', title: 'Bucket' },
        prefix: { type: 'string', title: 'Prefix', description: 'e.g. container-moves/' },
        formats: { type: 'array', items: { type: 'string' }, default: ['csv'], title: 'Formats' },
        watch: { type: 'boolean', default: true, title: 'Watch for new objects' },
      },
    },
  },
  {
    connector_id: 'spatial-import', name: 'Spatial Layer Import', category: 'Spatial', icon: 'layers', phase: 'A',
    description: 'GeoJSON / Shapefile / KML / GeoPackage layer import into the layer registry (fuse-svc pipeline).',
    config_schema: {
      type: 'object',
      required: ['format'],
      properties: {
        format: { type: 'string', enum: ['geojson', 'shapefile', 'kml', 'gpkg'], title: 'Format' },
        crs: { type: 'string', default: 'EPSG:4326', title: 'Source CRS' },
        layer_name: { type: 'string', title: 'Layer name' },
      },
    },
  },
  {
    connector_id: 'arcgis-feature', name: 'ArcGIS Feature Service', category: 'Spatial', icon: 'arcgis', phase: 'A',
    description: 'Consume an Esri Feature Service (REST) as an operational layer with a refresh policy.',
    config_schema: {
      type: 'object',
      required: ['service_url'],
      properties: {
        service_url: { type: 'string', title: 'Service URL' },
        layer_id: { type: 'number', default: 0, title: 'Layer id' },
        refresh_s: { type: 'number', default: 900, title: 'Refresh (s)' },
      },
    },
  },
  {
    connector_id: 'ifc', name: 'IFC Model', category: 'Engineering', icon: 'bim', phase: 'A',
    description: 'IFC 2x3/4 upload via the fuse-svc pipeline: elements, storeys, glTF for viz, geo-registration wizard (§8.3).',
    config_schema: {
      type: 'object',
      required: ['file_ref'],
      properties: {
        file_ref: { type: 'string', title: 'File reference' },
        schema_version: { type: 'string', enum: ['IFC2x3', 'IFC4'], default: 'IFC4', title: 'IFC schema' },
      },
    },
  },
  {
    connector_id: 'gltf', name: 'glTF / GLB', category: 'Engineering', icon: 'model', phase: 'A',
    description: 'glTF 2.0 asset import into the scene asset library.',
    config_schema: {
      type: 'object',
      required: ['file_ref'],
      properties: {
        file_ref: { type: 'string', title: 'File reference' },
        draco: { type: 'boolean', default: false, title: 'Draco compressed' },
      },
    },
  },
  {
    connector_id: 'cdc-lite', name: 'Database CDC-lite', category: 'Enterprise', icon: 'database', phase: 'B',
    description: 'ROADMAP — Postgres/MySQL poll on updated_at for asset-master sync. Mock ERP asset master in the demo storyline.',
    config_schema: {
      type: 'object',
      required: ['dsn', 'table'],
      properties: {
        dsn: { type: 'string', title: 'DSN' },
        table: { type: 'string', title: 'Table' },
        updated_at_column: { type: 'string', default: 'updated_at', title: 'Watermark column' },
      },
    },
  },
  {
    connector_id: 'erp-rest', name: 'ERP/EAM Adapter (REST template)', category: 'Enterprise', icon: 'erp', phase: 'B',
    description: 'ROADMAP — generic REST adapter template for ERP/EAM federation (SAP-style mock in demo).',
    config_schema: {
      type: 'object',
      required: ['base_url'],
      properties: {
        base_url: { type: 'string', title: 'Base URL' },
        auth: { type: 'string', enum: ['oauth2', 'api-key'], default: 'oauth2', title: 'Auth' },
      },
    },
  },
  {
    connector_id: 'rtsp-events', name: 'RTSP Camera Events', category: 'Video', icon: 'camera', phase: 'B',
    description: 'ROADMAP — camera event metadata (ANPR events) in Phase B; frames Phase C.',
    config_schema: {
      type: 'object',
      required: ['rtsp_url'],
      properties: {
        rtsp_url: { type: 'string', title: 'RTSP URL' },
        events_only: { type: 'boolean', default: true, title: 'Events only (no frames)' },
      },
    },
  },
  {
    connector_id: 'dxf', name: 'DXF Drawing', category: 'Engineering', icon: 'cad', phase: 'B',
    description: 'ROADMAP — DXF layers/polylines to operational layers (FR-FUS-022).',
    config_schema: {
      type: 'object',
      required: ['file_ref'],
      properties: {
        file_ref: { type: 'string', title: 'File reference' },
        layer_filter: { type: 'string', title: 'Layer filter (optional)' },
      },
    },
  },
  {
    connector_id: 'las', name: 'Point Cloud LAS/LAZ', category: 'Engineering', icon: 'pointcloud', phase: 'B',
    description: 'ROADMAP — LAS/LAZ tiling pipeline UI; Phase A consumes pre-tiled reality layers only.',
    config_schema: {
      type: 'object',
      required: ['file_ref'],
      properties: {
        file_ref: { type: 'string', title: 'File reference' },
        pre_tiled: { type: 'boolean', default: true, title: 'Pre-tiled input' },
      },
    },
  },
];

const metaOf = (id: string): ConnectorMeta | undefined => CATALOG.find((c) => c.connector_id === id);

// ---------------------------------------------------------------------------
// Module state: live-wire interval registry (one per instance), backfill jobs.
// ---------------------------------------------------------------------------

const liveWires = new Map<string, ReturnType<typeof setInterval>>();

interface BackfillJob {
  job_id: string;
  instance_id: string;
  from: string;
  to: string;
  state: 'running' | 'completed';
  progress_pct: number;
  started_at: string;
  finished_at?: string;
  points_replayed?: number;
  note: string;
}
const backfillJobs = new Map<string, BackfillJob>();
const backfillTimers = new Map<string, ReturnType<typeof setInterval>>();

// Deterministic-ish latency: stable hash of the payload, no wall-clock noise.
function hashLatency(seedStr: string, base: number, spread: number): number {
  let h = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return base + (Math.abs(h) % spread);
}

function missingRequired(meta: ConnectorMeta, config: Record<string, unknown>): string[] {
  const required = (meta.config_schema.required as string[] | undefined) ?? [];
  return required.filter((k) => {
    const v = config?.[k];
    if (v === undefined || v === null || v === '') return true;
    if (Array.isArray(v) && v.length === 0) return true;
    return false;
  });
}

// ---------------------------------------------------------------------------
// register
// ---------------------------------------------------------------------------

export async function registerIngest(app: FastifyInstance, ctx: PlatformContext): Promise<void> {
  const { stores } = ctx;
  const telemetryTopic = `tw.${ctx.world.tenant_id}.${ctx.world.workspace_id}.telemetry`;
  const lifecycleTopic = `tw.${ctx.world.tenant_id}.${ctx.world.workspace_id}.lifecycle`;

  // Channel-count split used to attribute the shared telemetry.batch stream
  // between the MQTT (stations) and OPC UA (cranes) demo connectors.
  const stationChannels = ctx.world.entities
    .filter((e) => /^twn-(tide|met|aq)/.test(e.entity_id))
    .reduce((n, e) => n + channelsFor(e.entity_id).length, 0);
  const craneChannels = ctx.world.entities
    .filter((e) => e.entity_id.startsWith('twn-qc-'))
    .reduce((n, e) => n + channelsFor(e.entity_id).length, 0);

  function busRates(): { batchPoints: number; aisPoints: number; gateEvents: number; wizardByInstance: Map<string, number>; lastAt?: string } {
    const now = Date.now();
    const recent = ctx.bus.recent(telemetryTopic, 250).filter((e) => now - Date.parse(e.time) < 60_000);
    let batchPoints = 0;
    let aisPoints = 0;
    let gateEvents = 0;
    const wizardByInstance = new Map<string, number>();
    for (const e of recent) {
      const count = Number((e.data as { count?: number }).count ?? 1);
      if (e.type === 'telemetry.batch') batchPoints += count;
      else if (e.type === 'ais.batch') aisPoints += count;
      else if (e.type === 'gate.event') gateEvents += 1;
      else if (e.type === 'mqtt.ingest') {
        const id = String((e.data as { instance_id?: string }).instance_id ?? '');
        wizardByInstance.set(id, (wizardByInstance.get(id) ?? 0) + count);
      }
    }
    const lastAt = recent.length ? recent[0].time : undefined;
    return { batchPoints, aisPoints, gateEvents, wizardByInstance, lastAt };
  }

  /** Join stored instance with live bus-derived metrics where sensible (else seeded). */
  function presentInstance(inst: ConnectorInstance): ConnectorInstance & { live_wired: boolean; catalog_name: string } {
    const rates = busRates();
    const metrics = { ...inst.metrics };
    metrics.dlq_depth = stores.dlq.filter((d) => d.instance_id === inst.instance_id && !d.reprocessed).length;
    if (inst.status === 'active') {
      const total = stationChannels + craneChannels || 1;
      let derived = 0;
      if (inst.instance_id === 'conn-mqtt-hydromet') derived = Math.round((rates.batchPoints * stationChannels) / total);
      else if (inst.instance_id === 'conn-opcua-cranes') derived = Math.round((rates.batchPoints * craneChannels) / total);
      else if (inst.instance_id === 'conn-ais-replay') derived = rates.aisPoints;
      else if (inst.instance_id === 'conn-kafka-gate') derived = rates.gateEvents;
      else if (inst.instance_id.startsWith('conn-wizard-')) derived = rates.wizardByInstance.get(inst.instance_id) ?? 0;
      if (derived > 0) {
        metrics.msgs_per_min = derived;
        if (rates.lastAt) metrics.last_event_at = rates.lastAt;
      }
    } else if (inst.status !== 'roadmap') {
      metrics.msgs_per_min = 0;
    }
    return { ...inst, metrics, live_wired: liveWires.has(inst.instance_id), catalog_name: metaOf(inst.connector_id)?.name ?? inst.connector_id };
  }

  /** Resolve the first mapping to a concrete twin binding, if the pattern is a real entity id. */
  function primaryBinding(inst: ConnectorInstance): { entity_id: string; channel: string } | null {
    for (const m of inst.mappings) {
      if (m.target_entity_pattern && stores.entities.has(m.target_entity_pattern) && m.target_channel) {
        return { entity_id: m.target_entity_pattern, channel: m.target_channel };
      }
    }
    return null;
  }

  // -------- FR-ING-001: the live-wire moment ------------------------------
  // A wizard-created MQTT instance, once activated, records REAL points every
  // 5 s: the deterministic signal value is re-stamped LIVE with an mqtt://
  // source_id, recorded via ctx.telemetry.record and pushed on the telemetry
  // channel — ctx.dataModeFor() then reports LIVE for the mapped entity, and
  // the twin card + DATA_MODE banner show a LIVE chip. One interval per
  // instance, stopped on pause/delete.
  function startLiveWire(inst: ConnectorInstance): void {
    stopLiveWire(inst.instance_id);
    const broker = String(inst.config.broker ?? 'mqtts://mosquitto:8883').replace(/^\w+:\/\//, '');
    const topics = Array.isArray(inst.config.topics) ? (inst.config.topics as unknown[]).map(String) : [];
    const topic = topics[0] ?? 'sagarpur/tide/t1';
    const binding = primaryBinding(inst) ?? { entity_id: 'twn-tide-t1', channel: 'water_level' };
    const mapping = inst.mappings.find((m) => m.target_entity_pattern === binding.entity_id);
    const handle = setInterval(() => {
      const t = ctx.clock.nowMs();
      const raw = channelValue(ctx.world, binding.entity_id, binding.channel, t);
      const value = raw === undefined ? 0 : +raw.toFixed(3);
      const point: TelemetryPoint = {
        entity_id: binding.entity_id,
        channel: binding.channel,
        ts: new Date(t).toISOString(),
        value,
        unit: mapping?.unit_to || unitFor(binding.channel),
        quality: 'good',
        data_mode: 'LIVE',
        source_id: `mqtt://${broker}/${topic}`,
        ingested_at: new Date().toISOString(),
      };
      ctx.telemetry.record(point);
      ctx.push('telemetry', { t: point.ts, mode: ctx.clock.state().mode, points: [point] });
      ctx.bus.publish(telemetryTopic, 'mqtt.ingest', {
        instance_id: inst.instance_id, entity_id: binding.entity_id, channel: binding.channel, count: 1,
        data_mode: 'LIVE', source_id: point.source_id, ingested_at: point.ingested_at,
      });
      inst.metrics.last_event_at = point.ingested_at;
    }, 5000);
    liveWires.set(inst.instance_id, handle);
  }

  function stopLiveWire(instanceId: string): void {
    const h = liveWires.get(instanceId);
    if (h) {
      clearInterval(h);
      liveWires.delete(instanceId);
    }
  }

  // ---------- status (kept from the module contract) ----------
  app.get('/api/v1/ingest/status', async () => ({
    service: 'ingest-svc',
    status: 'ok',
    booted_at: ctx.bootedAt,
    live_wires: liveWires.size,
    backfill_jobs: backfillJobs.size,
  }));

  // ---------- Catalog ----------
  app.get('/api/v1/connectors/catalog', { preHandler: requirePermission(ctx, 'connectors.read') }, async () => ({
    total: CATALOG.length,
    phase_note: 'Phase A connectors are operational in this build; Phase B entries are ROADMAP stubs with contract-frozen config schemas (§6.2).',
    items: CATALOG,
  }));

  // ---------- FR-ING-005: federated read (data-in-place) ----------
  // Registered before /:id so the literal path wins route resolution.
  app.get('/api/v1/connectors/federated/berth-plan', { preHandler: requirePermission(ctx, 'connectors.read') }, async () => {
    const now = ctx.clock.nowMs();
    const rows = ctx.world.calls
      .filter((c) => c.etb > now - 2 * 3600_000 && c.etb < now + 24 * 3600_000)
      .map((c) => ({
        call_ref: c.call_ref,
        vessel_id: c.vessel_id,
        vessel: stores.entities.get(c.vessel_id)?.display_name ?? c.vessel_id,
        berth_id: c.berth_id,
        berth: stores.entities.get(c.berth_id)?.display_name ?? c.berth_id,
        etb: new Date(c.etb).toISOString(),
        etd: new Date(c.etd).toISOString(),
        moves_planned: c.moves_planned,
        status: callStatusAt(c, now),
      }));
    return {
      resolver: 'conn-tos-restmock',
      resolved_from: 'https://tos-mock.internal/v1/berth-plan',
      resolver_latency_ms: hashLatency('berth-plan', 28, 30),
      note: 'Resolved live from the source connector at request time — not copied into the store (FR-ING-005 data-in-place, TwinMaker unified-data-access pattern). Source is a mock TOS; payload is SIMULATED.',
      data_mode: 'SIMULATED' as DataMode,
      source_id: 'https://tos-mock.internal/v1/berth-plan',
      ingested_at: new Date().toISOString(),
      total: rows.length,
      items: rows,
    };
  });

  // ---------- Instances ----------
  app.get('/api/v1/connectors', { preHandler: requirePermission(ctx, 'connectors.read') }, async () => {
    const items = [...stores.connectors.values()].map((i) => presentInstance(i));
    return { total: items.length, items };
  });

  app.get<{ Params: { id: string } }>('/api/v1/connectors/:id', { preHandler: requirePermission(ctx, 'connectors.read') }, async (req, reply) => {
    const inst = stores.connectors.get(req.params.id);
    if (!inst) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `connector instance ${req.params.id} not found` });
    const binding = primaryBinding(inst);
    return {
      ...presentInstance(inst),
      primary_binding: binding,
      binding_data_mode: binding ? ctx.dataModeFor(binding.entity_id) : null,
      catalog: metaOf(inst.connector_id) ?? null,
    };
  });

  app.post<{ Body: { connector_id?: string; name?: string; config?: Record<string, unknown>; mappings?: FieldMapping[]; data_mode_default?: DataMode } }>(
    '/api/v1/connectors',
    { preHandler: requirePermission(ctx, 'connectors.write') },
    async (req, reply) => {
      const b = req.body ?? {};
      const meta = metaOf(String(b.connector_id ?? ''));
      if (!meta) return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: `unknown connector_id '${b.connector_id}'` });
      if (meta.phase !== 'A') return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: `${meta.name} is a Phase ${meta.phase} ROADMAP connector — instances cannot be created in this build` });
      if (!b.name || !String(b.name).trim()) return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'name is required' });
      const missing = missingRequired(meta, b.config ?? {});
      if (missing.length) return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: `config missing required field(s): ${missing.join(', ')}` });
      // DTO whitelist (OWASP API-3): copy only known fields, never spread req.body.
      const mappings: FieldMapping[] = (Array.isArray(b.mappings) ? b.mappings : []).map((m) => ({
        source_field: String(m.source_field ?? ''),
        target_entity_pattern: String(m.target_entity_pattern ?? ''),
        target_channel: String(m.target_channel ?? ''),
        transform: m.transform ? String(m.transform) : undefined,
        unit_from: m.unit_from ? String(m.unit_from) : undefined,
        unit_to: m.unit_to ? String(m.unit_to) : undefined,
      })).filter((m) => m.source_field && m.target_entity_pattern && m.target_channel);
      const dataMode: DataMode = b.data_mode_default === 'CACHED' || b.data_mode_default === 'SIMULATED' ? b.data_mode_default : 'LIVE';
      const inst: ConnectorInstance = {
        instance_id: `conn-wizard-${ulid().slice(-8).toLowerCase()}`,
        connector_id: meta.connector_id,
        name: String(b.name).trim(),
        status: 'configuring',
        config: { ...(b.config ?? {}) },
        data_mode_default: dataMode,
        mappings,
        metrics: { msgs_per_min: 0, errors_per_min: 0, dlq_depth: 0 },
        tenant_id: ctx.world.tenant_id,
        workspace_id: ctx.world.workspace_id,
        created_at: new Date().toISOString(),
      };
      stores.connectors.set(inst.instance_id, inst);
      const actor = actorOf(req, ctx);
      ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'connector.create', object_type: 'connector', object_id: inst.instance_id, ip: actor.ip });
      ctx.bus.publish(lifecycleTopic, 'connector.created', { instance_id: inst.instance_id, connector_id: inst.connector_id });
      ctx.push('connectors', { event: 'created', instance_id: inst.instance_id });
      return reply.code(201).send(presentInstance(inst));
    },
  );

  app.post<{ Params: { id: string } }>('/api/v1/connectors/:id/activate', { preHandler: requirePermission(ctx, 'connectors.write') }, async (req, reply) => {
    const inst = stores.connectors.get(req.params.id);
    if (!inst) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `connector instance ${req.params.id} not found` });
    if (inst.status === 'roadmap') return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'ROADMAP stub — cannot be activated in this build' });
    inst.status = 'active';
    // FR-ING-001 golden-path step 3: wizard-created MQTT instances live-wire.
    if (inst.connector_id === 'mqtt' && inst.instance_id.startsWith('conn-wizard-')) startLiveWire(inst);
    const actor = actorOf(req, ctx);
    ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'connector.activate', object_type: 'connector', object_id: inst.instance_id, ip: actor.ip });
    ctx.bus.publish(lifecycleTopic, 'connector.activated', { instance_id: inst.instance_id });
    ctx.push('connectors', { event: 'activated', instance_id: inst.instance_id });
    return presentInstance(inst);
  });

  app.post<{ Params: { id: string } }>('/api/v1/connectors/:id/pause', { preHandler: requirePermission(ctx, 'connectors.write') }, async (req, reply) => {
    const inst = stores.connectors.get(req.params.id);
    if (!inst) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `connector instance ${req.params.id} not found` });
    if (inst.status === 'roadmap') return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'ROADMAP stub — nothing to pause' });
    inst.status = 'paused';
    stopLiveWire(inst.instance_id);
    const actor = actorOf(req, ctx);
    ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'connector.pause', object_type: 'connector', object_id: inst.instance_id, ip: actor.ip });
    ctx.bus.publish(lifecycleTopic, 'connector.paused', { instance_id: inst.instance_id });
    ctx.push('connectors', { event: 'paused', instance_id: inst.instance_id });
    return presentInstance(inst);
  });

  app.delete<{ Params: { id: string } }>('/api/v1/connectors/:id', { preHandler: requirePermission(ctx, 'connectors.write') }, async (req, reply) => {
    const inst = stores.connectors.get(req.params.id);
    if (!inst) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `connector instance ${req.params.id} not found` });
    if (!inst.instance_id.startsWith('conn-wizard-')) {
      return reply.code(409).send({ statusCode: 409, error: 'Conflict', message: 'Seeded demo instance — cannot be deleted in the demo profile. Pause it instead.' });
    }
    stopLiveWire(inst.instance_id);
    stores.connectors.delete(inst.instance_id);
    const actor = actorOf(req, ctx);
    ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'connector.delete', object_type: 'connector', object_id: inst.instance_id, ip: actor.ip });
    ctx.bus.publish(lifecycleTopic, 'connector.deleted', { instance_id: inst.instance_id });
    ctx.push('connectors', { event: 'deleted', instance_id: inst.instance_id });
    return reply.code(204).send();
  });

  // ---------- Test connection (wizard step 3) ----------
  app.post<{ Body: { connector_id?: string; config?: Record<string, unknown> } }>(
    '/api/v1/connectors/test',
    { preHandler: requirePermission(ctx, 'connectors.read') },
    async (req, reply) => {
      const meta = metaOf(String(req.body?.connector_id ?? ''));
      if (!meta) return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: `unknown connector_id '${req.body?.connector_id}'` });
      if (meta.phase !== 'A') return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: `${meta.name} is a Phase ${meta.phase} ROADMAP connector — test unavailable in this build` });
      const config = req.body?.config ?? {};
      const missing = missingRequired(meta, config);
      if (missing.length) {
        return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: `config missing required field(s): ${missing.join(', ')} — fill them and re-run the test` });
      }
      const latency = hashLatency(meta.connector_id + JSON.stringify(config), 14, 46);
      const details: Record<string, string[]> = {
        mqtt: [`Resolved broker ${String(config.broker)}`, 'TLS handshake ok (TLS 1.3, simulated endpoint)', 'CONNACK rc=0 received', `Subscribed ${(Array.isArray(config.topics) ? config.topics : []).length} topic filter(s), QoS ${String(config.qos ?? 1)}`],
        opcua: [`Opened secure channel to ${String(config.endpoint)}`, `Security policy ${String(config.security ?? 'Basic256Sha256')}`, 'Browsed address space: 2 namespaces', `Created subscription on ${(Array.isArray(config.nodes) ? config.nodes : []).length} node filter(s)`],
        kafka: [`Bootstrap ok (${(Array.isArray(config.brokers) ? config.brokers : []).join(', ')})`, `Topic '${String(config.topic)}' found, 3 partitions`, `Joined consumer group '${String(config.group ?? 'twincore-ingest')}'`],
        ais: [`Opened ${String(config.mode ?? 'replay')} source ${String(config.source)}`, 'Parsed 10 AIVDM sentences, checksum ok', 'Position reports decoded (msg types 1/3/5)'],
        'http-pull': [`GET ${String(config.url)} → 200 (simulated endpoint)`, 'Response parsed as JSON', `Poll schedule registered every ${String(config.interval_s ?? 300)} s with exponential backoff`],
        'webhook-push': [`Endpoint /api/v1/ingest/webhook/${String(config.path_suffix)} reserved`, config.secret ? 'HMAC signature verification enabled' : 'No HMAC secret — payloads accepted unsigned (not recommended)'],
        'file-drop': [`Bucket '${String(config.bucket)}' reachable`, `Watching prefix '${String(config.prefix)}'`, `Accepted formats: ${(Array.isArray(config.formats) ? config.formats : ['csv']).join(', ')}`],
        'spatial-import': [`Format ${String(config.format)} accepted`, `CRS ${String(config.crs ?? 'EPSG:4326')} — transform to EPSG:4326 planned`],
        'arcgis-feature': [`Service ${String(config.service_url)} metadata fetched (simulated)`, `Layer ${String(config.layer_id ?? 0)} schema readable`],
        ifc: [`File ${String(config.file_ref)} staged`, 'ifcopenshell parse dry-run ok'],
        gltf: [`File ${String(config.file_ref)} staged`, 'glTF 2.0 validation ok'],
      };
      return {
        ok: true,
        latency_ms: latency,
        connector_id: meta.connector_id,
        details: details[meta.connector_id] ?? ['Configuration validated against the connector schema'],
        note: 'Simulated diagnostic — demo profile exercises the wizard contract without external endpoints.',
      };
    },
  );

  // ---------- Discover schema (wizard step 4) ----------
  app.post<{ Body: { connector_id?: string; config?: Record<string, unknown> } }>(
    '/api/v1/connectors/discover',
    { preHandler: requirePermission(ctx, 'connectors.read') },
    async (req, reply) => {
      const meta = metaOf(String(req.body?.connector_id ?? ''));
      if (!meta) return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: `unknown connector_id '${req.body?.connector_id}'` });
      if (meta.phase !== 'A') return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: `${meta.name} is a Phase ${meta.phase} ROADMAP connector — discovery unavailable in this build` });
      const config = req.body?.config ?? {};
      const missing = missingRequired(meta, config);
      if (missing.length) return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: `config missing required field(s): ${missing.join(', ')}` });
      const fieldsByKind: Record<string, { name: string; type: string; unit?: string; cadence_s?: number; description?: string }[]> = {
        mqtt: [
          { name: 'level_m', type: 'number', unit: 'm', cadence_s: 30, description: 'Water level above chart datum' },
          { name: 'temp_c', type: 'number', unit: 'Cel', cadence_s: 30, description: 'Water temperature' },
          { name: 'station_id', type: 'string', description: 'Reporting station id (topic segment 2)' },
          { name: 'ts', type: 'datetime', description: 'Sample time (UTC)' },
        ],
        opcua: [
          { name: 'ns=2;s=QC01.SpreaderHeight', type: 'number', unit: 'm', cadence_s: 1 },
          { name: 'ns=2;s=QC01.HoistLoad', type: 'number', unit: 't', cadence_s: 1 },
          { name: 'ns=2;s=QC01.TrolleyPos', type: 'number', unit: 'm', cadence_s: 1 },
          { name: 'ns=2;s=QC01.Alarm', type: 'boolean', cadence_s: 1 },
        ],
        kafka: [
          { name: 'lane', type: 'number', description: 'Gate lane number' },
          { name: 'direction', type: 'string', description: 'in | out' },
          { name: 'truck_id', type: 'string' },
          { name: 'ts', type: 'datetime' },
        ],
        ais: [
          { name: 'mmsi', type: 'string' },
          { name: 'lat', type: 'number', unit: 'deg', cadence_s: 2 },
          { name: 'lon', type: 'number', unit: 'deg', cadence_s: 2 },
          { name: 'sog', type: 'number', unit: 'kn', cadence_s: 2 },
          { name: 'cog', type: 'number', unit: 'deg', cadence_s: 2 },
        ],
        'http-pull': [
          { name: 'vis_km', type: 'number', unit: 'km', cadence_s: 300, description: 'Visibility' },
          { name: 'wind_ms', type: 'number', unit: 'm/s', cadence_s: 300 },
          { name: 'rain_mm', type: 'number', unit: 'mm/h', cadence_s: 300 },
          { name: 'obs_time', type: 'datetime' },
        ],
        'webhook-push': [
          { name: 'event_type', type: 'string' },
          { name: 'payload', type: 'object' },
          { name: 'ts', type: 'datetime' },
        ],
        'file-drop': [
          { name: 'block', type: 'string', description: 'CSV column: yard block code' },
          { name: 'moves', type: 'number', description: 'CSV column: container moves' },
          { name: 'teu', type: 'number', unit: 'TEU' },
          { name: 'ts', type: 'datetime', description: 'CSV column: move timestamp' },
        ],
        'spatial-import': [
          { name: 'feature_id', type: 'string' },
          { name: 'geometry', type: 'geometry', description: 'GeoJSON geometry, transformed to EPSG:4326' },
          { name: 'properties', type: 'object' },
        ],
        'arcgis-feature': [
          { name: 'OBJECTID', type: 'number' },
          { name: 'geometry', type: 'geometry' },
          { name: 'attributes', type: 'object' },
        ],
      };
      return {
        connector_id: meta.connector_id,
        source: meta.connector_id === 'mqtt' ? String(config.broker ?? '') : String(config.url ?? config.endpoint ?? config.bucket ?? config.source ?? config.service_url ?? config.file_ref ?? ''),
        discovered_at: new Date().toISOString(),
        cadence_note: 'Cadence observed over a simulated 60 s sampling window.',
        fields: fieldsByKind[meta.connector_id] ?? [{ name: 'value', type: 'number' }, { name: 'ts', type: 'datetime' }],
      };
    },
  );

  // ---------- FR-ING-002: schema registry ----------
  function versionsFor(schema: SchemaVersion): (SchemaVersion & { note: string })[] {
    // v1/v2 are honestly fabricated historical versions of the seeded v3 record:
    // v2→v3 renamed wl_meters → level_m (alias-mapped) and added wind_ms.
    const v1: SchemaVersion & { note: string } = {
      schema_id: schema.schema_id, instance_id: schema.instance_id, version: 1,
      registered_at: new Date(Date.parse(schema.registered_at) - 120 * 24 * 3600_000).toISOString(),
      compatible_with_prev: true,
      fields: [
        { name: 'wl_meters', type: 'number', unit: 'm', cadence_s: 60 },
        { name: 'station', type: 'string' },
        { name: 'ts', type: 'datetime' },
      ],
      note: 'Initial registration at connector activation.',
    };
    const v2: SchemaVersion & { note: string } = {
      schema_id: schema.schema_id, instance_id: schema.instance_id, version: 2,
      registered_at: new Date(Date.parse(schema.registered_at) - 60 * 24 * 3600_000).toISOString(),
      compatible_with_prev: true,
      fields: [
        { name: 'wl_meters', type: 'number', unit: 'm', cadence_s: 30 },
        { name: 'temp_c', type: 'number', unit: 'Cel', cadence_s: 30 },
        { name: 'station', type: 'string' },
        { name: 'ts', type: 'datetime' },
      ],
      note: 'temp_c added; cadence tightened 60 s → 30 s. Backward compatible.',
    };
    const v3: SchemaVersion & { note: string } = {
      ...schema,
      note: 'wl_meters renamed to level_m and station renamed to station_id (source firmware update); mapping aliases applied so historical reads are preserved. wind_ms added; temp_c retired.',
    };
    return [v1, v2, { ...v3, version: 3 }];
  }

  app.get('/api/v1/schemas', { preHandler: requirePermission(ctx, 'connectors.read') }, async () => {
    const items = [...stores.schemas.values()].map((s) => {
      const inst = stores.connectors.get(s.instance_id);
      return {
        schema_id: s.schema_id,
        instance_id: s.instance_id,
        instance_name: inst?.name ?? s.instance_id,
        connector_id: inst?.connector_id ?? 'unknown',
        current_version: s.version,
        quarantine_policy: 'Incompatible payloads are quarantined to the DLQ with the failing schema ref — never silently dropped (FR-ING-002).',
        versions: versionsFor(s),
      };
    });
    return { total: items.length, items };
  });

  app.get<{ Params: { id: string }; Querystring: { from?: string; to?: string } }>(
    '/api/v1/schemas/:id/diff',
    { preHandler: requirePermission(ctx, 'connectors.read') },
    async (req, reply) => {
      const schema = stores.schemas.get(req.params.id);
      if (!schema) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `schema ${req.params.id} not found` });
      const versions = versionsFor(schema);
      const from = parseInt(req.query.from ?? String(schema.version - 1), 10);
      const to = parseInt(req.query.to ?? String(schema.version), 10);
      const a = versions.find((v) => v.version === from);
      const b = versions.find((v) => v.version === to);
      if (!a || !b) return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: `versions must be within 1..${schema.version} (got from=${req.query.from ?? from}, to=${req.query.to ?? to})` });
      const RENAMES: Record<string, string> = { wl_meters: 'level_m', station: 'station_id' };
      const aNames = new Set(a.fields.map((f) => f.name));
      const bNames = new Set(b.fields.map((f) => f.name));
      const renamed = a.fields
        .filter((f) => !bNames.has(f.name) && RENAMES[f.name] && bNames.has(RENAMES[f.name]))
        .map((f) => ({ from: f.name, to: RENAMES[f.name], note: 'Renamed at source; mapping alias applied — historical reads preserved.' }));
      const renamedFrom = new Set(renamed.map((r) => r.from));
      const renamedTo = new Set(renamed.map((r) => r.to));
      const added = b.fields.filter((f) => !aNames.has(f.name) && !renamedTo.has(f.name));
      const removed = a.fields.filter((f) => !bNames.has(f.name) && !renamedFrom.has(f.name));
      const changed = b.fields
        .filter((f) => aNames.has(f.name))
        .map((f) => {
          const prev = a.fields.find((x) => x.name === f.name)!;
          const notes: string[] = [];
          if (prev.type !== f.type) notes.push(`type ${prev.type} → ${f.type}`);
          if (prev.unit !== f.unit) notes.push(`unit ${prev.unit ?? '—'} → ${f.unit ?? '—'}`);
          if (prev.cadence_s !== f.cadence_s) notes.push(`cadence ${prev.cadence_s ?? '—'} s → ${f.cadence_s ?? '—'} s`);
          return { name: f.name, notes };
        })
        .filter((c) => c.notes.length);
      return {
        schema_id: schema.schema_id,
        from_version: from,
        to_version: to,
        compatible: b.compatible_with_prev,
        added,
        removed,
        renamed,
        changed,
        change_note: b.note,
        quarantine: 'On an incompatible change, in-flight payloads that fail the new schema are quarantined to the DLQ with reason and schema ref — reprocess after fixing the mapping. Nothing is silently dropped (FR-ING-002).',
      };
    },
  );

  // ---------- FR-ING-003: dead-letter queue ----------
  app.get<{ Querystring: { instance?: string } }>('/api/v1/dlq', { preHandler: requirePermission(ctx, 'connectors.read') }, async (req) => {
    let items = [...stores.dlq];
    if (req.query.instance) items = items.filter((d) => d.instance_id === req.query.instance);
    return {
      total: items.length,
      quarantined: items.filter((d) => !d.reprocessed).length,
      items: items.map((d) => ({ ...d, instance_name: stores.connectors.get(d.instance_id)?.name ?? d.instance_id })),
    };
  });

  app.post<{ Params: { id: string } }>('/api/v1/dlq/:id/reprocess', { preHandler: requirePermission(ctx, 'connectors.write') }, async (req, reply) => {
    const item = stores.dlq.find((d) => d.id === req.params.id);
    if (!item) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `DLQ item ${req.params.id} not found` });
    if (item.reprocessed) return reply.code(409).send({ statusCode: 409, error: 'Conflict', message: `DLQ item ${item.id} was already reprocessed` });
    item.reprocessed = true;
    const inst = stores.connectors.get(item.instance_id);
    if (inst && inst.metrics.dlq_depth > 0) inst.metrics.dlq_depth -= 1;
    const actor = actorOf(req, ctx);
    ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'dlq.reprocess', object_type: 'dlq-item', object_id: item.id, ip: actor.ip });
    ctx.bus.publish(lifecycleTopic, 'dlq.reprocessed', { id: item.id, instance_id: item.instance_id });
    ctx.push('connectors', { event: 'dlq-reprocessed', id: item.id, instance_id: item.instance_id });
    return { ok: true, item: { ...item, instance_name: inst?.name ?? item.instance_id } };
  });

  // ---------- FR-ING-004: backfill jobs ----------
  app.get('/api/v1/backfill', { preHandler: requirePermission(ctx, 'connectors.read') }, async () => {
    const items = [...backfillJobs.values()].sort((a, b) => (a.started_at < b.started_at ? 1 : -1));
    return { total: items.length, items };
  });

  app.post<{ Body: { instance_id?: string; from?: string; to?: string } }>(
    '/api/v1/backfill',
    { preHandler: requirePermission(ctx, 'connectors.write') },
    async (req, reply) => {
      const b = req.body ?? {};
      const inst = stores.connectors.get(String(b.instance_id ?? ''));
      if (!inst) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `connector instance ${b.instance_id} not found` });
      const from = b.from ? Date.parse(b.from) : NaN;
      const to = b.to ? Date.parse(b.to) : NaN;
      if (!Number.isFinite(from) || !Number.isFinite(to) || from >= to) {
        return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'from/to must be valid ISO timestamps with from < to' });
      }
      if (to - from > 31 * 24 * 3600_000) {
        return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'demo profile caps backfill windows at 31 days — split larger windows into resumable jobs' });
      }
      const job: BackfillJob = {
        job_id: `bf-${ulid().slice(-8).toLowerCase()}`,
        instance_id: inst.instance_id,
        from: new Date(from).toISOString(),
        to: new Date(to).toISOString(),
        state: 'running',
        progress_pct: 0,
        started_at: new Date().toISOString(),
        note: 'Demo-scale window: deterministic history replayed through the mapping engine (resumable, bounded — FR-ING-004).',
      };
      backfillJobs.set(job.job_id, job);
      const timer = setInterval(() => {
        job.progress_pct = Math.min(100, job.progress_pct + 13);
        if (job.progress_pct >= 100) {
          job.state = 'completed';
          job.finished_at = new Date().toISOString();
          job.points_replayed = Math.round(((to - from) / 3600_000) * 120);
          clearInterval(timer);
          backfillTimers.delete(job.job_id);
        }
        ctx.push('backfill-progress', { job_id: job.job_id, instance_id: job.instance_id, progress_pct: job.progress_pct, state: job.state });
      }, 1000);
      backfillTimers.set(job.job_id, timer);
      const actor = actorOf(req, ctx);
      ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'backfill.start', object_type: 'backfill-job', object_id: job.job_id, ip: actor.ip });
      ctx.bus.publish(lifecycleTopic, 'backfill.started', { job_id: job.job_id, instance_id: job.instance_id });
      return reply.code(201).send(job);
    },
  );

  // ---------- FR-STO-004: broker/middleware console ----------
  app.get('/api/v1/brokers', { preHandler: requirePermission(ctx, 'connectors.read') }, async () => ({
    brokers: [
      {
        id: 'mosquitto', name: 'Mosquitto', role: 'Edge / OT MQTT broker',
        protocol: 'MQTT 3.1.1 / 5 over TLS',
        description: 'Terminates field/OT traffic at the edge: sensors, PLC gateways, RFID readers. Topic templates map into the ingest pipeline.',
        compose_service: 'mosquitto:2 (compose profile)',
        demo_note: 'Demo-lite runs the in-process bus with the same topic contract.',
      },
      {
        id: 'kafka', name: 'Kafka', role: 'Platform event backbone',
        protocol: 'Kafka protocol, CloudEvents 1.0 envelopes',
        description: 'Canonical topics tw.{tenant}.{workspace}.telemetry|lifecycle|alerts|sim|audit (FR-STO-003). Stream-processing stages are consumer groups.',
        compose_service: 'redpanda (Kafka API) in compose profile',
        demo_note: 'Topic stats below are live from the in-process bus with the identical contract.',
      },
      {
        id: 'redis', name: 'Redis', role: 'Hot cache + pub/sub fan-out',
        protocol: 'RESP',
        description: 'Latest-value cache for twin cards and dashboards; pub/sub fan-out to WebSocket gateways.',
        compose_service: 'redis:7 (compose profile)',
        demo_note: 'Demo-lite keeps hot values in-process behind the same TelemetryEngine contract.',
      },
    ],
    middleware_note: 'Third-party middleware (ESB/iPaaS) attaches by consuming or producing the canonical Kafka topics, or via signed webhooks from the API portal (§15.2). No private interfaces are required.',
  }));

  app.get('/api/v1/brokers/topics', { preHandler: requirePermission(ctx, 'connectors.read') }, async () => {
    const items = ctx.bus.topics();
    return { total: items.length, items, sampled_at: new Date().toISOString() };
  });

  app.get<{ Querystring: { pattern?: string; limit?: string } }>(
    '/api/v1/brokers/topics/recent',
    { preHandler: requirePermission(ctx, 'connectors.read') },
    async (req) => {
      const pattern = req.query.pattern && req.query.pattern.trim() ? req.query.pattern.trim() : '*';
      const limit = Math.min(Math.max(parseInt(req.query.limit ?? '50', 10) || 50, 1), 200);
      return { pattern, limit, items: ctx.bus.recent(pattern, limit) };
    },
  );
}
