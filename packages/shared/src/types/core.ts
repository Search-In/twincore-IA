/**
 * TwinCore shared core types.
 * INV-1 DATA_MODE, INV-2 provenance, INV-3 tenancy, INV-4 UTC time, INV-5 EPSG:4326 geometry.
 * D1-1, D1-5 — canonical contracts consumed by every service and by viz-web.
 */

export type DataMode = 'LIVE' | 'CACHED' | 'SIMULATED';

/** INV-1: every measurement-bearing payload carries this stamp. */
export interface DataModeStamp {
  data_mode: DataMode;
  source_id: string;
  ingested_at: string; // ISO-8601 UTC
}

/** INV-2: derived values carry provenance. */
export interface Derivation {
  inputs: string[];
  method: string;
  assumption_ids: string[];
}

/** INV-3: tenancy scope on every persisted record. */
export interface TenantScope {
  tenant_id: string;
  workspace_id: string;
}

/** Canonical ingest envelope (§6.1) — stamped at the edge. */
export interface Envelope<T = unknown> extends TenantScope {
  source_id: string;
  data_mode: DataMode;
  event_time: string;
  ingest_time: string;
  schema_ref: string;
  payload: T;
}

/** CloudEvents 1.0 envelope for the platform bus (FR-STO-003). */
export interface BusEvent<T = unknown> {
  specversion: '1.0';
  id: string;
  source: string;
  type: string; // tw.<tenant>.<workspace>.telemetry|lifecycle|alerts|sim|audit
  time: string;
  datacontenttype: 'application/json';
  data: T & Partial<DataModeStamp>;
}

export type GeometryRef =
  | { kind: 'point'; coordinates: [number, number]; crs: 'EPSG:4326' }
  | { kind: 'line'; coordinates: [number, number][]; crs: 'EPSG:4326' }
  | { kind: 'polygon'; coordinates: [number, number][][]; crs: 'EPSG:4326' }
  | { kind: 'anchor3d'; origin: [number, number, number]; rotation_deg: number; crs: 'EPSG:4326' };

export type LifecycleState = 'commissioning' | 'operational' | 'maintenance' | 'decommissioned';

/** Entity — ECS-style instance of one or more twin types (§5.1). */
export interface Entity extends TenantScope {
  entity_id: string; // ULID
  display_name: string;
  types: string[]; // twin type ids (composition)
  tags: string[];
  geometry?: GeometryRef;
  lifecycle: LifecycleState;
  properties: Record<string, unknown>;
  property_modes?: Record<string, DataMode>; // per-property DATA_MODE for the twin card
  created_at: string;
  updated_at: string;
}

/** Typed, directional relationship with properties (§5.1). */
export interface Relationship extends TenantScope {
  relationship_id: string;
  type: string; // e.g. allocatedTo, feeds, locatedIn, connectsTo, monitors
  from_entity: string;
  to_entity: string;
  properties: Record<string, unknown>;
  created_at: string;
}

/** Telemetry sample as stored/streamed. */
export interface TelemetryPoint extends DataModeStamp {
  entity_id: string;
  channel: string;
  ts: string; // UTC
  value: number | string | boolean;
  unit?: string; // UCUM
  quality?: 'good' | 'uncertain' | 'bad' | 'stale';
}

export interface TelemetrySeries {
  entity_id: string;
  channel: string;
  unit?: string;
  data_mode: DataMode;
  points: { ts: string; value: number }[];
}

/** Universal twin card (FR-REG-013). */
export interface TwinCard {
  entity: Entity;
  live: {
    channel: string;
    value: number | string | boolean;
    unit?: string;
    ts: string;
    data_mode: DataMode;
    quality: string;
  }[];
  relationships: { relationship: Relationship; peer: Pick<Entity, 'entity_id' | 'display_name' | 'types'> }[];
  documents: { doc_id: string; title: string; doc_class: string; revision: string }[];
  open_alerts: { alert_id: string; severity: string; title: string; raised_at: string; state: string }[];
  recent_events: { ts: string; type: string; summary: string }[];
}

export interface ApiError {
  statusCode: number;
  error: string;
  message: string;
}
