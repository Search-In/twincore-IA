/**
 * PlatformContext — the demo-profile runtime shared by every service plugin.
 * Demo-lite stores are in-memory maps behind this interface; the compose profile
 * swaps Timescale/PostGIS/AGE/MinIO adapters with the same contract (ADR-0002).
 */

import type {
  Alert, ApiKey, Assumption, AuditRecord, ConnectorInstance, DashboardDef, DataMode,
  DocumentMeta, Entitlement, Entity, Issue, LayerDef, Relationship, RuleDef, RoleId,
  ScenarioType, Scenario, SceneDef, SchemaVersion, SimRun, Tenant, TelemetryPoint,
  WebhookSub, Workspace, World, BusEvent,
} from '@twincore/shared';

export interface Actor {
  user: string;
  role: RoleId;
  via: 'session' | 'api-key';
  key_id?: string;
  ip: string;
}

export type ClockMode =
  | { mode: 'LIVE' }
  | { mode: 'REPLAY'; from_ms: number; to_ms: number; speed: number; anchor_wall_ms: number; paused: boolean; paused_at_ms?: number }
  | { mode: 'SIM'; run_id: string; from_ms: number; to_ms: number; speed: number; anchor_wall_ms: number; paused: boolean; paused_at_ms?: number };

export interface SimClock {
  state(): ClockMode;
  /** Platform time in epoch ms — the ONLY time source (INV: no new Date() in widgets). */
  nowMs(): number;
  set(next: ClockMode): void;
  onChange(fn: (s: ClockMode) => void): () => void;
}

export type BusHandler = (evt: BusEvent) => void;

export interface EventBus {
  publish(topic: string, type: string, data: Record<string, unknown>): BusEvent;
  subscribe(topicPattern: string, handler: BusHandler): () => void;
  /** rolling per-topic stats for the broker console (FR-STO-004) */
  topics(): { topic: string; msgs: number; msgs_per_min: number; last_at?: string; subscribers: number }[];
  recent(topicPattern: string, limit: number): BusEvent[];
}

export interface TelemetryEngine {
  latest(entityId: string, channel: string): TelemetryPoint | undefined;
  /** Sample deterministic signals (or recorded points) between [fromMs,toMs] at stepMs. */
  history(entityId: string, channel: string, fromMs: number, toMs: number, stepMs: number, agg?: 'avg' | 'min' | 'max'): { ts: string; value: number }[];
  /** Record an externally-ingested point (connector wizard live wiring). */
  record(p: TelemetryPoint): void;
  recorded(entityId: string, channel: string): TelemetryPoint[];
}

export interface Stores {
  entities: Map<string, Entity>;
  relationships: Map<string, Relationship>;
  rules: Map<string, RuleDef>;
  alerts: Map<string, Alert>;
  issues: Map<string, Issue>;
  documents: Map<string, DocumentMeta>;
  scenarioTypes: Map<string, ScenarioType>;
  scenarios: Map<string, Scenario>;
  runs: Map<string, SimRun>;
  assumptions: Map<string, Assumption>;
  layers: Map<string, LayerDef>;
  layerPayloads: Map<string, unknown>; // layer_id → GeoJSON
  connectors: Map<string, ConnectorInstance>;
  schemas: Map<string, SchemaVersion>;
  dlq: { id: string; instance_id: string; ts: string; reason: string; payload: unknown; reprocessed: boolean }[];
  scenes: Map<string, SceneDef>;
  dashboards: Map<string, DashboardDef>;
  apiKeys: Map<string, ApiKey>;
  webhooks: Map<string, WebhookSub>;
  tenants: Map<string, Tenant>;
  workspaces: Map<string, Workspace>;
  entitlements: Map<string, Entitlement>;
  auditLedger: AuditRecord[];
}

export interface PlatformContext {
  world: World;
  seed: string;
  bootedAt: string;
  clock: SimClock;
  bus: EventBus;
  stores: Stores;
  telemetry: TelemetryEngine;
  audit(input: {
    actor: string; actor_role: string; action: string; object_type: string; object_id: string;
    outcome?: 'success' | 'denied' | 'error'; ip?: string; before_ref?: string; after_ref?: string;
  }): AuditRecord;
  /** broadcast to UI websocket clients (channel-scoped) */
  push(channel: string, payload: unknown): void;
  dataModeFor(entityId: string): DataMode;
}
