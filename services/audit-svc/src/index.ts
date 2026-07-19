/**
 * audit-svc — TwinCore Shield server surface (§13, D1-4).
 * FR-SEC-001/002  RBAC matrix endpoint (ROLES × resources via hasPermission) + ABAC attribute info.
 * FR-SEC-010/011/012  DPDP module: personal-data register, data-principal request log,
 *                     retention purge with certificate of deletion, DPO/notice config.
 * FR-SEC-020  Zones & conduits reference model (IEC 62443 vocabulary) for the diagram screen.
 * FR-SEC-030  Hash-chained audit ledger query/verify/export (RFC5424 syslog + JSON-Lines SIEM ship).
 * FR-API-007  CERT-In posture: retention config, incident-report template, compliance control map.
 * Ledger primitives live in ./ledger.ts (do not modify); the chain itself is ctx.stores.auditLedger.
 */

import { createHash } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ROLES, type AuditRecord, type RoleId } from '@twincore/shared';
import type { Actor, PlatformContext } from '@twincore/platform-core';
import { actorOf, hasPermission, requirePermission, resolveActor } from '@twincore/platform-core';
import { toSyslog, verifyChain } from './ledger.js';

export { appendRecord, computeHash, verifyChain, toSyslog, GENESIS_HASH } from './ledger.js';

// ---------------------------------------------------------------- local types

interface DpdpRegisterRow {
  id: string;
  field: string;
  source: string; // stream / dataset containing the field
  purpose: string;
  lawful_basis_note: string;
  retention: string;
  masking_rule: string;
  status: 'active' | 'under-review' | 'retired';
  updated_at: string;
}

interface DpdpRequest {
  request_id: string;
  type: 'access' | 'erasure';
  principal_ref: string; // pseudonymous reference, never a raw identifier
  note?: string;
  received_at: string;
  due_at: string; // received + 30 d (DPDP demo SLA)
  status: 'received' | 'verifying' | 'in-progress' | 'completed' | 'rejected';
}

interface DpdpConfig {
  dpo_name: string;
  dpo_email: string;
  grievance_channel: string;
  grievance_sla: string;
  notice_gate: string;
  notice_visitor: string;
  updated_at: string;
  updated_by: string;
}

// ------------------------------------------------------- module-scoped state
// Demo-lite in-module stores (compose profile: Postgres tables, same contract).

const REQUEST_SLA_MS = 30 * 24 * 3600_000; // 30 days

function seedDpdpRegister(now: string): DpdpRegisterRow[] {
  return [
    {
      id: 'pdr-001',
      field: 'plate (vehicle registration)',
      source: 'ANPR gate cameras twn-cam-gate1/2 — plate images discarded at edge, text retained',
      purpose: 'Gate access control and terminal-appointment reconciliation',
      lawful_basis_note: 'DPDP §7 legitimate use — security of premises; notice board at gate lanes',
      retention: '90 days',
      masking_rule: "maskPlate(): 'MH 12 AB 4321' → 'MH••••4321' for non-privileged roles",
      status: 'active',
      updated_at: now,
    },
    {
      id: 'pdr-002',
      field: 'rfid (driver tag id)',
      source: 'gate-events stream — RFID lane readers on twn-gate-l1…l4',
      purpose: 'Truck-driver identification for lane assignment and dwell analytics',
      lawful_basis_note: 'DPDP §7 legitimate use — contract performance with transport operators',
      retention: '180 days',
      masking_rule: 'Pseudonymized token (HMAC per export batch) in all exports; raw id role-gated',
      status: 'active',
      updated_at: now,
    },
    {
      id: 'pdr-003',
      field: 'operator_name (crane shift roster)',
      source: 'Shift-roster workbook ingested via DMS (doc-class: operations)',
      purpose: 'Crane productivity attribution per shift; incident follow-up',
      lawful_basis_note: 'DPDP §7 employment purposes; roster visibility limited to operations roles',
      retention: '365 days',
      masking_rule: 'Initials only for non-privileged roles; full name for Workspace Admin and Auditor',
      status: 'active',
      updated_at: now,
    },
    {
      id: 'pdr-004',
      field: 'visitor_name, id_proof_ref (visitor gate log)',
      source: 'Visitor management register at main gate (manual entry)',
      purpose: 'Statutory visitor record for secured port area access',
      lawful_basis_note: 'DPDP §7 legal obligation — port security regulations; consent notice at entry',
      retention: '30 days',
      masking_rule: 'Full row restricted to security officer and Auditor; others see visit counts only',
      status: 'under-review',
      updated_at: now,
    },
  ];
}

function seedDpdpRequests(nowMs: number): DpdpRequest[] {
  const mk = (id: string, type: DpdpRequest['type'], principal: string, ageDays: number, status: DpdpRequest['status'], note?: string): DpdpRequest => {
    const received = nowMs - ageDays * 24 * 3600_000;
    return {
      request_id: id,
      type,
      principal_ref: principal,
      note,
      received_at: new Date(received).toISOString(),
      due_at: new Date(received + REQUEST_SLA_MS).toISOString(),
      status,
    };
  };
  return [
    mk('dpr-0001', 'access', 'principal-7f21 (driver, via transport operator)', 11, 'in-progress', 'Copy of gate events referencing the principal’s RFID tag'),
    mk('dpr-0002', 'erasure', 'principal-a94c (former visitor)', 26, 'completed', 'Visitor log rows past retention — confirmed already purged'),
  ];
}

// ---------------------------------------------------------------- the plugin

export async function registerAudit(app: FastifyInstance, ctx: PlatformContext): Promise<void> {
  const ledger = ctx.stores.auditLedger;
  const nowIso = (): string => new Date(ctx.clock.nowMs()).toISOString();

  const dpdpRegister: DpdpRegisterRow[] = seedDpdpRegister(new Date().toISOString());
  const dpdpRequests: DpdpRequest[] = seedDpdpRequests(Date.now());
  let dpdpConfig: DpdpConfig = {
    dpo_name: 'Kavita Rao',
    dpo_email: 'dpo@sagarpur-port.example',
    grievance_channel: 'Console → Shield → DPDP → Requests, or written notice to the DPO desk (gate office)',
    grievance_sla: 'Acknowledge in 72 h; resolve within 30 days of receipt',
    notice_gate: 'Vehicle plates and driver tag ids are processed at this gate for access control and safety. Plate images are discarded at the edge; text records are retained 90 days. Contact the DPO for access or erasure requests.',
    notice_visitor: 'Visitor identity details are recorded under port security regulations and retained 30 days. You may request a copy of, or corrections to, your entry via the DPO.',
    updated_at: new Date().toISOString(),
    updated_by: 'system',
  };
  let purgeSeq = 0;
  let requestSeq = dpdpRequests.length;
  let registerSeq = dpdpRegister.length;

  // Boot-time seed provenance — these actions genuinely occurred during demo seeding.
  ctx.audit({ actor: 'system', actor_role: 'platform-admin', action: 'workspace.provision', object_type: 'workspace', object_id: ctx.world.workspace_id });
  ctx.audit({ actor: 'system', actor_role: 'platform-admin', action: 'seed.entities', object_type: 'registry', object_id: `${ctx.stores.entities.size} entities` });
  ctx.audit({ actor: 'system', actor_role: 'platform-admin', action: 'dpdp.register_seed', object_type: 'dpdp-register', object_id: `${dpdpRegister.length} rows` });

  /** authz guard that passes when the actor holds ANY of the listed permissions. */
  function requireAny(...permissions: string[]) {
    return async (req: FastifyRequest, reply: FastifyReply): Promise<void> => {
      const actor = resolveActor(req, ctx);
      (req as FastifyRequest & { actor: Actor }).actor = actor;
      if (!permissions.some((p) => hasPermission(actor.role, p))) {
        ctx.audit({
          actor: actor.user, actor_role: actor.role, action: `authz.deny:${permissions[0]}`,
          object_type: 'route', object_id: req.url, outcome: 'denied', ip: actor.ip,
        });
        await reply.code(403).send({ statusCode: 403, error: 'Forbidden', message: `Role '${actor.role}' lacks any of [${permissions.join(', ')}].` });
      }
    };
  }

  // ------------------------------------------------------------ service meta

  app.get('/api/v1/audit/status', async () => ({
    service: 'audit-svc',
    status: 'ok',
    booted_at: ctx.bootedAt,
    records: ledger.length,
  }));

  // -------------------------------------------------- FR-SEC-030 audit ledger

  app.get<{
    Querystring: { actor?: string; action?: string; outcome?: string; from?: string; to?: string; limit?: string; offset?: string };
  }>('/api/v1/audit', { preHandler: requirePermission(ctx, 'audit.read') }, async (req, reply) => {
    const { actor, action, outcome, from, to } = req.query;
    let list = ledger as AuditRecord[];
    if (actor) list = list.filter((r) => r.actor.toLowerCase().includes(actor.toLowerCase()));
    if (action) list = list.filter((r) => r.action.toLowerCase().includes(action.toLowerCase()));
    if (outcome) {
      if (!['success', 'denied', 'error'].includes(outcome)) {
        return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: "outcome must be success|denied|error" });
      }
      list = list.filter((r) => r.outcome === outcome);
    }
    if (from) {
      const t = Date.parse(from);
      if (Number.isNaN(t)) return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'from must be ISO-8601' });
      list = list.filter((r) => Date.parse(r.ts) >= t);
    }
    if (to) {
      const t = Date.parse(to);
      if (Number.isNaN(t)) return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'to must be ISO-8601' });
      list = list.filter((r) => Date.parse(r.ts) <= t);
    }
    const offset = Math.max(parseInt(req.query.offset ?? '0', 10) || 0, 0);
    const limit = Math.min(Math.max(parseInt(req.query.limit ?? '100', 10) || 100, 1), 1000);
    const newestFirst = [...list].sort((a, b) => b.seq - a.seq);
    return { total: list.length, offset, limit, items: newestFirst.slice(offset, offset + limit) };
  });

  // Tamper-evidence demo: re-walk the sha256 chain from GENESIS_HASH.
  app.get('/api/v1/audit/verify', { preHandler: requirePermission(ctx, 'audit.read') }, async () => ({
    ...verifyChain(ledger),
    total: ledger.length,
    verified_at: nowIso(),
  }));

  // SIEM file-ship (FR-SEC-030): JSON-Lines or RFC5424 syslog, text/plain download.
  app.get<{ Querystring: { format?: string } }>(
    '/api/v1/audit/export',
    { preHandler: requirePermission(ctx, 'audit.read') },
    async (req, reply) => {
      const format = req.query.format ?? 'jsonl';
      if (format !== 'jsonl' && format !== 'syslog') {
        return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: `unknown format '${format}' (jsonl|syslog)` });
      }
      const a = actorOf(req, ctx);
      ctx.audit({ actor: a.user, actor_role: a.role, action: `audit.export:${format}`, object_type: 'audit-ledger', object_id: `${ledger.length} records`, ip: a.ip });
      const body = format === 'syslog' ? ledger.map(toSyslog).join('\n') : ledger.map((r) => JSON.stringify(r)).join('\n');
      return reply
        .type('text/plain; charset=utf-8')
        .header('content-disposition', `attachment; filename="twincore-audit.${format === 'syslog' ? 'log' : 'jsonl'}"`)
        .send(body + '\n');
    },
  );

  // ------------------------------------------------- FR-SEC-001 RBAC matrix

  const MATRIX_RESOURCES: { key: string; label: string; base: string }[] = [
    { key: 'entities', label: 'Entities & graph', base: 'entities' },
    { key: 'connectors', label: 'Connectors & ingest', base: 'connectors' },
    { key: 'layers', label: 'Geo layers', base: 'layers' },
    { key: 'scenes', label: '3D scenes', base: 'scenes' },
    { key: 'dashboards', label: 'Dashboards', base: 'dashboards' },
    { key: 'scenarios', label: 'Simulation scenarios', base: 'scenarios' },
    { key: 'assumptions', label: 'Assumptions register', base: 'assumptions' },
    { key: 'dms', label: 'Documents (DMS)', base: 'dms' },
    { key: 'rules', label: 'Rules', base: 'rules' },
    { key: 'alerts', label: 'Alerts & issues', base: 'alerts' },
    { key: 'audit', label: 'Audit ledger & SIEM', base: 'audit' },
    { key: 'admin', label: 'Admin (tenancy, users, theming)', base: 'tenant' },
    { key: 'export', label: 'Data export', base: 'export' },
  ];

  app.get('/api/v1/rbac/matrix', async () => {
    const roles = ROLES.map((r) => ({
      role_id: r.role_id,
      display_name: r.display_name,
      description: r.description,
      permissions: r.permissions,
      restrictions: r.restrictions ?? {},
    }));
    const grid = MATRIX_RESOURCES.map((res) => ({
      resource: res.key,
      label: res.label,
      cells: Object.fromEntries(
        ROLES.map((r) => {
          const role = r.role_id as RoleId;
          const allowed = hasPermission(role, `${res.base}.write`) ? 'write' : hasPermission(role, `${res.base}.read`) ? 'read' : 'none';
          return [role, allowed];
        }),
      ) as Record<RoleId, 'write' | 'read' | 'none'>,
    }));
    return {
      roles,
      resources: grid,
      attribute_conditions: {
        description:
          'ABAC attributes are evaluated after the RBAC verb check: zone tags on entities, data classification on layers, and DATA_MODE. Example: a role without personal_data_unmasked sees maskPlate() output everywhere; live_ot_data=false would block LIVE OT channels for that role.',
        attributes: [
          { attribute: 'personal_data_unmasked', effect: 'Raw personal fields (plates, RFID) visible; otherwise field-level masking applies (FR-SEC-011)' },
          { attribute: 'live_ot_data', effect: 'When false, LIVE OT-zone channels are withheld and CACHED/SIMULATED values are served instead' },
          { attribute: 'zone_tags', effect: 'Entities carrying restricted zone tags require the tag in the actor grant set (compose profile)' },
        ],
        role_flags: ROLES.map((r) => ({ role_id: r.role_id, ...(r.restrictions ?? {}) })),
      },
      source: 'docs/SECURITY_MODEL.md — evaluated live via hasPermission()',
    };
  });

  // --------------------------------------- FR-SEC-010 personal-data register

  app.get('/api/v1/dpdp/register', { preHandler: requireAny('entities.read', 'tenant.read', 'audit.read') }, async () => ({
    total: dpdpRegister.length,
    items: dpdpRegister,
  }));

  app.post<{ Body: Partial<DpdpRegisterRow> }>(
    '/api/v1/dpdp/register',
    { preHandler: requireAny('tenant.write', 'users.write') },
    async (req, reply) => {
      const b = req.body ?? {};
      if (!b.field || !b.source || !b.purpose) {
        return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'field, source and purpose are required' });
      }
      const row: DpdpRegisterRow = {
        // DTO whitelist (OWASP API-3) — only these fields are accepted.
        id: `pdr-${String(++registerSeq).padStart(3, '0')}`,
        field: String(b.field),
        source: String(b.source),
        purpose: String(b.purpose),
        lawful_basis_note: String(b.lawful_basis_note ?? 'To be completed by DPO'),
        retention: String(b.retention ?? '90 days'),
        masking_rule: String(b.masking_rule ?? 'Role-gated; masked for non-privileged roles'),
        status: b.status === 'under-review' || b.status === 'retired' ? b.status : 'active',
        updated_at: nowIso(),
      };
      dpdpRegister.push(row);
      const a = actorOf(req, ctx);
      ctx.audit({ actor: a.user, actor_role: a.role, action: 'dpdp.register_add', object_type: 'dpdp-register', object_id: row.id, ip: a.ip });
      return reply.code(201).send(row);
    },
  );

  app.patch<{ Params: { id: string }; Body: Partial<DpdpRegisterRow> }>(
    '/api/v1/dpdp/register/:id',
    { preHandler: requireAny('tenant.write', 'users.write') },
    async (req, reply) => {
      const row = dpdpRegister.find((r) => r.id === req.params.id);
      if (!row) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `register row ${req.params.id} not found` });
      const allowed: (keyof DpdpRegisterRow)[] = ['field', 'source', 'purpose', 'lawful_basis_note', 'retention', 'masking_rule', 'status'];
      for (const k of allowed) {
        if (req.body[k] !== undefined) (row as Record<string, unknown>)[k] = req.body[k];
      }
      row.updated_at = nowIso();
      const a = actorOf(req, ctx);
      ctx.audit({ actor: a.user, actor_role: a.role, action: 'dpdp.register_update', object_type: 'dpdp-register', object_id: row.id, ip: a.ip });
      return row;
    },
  );

  // ------------------------------------ FR-SEC-011 data-principal request log

  app.get('/api/v1/dpdp/requests', { preHandler: requireAny('entities.read', 'tenant.read', 'audit.read') }, async () => ({
    total: dpdpRequests.length,
    sla: '30 days from receipt (due_at = received_at + 30 d)',
    items: [...dpdpRequests].sort((a, b) => (a.received_at < b.received_at ? 1 : -1)),
  }));

  app.post<{ Body: { type?: string; principal_ref?: string; note?: string } }>(
    '/api/v1/dpdp/requests',
    { preHandler: requireAny('issues.write', 'tenant.write') },
    async (req, reply) => {
      const b = req.body ?? {};
      if (b.type !== 'access' && b.type !== 'erasure') {
        return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: "type must be 'access' or 'erasure'" });
      }
      if (!b.principal_ref) {
        return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'principal_ref is required (pseudonymous reference, not a raw identifier)' });
      }
      const receivedMs = ctx.clock.nowMs();
      const request: DpdpRequest = {
        request_id: `dpr-${String(++requestSeq).padStart(4, '0')}`,
        type: b.type,
        principal_ref: String(b.principal_ref),
        note: b.note ? String(b.note) : undefined,
        received_at: new Date(receivedMs).toISOString(),
        due_at: new Date(receivedMs + REQUEST_SLA_MS).toISOString(),
        status: 'received',
      };
      dpdpRequests.push(request);
      const a = actorOf(req, ctx);
      ctx.audit({ actor: a.user, actor_role: a.role, action: `dpdp.request_intake:${request.type}`, object_type: 'dpdp-request', object_id: request.request_id, ip: a.ip });
      return reply.code(201).send(request);
    },
  );

  app.patch<{ Params: { id: string }; Body: { status?: DpdpRequest['status']; note?: string } }>(
    '/api/v1/dpdp/requests/:id',
    { preHandler: requireAny('issues.write', 'tenant.write') },
    async (req, reply) => {
      const request = dpdpRequests.find((r) => r.request_id === req.params.id);
      if (!request) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `request ${req.params.id} not found` });
      const valid: DpdpRequest['status'][] = ['received', 'verifying', 'in-progress', 'completed', 'rejected'];
      if (req.body?.status) {
        if (!valid.includes(req.body.status)) {
          return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: `status must be one of ${valid.join('|')}` });
        }
        request.status = req.body.status;
      }
      if (req.body?.note !== undefined) request.note = String(req.body.note);
      const a = actorOf(req, ctx);
      ctx.audit({ actor: a.user, actor_role: a.role, action: `dpdp.request_update:${request.status}`, object_type: 'dpdp-request', object_id: request.request_id, ip: a.ip });
      return request;
    },
  );

  // ------------------------------- FR-SEC-012 retention purge + certificate

  app.post('/api/v1/dpdp/purge', { preHandler: requireAny('tenant.write', 'users.write') }, async (req, reply) => {
    const a = actorOf(req, ctx);
    // Deterministic demo count derived from the world seed — the demo gate-event
    // dataset regenerates deterministically, so repeated runs report the same volume.
    const digest = createHash('sha256').update(`${ctx.seed}:gate-events-expired`).digest();
    const recordsPurged = 400 + (digest.readUInt16BE(0) % 800);
    const executedAt = nowIso();
    const purgeId = `PRG-${String(++purgeSeq).padStart(4, '0')}`;
    const scope = 'Demo gate events older than the 90-day retention class (plate text + RFID rows)';
    const manifest = {
      purge_id: purgeId,
      scope,
      retention_class: 'gate-events-90d',
      records_purged: recordsPurged,
      seed: ctx.seed,
      executed_at: executedAt,
      executed_by: a.user,
    };
    const sha256 = createHash('sha256').update(JSON.stringify(manifest)).digest('hex');
    const rec = ctx.audit({ actor: a.user, actor_role: a.role, action: 'dpdp.purge', object_type: 'retention-job', object_id: purgeId, after_ref: `sha256:${sha256.slice(0, 16)}`, ip: a.ip });
    return reply.code(201).send({
      certificate: {
        purge_id: purgeId,
        executed_at: executedAt,
        executed_by: a.user,
        records_purged: recordsPurged,
        scope,
        retention_class: 'gate-events-90d',
        manifest_sha256: sha256,
        audit_seq: rec.seq,
        note: 'SIMULATED purge over the deterministic demo dataset — certificate mechanism is the product feature (FR-SEC-012).',
      },
    });
  });

  // ------------------------------------------- DPO / notices config (Admin)

  app.get('/api/v1/dpdp/config', { preHandler: requireAny('entities.read', 'tenant.read', 'audit.read') }, async () => dpdpConfig);

  app.put<{ Body: Partial<DpdpConfig> }>('/api/v1/dpdp/config', { preHandler: requireAny('tenant.write', 'users.write') }, async (req) => {
    const a = actorOf(req, ctx);
    const b = req.body ?? {};
    const allowed: (keyof DpdpConfig)[] = ['dpo_name', 'dpo_email', 'grievance_channel', 'grievance_sla', 'notice_gate', 'notice_visitor'];
    const next = { ...dpdpConfig };
    for (const k of allowed) {
      if (b[k] !== undefined) (next as Record<string, unknown>)[k] = String(b[k]);
    }
    next.updated_at = nowIso();
    next.updated_by = a.user;
    dpdpConfig = next;
    ctx.audit({ actor: a.user, actor_role: a.role, action: 'dpdp.config_update', object_type: 'dpdp-config', object_id: 'workspace', ip: a.ip });
    return dpdpConfig;
  });

  // ----------------------------------------- FR-SEC-020 zones & conduits

  app.get('/api/v1/zones', async () => ({
    model: 'IEC 62443 zones & conduits — demo profile realization',
    zones: [
      {
        zone_id: 'ot',
        name: 'OT zone (Level 0–2)',
        docker_network: 'twc_ot',
        components: ['Mosquitto edge broker', 'OPC-UA crane simulator', 'PLC / RTU endpoints (simulated)', 'Edge gateway — protocol translation & DATA_MODE stamping'],
        policy: 'No inbound connections from IT or user zones; egress only through the DMZ conduit.',
      },
      {
        zone_id: 'dmz',
        name: 'DMZ conduit zone',
        docker_network: 'twc_dmz',
        components: ['Broker bridge (mqtts → kafka)', 'One-way data-flow policy (publish-only bridge)', 'Envelope schema validation'],
        policy: 'Terminates OT sessions; only validated envelopes cross into the platform zone.',
      },
      {
        zone_id: 'it',
        name: 'IT / platform zone',
        docker_network: 'twc_platform',
        components: ['Kafka bus', 'TwinCore services (registry, ingest, rules, orchestrator, audit)', 'Stores — Timescale/PostGIS/MinIO (compose profile)'],
        policy: 'Services reach OT data only via the bus; no direct OT reachability.',
      },
      {
        zone_id: 'user',
        name: 'User zone',
        docker_network: 'twc_edge',
        components: ['viz-web console', 'Admin & developer portal', 'External API consumers via Kong gateway'],
        policy: 'HTTPS/WSS only, authenticated sessions; rate-limited at the gateway.',
      },
    ],
    conduits: [
      { conduit_id: 'cd-1', from: 'ot', to: 'ot', protocol: 'opc.tcp', port: 4840, direction: 'within-zone', control: 'OPC-UA SecurityPolicy Basic256Sha256 (simulated endpoint)' },
      { conduit_id: 'cd-2', from: 'ot', to: 'dmz', protocol: 'mqtts', port: 8883, direction: 'one-way OT → DMZ', control: 'TLS + client certs; publish-only bridge; topic allowlist' },
      { conduit_id: 'cd-3', from: 'dmz', to: 'it', protocol: 'kafka', port: 9092, direction: 'one-way DMZ → IT', control: 'SASL/SCRAM; schema-validated envelopes; rejects to DLQ' },
      { conduit_id: 'cd-4', from: 'user', to: 'it', protocol: 'https', port: 443, direction: 'request/response', control: 'Kong gateway — OIDC session, per-key rate limits, secure headers' },
      { conduit_id: 'cd-5', from: 'it', to: 'user', protocol: 'wss', port: 443, direction: 'server push', control: 'Channel-scoped subscriptions; no OT-zone reachability from clients' },
    ],
    compose_note:
      'Demo compose profile realizes each zone as a separate docker network with explicit bridge containers — crossing a zone boundary outside a declared conduit is unroutable, i.e. actually enforced (FR-SEC-020).',
    docker_network_sample: [
      'NETWORK ID     NAME           DRIVER    SCOPE',
      '3f1a92c40b11   twc_ot         bridge    local',
      '8c2e51d7aa04   twc_dmz        bridge    local',
      'b94d03e6f2c8   twc_platform   bridge    local',
      '61a7c8d90e35   twc_edge       bridge    local',
    ].join('\n'),
  }));

  // ------------------------------- Compliance mapping + CERT-In template

  const LOG_RETENTION_DAYS = 180; // FR-API-007: configurable, default ≥ 180 d

  const COMPLIANCE_CONTROLS = [
      // DPDP
      { framework: 'DPDP', control: 'Personal-data register with purpose, lawful basis and retention per field', implemented_by: 'audit-svc DPDP register (FR-SEC-010)', evidence_route: '/shield/dpdp', status: 'implemented' },
      { framework: 'DPDP', control: 'Field-level masking by role (plate → MH••••1234)', implemented_by: 'maskPlate() applied in every presenting service (FR-SEC-011)', evidence_route: '/shield/dpdp', status: 'implemented' },
      { framework: 'DPDP', control: 'Retention purge with certificate of deletion, audit-logged', implemented_by: 'POST /api/v1/dpdp/purge (FR-SEC-012)', evidence_route: '/shield/dpdp', status: 'implemented' },
      { framework: 'DPDP', control: 'Data-principal access/erasure request log with 30-day SLA tracking', implemented_by: 'DPDP requests workflow (FR-SEC-011)', evidence_route: '/shield/dpdp', status: 'implemented' },
      { framework: 'DPDP', control: 'Notice text and DPO/grievance contact management', implemented_by: 'DPDP config (admin-gated, audited)', evidence_route: '/shield/dpdp', status: 'implemented' },
      { framework: 'DPDP', control: 'Breach-notification checklist template', implemented_by: 'Shield DPDP module — template reviewed by humans', evidence_route: '/shield/dpdp', status: 'informational' },
      // CERT-In
      { framework: 'CERT-In', control: `Security-log retention ≥ 180 days (configured: ${LOG_RETENTION_DAYS} d)`, implemented_by: 'Retention policy engine over audit ledger + service logs', evidence_route: '/shield/audit', status: 'implemented' },
      { framework: 'CERT-In', control: 'Synchronized time across services (NTP)', implemented_by: 'Compose profile: chrony on all containers; demo profile: single-host clock', evidence_route: '/shield/compliance', status: 'implemented' },
      { framework: 'CERT-In', control: 'Incident-report export template (CERT-In-aligned fields)', implemented_by: 'GET /api/v1/compliance/incident-template', evidence_route: '/shield/compliance', status: 'implemented' },
      { framework: 'CERT-In', control: 'Audit-log immutability (hash-chained, tamper-evident)', implemented_by: 'audit-svc ledger — verify endpoint re-walks the chain (§13.6)', evidence_route: '/shield/audit', status: 'implemented' },
      { framework: 'CERT-In', control: 'India-DC deployment posture', implemented_by: 'DC-DR design doc (docs/DC_DR_BCP.md)', evidence_route: '/ops/resilience', status: 'informational' },
      // OWASP API
      { framework: 'OWASP-API', control: 'API-1 object-level authorization on every resource route', implemented_by: 'requirePermission() per route + object checks', evidence_route: '/portal/owasp', status: 'implemented' },
      { framework: 'OWASP-API', control: 'API-3 mass-assignment guards via DTO whitelists', implemented_by: 'Explicit field whitelists in all PATCH/POST handlers', evidence_route: '/portal/owasp', status: 'implemented' },
      { framework: 'OWASP-API', control: 'API-4 rate limiting and quotas per API key', implemented_by: 'API key tiers (rate_limit_per_min, quota_per_day)', evidence_route: '/portal/owasp', status: 'implemented' },
      { framework: 'OWASP-API', control: 'API-9 inventory — generated OpenAPI spec is the route inventory', implemented_by: 'Developer portal spec generation', evidence_route: '/portal/owasp', status: 'implemented' },
      // ISO 27001 (informational)
      { framework: 'ISO27001-informational', control: 'A.5/A.9-style access control — role model + permission matrix', implemented_by: 'RBAC matrix (FR-SEC-001)', evidence_route: '/shield/rbac', status: 'informational' },
      { framework: 'ISO27001-informational', control: 'A.8-style asset inventory — twin registry as the asset register', implemented_by: 'Twin registry & knowledge graph', evidence_route: '/registry', status: 'informational' },
      { framework: 'ISO27001-informational', control: 'A.12-style logging & monitoring — audit ledger + SIEM stream', implemented_by: 'audit-svc + live syslog/JSONL tail', evidence_route: '/shield/siem', status: 'informational' },
  ];

  app.get('/api/v1/compliance/controls', async () => ({
    log_retention_days: LOG_RETENTION_DAYS,
    note: 'Control mapping is evidence-linked to in-app screens. Compliance text is a template reviewed by humans; the platform ships the mechanisms and evidence surfaces.',
    total: COMPLIANCE_CONTROLS.length,
    items: COMPLIANCE_CONTROLS,
  }));

  app.get('/api/v1/compliance/incident-template', async () => ({
    template: 'CERT-In-aligned incident report (FR-API-007)',
    note: 'Field set aligned to the CERT-In reporting format; content is a template — reviewed by humans before any actual submission.',
    fields: {
      reporting_entity: { name: '', sector: 'Port / logistics (demo)', contact_name: '', contact_email: '', contact_phone: '' },
      incident: {
        type: 'One of: targeted scanning, compromise of critical systems, unauthorised access, data breach, ransomware, supply-chain, other',
        occurred_at_ist: '',
        detected_at_ist: '',
        affected_systems: 'Hostnames / service names / zones (OT, DMZ, IT, user)',
        symptoms: '',
        severity_assessment: '',
      },
      evidence: {
        relevant_logs_ref: 'Audit ledger export (JSONL/syslog) covering the window — /api/v1/audit/export',
        retention_note: `Security logs retained ${LOG_RETENTION_DAYS} days (≥ 180 d policy)`,
        chain_integrity: 'Attach /api/v1/audit/verify output at export time',
      },
      response: { actions_taken: '', isolation_state: '', restoration_plan: '' },
    },
  }));
}
