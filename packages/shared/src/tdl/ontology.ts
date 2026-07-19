/**
 * Shipped ontology packs (§5.1): core@1.0 and port@1.0.
 * D1-1 / D1-5 — TDL documents, DTDL-v3-convertible via x-dtdl annotations (FR-REG-002).
 */

import type { OntologyPack, TwinTypeDef } from '../types/tdl.js';

const T = (t: Partial<TwinTypeDef> & Pick<TwinTypeDef, 'type_id' | 'display_name' | 'description'>): TwinTypeDef => ({
  $schema: 'https://twincore.dev/schemas/tdl/v1',
  semantic_uri: `https://twincore.dev/ontology/${t.type_id.replace('.', '#')}`,
  properties: [],
  telemetry: [],
  relationships: [],
  ...t,
});

export const CORE_PACK: OntologyPack = {
  pack_id: 'core',
  version: '1.0.0',
  display_name: 'TwinCore Core Ontology',
  description: 'Domain-neutral base types: sites, zones, assets, sensors, documents, cameras.',
  relationship_types: ['locatedIn', 'partOf', 'monitors', 'feeds', 'connectsTo', 'documents'],
  types: [
    T({
      type_id: 'core.Site',
      display_name: 'Site',
      description: 'Top-level operational site (security and reporting boundary).',
      properties: [
        { name: 'code', type: 'string', required: true },
        { name: 'timezone', type: 'string' },
        { name: 'boundary', type: 'geojson' },
      ],
    }),
    T({
      type_id: 'core.Zone',
      display_name: 'Zone',
      description: 'Functional or security zone within a site.',
      extends: 'core.Site',
      properties: [
        { name: 'zone_class', type: 'enum', enum: ['operational', 'restricted', 'public', 'OT'] },
      ],
    }),
    T({
      type_id: 'core.Asset',
      display_name: 'Asset',
      description: 'Physical asset with lifecycle, maintainable and monitorable.',
      properties: [
        { name: 'asset_tag', type: 'string', required: true },
        { name: 'manufacturer', type: 'string' },
        { name: 'model', type: 'string' },
        { name: 'commissioned', type: 'datetime' },
        { name: 'condition_index', type: 'number', unit: '%' },
      ],
      relationships: [
        { name: 'locatedIn', target_type: 'core.Zone', cardinality: '1:1' },
        { name: 'documents', target_type: 'core.Document', cardinality: '1:n' },
      ],
      'x-dtdl': { '@type': 'Interface', context: 'dtmi:dtdl:context;3' },
    }),
    T({
      type_id: 'core.Sensor',
      display_name: 'Sensor',
      description: 'Telemetry-emitting device bound to a measurement channel.',
      extends: 'core.Asset',
      properties: [
        { name: 'measurement', type: 'string', required: true },
        { name: 'protocol', type: 'enum', enum: ['mqtt', 'opcua', 'http', 'kafka', 'ais'] },
      ],
      telemetry: [{ name: 'value', unit: '1', expected_cadence_s: 10, description: 'Generic channel; specialized types override.' }],
      relationships: [{ name: 'monitors', target_type: 'core.Asset', cardinality: '1:n' }],
    }),
    T({
      type_id: 'core.Document',
      display_name: 'Document',
      description: 'Managed document (DMS-controlled, versioned).',
      properties: [
        { name: 'doc_class', type: 'string' },
        { name: 'revision', type: 'string' },
      ],
    }),
    T({
      type_id: 'core.Camera',
      display_name: 'Camera',
      description: 'Video/event source; Phase A ingests events/metadata only.',
      extends: 'core.Sensor',
      properties: [{ name: 'stream_url', type: 'string' }],
    }),
  ],
};

export const PORT_PACK: OntologyPack = {
  pack_id: 'port',
  version: '1.0.0',
  display_name: 'Port Accelerator Ontology',
  description:
    'Sea-port vertical: vessels, calls, berths, quay/yard equipment, gates, corridor, marine environment. Vocabulary aligned to port operations (port call, berth window, yard block, gate lane).',
  relationship_types: [
    'allocatedTo',
    'berthedAt',
    'servedBy',
    'stacksIn',
    'entersVia',
    'transitsThrough',
    'measuresAt',
    'assistedBy',
    'pilotedBy',
  ],
  types: [
    T({
      type_id: 'port.Vessel',
      display_name: 'Vessel',
      description: 'Sea-going vessel tracked via AIS.',
      extends: 'core.Asset',
      icon: 'vessel',
      properties: [
        { name: 'imo', type: 'string', required: true },
        { name: 'mmsi', type: 'string', required: true },
        { name: 'vessel_type', type: 'enum', enum: ['container', 'bulk', 'tanker', 'ro-ro', 'tug', 'pilot'] },
        { name: 'loa_m', type: 'number', unit: 'm' },
        { name: 'beam_m', type: 'number', unit: 'm' },
        { name: 'draft_m', type: 'number', unit: 'm' },
        { name: 'flag', type: 'string' },
      ],
      telemetry: [
        { name: 'sog', unit: 'kn', expected_cadence_s: 5, valid_range: [0, 30] },
        { name: 'cog', unit: 'deg', expected_cadence_s: 5, valid_range: [0, 360] },
        { name: 'heading', unit: 'deg', expected_cadence_s: 5, valid_range: [0, 360] },
      ],
      relationships: [{ name: 'berthedAt', target_type: 'port.Berth', cardinality: '1:1' }],
      'x-tm': { componentTypeId: 'com.twincore.port.vessel' },
    }),
    T({
      type_id: 'port.VesselCall',
      display_name: 'Vessel Call',
      description: 'A scheduled port call: ETA/ETB/ETD, berth window, cargo plan.',
      properties: [
        { name: 'call_ref', type: 'string', required: true },
        { name: 'eta', type: 'datetime' },
        { name: 'etb', type: 'datetime' },
        { name: 'etd', type: 'datetime' },
        { name: 'status', type: 'enum', enum: ['announced', 'anchored', 'inbound', 'alongside', 'departed', 'cancelled'] },
        { name: 'moves_planned', type: 'number', unit: '1' },
      ],
      relationships: [
        { name: 'allocatedTo', target_type: 'port.Berth', cardinality: '1:1', properties: [{ name: 'window_from', type: 'datetime' }, { name: 'window_to', type: 'datetime' }] },
        { name: 'pilotedBy', target_type: 'port.Pilot', cardinality: '1:1' },
        { name: 'assistedBy', target_type: 'port.Tug', cardinality: '1:n' },
      ],
    }),
    T({
      type_id: 'port.Berth',
      display_name: 'Berth',
      description: 'Alongside berth with LOA/draft limits and tidal windows.',
      extends: 'core.Zone',
      icon: 'berth',
      properties: [
        { name: 'berth_no', type: 'string', required: true },
        { name: 'length_m', type: 'number', unit: 'm' },
        { name: 'design_draft_m', type: 'number', unit: 'm' },
        { name: 'bollard_pull_t', type: 'number', unit: 't' },
        { name: 'status', type: 'enum', enum: ['available', 'occupied', 'maintenance', 'closed'] },
      ],
      telemetry: [{ name: 'occupancy', unit: '%', expected_cadence_s: 60, valid_range: [0, 100] }],
    }),
    T({
      type_id: 'port.Quay',
      display_name: 'Quay',
      description: 'Quay wall grouping a run of berths.',
      extends: 'core.Zone',
    }),
    T({
      type_id: 'port.QuayCrane',
      display_name: 'Quay Crane',
      description: 'Ship-to-shore gantry crane; PLC tags via OPC UA.',
      extends: 'core.Asset',
      icon: 'crane',
      properties: [
        { name: 'sw_load_t', type: 'number', unit: 't' },
        { name: 'outreach_m', type: 'number', unit: 'm' },
        { name: 'rated_moves_hr', type: 'number', unit: '1/h' },
      ],
      telemetry: [
        { name: 'spreader_height', unit: 'm', expected_cadence_s: 2, valid_range: [0, 45] },
        { name: 'hoist_load', unit: 't', expected_cadence_s: 2, valid_range: [0, 65] },
        { name: 'trolley_pos', unit: 'm', expected_cadence_s: 2, valid_range: [0, 70] },
        { name: 'moves_count', unit: '1', expected_cadence_s: 60 },
        { name: 'alarm_active', unit: '1', expected_cadence_s: 5, valid_range: [0, 1] },
      ],
      relationships: [{ name: 'servedBy', target_type: 'port.Berth', cardinality: '1:1' }],
      'x-tm': { componentTypeId: 'com.twincore.port.quaycrane' },
    }),
    T({
      type_id: 'port.YardBlock',
      display_name: 'Yard Block',
      description: 'Container yard stacking block (bay/row/tier grid).',
      extends: 'core.Zone',
      icon: 'yard',
      properties: [
        { name: 'block_code', type: 'string', required: true },
        { name: 'teu_capacity', type: 'number', unit: '1' },
        { name: 'reefer_slots', type: 'number', unit: '1' },
      ],
      telemetry: [{ name: 'utilization', unit: '%', expected_cadence_s: 300, valid_range: [0, 100] }],
    }),
    T({
      type_id: 'port.YardCrane',
      display_name: 'Yard Crane (RTG)',
      description: 'Rubber-tyred gantry serving yard blocks.',
      extends: 'core.Asset',
      telemetry: [
        { name: 'gantry_pos', unit: 'm', expected_cadence_s: 5 },
        { name: 'moves_count', unit: '1', expected_cadence_s: 60 },
      ],
      relationships: [{ name: 'stacksIn', target_type: 'port.YardBlock', cardinality: '1:n' }],
    }),
    T({
      type_id: 'port.GateLane',
      display_name: 'Gate Lane',
      description: 'Terminal gate lane with ANPR/RFID capture.',
      extends: 'core.Zone',
      icon: 'gate',
      properties: [
        { name: 'lane_no', type: 'string', required: true },
        { name: 'direction', type: 'enum', enum: ['in', 'out', 'reversible'] },
      ],
      telemetry: [
        { name: 'queue_len', unit: '1', expected_cadence_s: 30, valid_range: [0, 200] },
        { name: 'txn_per_hr', unit: '1/h', expected_cadence_s: 300 },
      ],
    }),
    T({
      type_id: 'port.TruckTrip',
      display_name: 'Truck Trip',
      description: 'External truck visit: gate-in → yard → gate-out.',
      properties: [
        { name: 'plate', type: 'string' },
        { name: 'rfid', type: 'string' },
        { name: 'status', type: 'enum', enum: ['enroute', 'queued', 'in_terminal', 'departed'] },
      ],
      relationships: [{ name: 'entersVia', target_type: 'port.GateLane', cardinality: '1:1' }],
    }),
    T({
      type_id: 'port.RailSiding',
      display_name: 'Rail Siding',
      description: 'On-dock rail siding (roadmap connector: rake events).',
      extends: 'core.Zone',
    }),
    T({
      type_id: 'port.Corridor',
      display_name: 'Corridor Segment',
      description: 'Access-road segment with speed/flow sensing.',
      extends: 'core.Zone',
      icon: 'road',
      properties: [
        { name: 'segment_no', type: 'number', unit: '1' },
        { name: 'length_km', type: 'number', unit: 'km' },
        { name: 'lanes', type: 'number', unit: '1' },
      ],
      telemetry: [
        { name: 'avg_speed', unit: 'km/h', expected_cadence_s: 60, valid_range: [0, 100] },
        { name: 'flow', unit: '1/h', expected_cadence_s: 300 },
        { name: 'los_class', unit: '1', expected_cadence_s: 300, valid_range: [1, 6] },
      ],
    }),
    T({
      type_id: 'port.TideStation',
      display_name: 'Tide Station',
      description: 'Water-level gauge (hydro layer, Rotterdam pattern).',
      extends: 'core.Sensor',
      icon: 'tide',
      telemetry: [
        { name: 'water_level', unit: 'm', expected_cadence_s: 30, valid_range: [-1, 8] },
        { name: 'current_speed', unit: 'kn', expected_cadence_s: 60, valid_range: [0, 6] },
      ],
    }),
    T({
      type_id: 'port.MetStation',
      display_name: 'Met Station',
      description: 'Meteorological station (wind, visibility, rain).',
      extends: 'core.Sensor',
      icon: 'met',
      telemetry: [
        { name: 'wind_speed', unit: 'm/s', expected_cadence_s: 30, valid_range: [0, 60] },
        { name: 'wind_dir', unit: 'deg', expected_cadence_s: 30, valid_range: [0, 360] },
        { name: 'visibility', unit: 'km', expected_cadence_s: 60, valid_range: [0, 30] },
        { name: 'rain_rate', unit: 'mm/h', expected_cadence_s: 60, valid_range: [0, 200] },
        { name: 'aqi_pm25', unit: 'ug/m3', expected_cadence_s: 300, valid_range: [0, 500] },
      ],
    }),
    T({
      type_id: 'port.AtoN',
      display_name: 'Aid to Navigation',
      description: 'Buoy/beacon marking channel and hazards.',
      extends: 'core.Asset',
      telemetry: [{ name: 'lamp_ok', unit: '1', expected_cadence_s: 600, valid_range: [0, 1] }],
    }),
    T({
      type_id: 'port.Channel',
      display_name: 'Navigation Channel',
      description: 'Dredged approach channel with declared depth.',
      extends: 'core.Zone',
      properties: [{ name: 'declared_depth_m', type: 'number', unit: 'm' }],
    }),
    T({
      type_id: 'port.Anchorage',
      display_name: 'Anchorage',
      description: 'Designated waiting area for vessels.',
      extends: 'core.Zone',
    }),
    T({
      type_id: 'port.Pilot',
      display_name: 'Pilot',
      description: 'Marine pilot resource for port movements.',
    }),
    T({
      type_id: 'port.Tug',
      display_name: 'Tug',
      description: 'Harbour tug; assists berthing/unberthing.',
      extends: 'port.Vessel',
    }),
  ],
};

export const ONTOLOGY_PACKS: OntologyPack[] = [CORE_PACK, PORT_PACK];
