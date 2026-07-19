/** Scenes, API management, tenancy/white-label/licensing, ops — platform DTOs. */

import type { DataMode, TenantScope } from './core.js';
import type { ThemeTokens } from '../tokens/theme.js';

// ---- Scenes (§9.4, TwinMaker dynamic-scene pattern: persisted under $SCENES) ----
export interface SceneNode {
  node_id: string;
  name: string;
  kind: 'gltf' | 'procedural' | 'tag' | 'light' | 'group' | 'terrain';
  asset_ref?: string; // asset library id or procedural kind (crane|warehouse|vessel|container_stack|buoy)
  transform: { position: [number, number, number]; rotation_deg: [number, number, number]; scale: [number, number, number] };
  geo_anchor?: { lon: number; lat: number; alt_m: number };
  tag?: {
    entity_id: string;
    channel: string;
    label: string;
    thresholds: { lt?: number; gte?: number; color: string }[];
  };
  behaviors?: SceneBehavior[];
  children?: SceneNode[];
}

export interface SceneBehavior {
  behavior_id: string;
  name: string;
  binding: { entity_id: string; channel: string };
  rules: { when: 'lt' | 'lte' | 'gt' | 'gte' | 'eq'; value: number; then: { color?: string; visible?: boolean; badge?: string; pulse?: boolean } }[];
}

export interface SceneDef extends TenantScope {
  scene_id: string;
  name: string;
  description: string;
  kind: 'geo' | 'local';
  camera_home: { position: [number, number, number]; look_at: [number, number, number] };
  nodes: SceneNode[];
  updated_at: string;
  updated_by: string;
  version: number;
}

// ---- API management (§12) ----
export interface ApiKey extends TenantScope {
  key_id: string;
  prefix: string; // shown in UI
  hash: string; // demo: plain-equal check server-side; scale: argon2
  name: string;
  scopes: string[]; // role-mapped scopes
  tier: 'standard' | 'elevated' | 'internal';
  rate_limit_per_min: number;
  quota_per_day: number;
  ip_allowlist: string[];
  created_by: string;
  created_at: string;
  last_used_at?: string;
  revoked: boolean;
  usage: { calls_today: number; calls_total: number; throttled_today: number };
}

export interface WebhookSub extends TenantScope {
  webhook_id: string;
  name: string;
  url: string;
  topic_filter: string; // e.g. tw.*.*.alerts
  secret_hint: string;
  active: boolean;
  created_at: string;
  deliveries: { ts: string; event_id: string; status: number | 'failed'; attempt: number; signature: string }[];
}

// ---- Tenancy / licensing (§16) ----
export interface Tenant {
  tenant_id: string;
  display_name: string;
  created_at: string;
  theme: ThemeTokens;
}

export interface Workspace {
  tenant_id: string;
  workspace_id: string;
  display_name: string;
  template: 'blank' | 'port' | string;
  crs: string; // e.g. EPSG:32643
  timezone: string;
  aoi?: { type: 'Polygon'; coordinates: [number, number][][] };
  ontology_packs: string[]; // pack@version
  sample_data: boolean;
  created_at: string;
  status: 'provisioning' | 'ready';
}

export interface Entitlement {
  tenant_id: string;
  edition: 'evaluation' | 'standard' | 'enterprise';
  modules: string[]; // enabled module keys
  seats: number;
  expiry: string;
  signature: string; // Ed25519 over payload (demo: informative)
  grace_days: number;
}

// ---- Roles (§13.2) ----
export type RoleId =
  | 'platform-admin'
  | 'tenant-admin'
  | 'workspace-admin'
  | 'engineer'
  | 'operator'
  | 'analyst'
  | 'auditor'
  | 'viewer'
  | 'api-machine';

export interface RoleInfo {
  role_id: RoleId;
  display_name: string;
  description: string;
  permissions: string[]; // dot-namespaced, e.g. entities.write, audit.read
  restrictions?: { live_ot_data?: boolean; personal_data_unmasked?: boolean };
}

export const ROLES: RoleInfo[] = [
  { role_id: 'platform-admin', display_name: 'Platform Admin', description: 'Full platform control across tenants.', permissions: ['*'], restrictions: { personal_data_unmasked: true } },
  { role_id: 'tenant-admin', display_name: 'Tenant Admin', description: 'Administers one tenant: workspaces, users, theming, entitlements.', permissions: ['tenant.*', 'workspace.*', 'users.*', 'theme.*'], restrictions: { personal_data_unmasked: true } },
  { role_id: 'workspace-admin', display_name: 'Workspace Admin', description: 'Administers a workspace: connectors, layers, scenes, dashboards.', permissions: ['workspace.read', 'connectors.*', 'layers.*', 'scenes.*', 'dashboards.*', 'entities.*', 'dms.*', 'rules.*'] },
  { role_id: 'engineer', display_name: 'Engineer', description: 'Models twins, wires connectors, manages engineering data.', permissions: ['entities.*', 'types.*', 'connectors.*', 'layers.*', 'scenes.*', 'dms.*'] },
  { role_id: 'operator', display_name: 'Operator', description: 'Operates dashboards, monitors alerts, runs replays.', permissions: ['entities.read', 'dashboards.read', 'alerts.*', 'issues.*', 'scenes.read', 'dms.read'] },
  { role_id: 'analyst', display_name: 'Analyst', description: 'Builds and runs simulation scenarios; edits the assumptions register.', permissions: ['entities.read', 'scenarios.*', 'assumptions.*', 'dashboards.read', 'export.*'] },
  { role_id: 'auditor', display_name: 'Auditor', description: 'Read-only everywhere plus audit ledger and SIEM export.', permissions: ['*.read', 'audit.*', 'compliance.*'], restrictions: { personal_data_unmasked: true } },
  { role_id: 'viewer', display_name: 'Viewer', description: 'Read-only dashboards and maps.', permissions: ['dashboards.read', 'entities.read', 'scenes.read'] },
  { role_id: 'api-machine', display_name: 'API Machine', description: 'Machine credential via API key; scope-limited.', permissions: ['api.scoped'] },
];

/** DPDP field-level masking (FR-SEC-011): plate → 'MH••••1234' for non-privileged roles. */
export function maskPlate(plate: string, role: RoleId): string {
  const privileged = ROLES.find((r) => r.role_id === role)?.restrictions?.personal_data_unmasked === true;
  if (privileged) return plate;
  const compact = plate.replace(/\s+/g, ' ').trim();
  const m = compact.match(/^([A-Z]{2})\s?(\d{2})\s?([A-Z]{1,2})\s?(\d{4})$/i);
  if (!m) return compact.length > 4 ? `${compact.slice(0, 2)}••••${compact.slice(-2)}` : '••••';
  return `${m[1].toUpperCase()}••••${m[4]}`;
}

// ---- Dashboards (FR-VIZ-030) ----
export type WidgetKind = 'kpi' | 'timeseries' | 'gauge' | 'table' | 'map-mini' | 'scene-mini' | 'alert-list' | 'markdown' | 'iframe';

export interface DashboardWidget {
  widget_id: string;
  kind: WidgetKind;
  title: string;
  grid: { x: number; y: number; w: number; h: number };
  binding?: { entity_id?: string; entity_ids?: string[]; channel?: string; agg?: 'raw' | 'avg' | 'min' | 'max' | 'sum'; window_s?: number };
  options?: Record<string, unknown>;
  data_mode: DataMode;
}

export interface DashboardDef extends TenantScope {
  dashboard_id: string;
  name: string;
  description: string;
  template: boolean; // shipped with a pack
  widgets: DashboardWidget[];
  updated_at: string;
  updated_by: string;
}
