/**
 * Portal slice shared helpers (§12 FR-API-002/004/005/006, D1-3).
 * Slice-local types for the portal API surface plus a session-scoped store of
 * key secrets minted in THIS browser session — the server masks keys to
 * prefix + last4 forever after mint (secret-once), so the try-it console can
 * only replay secrets the user just minted (or the documented evaluation key).
 */

import { create } from 'zustand';

// ---- OpenAPI (subset the portal renders) ----
export interface SpecParameter {
  name: string;
  in: 'query' | 'path';
  required?: boolean;
  description?: string;
  schema?: { type?: string; default?: unknown; enum?: unknown[] };
}

export interface SpecOperation {
  tags?: string[];
  summary?: string;
  operationId?: string;
  parameters?: SpecParameter[];
  requestBody?: unknown;
  security?: Record<string, string[]>[];
  responses?: Record<string, { description?: string }>;
}

export interface OpenApiSpec {
  openapi: string;
  info: { title: string; version: string; description?: string };
  servers?: { url: string; description?: string }[];
  tags?: { name: string; description?: string }[];
  paths: Record<string, Record<string, SpecOperation>>;
}

export interface EndpointRow {
  method: string;
  path: string;
  op: SpecOperation;
}

/** Group spec paths by their first tag, preserving the spec's tag order. */
export function groupByTag(spec: OpenApiSpec): { tag: string; description?: string; rows: EndpointRow[] }[] {
  const byTag = new Map<string, EndpointRow[]>();
  for (const [path, methods] of Object.entries(spec.paths)) {
    for (const [method, op] of Object.entries(methods)) {
      const tag = op.tags?.[0] ?? 'Other';
      const list = byTag.get(tag) ?? [];
      list.push({ method: method.toUpperCase(), path, op });
      byTag.set(tag, list);
    }
  }
  const order = (spec.tags ?? []).map((t) => t.name);
  return [...byTag.entries()]
    .sort((a, b) => {
      const ia = order.indexOf(a[0]);
      const ib = order.indexOf(b[0]);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    })
    .map(([tag, rows]) => ({ tag, description: spec.tags?.find((t) => t.name === tag)?.description, rows }));
}

export const METHOD_COLOR: Record<string, 'blue' | 'green' | 'severity-medium' | 'red' | 'grey'> = {
  GET: 'blue',
  POST: 'green',
  PUT: 'severity-medium',
  PATCH: 'severity-medium',
  DELETE: 'red',
};

// ---- Keys ----
export interface ApiKeyView {
  key_id: string;
  name: string;
  masked_key: string;
  prefix: string;
  scopes: string[];
  tier: 'standard' | 'elevated' | 'internal';
  rate_limit_per_min: number;
  quota_per_day: number;
  created_by: string;
  created_at: string;
  last_used_at: string | null;
  revoked: boolean;
  usage: { calls_today: number; calls_total: number; throttled_today: number };
}

export interface MintedKeyResponse extends ApiKeyView {
  full_key: string;
  secret_notice: string;
}

/** The seeded, documented evaluation credential — safe to show, read-scoped. */
export const EVALUATION_KEY = { key_id: 'key-demo-1', full_key: 'twc_demo.evaluation-2026' };

/** Secrets minted in this session only (in-memory; never persisted). */
interface MintedSecretsState {
  secrets: Record<string, string>; // key_id → full key
  remember(keyId: string, fullKey: string): void;
}
export const useMintedSecrets = create<MintedSecretsState>((set) => ({
  secrets: {},
  remember: (keyId, fullKey) => set((s) => ({ secrets: { ...s.secrets, [keyId]: fullKey } })),
}));

/** Resolve a usable full key for a stored key row, if this session knows it. */
export function knownFullKey(keyId: string, minted: Record<string, string>): string | null {
  if (keyId === EVALUATION_KEY.key_id) return EVALUATION_KEY.full_key;
  return minted[keyId] ?? null;
}

// ---- Webhooks ----
export interface WebhookDelivery {
  ts: string;
  event_id: string;
  status: number | 'failed';
  attempt: number;
  signature: string;
}

export interface WebhookView {
  webhook_id: string;
  name: string;
  url: string;
  topic_filter: string;
  secret_hint: string;
  active: boolean;
  created_at: string;
  delivery_count: number;
  deliveries: WebhookDelivery[];
}

// ---- Formatting ----
export function fmtIst(ts: string | null | undefined): string {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}
