/**
 * Shared view types + helpers for the connector framework surfaces.
 * D1-1 / D1-5 — FR-ING-001..005, FR-STO-004.
 */

import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import StatusIndicator, { type StatusIndicatorProps } from '@cloudscape-design/components/status-indicator';
import type { DataMode } from '../../state/types';

// ---------- view types (server DTOs) ----------

export interface ConnectorMetaView {
  connector_id: string;
  name: string;
  category: string;
  icon: string;
  phase: 'A' | 'B' | 'C';
  description: string;
  config_schema: {
    required?: string[];
    properties?: Record<string, SchemaProp>;
  };
}

export interface SchemaProp {
  type?: string;
  title?: string;
  description?: string;
  enum?: (string | number)[];
  default?: unknown;
  items?: { type?: string };
}

export interface FieldMappingView {
  source_field: string;
  target_entity_pattern: string;
  target_channel: string;
  transform?: string;
  unit_from?: string;
  unit_to?: string;
}

export interface ConnectorInstanceView {
  instance_id: string;
  connector_id: string;
  catalog_name: string;
  name: string;
  status: 'active' | 'paused' | 'error' | 'configuring' | 'roadmap';
  config: Record<string, unknown>;
  data_mode_default: DataMode;
  mappings: FieldMappingView[];
  metrics: { msgs_per_min: number; errors_per_min: number; last_event_at?: string; dlq_depth: number };
  created_at: string;
  live_wired: boolean;
  primary_binding?: { entity_id: string; channel: string } | null;
  binding_data_mode?: DataMode | null;
}

export interface DiagView {
  ok: boolean;
  latency_ms: number;
  details: string[];
  note?: string;
}

export interface DiscoveredField {
  name: string;
  type: string;
  unit?: string;
  cadence_s?: number;
  description?: string;
}

export interface SchemaRegistryEntry {
  schema_id: string;
  instance_id: string;
  instance_name: string;
  connector_id: string;
  current_version: number;
  quarantine_policy: string;
  versions: { version: number; registered_at: string; compatible_with_prev: boolean; note: string; fields: DiscoveredField[] }[];
}

export interface SchemaDiffView {
  schema_id: string;
  from_version: number;
  to_version: number;
  compatible: boolean;
  added: DiscoveredField[];
  removed: DiscoveredField[];
  renamed: { from: string; to: string; note: string }[];
  changed: { name: string; notes: string[] }[];
  change_note: string;
  quarantine: string;
}

export interface DlqItemView {
  id: string;
  instance_id: string;
  instance_name: string;
  ts: string;
  reason: string;
  payload: unknown;
  reprocessed: boolean;
}

export interface BackfillJobView {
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

export interface BrokerTopicView {
  topic: string;
  msgs: number;
  msgs_per_min: number;
  subscribers: number;
  last_at?: string;
}

export interface BusEventView {
  id: string;
  type: string;
  time: string;
  source: string;
  data: Record<string, unknown>;
}

// ---------- helpers ----------

export const CATEGORY_ORDER = [
  'IoT/Sensors', 'OT/SCADA', 'Streams', 'Maritime', 'REST', 'Files/Batch', 'Spatial', 'Engineering', 'Enterprise', 'Video',
];

export function fmtIst(ts?: string): string {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  });
}

export function DataModeBadge({ mode }: { mode: DataMode }): JSX.Element {
  return <Badge color={mode === 'LIVE' ? 'green' : mode === 'CACHED' ? 'blue' : 'severity-medium'}>{mode}</Badge>;
}

const STATUS_MAP: Record<ConnectorInstanceView['status'], { type: StatusIndicatorProps.Type; label: string }> = {
  active: { type: 'success', label: 'Active' },
  paused: { type: 'stopped', label: 'Paused' },
  error: { type: 'error', label: 'Error' },
  configuring: { type: 'pending', label: 'Configuring' },
  roadmap: { type: 'info', label: 'ROADMAP' },
};

export function ConnectorStatus({ status }: { status: ConnectorInstanceView['status'] }): JSX.Element {
  const s = STATUS_MAP[status] ?? STATUS_MAP.configuring;
  return <StatusIndicator type={s.type}>{s.label}</StatusIndicator>;
}

/** 403 teaching state — connector surfaces need the connectors.read permission. */
export function PermissionNote({ message }: { message: string }): JSX.Element {
  return (
    <Box padding="l">
      <StatusIndicator type="warning">{message}</StatusIndicator>
      <Box color="text-body-secondary" padding={{ top: 'xs' }}>
        Connector management requires the connectors.read permission (Engineer or Workspace Admin role).
        Switch the demo role from the top navigation to continue — the denial has been written to the audit ledger.
      </Box>
    </Box>
  );
}

export function configPairs(config: Record<string, unknown>): { label: string; value: string }[] {
  return Object.entries(config).map(([k, v]) => ({
    label: k,
    value: Array.isArray(v) ? v.map(String).join(', ') : typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v),
  }));
}

export const UNIT_OPTIONS = ['m', 'cm', 'ft', 'm/s', 'kn', 'km/h', 'mm/h', 'km', 'deg', 't', 'kg', '%', 'Cel', 'TEU', '1'];
