/**
 * admin-svc/portal — TwinCore API management portal (§12, D1-3).
 * FR-API-001 merged OpenAPI 3.1 portal spec (hand-maintained in demo profile;
 *            compose profile merges per-service generated specs in CI with a
 *            spec-diff gate).
 * FR-API-002 self-service API keys (secret shown once), usage metering.
 * FR-API-004 per-key token-bucket rate limiting + daily quota, 429 + X-RateLimit-*.
 * FR-API-005 webhook subscriptions: SSRF egress-deny URL policy (OWASP API-7),
 *            HMAC-SHA256 signed simulated deliveries, alerts-bus fan-out.
 * FR-API-006 OWASP API Security Top-10 living control matrix.
 * FR-API-003 note: demo identity + API keys here; Keycloak OIDC in compose profile.
 */

import { createHmac } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ulid } from 'ulid';
import type { ApiKey, WebhookSub } from '@twincore/shared';
import type { PlatformContext } from '@twincore/platform-core';
import { actorOf, requirePermission } from '@twincore/platform-core';

const KEY_SCOPES = ['entities.read', 'telemetry.read', 'graph.read', 'scenes.write', 'export.read'] as const;
const TIERS: Record<ApiKey['tier'], { rate_limit_per_min: number; quota_per_day: number }> = {
  standard: { rate_limit_per_min: 120, quota_per_day: 10_000 },
  elevated: { rate_limit_per_min: 600, quota_per_day: 100_000 },
  internal: { rate_limit_per_min: 1200, quota_per_day: 1_000_000 },
};

/** Token bucket per key (FR-API-004). Wall-clock is correct here: rate limiting is infrastructure time, not platform time. */
interface Bucket { tokens: number; last_ms: number }

export async function registerPortal(app: FastifyInstance, ctx: PlatformContext): Promise<void> {
  const { stores } = ctx;
  const buckets = new Map<string, Bucket>();
  /** webhook_id → signing secret. Demo-lite in-memory; scale profile stores in the secret store. */
  const webhookSecrets = new Map<string, string>();

  const findKey = (raw: string): ApiKey | undefined => {
    for (const k of stores.apiKeys.values()) if (`${k.prefix}.${k.hash}` === raw) return k;
    return undefined;
  };

  // ---------- FR-API-004: per-key rate limiting (applies to every route on this host) ----------
  app.addHook('onRequest', async (req: FastifyRequest, reply: FastifyReply) => {
    const raw = req.headers['x-api-key'];
    if (typeof raw !== 'string' || raw.length === 0) return;
    const k = findKey(raw);
    if (!k) {
      // Unknown credential is rejected outright — no silent fallback to a session role (OWASP API-2).
      return reply.code(401).send({ statusCode: 401, error: 'Unauthorized', message: 'Unknown API key. Mint one in the developer portal (/portal/keys).' });
    }
    if (k.revoked) {
      return reply.code(401).send({ statusCode: 401, error: 'Unauthorized', message: `API key '${k.name}' has been revoked.` });
    }
    const cap = k.rate_limit_per_min;
    const now = Date.now();
    const b = buckets.get(k.key_id) ?? { tokens: cap, last_ms: now };
    b.tokens = Math.min(cap, b.tokens + ((now - b.last_ms) / 60_000) * cap);
    b.last_ms = now;
    buckets.set(k.key_id, b);
    const resetS = Math.max(1, Math.ceil(((cap - b.tokens) / cap) * 60));
    if (k.usage.calls_today >= k.quota_per_day) {
      k.usage.throttled_today++;
      reply.header('X-RateLimit-Limit', String(cap)).header('X-RateLimit-Remaining', '0').header('X-RateLimit-Reset', String(resetS));
      return reply.code(429).send({ statusCode: 429, error: 'Too Many Requests', message: `Daily quota ${k.quota_per_day.toLocaleString('en-IN')} calls exhausted for key '${k.name}'.` });
    }
    if (b.tokens < 1) {
      k.usage.throttled_today++;
      reply.header('X-RateLimit-Limit', String(cap)).header('X-RateLimit-Remaining', '0').header('X-RateLimit-Reset', String(resetS)).header('Retry-After', String(resetS));
      return reply.code(429).send({ statusCode: 429, error: 'Too Many Requests', message: `Rate limit ${cap} req/min exceeded for key '${k.name}' — retry in ~${resetS}s.` });
    }
    b.tokens -= 1;
    reply.header('X-RateLimit-Limit', String(cap));
    reply.header('X-RateLimit-Remaining', String(Math.floor(b.tokens)));
    reply.header('X-RateLimit-Reset', String(resetS));
    // usage.calls_today / calls_total are metered in resolveActor (platform-core).
  });

  // ---------- FR-API-001: merged OpenAPI 3.1 portal spec (public docs, like the portal itself) ----------
  app.get('/api/v1/openapi.json', async () => buildOpenApi(ctx));

  // ---------- FR-API-002: self-service keys ----------
  const presentKey = (k: ApiKey) => ({
    key_id: k.key_id,
    name: k.name,
    // masking: prefix + last 4 of the secret only — full secret is shown exactly once at mint time
    masked_key: `${k.prefix}.…${k.hash.slice(-4)}`,
    prefix: k.prefix,
    scopes: k.scopes,
    tier: k.tier,
    rate_limit_per_min: k.rate_limit_per_min,
    quota_per_day: k.quota_per_day,
    created_by: k.created_by,
    created_at: k.created_at,
    last_used_at: k.last_used_at ?? null,
    revoked: k.revoked,
    usage: k.usage,
  });

  app.get('/api/v1/portal/keys', { preHandler: requirePermission(ctx, 'entities.read') }, async () => {
    const items = [...stores.apiKeys.values()].map(presentKey);
    return { total: items.length, items };
  });

  app.post<{ Body: { name?: string; scopes?: string[]; tier?: string } }>(
    '/api/v1/portal/keys',
    { preHandler: requirePermission(ctx, 'entities.read') },
    async (req, reply) => {
      const actor = actorOf(req, ctx);
      // Function-level authz (OWASP API-5): machine credentials cannot mint further credentials.
      if (actor.via === 'api-key') {
        return reply.code(403).send({ statusCode: 403, error: 'Forbidden', message: 'Machine credentials cannot mint API keys — sign in with a user session (function-level authz, OWASP API-5).' });
      }
      // DTO whitelist (OWASP API-3): only name/scopes/tier are read from the body.
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      if (!name || name.length > 80) {
        return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'name is required (1–80 characters).' });
      }
      const scopes = Array.isArray(req.body?.scopes) ? req.body.scopes.filter((s): s is string => typeof s === 'string') : [];
      const badScope = scopes.find((s) => !(KEY_SCOPES as readonly string[]).includes(s));
      if (badScope || scopes.length === 0) {
        return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: `scopes must be a non-empty subset of ${KEY_SCOPES.join(', ')}${badScope ? ` — '${badScope}' is not a valid scope` : ''}.` });
      }
      const tier = (req.body?.tier ?? 'standard') as ApiKey['tier'];
      if (!TIERS[tier]) {
        return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: `tier must be one of ${Object.keys(TIERS).join(', ')}.` });
      }
      const secret = ulid().toLowerCase();
      const k: ApiKey = {
        tenant_id: ctx.world.tenant_id,
        workspace_id: ctx.world.workspace_id,
        key_id: `key-${ulid().toLowerCase().slice(-10)}`,
        prefix: `twc_${ulid().toLowerCase().slice(-6)}`,
        hash: secret, // demo profile: plain-equal check; scale profile: argon2 hash (see ApiKey type note)
        name,
        scopes,
        tier,
        rate_limit_per_min: TIERS[tier].rate_limit_per_min,
        quota_per_day: TIERS[tier].quota_per_day,
        ip_allowlist: [],
        created_by: actor.user,
        created_at: new Date().toISOString(),
        revoked: false,
        usage: { calls_today: 0, calls_total: 0, throttled_today: 0 },
      };
      stores.apiKeys.set(k.key_id, k);
      ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'apikey.create', object_type: 'api-key', object_id: k.key_id, ip: actor.ip });
      ctx.bus.publish(`tw.${ctx.world.tenant_id}.${ctx.world.workspace_id}.lifecycle`, 'apikey.created', { key_id: k.key_id, tier: k.tier });
      return reply.code(201).send({
        ...presentKey(k),
        full_key: `${k.prefix}.${secret}`,
        secret_notice: 'Store this key now — it is shown once and never returned again.',
      });
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/v1/portal/keys/:id/revoke',
    { preHandler: requirePermission(ctx, 'entities.read') },
    async (req, reply) => {
      const actor = actorOf(req, ctx);
      if (actor.via === 'api-key') {
        return reply.code(403).send({ statusCode: 403, error: 'Forbidden', message: 'Machine credentials cannot revoke keys — sign in with a user session (OWASP API-5).' });
      }
      const k = stores.apiKeys.get(req.params.id);
      if (!k) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `API key ${req.params.id} not found` });
      if (k.revoked) return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'Key is already revoked.' });
      k.revoked = true;
      ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'apikey.revoke', object_type: 'api-key', object_id: k.key_id, ip: actor.ip });
      ctx.bus.publish(`tw.${ctx.world.tenant_id}.${ctx.world.workspace_id}.lifecycle`, 'apikey.revoked', { key_id: k.key_id });
      return presentKey(k);
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/v1/portal/keys/:id/usage',
    { preHandler: requirePermission(ctx, 'entities.read') },
    async (req, reply) => {
      const k = stores.apiKeys.get(req.params.id);
      if (!k) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `API key ${req.params.id} not found` });
      return {
        key_id: k.key_id,
        name: k.name,
        tier: k.tier,
        rate_limit_per_min: k.rate_limit_per_min,
        quota_per_day: k.quota_per_day,
        calls_today: k.usage.calls_today,
        calls_total: k.usage.calls_total,
        throttled_today: k.usage.throttled_today,
        last_used_at: k.last_used_at ?? null,
      };
    },
  );

  // ---------- FR-API-005: webhooks (egress-deny is the OWASP API-7 SSRF control) ----------
  const presentWebhook = (w: WebhookSub) => ({
    webhook_id: w.webhook_id,
    name: w.name,
    url: w.url,
    topic_filter: w.topic_filter,
    secret_hint: w.secret_hint,
    active: w.active,
    created_at: w.created_at,
    delivery_count: w.deliveries.length,
    deliveries: w.deliveries.slice(-25).reverse(),
  });

  app.get('/api/v1/portal/webhooks', { preHandler: requirePermission(ctx, 'entities.read') }, async () => {
    const items = [...stores.webhooks.values()].map(presentWebhook);
    return {
      total: items.length,
      items,
      egress_policy: 'Outbound webhook targets must be public http(s) URLs. Localhost, RFC-1918/link-local ranges and .internal/.local hosts are denied (SSRF egress-deny, OWASP API-7). Demo profile records simulated deliveries only — no network egress.',
    };
  });

  app.post<{ Body: { name?: string; url?: string; topic_filter?: string } }>(
    '/api/v1/portal/webhooks',
    { preHandler: requirePermission(ctx, 'entities.read') },
    async (req, reply) => {
      const actor = actorOf(req, ctx);
      if (actor.via === 'api-key') {
        return reply.code(403).send({ statusCode: 403, error: 'Forbidden', message: 'Machine credentials cannot manage webhook subscriptions (OWASP API-5).' });
      }
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const url = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
      const topicFilter = typeof req.body?.topic_filter === 'string' && req.body.topic_filter.trim() ? req.body.topic_filter.trim() : 'tw.*.*.alerts';
      if (!name || name.length > 80) return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'name is required (1–80 characters).' });
      const veto = egressDeny(url);
      if (veto) return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: veto });
      const secret = `whsec_${ulid().toLowerCase()}`;
      const w: WebhookSub = {
        tenant_id: ctx.world.tenant_id,
        workspace_id: ctx.world.workspace_id,
        webhook_id: `wh-${ulid().toLowerCase().slice(-10)}`,
        name,
        url,
        topic_filter: topicFilter,
        secret_hint: `whsec_…${secret.slice(-4)}`,
        active: true,
        created_at: new Date().toISOString(),
        deliveries: [],
      };
      webhookSecrets.set(w.webhook_id, secret);
      stores.webhooks.set(w.webhook_id, w);
      ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'webhook.create', object_type: 'webhook', object_id: w.webhook_id, ip: actor.ip });
      return reply.code(201).send({
        ...presentWebhook(w),
        signing_secret: secret,
        secret_notice: 'Verify deliveries with HMAC-SHA256 over the raw body using this secret. Shown once.',
      });
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/v1/portal/webhooks/:id',
    { preHandler: requirePermission(ctx, 'entities.read') },
    async (req, reply) => {
      const actor = actorOf(req, ctx);
      if (actor.via === 'api-key') {
        return reply.code(403).send({ statusCode: 403, error: 'Forbidden', message: 'Machine credentials cannot manage webhook subscriptions (OWASP API-5).' });
      }
      const w = stores.webhooks.get(req.params.id);
      if (!w) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `Webhook ${req.params.id} not found` });
      stores.webhooks.delete(w.webhook_id);
      webhookSecrets.delete(w.webhook_id);
      ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'webhook.delete', object_type: 'webhook', object_id: w.webhook_id, ip: actor.ip });
      return reply.code(204).send();
    },
  );

  const recordDelivery = (w: WebhookSub, eventType: string, data: Record<string, unknown>): WebhookSub['deliveries'][number] => {
    const body = JSON.stringify({ event_id: ulid(), type: eventType, time: new Date().toISOString(), data });
    const parsed = JSON.parse(body) as { event_id: string };
    const secret = webhookSecrets.get(w.webhook_id) ?? w.secret_hint;
    const delivery = {
      ts: new Date().toISOString(),
      event_id: parsed.event_id,
      status: 200 as const,
      attempt: 1,
      signature: `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`,
    };
    w.deliveries.push(delivery);
    if (w.deliveries.length > 50) w.deliveries.splice(0, w.deliveries.length - 50);
    return delivery;
  };

  app.post<{ Params: { id: string } }>(
    '/api/v1/portal/webhooks/:id/test',
    { preHandler: requirePermission(ctx, 'entities.read') },
    async (req, reply) => {
      const actor = actorOf(req, ctx);
      const w = stores.webhooks.get(req.params.id);
      if (!w) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `Webhook ${req.params.id} not found` });
      const delivery = recordDelivery(w, 'webhook.test', { message: 'TwinCore webhook test event', workspace: ctx.world.workspace_id });
      ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'webhook.test', object_type: 'webhook', object_id: w.webhook_id, ip: actor.ip });
      return {
        delivery,
        note: 'Simulated delivery — demo profile performs no network egress. Compose profile POSTs with retries and a dead-letter queue (FR-API-005).',
      };
    },
  );

  // Bus-driven fan-out: alert events append simulated deliveries for matching active subs.
  ctx.bus.subscribe('tw.*.*.alerts', (evt) => {
    const alertsTopic = `tw.${ctx.world.tenant_id}.${ctx.world.workspace_id}.alerts`;
    for (const w of stores.webhooks.values()) {
      if (w.active && topicMatches(w.topic_filter, alertsTopic)) {
        recordDelivery(w, evt.type, (evt.data ?? {}) as Record<string, unknown>);
      }
    }
  });

  // ---------- FR-API-006: OWASP API Security Top-10 living control matrix ----------
  app.get('/api/v1/portal/owasp', async () => ({
    standard: 'OWASP API Security Top-10 (2023)',
    note: 'Living matrix (D1-3): every row names the implemented control, where to observe it in this running platform, and the CI test id that exercises it. Statuses are honest — partial and roadmap items say so.',
    rows: [
      { id: 'API1', name: 'Broken Object Level Authorization', control_implemented: 'requirePermission per route + per-object 404/ownership checks in every service handler', where_to_see: '/api/v1/entities/:id with role viewer vs write routes; audit ledger shows authz.deny records', test_id: 'tc-authz-01', status: 'implemented' },
      { id: 'API2', name: 'Broken Authentication', control_implemented: 'Demo identity with role-switch auditing + API keys (unknown/revoked keys rejected 401); Keycloak OIDC in compose profile', where_to_see: '/api/v1/auth/whoami; revoke a key on /portal/keys then call with it', test_id: 'tc-auth-02', status: 'partial' },
      { id: 'API3', name: 'Broken Object Property Level Authorization', control_implemented: 'DTO whitelists on every mutation (no body spread into stores); field masking (plate → DPDP mask) by role', where_to_see: 'PATCH /api/v1/entities/:id ignores non-whitelisted fields; truck plates masked per role', test_id: 'tc-massassign-03', status: 'implemented' },
      { id: 'API4', name: 'Unrestricted Resource Consumption', control_implemented: 'Per-key token-bucket rate limits + daily quota (429 + X-RateLimit-*), list-endpoint limit caps, request-size caps at gateway', where_to_see: 'Mint a key on /portal/keys, exceed its tier limit, observe 429 and throttled_today counter', test_id: 'tc-ratelimit-04', status: 'implemented' },
      { id: 'API5', name: 'Broken Function Level Authorization', control_implemented: 'Role permission matrix (§13.2) enforced per route; machine keys cannot mint/revoke credentials', where_to_see: 'POST /api/v1/portal/keys with x-api-key → 403; role matrix in Admin', test_id: 'tc-authz-05', status: 'implemented' },
      { id: 'API6', name: 'Unrestricted Access to Sensitive Business Flows', control_implemented: 'Personal-data masking by role (DPDP module), key secrets shown once then masked to prefix+last4', where_to_see: '/portal/keys masked key column; plate masking on truck entities', test_id: 'tc-mask-06', status: 'implemented' },
      { id: 'API7', name: 'Server Side Request Forgery', control_implemented: 'Webhook URL egress-deny: non-http(s), localhost, RFC-1918, link-local and .internal/.local targets rejected 400 before storage', where_to_see: 'Create a webhook on /portal/webhooks with url http://169.254.169.254/ — the rejection is the control', test_id: 'tc-ssrf-07', status: 'implemented' },
      { id: 'API8', name: 'Security Misconfiguration', control_implemented: 'Pinned dependency set, secure headers/CSP and TLS documented for compose profile; demo profile runs plain HTTP on localhost', where_to_see: 'deploy/ compose profile notes; response headers on gateway routes', test_id: 'tc-headers-08', status: 'partial' },
      { id: 'API9', name: 'Improper Inventory Management', control_implemented: 'Single versioned surface /api/v1 with merged OpenAPI 3.1 spec served from the platform itself; spec-diff gate in CI', where_to_see: 'GET /api/v1/openapi.json rendered on /portal', test_id: 'tc-inventory-09', status: 'implemented' },
      { id: 'API10', name: 'Unsafe Consumption of APIs', control_implemented: 'Connector payloads validated against registered schema versions; failures land in DLQ with reason, never in stores', where_to_see: 'Connector wizard schema validation + DLQ board (/connectors)', test_id: 'tc-consume-10', status: 'implemented' },
    ],
    ci_note: 'Mapped test ids run in CI (.github/workflows) — authz object-level suite, mass-assignment guard, rate-limit test, SSRF egress-deny test, spec-diff inventory gate.',
  }));

  // ---------- FR-API-002: changelog ----------
  app.get('/api/v1/portal/changelog', async () => ({
    items: [
      {
        version: '1.0.0',
        date: '2026-07-19',
        title: 'Initial platform release — demo profile',
        entries: [
          'Twin registry & knowledge graph: entities, relationships, graph query (cypher-subset + path DSL), universal twin card.',
          'Telemetry plane: deterministic signal engine, latest/history APIs, live WS channels, single platform clock with replay.',
          'Geospatial & scenes: layer registry with GeoJSON payloads, OGC-style collections, 3D scenes with tag bindings.',
          'Simulation: scenario types, runs and comparison, assumptions register (all outputs labelled SIMULATED).',
          'API management: self-service keys with tiered rate limits, webhooks with signed deliveries, OWASP Top-10 matrix, this portal.',
          'Governance: role matrix, DPDP field masking, append-only audit ledger.',
        ],
      },
      {
        version: '0.9.0',
        date: '2026-07-12',
        title: 'Evaluation preview',
        entries: [
          'Sagarpur Port demo workspace (fictional) seeded from the Port Accelerator template.',
          'Evaluation API key (twc_demo) shipped for read-scoped exploration.',
          'Breaking-change policy adopted: /api/v1 is contract-frozen; breaking changes require a version bump and spec-diff approval.',
        ],
      },
      {
        version: '0.8.0',
        date: '2026-07-05',
        title: 'Internal scaffold',
        entries: [
          'Single-host demo profile (ADR-0002): all services as Fastify plugins on one PlatformContext.',
          'CloudEvents bus with canonical tw.{tenant}.{workspace}.* topics.',
        ],
      },
    ],
  }));
}

// ---------------- helpers ----------------

/**
 * SSRF egress-deny (OWASP API-7, FR-API-005/§13.5). Reject anything that is not a
 * public http(s) origin BEFORE it is stored. Returns the policy message, or null when allowed.
 */
function egressDeny(raw: string): string | null {
  const policy = (why: string): string =>
    `Egress policy violation — ${why}. Webhook targets must be public http(s) URLs; localhost, private ranges (10.*, 172.16–31.*, 192.168.*, 127.*, 169.254.*) and *.internal/*.local hosts are denied. This SSRF egress-deny check is the OWASP API-7 control (test tc-ssrf-07).`;
  if (!raw) return policy('url is required');
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return policy(`'${raw}' is not a valid URL`);
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return policy(`scheme '${u.protocol.replace(':', '')}' is not allowed`);
  const host = u.hostname.toLowerCase();
  if (host === 'localhost' || host === '0.0.0.0' || host === '::1' || host === '[::1]') return policy(`host '${host}' is a loopback address`);
  if (host.endsWith('.internal') || host.endsWith('.local')) return policy(`host '${host}' resolves inside the platform network`);
  const ip4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ip4) {
    const [a, b] = [parseInt(ip4[1], 10), parseInt(ip4[2], 10)];
    if (a === 127) return policy(`'${host}' is a loopback address`);
    if (a === 10) return policy(`'${host}' is in the private 10.0.0.0/8 range`);
    if (a === 172 && b >= 16 && b <= 31) return policy(`'${host}' is in the private 172.16.0.0/12 range`);
    if (a === 192 && b === 168) return policy(`'${host}' is in the private 192.168.0.0/16 range`);
    if (a === 169 && b === 254) return policy(`'${host}' is link-local (cloud metadata endpoints live here)`);
    if (a === 0) return policy(`'${host}' is in 0.0.0.0/8`);
  }
  return null;
}

/** Canonical-topic wildcard match for webhook topic filters (mirrors bus semantics). */
function topicMatches(pattern: string, topic: string): boolean {
  if (pattern === '*' || pattern === topic) return true;
  const p = pattern.split('.');
  const t = topic.split('.');
  if (p.length !== t.length) return false;
  for (let i = 0; i < p.length; i++) {
    if (p[i] !== '*' && p[i] !== t[i]) return false;
  }
  return true;
}

// ---------------- OpenAPI 3.1 (FR-API-001) ----------------

type Op = {
  tags: string[]; summary: string; operationId: string;
  parameters?: { name: string; in: 'query' | 'path'; required?: boolean; description?: string; schema: Record<string, unknown> }[];
  requestBody?: Record<string, unknown>;
  security?: Record<string, string[]>[];
  responses: Record<string, { description: string }>;
};

function buildOpenApi(ctx: PlatformContext): Record<string, unknown> {
  const q = (name: string, description: string, schema: Record<string, unknown> = { type: 'string' }, required = false) =>
    ({ name, in: 'query' as const, required, description, schema });
  const p = (name: string, description: string) => ({ name, in: 'path' as const, required: true, description, schema: { type: 'string' } });
  const keyed: Record<string, string[]>[] = [{ ApiKeyAuth: [] }, { DemoSession: [] }];
  const ok = (description: string) => ({ 200: { description } });
  const body = (description: string, properties: Record<string, unknown>, required: string[] = []) => ({
    required: true,
    content: { 'application/json': { schema: { type: 'object', description, properties, required } } },
  });
  const op = (o: Op) => o;

  const paths: Record<string, Record<string, Op>> = {
    '/api/v1/entities': {
      get: op({ tags: ['Registry'], summary: 'List entities (filter by type/tag/text, paginated)', operationId: 'listEntities', security: keyed, parameters: [q('type', 'Twin type id prefix, e.g. port.Berth'), q('tag', 'Entity tag'), q('q', 'Free-text on name/id'), q('limit', 'Max items (≤2000)', { type: 'integer', default: 500 }), q('offset', 'Pagination offset', { type: 'integer', default: 0 })], responses: ok('Entity page {total, offset, items[]}; vessel kinematics carry property_modes=SIMULATED') }),
    },
    '/api/v1/entities/{id}': {
      get: op({ tags: ['Registry'], summary: 'Get one entity (role-masked properties)', operationId: 'getEntity', security: keyed, parameters: [p('id', 'Entity id, e.g. twn-berth-b4')], responses: { ...ok('Entity'), 404: { description: 'Unknown entity' } } }),
      patch: op({ tags: ['Registry'], summary: 'Update entity (DTO whitelist: display_name, tags, properties, lifecycle)', operationId: 'patchEntity', security: keyed, parameters: [p('id', 'Entity id')], requestBody: body('Whitelisted fields only — others are ignored (OWASP API-3)', { display_name: { type: 'string' }, tags: { type: 'array', items: { type: 'string' } }, properties: { type: 'object' }, lifecycle: { type: 'string' } }), responses: { ...ok('Updated entity'), 403: { description: 'Missing entities.write' }, 404: { description: 'Unknown entity' } } }),
    },
    '/api/v1/entities/{id}/card': {
      get: op({ tags: ['Registry'], summary: 'Universal twin card: live values, relationships, documents, open alerts, recent events', operationId: 'getTwinCard', security: keyed, parameters: [p('id', 'Entity id')], responses: { ...ok('TwinCard; live[] points carry data_mode'), 404: { description: 'Unknown entity' } } }),
    },
    '/api/v1/graph/query': {
      post: op({ tags: ['Graph'], summary: 'Graph query: cypher-subset or structured DSL (neighborhood | path | impact | spatial | near)', operationId: 'graphQuery', security: keyed, requestBody: body('Exactly one query form', { language: { type: 'string', enum: ['cypher-subset', 'path-dsl'] }, query: { type: 'string', description: "e.g. MATCH (n:port.Berth) WHERE n.status = 'available' RETURN n LIMIT 20" }, neighborhood: { type: 'object', description: '{entity_id, hops, relationship_types?}' }, path: { type: 'object', description: '{from, to, max_hops?}' }, impact: { type: 'object', description: '{entity_id, via[], direction?}' }, spatial: { type: 'object', description: '{polygon[[lon,lat]], types?}' }, near: { type: 'object', description: '{entity_id, radius_m, types?}' } }, ['language']), responses: { ...ok('{nodes[], edges[], count}'), 400: { description: 'Unsupported query form' } } }),
    },
    '/api/v1/telemetry/latest': {
      get: op({ tags: ['Telemetry'], summary: 'Latest point for an entity channel', operationId: 'telemetryLatest', security: keyed, parameters: [q('entity', 'Entity id', { type: 'string' }, true), q('channel', 'Channel name, e.g. wind_speed', { type: 'string' }, true)], responses: ok('TelemetryPoint {value, unit, ts, data_mode, source_id, ingested_at} (INV-1)') }),
    },
    '/api/v1/telemetry/history': {
      get: op({ tags: ['Telemetry'], summary: 'Windowed history sampled on the platform clock', operationId: 'telemetryHistory', security: keyed, parameters: [q('entity', 'Entity id', { type: 'string' }, true), q('channel', 'Channel name', { type: 'string' }, true), q('from', 'ISO start'), q('to', 'ISO end'), q('step_s', 'Sample step seconds', { type: 'integer' }), q('agg', 'avg|min|max')], responses: ok('{points: [{ts, value}], data_mode, source_id}') }),
    },
    '/api/v1/port-calls': {
      get: op({ tags: ['Marine'], summary: 'Vessel-call schedule in a rolling window (SIMULATED)', operationId: 'listPortCalls', security: keyed, parameters: [q('window_h', 'Window width in hours', { type: 'integer', default: 96 })], responses: ok('{items[], data_mode: SIMULATED, source_id: sim://port-schedule}') }),
    },
    '/api/v1/layers': {
      get: op({ tags: ['Geospatial'], summary: 'Layer registry (each layer carries data_mode)', operationId: 'listLayers', security: keyed, responses: ok('Layer definitions') }),
    },
    '/api/v1/layers/{id}/geojson': {
      get: op({ tags: ['Geospatial'], summary: 'GeoJSON payload for a layer', operationId: 'getLayerGeojson', security: keyed, parameters: [p('id', 'Layer id')], responses: { ...ok('GeoJSON FeatureCollection'), 404: { description: 'Unknown layer' } } }),
    },
    '/api/v1/scenes': {
      get: op({ tags: ['Scenes'], summary: 'List 3D scenes (TwinMaker-style dynamic scenes)', operationId: 'listScenes', security: keyed, responses: ok('SceneDef list') }),
    },
    '/api/v1/scenes/{id}': {
      get: op({ tags: ['Scenes'], summary: 'Get a scene definition (nodes, tags, behaviors)', operationId: 'getScene', security: keyed, parameters: [p('id', 'Scene id')], responses: { ...ok('SceneDef'), 404: { description: 'Unknown scene' } } }),
    },
    '/api/v1/scenes/{id}/nodes/{nodeId}': {
      patch: op({ tags: ['Scenes'], summary: 'Patch a scene node (transform/tag/behaviors — whitelisted fields, versioned, audited)', operationId: 'patchSceneNode', security: keyed, parameters: [p('id', 'Scene id'), p('nodeId', 'Node id')], requestBody: body('Whitelisted node fields', { transform: { type: 'object' }, tag: { type: 'object' }, behaviors: { type: 'array' } }), responses: { ...ok('Updated node'), 403: { description: 'Missing scenes.write' }, 404: { description: 'Unknown scene/node' } } }),
    },
    '/api/v1/connectors': {
      get: op({ tags: ['Connectors'], summary: 'List connector instances with health and DLQ counts', operationId: 'listConnectors', security: keyed, responses: ok('ConnectorInstance list') }),
      post: op({ tags: ['Connectors'], summary: 'Create a connector instance (schema-validated payloads; bad messages go to DLQ — OWASP API-10)', operationId: 'createConnector', security: keyed, requestBody: body('Connector config', { name: { type: 'string' }, kind: { type: 'string' }, config: { type: 'object' } }, ['name', 'kind']), responses: { 201: { description: 'Created' }, 400: { description: 'Invalid config' } } }),
    },
    '/api/v1/alerts': {
      get: op({ tags: ['Alerts'], summary: 'List alerts (state machine raised→acked→assigned→resolved)', operationId: 'listAlerts', security: keyed, responses: ok('Alert list') }),
    },
    '/api/v1/alerts/{id}/ack': {
      post: op({ tags: ['Alerts'], summary: 'Acknowledge an alert (audited)', operationId: 'ackAlert', security: keyed, parameters: [p('id', 'Alert id')], responses: { ...ok('Updated alert'), 404: { description: 'Unknown alert' } } }),
    },
    '/api/v1/alerts/{id}/resolve': {
      post: op({ tags: ['Alerts'], summary: 'Resolve an alert with a note (audited)', operationId: 'resolveAlert', security: keyed, parameters: [p('id', 'Alert id')], requestBody: body('Resolution', { note: { type: 'string' } }), responses: { ...ok('Updated alert'), 404: { description: 'Unknown alert' } } }),
    },
    '/api/v1/sim/runs': {
      get: op({ tags: ['Simulation'], summary: 'List simulation runs (outputs labelled SIMULATED with assumption ids)', operationId: 'listSimRuns', security: keyed, responses: ok('SimRun list') }),
      post: op({ tags: ['Simulation'], summary: 'Start a run from a scenario', operationId: 'createSimRun', security: keyed, requestBody: body('Run request', { scenario_id: { type: 'string' } }, ['scenario_id']), responses: { 201: { description: 'Run started' }, 400: { description: 'Unknown scenario' } } }),
    },
    '/api/v1/sim/runs/compare': {
      get: op({ tags: ['Simulation'], summary: 'Compare KPI outputs of two runs side-by-side', operationId: 'compareSimRuns', security: keyed, parameters: [q('a', 'Run id A', { type: 'string' }, true), q('b', 'Run id B', { type: 'string' }, true)], responses: ok('Comparison table (SIMULATED, assumption-tagged)') }),
    },
    '/api/v1/assumptions': {
      get: op({ tags: ['Simulation'], summary: 'Assumptions register (A-xxx ids referenced by simulated KPIs)', operationId: 'listAssumptions', security: keyed, responses: ok('Assumption list') }),
    },
    '/api/v1/dms/docs': {
      get: op({ tags: ['Documents'], summary: 'Document metadata with revisions and entity links', operationId: 'listDocs', security: keyed, responses: ok('DocumentMeta list') }),
    },
    '/api/v1/audit': {
      get: op({ tags: ['Audit'], summary: 'Append-only audit ledger (hash-chained; auditor role)', operationId: 'listAudit', security: keyed, parameters: [q('action', 'Filter by action prefix'), q('limit', 'Max records', { type: 'integer' })], responses: { ...ok('AuditRecord page'), 403: { description: 'Requires audit.read' } } }),
    },
    '/api/v1/dashboards': {
      get: op({ tags: ['Dashboards'], summary: 'Dashboard definitions (widgets carry data_mode)', operationId: 'listDashboards', security: keyed, responses: ok('DashboardDef list') }),
    },
    '/api/v1/data-mode': {
      get: op({ tags: ['Platform'], summary: 'DATA_MODE banner source: worst-of breakdown across layers and streams (INV-1)', operationId: 'getDataMode', responses: ok('{overall, breakdown[], clock}') }),
    },
    '/api/v1/clock': {
      get: op({ tags: ['Platform'], summary: 'Platform clock state (single time source)', operationId: 'getClock', responses: ok('{mode, platform_time, …}') }),
      put: op({ tags: ['Platform'], summary: 'Set clock LIVE or REPLAY window (audited)', operationId: 'setClock', security: keyed, requestBody: body('Clock request', { mode: { type: 'string', enum: ['LIVE', 'REPLAY'] }, from: { type: 'string' }, to: { type: 'string' }, speed: { type: 'number' } }, ['mode']), responses: { ...ok('Clock state'), 400: { description: 'Invalid window' } } }),
    },
    '/api/v1/portal/keys': {
      get: op({ tags: ['Portal'], summary: 'List API keys (masked: prefix + last 4 only)', operationId: 'listApiKeys', security: keyed, responses: ok('{total, items[]}') }),
      post: op({ tags: ['Portal'], summary: 'Mint a key — full secret returned once (session users only)', operationId: 'createApiKey', security: keyed, requestBody: body('Key request', { name: { type: 'string' }, scopes: { type: 'array', items: { type: 'string', enum: [...KEY_SCOPES] } }, tier: { type: 'string', enum: ['standard', 'elevated', 'internal'] } }, ['name', 'scopes']), responses: { 201: { description: '{…key, full_key} — full_key never shown again' }, 400: { description: 'Invalid name/scopes/tier' }, 403: { description: 'Machine keys cannot mint keys (OWASP API-5)' } } }),
    },
    '/api/v1/portal/webhooks': {
      get: op({ tags: ['Portal'], summary: 'List webhook subscriptions with delivery log', operationId: 'listWebhooks', security: keyed, responses: ok('{total, items[], egress_policy}') }),
      post: op({ tags: ['Portal'], summary: 'Create subscription — URL passes SSRF egress-deny policy (OWASP API-7)', operationId: 'createWebhook', security: keyed, requestBody: body('Subscription', { name: { type: 'string' }, url: { type: 'string' }, topic_filter: { type: 'string', default: 'tw.*.*.alerts' } }, ['name', 'url']), responses: { 201: { description: 'Created; signing secret shown once' }, 400: { description: 'Egress policy violation — the rejection is the control' } } }),
    },
    '/api/v1/portal/owasp': {
      get: op({ tags: ['Portal'], summary: 'OWASP API Top-10 living control matrix (FR-API-006)', operationId: 'getOwaspMatrix', responses: ok('{rows[10], ci_note}') }),
    },
  };

  return {
    openapi: '3.1.0',
    info: {
      title: 'IA TwinCore Platform API',
      version: '1.0.0',
      description:
        'Versioned public surface of the TwinCore digital-twin platform (demo profile, workspace ' +
        `${ctx.world.workspace_id}). Every UI action has a public API (INV-6). Measurement payloads carry ` +
        'data_mode LIVE|CACHED|SIMULATED + source_id + ingested_at (INV-1). This merged portal spec is ' +
        'hand-maintained in the demo profile; the compose profile generates per-service specs and merges them ' +
        'in CI behind a spec-diff gate (FR-API-001).',
      contact: { name: 'TwinCore developer portal', url: '/portal' },
    },
    servers: [{ url: '/', description: 'This host (demo profile; Kong gateway in compose profile)' }],
    tags: [
      { name: 'Platform', description: 'Clock, data-mode, platform info' },
      { name: 'Registry', description: 'Entities, twin types, twin cards' },
      { name: 'Graph', description: 'Knowledge-graph queries' },
      { name: 'Telemetry', description: 'Latest and historical channel data' },
      { name: 'Marine', description: 'Vessel calls and schedules' },
      { name: 'Geospatial', description: 'Layers and GeoJSON' },
      { name: 'Scenes', description: '3D scene definitions and node patches' },
      { name: 'Connectors', description: 'Ingest connector instances' },
      { name: 'Alerts', description: 'Alert lifecycle' },
      { name: 'Simulation', description: 'Scenario runs, comparison, assumptions' },
      { name: 'Documents', description: 'Document management' },
      { name: 'Audit', description: 'Append-only audit ledger' },
      { name: 'Dashboards', description: 'Dashboard definitions' },
      { name: 'Portal', description: 'API keys, webhooks, OWASP matrix, changelog' },
    ],
    paths,
    components: {
      securitySchemes: {
        ApiKeyAuth: {
          type: 'apiKey',
          in: 'header',
          name: 'x-api-key',
          description: 'Machine credential minted on /portal/keys as prefix.secret — e.g. x-api-key: twc_demo.evaluation-2026. Read-scoped; tiered rate limits enforced (429 + X-RateLimit-*).',
        },
        DemoSession: {
          type: 'apiKey',
          in: 'header',
          name: 'x-demo-role',
          description: 'Demo-profile identity: the console sends the switchable session role. The compose profile replaces this with Keycloak OIDC bearer tokens (FR-API-003); scope claims map to the same RBAC matrix.',
        },
      },
    },
  };
}
