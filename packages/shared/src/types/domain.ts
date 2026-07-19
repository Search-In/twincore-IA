/** Rules, alerts, issues, scenarios, documents, layers, audit — cross-service DTOs. */

import type { DataMode, Derivation, GeometryRef, TenantScope } from './core.js';

// ---- Rules & alerts (§11) ----
export type RuleKind = 'threshold' | 'rate_of_change' | 'spatial' | 'temporal' | 'composite';
export type AlertSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';
export type AlertState = 'raised' | 'acked' | 'assigned' | 'resolved';

export interface RuleDef extends TenantScope {
  rule_id: string;
  name: string;
  kind: RuleKind;
  enabled: boolean;
  target: { entity_ids?: string[]; type_ids?: string[]; channel?: string };
  config: Record<string, unknown>; // kind-specific: bounds/hysteresis, polygon, window…
  severity: AlertSeverity;
  created_at: string;
  updated_at: string;
}

export interface Alert extends TenantScope {
  alert_id: string;
  rule_id?: string;
  entity_id: string;
  severity: AlertSeverity;
  state: AlertState;
  title: string;
  detail: string;
  raised_at: string;
  acked_at?: string;
  assigned_to?: string;
  resolved_at?: string;
  notes: { ts: string; author: string; text: string }[];
  data_mode: DataMode;
}

export interface Issue extends TenantScope {
  issue_id: string;
  title: string;
  detail: string;
  entity_id?: string;
  location?: GeometryRef;
  status: 'open' | 'in_review' | 'resolved' | 'closed';
  raised_by: string;
  raised_at: string;
  photos: string[];
}

// ---- Simulation (§10) ----
export interface ScenarioType {
  scenario_type_id: string; // port.berth_allocation …
  display_name: string;
  description: string;
  engine: 'simpy' | 'ts-des';
  parameter_schema: Record<string, unknown>; // JSON Schema for the form
  kpis: { key: string; label: string; unit: string; direction: 'lower_better' | 'higher_better' }[];
}

export interface Scenario extends TenantScope {
  scenario_id: string;
  scenario_type_id: string;
  name: string;
  description: string;
  base_snapshot_ref: string;
  parameters: Record<string, unknown>;
  spatial_inputs?: Record<string, unknown>; // FR-SIM-004: map-drawn inputs (GeoJSON)
  assumption_ids: string[];
  seed: number;
  horizon_hours: number;
  tags: string[];
  created_at: string;
  updated_at: string;
}

export type SimRunState = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

export interface SimRun extends TenantScope {
  run_id: string;
  scenario_id: string;
  state: SimRunState;
  progress_pct: number;
  seeds: number[]; // n replications
  started_at?: string;
  finished_at?: string;
  kpis?: Record<string, { mean: number; ci95: [number, number]; unit: string; derivation: Derivation }>;
  timeline_ref?: string;
  data_mode: 'SIMULATED';
  assumption_ids: string[];
  error?: string;
}

export interface Assumption extends TenantScope {
  assumption_id: string; // A-001…
  statement: string;
  rationale: string;
  source_ref: string;
  owner: string;
  status: 'draft' | 'reviewed' | 'approved' | 'retired';
  linked_scenarios: string[];
  linked_kpis: string[];
  created_at: string;
  updated_at: string;
}

// ---- Documents (§6.6) ----
export interface DocumentMeta extends TenantScope {
  doc_id: string;
  title: string;
  filename: string;
  doc_class: string; // O&M manual, drawing, procedure, report, certificate
  discipline: string;
  revision: string;
  status: 'draft' | 'issued' | 'superseded';
  size_bytes: number;
  content_type: string;
  space: string;
  folder: string;
  version: number;
  versions: { version: number; revision: string; uploaded_at: string; uploaded_by: string; note: string }[];
  linked_entities: string[];
  retention_class: string;
  legal_hold: boolean;
  checked_out_by?: string;
  uploaded_by: string;
  uploaded_at: string;
  text_excerpt?: string; // full-text search surface (demo profile)
}

// ---- Layers (§8.1) ----
export type LayerKind = 'basemap' | 'operational' | 'reality' | 'engineering';

export interface LayerDef extends TenantScope {
  layer_id: string;
  name: string;
  kind: LayerKind;
  source: string; // provider / service / file
  source_crs: string;
  transform_applied: string;
  license_note: string;
  data_mode: DataMode;
  refresh_policy: string;
  ngp_classification: string; // §8.6 register linkage
  visible_default: boolean;
  style?: Record<string, unknown>;
  geojson_ref?: string; // internal layer payload reference
}

// ---- Audit (§13.6) ----
export interface AuditRecord {
  seq: number;
  prev_hash: string;
  hash: string;
  ts: string;
  tenant_id: string;
  workspace_id: string;
  actor: string;
  actor_role: string;
  action: string; // dot-namespaced verb, e.g. entity.update, dms.download, auth.role_switch
  object_type: string;
  object_id: string;
  before_ref?: string;
  after_ref?: string;
  ip: string;
  outcome: 'success' | 'denied' | 'error';
}

// ---- Connectors (§6) ----
export type ConnectorPhase = 'A' | 'B' | 'C';
export type ConnectorStatus = 'active' | 'paused' | 'error' | 'configuring' | 'roadmap';

export interface ConnectorMeta {
  connector_id: string;
  name: string;
  category: string;
  icon: string;
  phase: ConnectorPhase;
  description: string;
  config_schema: Record<string, unknown>; // JSON Schema → wizard form
}

export interface ConnectorInstance extends TenantScope {
  instance_id: string;
  connector_id: string;
  name: string;
  status: ConnectorStatus;
  config: Record<string, unknown>;
  data_mode_default: DataMode;
  mappings: FieldMapping[];
  metrics: { msgs_per_min: number; errors_per_min: number; last_event_at?: string; dlq_depth: number };
  created_at: string;
}

export interface FieldMapping {
  source_field: string; // JSONPath
  target_entity_pattern: string; // entity resolution rule
  target_channel: string;
  transform?: string; // expression
  unit_from?: string;
  unit_to?: string;
}

export interface SchemaVersion {
  schema_id: string;
  instance_id: string;
  version: number;
  fields: { name: string; type: string; unit?: string; cadence_s?: number }[];
  registered_at: string;
  compatible_with_prev: boolean;
}
