/**
 * orchestrator-svc — Workflow orchestration (§10.5, FR-SIM-031, D1-2).
 * XState-style workflow definitions shipped as data: 'alert-response'
 * (raised→triage→inspection→work-item→resolution with SLA minutes per state)
 * and 'scenario-pipeline' (snapshot→run-batch→compare→publish). Instances are
 * advanced by validated events, audited, and pushed on 'workflow-update'.
 * SLA countdowns are computed from server-side platform-clock timestamps.
 */

import type { FastifyInstance } from 'fastify';
import { ulid } from 'ulid';
import type { PlatformContext } from '@twincore/platform-core';
import { actorOf, requirePermission } from '@twincore/platform-core';

interface WorkflowStateDef {
  description: string;
  sla_minutes?: number;
  final?: boolean;
  on: Record<string, string>; // EVENT -> target state
}

interface WorkflowDef {
  definition_id: string;
  name: string;
  description: string;
  initial: string;
  /** Order preserved for the read-only diagram renderer. */
  states: Record<string, WorkflowStateDef>;
}

interface WorkflowHistoryEntry {
  ts: string;
  event: string;
  from: string;
  to: string;
  actor: string;
}

interface WorkflowInstance {
  instance_id: string;
  definition_id: string;
  title: string;
  entity_id?: string;
  state: string;
  final: boolean;
  created_at: string;
  state_entered_at: string;
  sla_minutes?: number;
  sla_due_at?: string;
  history: WorkflowHistoryEntry[];
}

const DEFINITIONS: WorkflowDef[] = [
  {
    definition_id: 'alert-response',
    name: 'Alert Response',
    description: 'Operational alert lifecycle with SLA timers per state: raised → triage → inspection → work-item → resolution.',
    initial: 'raised',
    states: {
      raised: { description: 'Alert raised by the rules engine or an operator.', sla_minutes: 15, on: { TRIAGE: 'triage' } },
      triage: { description: 'Operator classifies severity and assigns an owner.', sla_minutes: 60, on: { START_INSPECTION: 'inspection' } },
      inspection: { description: 'Field/desk inspection of the affected asset.', sla_minutes: 240, on: { RAISE_WORK_ITEM: 'work-item' } },
      'work-item': { description: 'Corrective work item executed and verified.', sla_minutes: 1440, on: { RESOLVE: 'resolution' } },
      resolution: { description: 'Alert resolved; record closed with outcome notes.', final: true, on: {} },
    },
  },
  {
    definition_id: 'scenario-pipeline',
    name: 'Scenario Pipeline',
    description: 'Simulation delivery pipeline: data snapshot → run batch → compare → publish report (FR-SIM-031).',
    initial: 'snapshot',
    states: {
      snapshot: { description: 'Freeze the workspace state the scenarios will run against.', sla_minutes: 30, on: { RUN_BATCH: 'run-batch' } },
      'run-batch': { description: 'Execute the scenario runs (n replications each).', sla_minutes: 120, on: { COMPARE: 'compare' } },
      compare: { description: 'Analyst reviews KPI deltas and confidence intervals.', sla_minutes: 240, on: { PUBLISH: 'publish' } },
      publish: { description: 'Scenario report published with assumptions extract.', final: true, on: {} },
    },
  },
];

export async function registerOrchestrator(app: FastifyInstance, ctx: PlatformContext): Promise<void> {
  const instances = new Map<string, WorkflowInstance>();
  const NOW = (): string => new Date(ctx.clock.nowMs()).toISOString();
  const defOf = (id: string): WorkflowDef | undefined => DEFINITIONS.find((d) => d.definition_id === id);

  function enterState(inst: WorkflowInstance, state: string): void {
    const def = defOf(inst.definition_id)!;
    const sd = def.states[state];
    inst.state = state;
    inst.final = !!sd.final;
    inst.state_entered_at = NOW();
    inst.sla_minutes = sd.sla_minutes;
    inst.sla_due_at = sd.sla_minutes ? new Date(ctx.clock.nowMs() + sd.sla_minutes * 60_000).toISOString() : undefined;
  }

  // Seed two alert-response instances mid-flight (demo narrative: crane alarm + gate camera).
  function seedInstance(id: string, defId: string, title: string, entityId: string, path: string[], minutesAgoEntered: number): void {
    const def = defOf(defId)!;
    const now = ctx.clock.nowMs();
    const inst: WorkflowInstance = {
      instance_id: id,
      definition_id: defId,
      title,
      entity_id: entityId,
      state: def.initial,
      final: false,
      created_at: new Date(now - (minutesAgoEntered + path.length * 30) * 60_000).toISOString(),
      state_entered_at: '',
      history: [],
    };
    let cursor = def.initial;
    let ts = now - (minutesAgoEntered + path.length * 30) * 60_000;
    for (const event of path) {
      const target = def.states[cursor].on[event];
      ts += 30 * 60_000;
      inst.history.push({ ts: new Date(ts).toISOString(), event, from: cursor, to: target, actor: 'priya.operator' });
      cursor = target;
    }
    enterState(inst, cursor);
    inst.state_entered_at = new Date(now - minutesAgoEntered * 60_000).toISOString();
    const sd = def.states[cursor];
    inst.sla_due_at = sd.sla_minutes ? new Date(now - minutesAgoEntered * 60_000 + sd.sla_minutes * 60_000).toISOString() : undefined;
    instances.set(id, inst);
  }
  seedInstance('wfi-ar-001', 'alert-response', 'QC-05 hoist alarm during squall watch', 'twn-qc-05', ['TRIAGE'], 25);
  seedInstance('wfi-ar-002', 'alert-response', 'Gate Lane 1 ANPR camera degraded', 'twn-gate-l1', ['TRIAGE', 'START_INSPECTION'], 150);

  app.get('/api/v1/orchestrator/status', async () => ({
    service: 'orchestrator-svc',
    status: 'ok',
    booted_at: ctx.bootedAt,
    definitions: DEFINITIONS.length,
    instances: instances.size,
  }));

  app.get('/api/v1/workflows/definitions', { preHandler: requirePermission(ctx, 'entities.read') }, async () => ({
    total: DEFINITIONS.length,
    items: DEFINITIONS,
  }));

  app.get('/api/v1/workflows/instances', { preHandler: requirePermission(ctx, 'entities.read') }, async () => ({
    total: instances.size,
    items: [...instances.values()].sort((a, b) => (a.created_at < b.created_at ? 1 : -1)),
    clock_now: NOW(), // SLA countdowns derive from the platform clock, not the browser clock
  }));

  app.post<{ Body: { definition_id?: string; title?: string; entity_id?: string } }>(
    '/api/v1/workflows/instances',
    { preHandler: requirePermission(ctx, 'issues.write') },
    async (req, reply) => {
      const def = req.body?.definition_id ? defOf(req.body.definition_id) : undefined;
      if (!def) {
        return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: `unknown definition_id '${req.body?.definition_id ?? ''}' (alert-response | scenario-pipeline)` });
      }
      if (!req.body?.title || !req.body.title.trim()) {
        return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'title is required' });
      }
      if (req.body.entity_id && !ctx.stores.entities.has(req.body.entity_id)) {
        return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: `unknown entity '${req.body.entity_id}'` });
      }
      const actor = actorOf(req, ctx);
      const inst: WorkflowInstance = {
        instance_id: `wfi-${ulid().slice(-8).toLowerCase()}`,
        definition_id: def.definition_id,
        title: req.body.title.trim(),
        entity_id: req.body.entity_id,
        state: def.initial,
        final: false,
        created_at: NOW(),
        state_entered_at: NOW(),
        history: [],
      };
      enterState(inst, def.initial);
      instances.set(inst.instance_id, inst);
      ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'workflow.instance.start', object_type: 'workflow', object_id: inst.instance_id, after_ref: def.definition_id, ip: actor.ip });
      ctx.push('workflow-update', inst);
      return reply.code(201).send(inst);
    },
  );

  app.post<{ Params: { id: string }; Body: { event?: string } }>(
    '/api/v1/workflows/instances/:id/advance',
    { preHandler: requirePermission(ctx, 'issues.write') },
    async (req, reply) => {
      const inst = instances.get(req.params.id);
      if (!inst) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `workflow instance ${req.params.id} not found` });
      const def = defOf(inst.definition_id)!;
      const stateDef = def.states[inst.state];
      const event = req.body?.event ?? '';
      const target = stateDef.on[event];
      if (!target) {
        const allowed = Object.keys(stateDef.on);
        return reply.code(400).send({
          statusCode: 400, error: 'Bad Request',
          message: allowed.length
            ? `event '${event}' not allowed in state '${inst.state}' (allowed: ${allowed.join(', ')})`
            : `state '${inst.state}' is final — no further transitions`,
        });
      }
      const actor = actorOf(req, ctx);
      const from = inst.state;
      inst.history.push({ ts: NOW(), event, from, to: target, actor: actor.user });
      enterState(inst, target);
      ctx.audit({ actor: actor.user, actor_role: actor.role, action: `workflow.advance:${event}`, object_type: 'workflow', object_id: inst.instance_id, before_ref: from, after_ref: target, ip: actor.ip });
      ctx.bus.publish(`tw.${ctx.world.tenant_id}.${ctx.world.workspace_id}.lifecycle`, 'workflow.advanced', { instance_id: inst.instance_id, from, to: target });
      ctx.push('workflow-update', inst);
      return inst;
    },
  );
}
