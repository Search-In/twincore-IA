/**
 * Platform seed (§18): everything beyond world geometry — layers registry, connector
 * instances, documents, rules, dashboards, scenes, scenario types, assumptions,
 * tenants/themes/entitlements, API keys. All content fictional; honesty scan in CI.
 */

import {
  IA_TWINCORE_THEME, NEUTRAL_CLIENT_THEME, TENANT, WORKSPACE,
  type Assumption, type ConnectorInstance, type DashboardDef, type DocumentMeta,
  type LayerDef, type RuleDef, type Scenario, type ScenarioType, type SceneDef, type World,
} from '@twincore/shared';
import type { Stores } from '@twincore/platform-core';

const NOW = () => new Date().toISOString();
const scope = { tenant_id: TENANT, workspace_id: WORKSPACE };

export function seedPlatform(stores: Stores, world: World): void {
  seedTenancy(stores);
  seedLayers(stores, world);
  seedConnectors(stores);
  seedDocuments(stores);
  seedRules(stores);
  seedAssumptions(stores);
  seedScenarioTypes(stores);
  seedScenarios(stores);
  seedDashboards(stores);
  seedScenes(stores);
  seedApiKeys(stores);
}

function seedTenancy(stores: Stores): void {
  stores.tenants.set(TENANT, { tenant_id: TENANT, display_name: 'Intelligent Assist', created_at: NOW(), theme: IA_TWINCORE_THEME });
  stores.tenants.set('demo-client', { tenant_id: 'demo-client', display_name: 'Evaluation Client (neutral)', created_at: NOW(), theme: NEUTRAL_CLIENT_THEME });
  stores.workspaces.set(WORKSPACE, {
    tenant_id: TENANT, workspace_id: WORKSPACE, display_name: 'Sagarpur Port (demo)', template: 'port',
    crs: 'EPSG:32643', timezone: 'Asia/Kolkata', ontology_packs: ['core@1.0.0', 'port@1.0.0'],
    sample_data: true, created_at: NOW(), status: 'ready',
  });
  stores.entitlements.set(TENANT, {
    tenant_id: TENANT, edition: 'enterprise',
    modules: ['registry', 'ingest', 'store', 'fuse', 'viz', 'simulate', 'rules', 'api', 'shield', 'ops', 'admin', 'pack-port'],
    seats: 50, expiry: '2027-03-31T23:59:59Z', signature: 'ed25519:demo-profile-informative', grace_days: 30,
  });
  stores.entitlements.set('demo-client', {
    tenant_id: 'demo-client', edition: 'evaluation',
    modules: ['registry', 'ingest', 'viz', 'rules', 'pack-port'],
    seats: 5, expiry: '2026-12-31T23:59:59Z', signature: 'ed25519:demo-profile-informative', grace_days: 15,
  });
}

function seedLayers(stores: Stores, world: World): void {
  const mk = (l: Omit<LayerDef, 'tenant_id' | 'workspace_id'>): void => {
    stores.layers.set(l.layer_id, { ...l, ...scope });
  };
  mk({
    layer_id: 'basemap-offline', name: 'Offline Cached Basemap', kind: 'basemap', source: 'TwinCore offline map engine (ArcGIS basemap in deployment profile — §25 open item 2)',
    source_crs: 'EPSG:4326', transform_applied: 'none', license_note: 'Fictional coastline authored in-project', data_mode: 'CACHED',
    refresh_policy: 'static', ngp_classification: 'Self-authored fictional geometry — no SoI restrictions', visible_default: true,
  });
  const opLayers: [string, string, string][] = [
    ['port_boundary', 'Port Limits', 'Authored GeoJSON (fictional)'],
    ['channel', 'Navigation Channel', 'Authored GeoJSON (fictional)'],
    ['anchorages', 'Anchorages', 'Authored GeoJSON (fictional)'],
    ['berths', 'Berths', 'Authored GeoJSON (fictional)'],
    ['quays', 'Quays', 'Authored GeoJSON (fictional)'],
    ['yard_blocks', 'Yard Blocks', 'Authored GeoJSON (fictional)'],
    ['gate_lanes', 'Gate Lanes', 'Authored GeoJSON (fictional)'],
    ['corridor', 'Access Corridor (18 km)', 'Authored GeoJSON (fictional)'],
    ['stations', 'Hydro-Meteo Stations', 'Authored GeoJSON (fictional)'],
    ['atons', 'Aids to Navigation', 'Authored GeoJSON (fictional)'],
    ['breakwaters', 'Breakwaters', 'Authored GeoJSON (fictional)'],
    ['coastline', 'Coastline', 'Authored GeoJSON (fictional)'],
    ['ot_zone', 'OT Security Zone', 'Authored GeoJSON (fictional)'],
  ];
  for (const [id, name, src] of opLayers) {
    mk({
      layer_id: id, name, kind: 'operational', source: src, source_crs: 'EPSG:4326', transform_applied: 'none',
      license_note: 'Project-authored, fictional', data_mode: 'SIMULATED', refresh_policy: 'on-change',
      ngp_classification: 'Fictional demo geometry; NGP register row maintained (§8.6)', visible_default: !['coastline', 'ot_zone'].includes(id),
    });
    stores.layerPayloads.set(id, world.layers[id]);
  }
  mk({
    layer_id: 'bim-crane-b4', name: 'Berth 4 Crane BIM (converted glTF)', kind: 'engineering',
    source: 'IFC upload → fuse-svc pipeline', source_crs: 'local (geo-registered)', transform_applied: 'origin+rotation anchor, EPSG:4326',
    license_note: 'Self-authored demo model', data_mode: 'CACHED', refresh_policy: 'on re-sync', ngp_classification: 'Engineering model, non-geospatial source', visible_default: false,
  });
  mk({
    layer_id: 'ortho-sample', name: 'Orthophoto Sample (pre-tiled)', kind: 'reality',
    source: 'COG sample tile-set (Phase A pre-tiled)', source_crs: 'EPSG:32643', transform_applied: 'ST_Transform to EPSG:4326',
    license_note: 'Synthetic raster, project-generated', data_mode: 'CACHED', refresh_policy: 'static', ngp_classification: 'Synthetic imagery', visible_default: false,
  });
}

function seedConnectors(stores: Stores): void {
  const mk = (c: Omit<ConnectorInstance, 'tenant_id' | 'workspace_id' | 'created_at'>): void => {
    stores.connectors.set(c.instance_id, { ...c, ...scope, created_at: NOW() });
  };
  mk({
    instance_id: 'conn-mqtt-hydromet', connector_id: 'mqtt', name: 'Hydro-Meteo Sensor Fleet (MQTT)', status: 'active',
    config: { broker: 'mqtts://mosquitto:8883', topics: ['sagarpur/tide/+', 'sagarpur/met/+', 'sagarpur/aq/+'], qos: 1, tls: true },
    data_mode_default: 'SIMULATED',
    mappings: [
      { source_field: '$.level_m', target_entity_pattern: 'topic[2] → twn-tide-{id}', target_channel: 'water_level', unit_from: 'm', unit_to: 'm' },
      { source_field: '$.wind_ms', target_entity_pattern: 'topic[2] → twn-met-{id}', target_channel: 'wind_speed', unit_from: 'm/s', unit_to: 'm/s' },
    ],
    metrics: { msgs_per_min: 84, errors_per_min: 0, last_event_at: NOW(), dlq_depth: 0 },
  });
  mk({
    instance_id: 'conn-opcua-cranes', connector_id: 'opcua', name: 'Quay Crane PLCs (OPC UA)', status: 'active',
    config: { endpoint: 'opc.tcp://opcua-sim:4840/twincore/cranes', security: 'Basic256Sha256', nodes: ['ns=2;s=QC*.SpreaderHeight', 'ns=2;s=QC*.HoistLoad', 'ns=2;s=QC*.Alarm'] },
    data_mode_default: 'SIMULATED',
    mappings: [{ source_field: 'ns=2;s=QC{n}.SpreaderHeight', target_entity_pattern: 'twn-qc-{n}', target_channel: 'spreader_height', unit_from: 'm', unit_to: 'm' }],
    metrics: { msgs_per_min: 620, errors_per_min: 0, last_event_at: NOW(), dlq_depth: 0 },
  });
  mk({
    instance_id: 'conn-ais-replay', connector_id: 'ais', name: 'AIS/NMEA Feed (AIVDM replay)', status: 'active',
    config: { mode: 'replay', source: 'synthetic voyage schedule', sentences: 'AIVDM !AIVDM,1,1,,A,...', rate_hz: 0.5 },
    data_mode_default: 'SIMULATED',
    mappings: [{ source_field: 'AIVDM.position', target_entity_pattern: 'mmsi → twn-vsl-*', target_channel: 'sog' }],
    metrics: { msgs_per_min: 300, errors_per_min: 0, last_event_at: NOW(), dlq_depth: 0 },
  });
  mk({
    instance_id: 'conn-kafka-gate', connector_id: 'kafka', name: 'Gate Events (Kafka topic)', status: 'active',
    config: { brokers: ['kafka:9092'], topic: 'sagarpur.gate.events', group: 'twincore-ingest' },
    data_mode_default: 'SIMULATED',
    mappings: [{ source_field: '$.lane', target_entity_pattern: 'twn-gate-l{lane}', target_channel: 'txn_per_hr' }],
    metrics: { msgs_per_min: 26, errors_per_min: 0, last_event_at: NOW(), dlq_depth: 2 },
  });
  mk({
    instance_id: 'conn-http-weather', connector_id: 'http-pull', name: 'Coastal Weather API (HTTP pull)', status: 'active',
    config: { url: 'https://weather-mock.internal/v1/sagarpur', interval_s: 300, jsonpath: '$.observations[*]', backoff: 'exponential' },
    data_mode_default: 'SIMULATED',
    mappings: [{ source_field: '$.vis_km', target_entity_pattern: 'twn-met-m1', target_channel: 'visibility' }],
    metrics: { msgs_per_min: 2, errors_per_min: 0, last_event_at: NOW(), dlq_depth: 0 },
  });
  mk({
    instance_id: 'conn-file-moves', connector_id: 'file-drop', name: 'Container Moves CSV (File Drop)', status: 'active',
    config: { bucket: 'twincore-drops', prefix: 'container-moves/', formats: ['csv', 'parquet'], watch: true },
    data_mode_default: 'CACHED',
    mappings: [{ source_field: 'col:moves', target_entity_pattern: 'yard block code → twn-yard-*', target_channel: 'utilization' }],
    metrics: { msgs_per_min: 0, errors_per_min: 0, last_event_at: NOW(), dlq_depth: 0 },
  });
  mk({
    instance_id: 'conn-tos-restmock', connector_id: 'http-pull', name: 'TOS Vessel Schedule (mock REST, federated)', status: 'active',
    config: { url: 'https://tos-mock.internal/v1/berth-plan', interval_s: 600, federated: true, note: 'FR-ING-005 data-in-place resolver example' },
    data_mode_default: 'SIMULATED',
    mappings: [],
    metrics: { msgs_per_min: 1, errors_per_min: 0, last_event_at: NOW(), dlq_depth: 0 },
  });
  // Phase B roadmap cards (honest stubs — §6.2)
  mk({
    instance_id: 'conn-cdc-erp', connector_id: 'cdc-lite', name: 'ERP Asset Master (CDC-lite) — ROADMAP', status: 'roadmap',
    config: {}, data_mode_default: 'LIVE', mappings: [], metrics: { msgs_per_min: 0, errors_per_min: 0, dlq_depth: 0 },
  });
  mk({
    instance_id: 'conn-rtsp-anpr', connector_id: 'rtsp-events', name: 'ANPR Camera Events (RTSP) — ROADMAP', status: 'roadmap',
    config: {}, data_mode_default: 'LIVE', mappings: [], metrics: { msgs_per_min: 0, errors_per_min: 0, dlq_depth: 0 },
  });

  stores.schemas.set('sch-mqtt-1', {
    schema_id: 'sch-mqtt-1', instance_id: 'conn-mqtt-hydromet', version: 3, registered_at: NOW(), compatible_with_prev: true,
    fields: [
      { name: 'level_m', type: 'number', unit: 'm', cadence_s: 30 },
      { name: 'wind_ms', type: 'number', unit: 'm/s', cadence_s: 30 },
      { name: 'station_id', type: 'string' },
      { name: 'ts', type: 'datetime' },
    ],
  });
  stores.dlq.push(
    { id: 'dlq-001', instance_id: 'conn-kafka-gate', ts: NOW(), reason: 'schema mismatch: field "lane" string, expected number (v2→v3 quarantine)', payload: { lane: 'L2', plate: 'MH 43 ZZ 1189' }, reprocessed: false },
    { id: 'dlq-002', instance_id: 'conn-kafka-gate', ts: NOW(), reason: 'duplicate event id within dedupe window', payload: { lane: 3 }, reprocessed: false },
  );
}

function seedDocuments(stores: Stores): void {
  const docs: [string, string, string, string, string, string[]][] = [
    // title, class, discipline, revision, folder, linked entities
    ['QC O&M Manual — MHX-65 STS Series', 'O&M manual', 'Mechanical', 'C', 'equipment/cranes', ['twn-qc-05', 'twn-qc-06']],
    ['QC-05 Load Test Certificate 2025', 'certificate', 'Mechanical', 'A', 'equipment/cranes', ['twn-qc-05']],
    ['STS Crane Preventive Maintenance Schedule', 'procedure', 'Maintenance', 'B', 'equipment/cranes', ['twn-qc-01', 'twn-qc-05']],
    ['Berth 4 Structural GA Drawing', 'drawing', 'Civil', 'D', 'infrastructure/berths', ['twn-berth-b4']],
    ['Berth Pocket Dredge Survey Q1-2026', 'report', 'Marine', 'A', 'infrastructure/berths', ['twn-berth-b1', 'twn-berth-b4']],
    ['Fender System Inspection Checklist', 'procedure', 'Civil', 'B', 'infrastructure/berths', ['twn-berth-b2']],
    ['Channel Hydrographic Survey 2026-03', 'report', 'Marine', 'A', 'marine/channel', ['twn-channel-main']],
    ['Tide Gauge T1 Calibration Record', 'certificate', 'Instrumentation', 'B', 'marine/stations', ['twn-tide-t1']],
    ['Port Emergency Response Plan', 'procedure', 'HSE', 'E', 'hse', []],
    ['Gate Automation Functional Spec', 'specification', 'IT/OT', 'C', 'landside/gate', ['twn-gate-l1', 'twn-gate-l2']],
    ['Corridor Pavement Condition Survey', 'report', 'Civil', 'A', 'landside/corridor', ['twn-corridor-s03']],
    ['Yard Block E Reefer Wiring Diagram', 'drawing', 'Electrical', 'B', 'landside/yard', ['twn-yard-e1', 'twn-reefer-r1']],
    ['RTG Fleet Condition Assessment 2026', 'report', 'Maintenance', 'A', 'equipment/rtg', ['twn-rtg-01', 'twn-rtg-07']],
    ['Monsoon Preparedness SOP', 'procedure', 'HSE', 'D', 'hse', []],
    ['OT Network Zone Conduit Register', 'specification', 'IT/OT', 'B', 'itot', ['twn-zone-ot']],
  ];
  docs.forEach(([title, doc_class, discipline, revision, folder, linked], i) => {
    const id = `doc-${String(i + 1).padStart(3, '0')}`;
    const meta: DocumentMeta = {
      doc_id: id, title, filename: `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`,
      doc_class, discipline, revision, status: 'issued',
      size_bytes: 240_000 + i * 61_337, content_type: 'application/pdf',
      space: 'sagarpur-operations', folder, version: revision.charCodeAt(0) - 64,
      versions: Array.from({ length: revision.charCodeAt(0) - 64 }, (_, v) => ({
        version: v + 1, revision: String.fromCharCode(65 + v),
        uploaded_at: new Date(Date.parse('2025-06-01T09:00:00Z') + v * 90 * 24 * 3600_000).toISOString(),
        uploaded_by: v % 2 ? 'ravi.engineer' : 'meera.wsadmin', note: v === 0 ? 'Initial issue' : `Revision ${String.fromCharCode(65 + v)} — periodic review`,
      })),
      linked_entities: linked, retention_class: doc_class === 'certificate' ? 'statutory-10y' : 'standard-7y',
      legal_hold: i === 4, uploaded_by: 'ravi.engineer', uploaded_at: NOW(),
      text_excerpt: `${title}. ${discipline} ${doc_class} for Sagarpur Port (fictional demo content). Controlled document — retention ${doc_class === 'certificate' ? '10y' : '7y'}.`,
      ...scope,
    };
    stores.documents.set(id, meta);
  });
}

function seedRules(stores: Stores): void {
  const mk = (r: Omit<RuleDef, 'tenant_id' | 'workspace_id' | 'created_at' | 'updated_at'>): void => {
    stores.rules.set(r.rule_id, { ...r, ...scope, created_at: NOW(), updated_at: NOW() });
  };
  mk({
    rule_id: 'rule-wind-crane', name: 'High wind — suspend crane ops', kind: 'threshold', enabled: true, severity: 'critical',
    target: { type_ids: ['port.MetStation'], channel: 'wind_speed' },
    config: { gte: 17, hysteresis: 2, note: 'Crane operating limit per OEM manual (fictional demo limit)' },
  });
  mk({
    rule_id: 'rule-gate-queue', name: 'Gate queue congestion', kind: 'threshold', enabled: true, severity: 'high',
    target: { type_ids: ['port.GateLane'], channel: 'queue_len' },
    config: { gte: 25, hysteresis: 5 },
  });
  mk({
    rule_id: 'rule-corridor-los', name: 'Corridor LOS degradation (E/F)', kind: 'threshold', enabled: true, severity: 'medium',
    target: { type_ids: ['port.Corridor'], channel: 'los_class' },
    config: { gte: 5, hysteresis: 1 },
  });
  mk({
    rule_id: 'rule-ais-proximity', name: 'AIS proximity — vessels within 250 m in channel', kind: 'spatial', enabled: true, severity: 'high',
    target: { type_ids: ['port.Vessel'] },
    config: { pair_distance_m: 250, within_layer: 'channel' },
  });
  mk({
    rule_id: 'rule-stale-tide', name: 'Stale tide data → DATA_MODE CACHED', kind: 'temporal', enabled: true, severity: 'medium',
    target: { type_ids: ['port.TideStation'], channel: 'water_level' },
    config: { no_data_min: 5, flip_data_mode: 'CACHED' },
  });
  mk({
    rule_id: 'rule-crane-alarm', name: 'Quay crane PLC alarm', kind: 'threshold', enabled: true, severity: 'high',
    target: { type_ids: ['port.QuayCrane'], channel: 'alarm_active' },
    config: { gte: 1, hysteresis: 0 },
  });
}

function seedAssumptions(stores: Stores): void {
  const rows: [string, string, string][] = [
    ['Vessel inter-arrival times at container berths follow the seeded schedule; scenario mode may substitute a Poisson process with λ fitted to the same schedule.', 'Schedule-derived arrivals keep live view and simulation coherent.', 'packs/port/seed/schedule'],
    ['Container berth service time is uniform 16–34 h (moves-dependent); bulk/liquid 30–54 h.', 'Typical deep-sea service windows for a mid-size terminal; fictional calibration.', 'docs/ASSUMPTIONS.md#a-002'],
    ['Quay crane gross productivity is 22–30 moves/hour, degraded up to 35% in severe weather.', 'Vendor-neutral productivity band; weather derating per operating manuals (fictional).', 'docs/ASSUMPTIONS.md#a-003'],
    ['Pilotage is suspended when sustained wind exceeds 17 m/s or visibility falls below 1 km.', 'Conservative harbour operating limit for the monsoon disruption chain.', 'docs/ASSUMPTIONS.md#a-004'],
    ['Gate lane processing capacity is 52 transactions/hour/lane.', 'Single-stage gate with ANPR+RFID pre-clearance (fictional).', 'docs/ASSUMPTIONS.md#a-005'],
    ['Truck arrivals follow a double-peak day curve (10:30, 20:00 IST) with Sunday factor 0.45.', 'Standard hinterland pattern; drives yard/gate/corridor coupling.', 'docs/ASSUMPTIONS.md#a-006'],
    ['Corridor free-flow speed is 62 km/h (urban S1–S4) and 74 km/h (highway S5–S12).', 'Design speeds for the fictional corridor classes.', 'docs/ASSUMPTIONS.md#a-007'],
    ['Yard block exchange capacity is 1,200–1,600 TEU with 96 reefer plugs on row E.', 'Fictional terminal design parameters.', 'docs/ASSUMPTIONS.md#a-008'],
    ['Crane condition degrades on a Weibull curve (β=2.1) between maintenance windows.', 'Engineering/life-cycle simulation basis (FR-SIM-003).', 'docs/ASSUMPTIONS.md#a-009'],
    ['Monsoon squall events reduce visibility ≤1 km for 45–120 min and raise surge +0.35 m.', 'Drives the cross-domain disruption chain scenario.', 'docs/ASSUMPTIONS.md#a-010'],
  ];
  rows.forEach(([statement, rationale, source_ref], i) => {
    const id = `A-${String(i + 1).padStart(3, '0')}`;
    const a: Assumption = {
      assumption_id: id, statement, rationale, source_ref, owner: 'arjun.analyst',
      status: i < 8 ? 'approved' : 'reviewed',
      linked_scenarios: [], linked_kpis: [], created_at: NOW(), updated_at: NOW(), ...scope,
    };
    stores.assumptions.set(id, a);
  });
}

function seedScenarioTypes(stores: Stores): void {
  const types: ScenarioType[] = [
    {
      scenario_type_id: 'port.berth_allocation', display_name: 'Berth Allocation & Vessel Queue', engine: 'simpy',
      description: 'Arrivals (replayed schedule or Poisson), berth compatibility (LOA/draft), tide windows, service times.',
      parameter_schema: {
        type: 'object',
        properties: {
          arrival_mode: { type: 'string', enum: ['schedule', 'poisson'], default: 'schedule' },
          arrival_rate_per_day: { type: 'number', minimum: 1, maximum: 20, default: 6 },
          berths_closed: { type: 'array', items: { type: 'string' }, default: [] },
          tide_window_enforced: { type: 'boolean', default: true },
          service_time_factor: { type: 'number', minimum: 0.6, maximum: 1.8, default: 1.0 },
        },
      },
      kpis: [
        { key: 'avg_wait_h', label: 'Avg vessel waiting time', unit: 'h', direction: 'lower_better' },
        { key: 'berth_occupancy_pct', label: 'Berth occupancy', unit: '%', direction: 'higher_better' },
        { key: 'max_queue', label: 'Peak anchorage queue', unit: 'vessels', direction: 'lower_better' },
      ],
    },
    {
      scenario_type_id: 'port.quay_crane_allocation', display_name: 'Quay Crane Allocation', engine: 'simpy',
      description: 'Cranes per vessel, move rates, interference factor → service time distribution.',
      parameter_schema: {
        type: 'object',
        properties: {
          cranes_per_vessel: { type: 'integer', minimum: 1, maximum: 4, default: 2 },
          moves_per_hour: { type: 'number', minimum: 15, maximum: 35, default: 26 },
          interference_factor: { type: 'number', minimum: 0.7, maximum: 1.0, default: 0.9 },
        },
      },
      kpis: [
        { key: 'avg_service_h', label: 'Avg vessel service time', unit: 'h', direction: 'lower_better' },
        { key: 'crane_utilization_pct', label: 'Crane utilisation', unit: '%', direction: 'higher_better' },
      ],
    },
    {
      scenario_type_id: 'port.yard_gate_flow', display_name: 'Yard & Gate Flow', engine: 'simpy',
      description: 'Truck arrivals, gate lanes, yard block strategy → gate queue and truck turn time.',
      parameter_schema: {
        type: 'object',
        properties: {
          lanes_open: { type: 'integer', minimum: 1, maximum: 4, default: 4 },
          arrival_factor: { type: 'number', minimum: 0.5, maximum: 2.0, default: 1.0 },
          yard_strategy: { type: 'string', enum: ['nearest-block', 'balanced', 'segregated'], default: 'balanced' },
        },
      },
      kpis: [
        { key: 'avg_turn_min', label: 'Avg truck turn time', unit: 'min', direction: 'lower_better' },
        { key: 'p95_gate_queue', label: 'P95 gate queue', unit: 'trucks', direction: 'lower_better' },
      ],
    },
    {
      scenario_type_id: 'port.corridor_decongestion', display_name: 'Corridor Decongestion', engine: 'simpy',
      description: 'Road segments, signal/ramp policies, incident injection → travel time and LOS class.',
      parameter_schema: {
        type: 'object',
        properties: {
          incident_segment: { type: 'integer', minimum: 0, maximum: 12, default: 0 },
          incident_duration_min: { type: 'integer', minimum: 0, maximum: 240, default: 60 },
          signal_policy: { type: 'string', enum: ['fixed', 'adaptive'], default: 'fixed' },
          freight_priority_lane: { type: 'boolean', default: false },
        },
      },
      kpis: [
        { key: 'avg_travel_min', label: 'Avg corridor travel time', unit: 'min', direction: 'lower_better' },
        { key: 'worst_los', label: 'Worst LOS class', unit: 'LOS', direction: 'lower_better' },
      ],
    },
    {
      scenario_type_id: 'port.monsoon_disruption', display_name: 'Monsoon Disruption Chain (cross-domain)', engine: 'simpy',
      description: 'Weather event → pilotage suspension → berth queue growth → yard congestion → gate/corridor backlog. The one-platform cross-domain showpiece (D1-2).',
      parameter_schema: {
        type: 'object',
        properties: {
          squall_duration_h: { type: 'number', minimum: 1, maximum: 12, default: 4 },
          pilotage_wind_limit_ms: { type: 'number', minimum: 12, maximum: 22, default: 17 },
          recovery_priority: { type: 'string', enum: ['fifo', 'largest-first', 'schedule-integrity'], default: 'fifo' },
          gate_metering: { type: 'boolean', default: false },
        },
      },
      kpis: [
        { key: 'queue_peak', label: 'Peak vessel queue', unit: 'vessels', direction: 'lower_better' },
        { key: 'recovery_h', label: 'Time to normal ops', unit: 'h', direction: 'lower_better' },
        { key: 'gate_backlog_peak', label: 'Peak gate backlog', unit: 'trucks', direction: 'lower_better' },
        { key: 'corridor_delay_h', label: 'Corridor vehicle-hours lost', unit: 'veh·h', direction: 'lower_better' },
      ],
    },
    {
      scenario_type_id: 'port.asset_lifecycle', display_name: 'Crane Degradation & Maintenance What-if', engine: 'ts-des',
      description: 'Weibull condition curves on cranes + maintenance-window what-if → availability KPI (FR-SIM-003).',
      parameter_schema: {
        type: 'object',
        properties: {
          maintenance_interval_d: { type: 'integer', minimum: 30, maximum: 365, default: 120 },
          window_duration_h: { type: 'integer', minimum: 4, maximum: 72, default: 24 },
          weibull_beta: { type: 'number', minimum: 1.2, maximum: 3.5, default: 2.1 },
        },
      },
      kpis: [
        { key: 'fleet_availability_pct', label: 'Crane fleet availability', unit: '%', direction: 'higher_better' },
        { key: 'unplanned_downtime_h', label: 'Unplanned downtime', unit: 'h', direction: 'lower_better' },
      ],
    },
  ];
  for (const t of types) stores.scenarioTypes.set(t.scenario_type_id, t);
}

function seedScenarios(stores: Stores): void {
  const mk = (s: Omit<Scenario, 'tenant_id' | 'workspace_id' | 'created_at' | 'updated_at'>): void => {
    stores.scenarios.set(s.scenario_id, { ...s, ...scope, created_at: NOW(), updated_at: NOW() });
  };
  mk({
    scenario_id: 'scn-baseline-berth', scenario_type_id: 'port.berth_allocation', name: 'Baseline — current schedule',
    description: 'Replayed seeded schedule, all berths open, tide windows enforced.',
    base_snapshot_ref: 'snapshot://sagarpur-port/seed', parameters: { arrival_mode: 'schedule', tide_window_enforced: true, service_time_factor: 1.0, berths_closed: [] },
    assumption_ids: ['A-001', 'A-002', 'A-003'], seed: 4211, horizon_hours: 168, tags: ['baseline'],
  });
  mk({
    scenario_id: 'scn-b3-closure', scenario_type_id: 'port.berth_allocation', name: 'Berth 3 closed for fender repair',
    description: 'B3 out of service for the full horizon; demand unchanged.',
    base_snapshot_ref: 'snapshot://sagarpur-port/seed', parameters: { arrival_mode: 'schedule', tide_window_enforced: true, service_time_factor: 1.0, berths_closed: ['twn-berth-b3'] },
    spatial_inputs: { closed_polygons: ['twn-berth-b3'] },
    assumption_ids: ['A-001', 'A-002', 'A-003'], seed: 4212, horizon_hours: 168, tags: ['what-if'],
  });
  mk({
    scenario_id: 'scn-monsoon-4h', scenario_type_id: 'port.monsoon_disruption', name: 'Monsoon squall — 4 h suspension',
    description: 'Cross-domain chain: 4-hour squall, FIFO recovery, no gate metering.',
    base_snapshot_ref: 'snapshot://sagarpur-port/seed', parameters: { squall_duration_h: 4, pilotage_wind_limit_ms: 17, recovery_priority: 'fifo', gate_metering: false },
    assumption_ids: ['A-004', 'A-006', 'A-010'], seed: 7001, horizon_hours: 72, tags: ['monsoon', 'cross-domain'],
  });
  mk({
    scenario_id: 'scn-monsoon-metered', scenario_type_id: 'port.monsoon_disruption', name: 'Monsoon squall — metered recovery',
    description: 'Same squall with gate metering + schedule-integrity berth recovery.',
    base_snapshot_ref: 'snapshot://sagarpur-port/seed', parameters: { squall_duration_h: 4, pilotage_wind_limit_ms: 17, recovery_priority: 'schedule-integrity', gate_metering: true },
    assumption_ids: ['A-004', 'A-006', 'A-010'], seed: 7001, horizon_hours: 72, tags: ['monsoon', 'cross-domain'],
  });
  mk({
    scenario_id: 'scn-gate-peak', scenario_type_id: 'port.yard_gate_flow', name: 'Gate peak +40% with 3 lanes',
    description: 'Stress test: arrival factor 1.4, one lane down.',
    base_snapshot_ref: 'snapshot://sagarpur-port/seed', parameters: { lanes_open: 3, arrival_factor: 1.4, yard_strategy: 'balanced' },
    assumption_ids: ['A-005', 'A-006'], seed: 5150, horizon_hours: 48, tags: ['landside'],
  });
  mk({
    scenario_id: 'scn-crane-maint', scenario_type_id: 'port.asset_lifecycle', name: 'Crane maintenance every 90 days',
    description: 'Tighter maintenance cadence vs the 120-day baseline.',
    base_snapshot_ref: 'snapshot://sagarpur-port/seed', parameters: { maintenance_interval_d: 90, window_duration_h: 24, weibull_beta: 2.1 },
    assumption_ids: ['A-009'], seed: 3300, horizon_hours: 2160, tags: ['engineering', 'lifecycle'],
  });
}

function seedDashboards(stores: Stores): void {
  const mk = (d: Omit<DashboardDef, 'tenant_id' | 'workspace_id' | 'updated_at' | 'updated_by'>): void => {
    stores.dashboards.set(d.dashboard_id, { ...d, ...scope, updated_at: NOW(), updated_by: 'system-seed' });
  };
  let w = 0;
  const wid = () => `w-${String(++w).padStart(3, '0')}`;
  mk({
    dashboard_id: 'dash-port-overview', name: 'Port Overview', template: true,
    description: 'Executive situational view: calls, berth occupancy, environment, alerts.',
    widgets: [
      { widget_id: wid(), kind: 'kpi', title: 'Vessels alongside', grid: { x: 0, y: 0, w: 1, h: 1 }, binding: { entity_ids: ['twn-berth-b1', 'twn-berth-b2', 'twn-berth-b3', 'twn-berth-b4', 'twn-berth-b5', 'twn-berth-b6'], channel: 'occupancy', agg: 'sum' }, data_mode: 'SIMULATED' },
      { widget_id: wid(), kind: 'kpi', title: 'Anchorage queue', grid: { x: 1, y: 0, w: 1, h: 1 }, options: { source: 'port-calls', metric: 'anchored' }, data_mode: 'SIMULATED' },
      { widget_id: wid(), kind: 'kpi', title: 'Wind (harbour)', grid: { x: 2, y: 0, w: 1, h: 1 }, binding: { entity_id: 'twn-met-m1', channel: 'wind_speed' }, data_mode: 'SIMULATED' },
      { widget_id: wid(), kind: 'kpi', title: 'Tide (entrance)', grid: { x: 3, y: 0, w: 1, h: 1 }, binding: { entity_id: 'twn-tide-t1', channel: 'water_level' }, data_mode: 'SIMULATED' },
      { widget_id: wid(), kind: 'timeseries', title: 'Tide & wind — 24 h', grid: { x: 0, y: 1, w: 2, h: 2 }, binding: { entity_ids: ['twn-tide-t1', 'twn-met-m1'], channel: 'water_level', window_s: 86400 }, options: { channels: [{ entity_id: 'twn-tide-t1', channel: 'water_level' }, { entity_id: 'twn-met-m1', channel: 'wind_speed' }] }, data_mode: 'SIMULATED' },
      { widget_id: wid(), kind: 'map-mini', title: 'Live traffic', grid: { x: 2, y: 1, w: 2, h: 2 }, data_mode: 'SIMULATED' },
      { widget_id: wid(), kind: 'table', title: 'Port calls — next 48 h', grid: { x: 0, y: 3, w: 2, h: 2 }, options: { source: 'port-calls' }, data_mode: 'SIMULATED' },
      { widget_id: wid(), kind: 'alert-list', title: 'Open alerts', grid: { x: 2, y: 3, w: 2, h: 2 }, data_mode: 'LIVE' },
    ],
  });
  mk({
    dashboard_id: 'dash-berth-ops', name: 'Berth Operations', template: true,
    description: 'Berth occupancy, crane productivity, service progress per call.',
    widgets: [
      { widget_id: wid(), kind: 'gauge', title: 'Berth occupancy', grid: { x: 0, y: 0, w: 1, h: 2 }, binding: { entity_ids: ['twn-berth-b1', 'twn-berth-b2', 'twn-berth-b3', 'twn-berth-b4', 'twn-berth-b5', 'twn-berth-b6'], channel: 'occupancy', agg: 'avg' }, data_mode: 'SIMULATED' },
      { widget_id: wid(), kind: 'timeseries', title: 'QC-05 spreader height', grid: { x: 1, y: 0, w: 2, h: 2 }, binding: { entity_id: 'twn-qc-05', channel: 'spreader_height', window_s: 3600 }, data_mode: 'SIMULATED' },
      { widget_id: wid(), kind: 'kpi', title: 'QC-05 moves (call)', grid: { x: 3, y: 0, w: 1, h: 1 }, binding: { entity_id: 'twn-qc-05', channel: 'moves_count' }, data_mode: 'SIMULATED' },
      { widget_id: wid(), kind: 'kpi', title: 'QC-06 moves (call)', grid: { x: 3, y: 1, w: 1, h: 1 }, binding: { entity_id: 'twn-qc-06', channel: 'moves_count' }, data_mode: 'SIMULATED' },
      { widget_id: wid(), kind: 'table', title: 'Berth allocations', grid: { x: 0, y: 2, w: 4, h: 2 }, options: { source: 'port-calls' }, data_mode: 'SIMULATED' },
    ],
  });
  mk({
    dashboard_id: 'dash-gate-corridor', name: 'Gate & Corridor', template: true,
    description: 'Landside flow: gate queues, transactions, corridor speed/LOS heat.',
    widgets: [
      { widget_id: wid(), kind: 'kpi', title: 'Gate queue (all lanes)', grid: { x: 0, y: 0, w: 1, h: 1 }, binding: { entity_ids: ['twn-gate-l1', 'twn-gate-l2', 'twn-gate-l3', 'twn-gate-l4'], channel: 'queue_len', agg: 'sum' }, data_mode: 'SIMULATED' },
      { widget_id: wid(), kind: 'kpi', title: 'Txns/hr', grid: { x: 1, y: 0, w: 1, h: 1 }, binding: { entity_ids: ['twn-gate-l1', 'twn-gate-l2', 'twn-gate-l3', 'twn-gate-l4'], channel: 'txn_per_hr', agg: 'sum' }, data_mode: 'SIMULATED' },
      { widget_id: wid(), kind: 'timeseries', title: 'Gate queue — 24 h', grid: { x: 0, y: 1, w: 2, h: 2 }, binding: { entity_id: 'twn-gate-l1', channel: 'queue_len', window_s: 86400 }, data_mode: 'SIMULATED' },
      { widget_id: wid(), kind: 'table', title: 'Corridor segments (speed / LOS)', grid: { x: 2, y: 0, w: 2, h: 3 }, options: { source: 'corridor-los' }, data_mode: 'SIMULATED' },
    ],
  });
  mk({
    dashboard_id: 'dash-environment', name: 'Environment & Marine', template: true,
    description: 'Hydro-meteo layer: tide, current, wind, visibility, rain, air quality.',
    widgets: [
      { widget_id: wid(), kind: 'timeseries', title: 'Tide — T1 vs T2 (24 h)', grid: { x: 0, y: 0, w: 2, h: 2 }, options: { channels: [{ entity_id: 'twn-tide-t1', channel: 'water_level' }, { entity_id: 'twn-tide-t2', channel: 'water_level' }] }, data_mode: 'SIMULATED' },
      { widget_id: wid(), kind: 'timeseries', title: 'Wind — harbour vs gate', grid: { x: 2, y: 0, w: 2, h: 2 }, options: { channels: [{ entity_id: 'twn-met-m1', channel: 'wind_speed' }, { entity_id: 'twn-met-m2', channel: 'wind_speed' }] }, data_mode: 'SIMULATED' },
      { widget_id: wid(), kind: 'kpi', title: 'Visibility', grid: { x: 0, y: 2, w: 1, h: 1 }, binding: { entity_id: 'twn-met-m1', channel: 'visibility' }, data_mode: 'SIMULATED' },
      { widget_id: wid(), kind: 'kpi', title: 'Rain rate', grid: { x: 1, y: 2, w: 1, h: 1 }, binding: { entity_id: 'twn-met-m1', channel: 'rain_rate' }, data_mode: 'SIMULATED' },
      { widget_id: wid(), kind: 'kpi', title: 'PM2.5', grid: { x: 2, y: 2, w: 1, h: 1 }, binding: { entity_id: 'twn-aq-a1', channel: 'aqi_pm25' }, data_mode: 'SIMULATED' },
      { widget_id: wid(), kind: 'kpi', title: 'Current (entrance)', grid: { x: 3, y: 2, w: 1, h: 1 }, binding: { entity_id: 'twn-tide-t1', channel: 'current_speed' }, data_mode: 'SIMULATED' },
    ],
  });
  mk({
    dashboard_id: 'dash-platform-health', name: 'Platform Health', template: true,
    description: 'Ops/SLO view: ingest rates, bus lag, API latency, storage tiers (Grafana embeds in compose profile).',
    widgets: [
      { widget_id: wid(), kind: 'kpi', title: 'Bus msgs/min', grid: { x: 0, y: 0, w: 1, h: 1 }, options: { source: 'bus-stats' }, data_mode: 'LIVE' },
      { widget_id: wid(), kind: 'kpi', title: 'WS clients', grid: { x: 1, y: 0, w: 1, h: 1 }, options: { source: 'ws-stats' }, data_mode: 'LIVE' },
      { widget_id: wid(), kind: 'kpi', title: 'Edge→UI p95', grid: { x: 2, y: 0, w: 1, h: 1 }, options: { source: 'latency-slo', target_ms: 2000 }, data_mode: 'LIVE' },
      { widget_id: wid(), kind: 'table', title: 'Broker topics', grid: { x: 0, y: 1, w: 4, h: 2 }, options: { source: 'broker-topics' }, data_mode: 'LIVE' },
      { widget_id: wid(), kind: 'markdown', title: 'Grafana', grid: { x: 0, y: 3, w: 4, h: 1 }, options: { text: 'Powered by Grafana (compose profile): provisioned "Platform Health" dashboard embeds here via auth proxy. Demo-lite renders native widgets from /metrics.' }, data_mode: 'LIVE' },
    ],
  });
}

function seedScenes(stores: Stores): void {
  const mk = (s: Omit<SceneDef, 'tenant_id' | 'workspace_id' | 'updated_at' | 'updated_by' | 'version'>): void => {
    stores.scenes.set(s.scene_id, { ...s, ...scope, updated_at: NOW(), updated_by: 'system-seed', version: 1 });
  };
  mk({
    scene_id: 'scene-port-overview', name: 'Port Overview 3D', kind: 'geo',
    description: 'Whole-port scene: terrain, quays, cranes, yard, live vessel positions, tags on stations.',
    camera_home: { position: [-820, 380, -1450], look_at: [280, 0, -420] },
    nodes: [
      { node_id: 'n-terrain', name: 'Terrain & water', kind: 'terrain', transform: { position: [0, 0, 0], rotation_deg: [0, 0, 0], scale: [1, 1, 1] } },
      { node_id: 'n-quay1', name: 'Quay 1 structure', kind: 'procedural', asset_ref: 'quay', transform: { position: [0, 0, -600], rotation_deg: [0, 0, 0], scale: [1, 1, 1] } },
      ...Array.from({ length: 8 }, (_, i) => ({
        node_id: `n-qc-${i + 1}`, name: `QC-${String(i + 1).padStart(2, '0')}`, kind: 'gltf' as const, asset_ref: 'crane-sts',
        transform: { position: [30, 0, -1150 + Math.floor(i / 2) * 360 + (i % 2) * 160], rotation_deg: [0, 270, 0], scale: [1, 1, 1] },
        tag: i === 4 ? { entity_id: 'twn-qc-05', channel: 'hoist_load', label: 'QC-05 load', thresholds: [{ gte: 40, color: '#d13212' }, { gte: 20, color: '#ff9900' }, { lt: 20, color: '#037f0c' }] } : undefined,
      })),
      { node_id: 'n-yard', name: 'Yard blocks', kind: 'procedural', asset_ref: 'container_stack_grid', transform: { position: [400, 0, -600], rotation_deg: [0, 0, 0], scale: [1, 1, 1] } },
      { node_id: 'n-warehouse-1', name: 'Warehouse W1', kind: 'gltf', asset_ref: 'warehouse', transform: { position: [800, 0, 500], rotation_deg: [0, 15, 0], scale: [1.2, 1, 1.6] } },
      {
        node_id: 'n-tag-tide', name: 'Tide tag T1', kind: 'tag',
        transform: { position: [-2500, 12, 220], rotation_deg: [0, 0, 0], scale: [1, 1, 1] },
        tag: { entity_id: 'twn-tide-t1', channel: 'water_level', label: 'Tide T1', thresholds: [{ gte: 4.2, color: '#d13212' }, { gte: 3.6, color: '#ff9900' }, { lt: 3.6, color: '#037f0c' }] },
      },
      {
        node_id: 'n-tag-wind', name: 'Wind tag M1', kind: 'tag',
        transform: { position: [350, 30, -850], rotation_deg: [0, 0, 0], scale: [1, 1, 1] },
        tag: { entity_id: 'twn-met-m1', channel: 'wind_speed', label: 'Wind M1', thresholds: [{ gte: 17, color: '#d13212' }, { gte: 12, color: '#ff9900' }, { lt: 12, color: '#037f0c' }] },
      },
    ],
  });
  mk({
    scene_id: 'scene-berth4', name: 'Berth 4 Close-up', kind: 'geo',
    description: 'Berth 4 with crane BIM element binding — the fusion money-shot (FR-FUS-023).',
    camera_home: { position: [-350, 160, 150], look_at: [0, 20, 70] },
    nodes: [
      { node_id: 'n-terrain', name: 'Terrain & water', kind: 'terrain', transform: { position: [0, 0, 0], rotation_deg: [0, 0, 0], scale: [1, 1, 1] } },
      { node_id: 'n-berth4-deck', name: 'Berth 4 deck (BIM)', kind: 'gltf', asset_ref: 'berth-deck', transform: { position: [0, 0, -70], rotation_deg: [0, 0, 0], scale: [1, 1, 1] } },
      {
        node_id: 'n-qc-05', name: 'QC-05 (IFC binding: GUID 2O2Fr$t4X7Zf8NOew3FL9r)', kind: 'gltf', asset_ref: 'crane-sts',
        transform: { position: [30, 0, -150], rotation_deg: [0, 270, 0], scale: [1, 1, 1] },
        tag: { entity_id: 'twn-qc-05', channel: 'spreader_height', label: 'QC-05 spreader', thresholds: [{ gte: 30, color: '#0972d3' }, { lt: 30, color: '#037f0c' }] },
        behaviors: [{
          behavior_id: 'b-qc05-alarm', name: 'Alarm → red pulse',
          binding: { entity_id: 'twn-qc-05', channel: 'alarm_active' },
          rules: [{ when: 'gte', value: 1, then: { color: '#d13212', pulse: true, badge: 'ALARM' } }],
        }],
      },
      {
        node_id: 'n-qc-06', name: 'QC-06', kind: 'gltf', asset_ref: 'crane-sts',
        transform: { position: [30, 0, 10], rotation_deg: [0, 270, 0], scale: [1, 1, 1] },
        tag: { entity_id: 'twn-qc-06', channel: 'hoist_load', label: 'QC-06 load', thresholds: [{ gte: 40, color: '#d13212' }, { lt: 40, color: '#037f0c' }] },
      },
    ],
  });
}

function seedApiKeys(stores: Stores): void {
  stores.apiKeys.set('key-demo-1', {
    key_id: 'key-demo-1', prefix: 'twc_demo', hash: 'evaluation-2026', name: 'Evaluation key (read-only)',
    scopes: ['entities.read', 'telemetry.read', 'graph.read'], tier: 'standard',
    rate_limit_per_min: 120, quota_per_day: 10_000, ip_allowlist: [],
    created_by: 'asha.platform', created_at: NOW(), revoked: false,
    usage: { calls_today: 0, calls_total: 0, throttled_today: 0 },
    ...scope,
  });
}
