/**
 * Fuse slice — UI-side view types for /api/v1/fuse/* payloads (§8, D1-1).
 * FR-FUS-020/021/023/030/050. Slice-local (not shared) per SLICE_CONTRACT.
 */

import type { DataMode } from '../../state/types';

export interface IfcElement {
  guid: string;
  ifc_class: string;
  name: string;
  storey: string;
  system: string;
  properties: { material: string; weight_t: number };
}

export interface ModelVersionDiff {
  added: number;
  removed: number;
  modified: number;
  element_guids: { added: string[]; removed: string[]; modified: string[] };
}

export interface ModelVersion {
  version: number;
  imported_at: string;
  source_file: string;
  note: string;
  element_count: number;
  diff?: ModelVersionDiff;
}

export interface GeoRegistration {
  status: 'geo-registered' | 'indicative';
  anchor?: { lon: number; lat: number; rotation_deg: number };
  transform_note: string;
  registered_by?: string;
  registered_at?: string;
}

export interface BindingRule {
  rule: string;
  created_by: string;
  created_at: string;
  bound: { guid: string; entity_id: string }[];
}

export interface ModelSummary {
  model_id: string;
  name: string;
  source_file: string;
  schema: string;
  discipline: string;
  uploaded_by: string;
  current_version: number;
  element_count: number;
  geo_status: 'geo-registered' | 'indicative';
  binding_rules: number;
  bound_elements: number;
  data_mode: DataMode;
  source_id: string;
  ingested_at: string;
}

export interface ModelDetail {
  model_id: string;
  name: string;
  source_file: string;
  schema: string;
  discipline: string;
  uploaded_by: string;
  current_version: number;
  versions: ModelVersion[];
  elements: IfcElement[];
  geo_registration: GeoRegistration;
  bindings: BindingRule[];
  data_mode: DataMode;
  source_id: string;
  ingested_at: string;
}

export interface NgpRow {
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

export interface NgpReport {
  generated_at: string;
  tenant: string;
  workspace: string;
  generated_by: string;
  rows: NgpRow[];
  guidance_disclaimer: string;
  signing_note: string;
}

export interface LayerRow {
  layer_id: string;
  name: string;
  kind: 'basemap' | 'operational' | 'reality' | 'engineering';
  source: string;
  source_crs: string;
  transform_applied: string;
  license_note: string;
  data_mode: DataMode;
  refresh_policy: string;
  ngp_classification: string;
  visible_default: boolean;
}

export const MODE_BADGE: Record<DataMode, 'green' | 'blue' | 'severity-medium'> = {
  LIVE: 'green',
  CACHED: 'blue',
  SIMULATED: 'severity-medium',
};

export function istTime(iso: string): string {
  return new Date(iso).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  });
}
