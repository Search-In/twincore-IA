/**
 * Scenes API — 3D scene registry (§9.4, FR-VIZ-020/021; D1-2).
 *
 * TwinMaker parity: scenes are graph entities persisted under the `$SCENES`
 * namespace (dynamic-scene pattern) and are mutable via plain REST — no editor
 * redeploy. `PATCH /api/v1/scenes/{id}/nodes/{nodeId}` mutates one node, bumps
 * the scene version, audits, publishes a lifecycle bus event AND pushes a
 * `scene-update` frame to connected viewers, which apply it live (demo §23.1
 * step 8: curl PATCH → open viewer updates in ≤ 30 s).
 */

import type { FastifyInstance } from 'fastify';
import { ulid } from 'ulid';
import type { SceneBehavior, SceneDef, SceneNode } from '@twincore/shared';
import type { PlatformContext } from '@twincore/platform-core';
import { actorOf, requirePermission } from '@twincore/platform-core';

const NODE_KINDS: SceneNode['kind'][] = ['gltf', 'procedural', 'tag', 'light', 'group', 'terrain'];

export async function registerScenes(app: FastifyInstance, ctx: PlatformContext): Promise<void> {
  const { stores } = ctx;
  const lifecycleTopic = `tw.${ctx.world.tenant_id}.${ctx.world.workspace_id}.lifecycle`;

  // ---------- list ----------
  app.get('/api/v1/scenes', { preHandler: requirePermission(ctx, 'scenes.read') }, async () => ({
    total: stores.scenes.size,
    items: [...stores.scenes.values()].map((s) => ({
      scene_id: s.scene_id,
      name: s.name,
      description: s.description,
      kind: s.kind,
      node_count: countNodes(s.nodes),
      tag_count: countTags(s.nodes),
      behavior_count: countBehaviors(s.nodes),
      version: s.version,
      updated_at: s.updated_at,
      updated_by: s.updated_by,
    })),
  }));

  // ---------- read one ----------
  app.get<{ Params: { id: string } }>('/api/v1/scenes/:id', { preHandler: requirePermission(ctx, 'scenes.read') }, async (req, reply) => {
    const s = stores.scenes.get(req.params.id);
    if (!s) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `scene ${req.params.id} not found` });
    return s;
  });

  // ---------- create empty scene ----------
  app.post<{ Body: { name?: string; description?: string; kind?: 'geo' | 'local' } }>(
    '/api/v1/scenes',
    { preHandler: requirePermission(ctx, 'scenes.write') },
    async (req, reply) => {
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      if (!name) return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'name is required' });
      const kind = req.body?.kind === 'local' ? 'local' : 'geo';
      const sceneId = `scene-${ulid().toLowerCase()}`;
      const actor = actorOf(req, ctx);
      const scene: SceneDef = {
        tenant_id: ctx.world.tenant_id,
        workspace_id: ctx.world.workspace_id,
        scene_id: sceneId,
        name,
        description: typeof req.body?.description === 'string' ? req.body.description : '',
        kind,
        camera_home: { position: [-420, 260, -420], look_at: [0, 0, 0] },
        // A new scene ships with terrain & water so the composer opens on a readable stage.
        nodes: [{ node_id: 'n-terrain', name: 'Terrain & water', kind: 'terrain', transform: identityTransform() }],
        updated_at: new Date().toISOString(),
        updated_by: actor.user,
        version: 1,
      };
      stores.scenes.set(sceneId, scene);
      ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'scene.create', object_type: 'scene', object_id: sceneId, ip: actor.ip });
      ctx.bus.publish(lifecycleTopic, 'scene.created', { scene_id: sceneId, name });
      return reply.code(201).send(scene);
    },
  );

  // ---------- add node ----------
  app.post<{ Params: { id: string }; Body: Partial<SceneNode> }>(
    '/api/v1/scenes/:id/nodes',
    { preHandler: requirePermission(ctx, 'scenes.write') },
    async (req, reply) => {
      const s = stores.scenes.get(req.params.id);
      if (!s) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `scene ${req.params.id} not found` });
      const b = req.body ?? {};
      if (!b.kind || !NODE_KINDS.includes(b.kind)) {
        return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: `kind must be one of ${NODE_KINDS.join('|')}` });
      }
      if (b.transform !== undefined && !isTransform(b.transform)) {
        return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'transform must be {position,rotation_deg,scale} each a [x,y,z] number triple' });
      }
      if (b.tag !== undefined && b.tag !== null && !isTag(b.tag)) {
        return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'tag must be {entity_id, channel, label, thresholds[]}' });
      }
      if (b.behaviors !== undefined && !isBehaviors(b.behaviors)) {
        return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'behaviors must be an array of {behavior_id?, name, binding{entity_id,channel}, rules[]}' });
      }
      // DTO whitelist — never spread req.body into the store (OWASP API-3).
      const node: SceneNode = {
        node_id: `n-${ulid().toLowerCase()}`,
        name: typeof b.name === 'string' && b.name.trim() ? b.name.trim() : `New ${b.kind}`,
        kind: b.kind,
        asset_ref: typeof b.asset_ref === 'string' ? b.asset_ref : undefined,
        transform: b.transform ?? identityTransform(),
        tag: b.tag ? sanitizeTag(b.tag) : undefined,
        behaviors: b.behaviors ? sanitizeBehaviors(b.behaviors) : undefined,
      };
      s.nodes.push(node);
      const actor = touch(s, req, ctx);
      ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'scene.node.add', object_type: 'scene', object_id: `${s.scene_id}/${node.node_id}`, ip: actor.ip });
      ctx.bus.publish(lifecycleTopic, 'scene.node.added', { scene_id: s.scene_id, node_id: node.node_id, version: s.version });
      ctx.push('scene-update', { scene_id: s.scene_id, node_id: node.node_id, patch: { added: true }, version: s.version });
      return reply.code(201).send({ scene_id: s.scene_id, version: s.version, node });
    },
  );

  // ---------- patch node (the TwinMaker-parity demo endpoint) ----------
  app.patch<{ Params: { id: string; nodeId: string }; Body: Partial<Pick<SceneNode, 'transform' | 'tag' | 'behaviors' | 'name'>> }>(
    '/api/v1/scenes/:id/nodes/:nodeId',
    { preHandler: requirePermission(ctx, 'scenes.write') },
    async (req, reply) => {
      const s = stores.scenes.get(req.params.id);
      if (!s) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `scene ${req.params.id} not found` });
      const node = findNode(s.nodes, req.params.nodeId);
      if (!node) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `node ${req.params.nodeId} not found in scene ${s.scene_id}` });

      const b = req.body ?? {};
      // DTO whitelist: exactly these four fields are node-writable (OWASP API-3).
      const patch: Partial<Pick<SceneNode, 'transform' | 'tag' | 'behaviors' | 'name'>> = {};
      if (b.name !== undefined) {
        if (typeof b.name !== 'string' || !b.name.trim()) return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'name must be a non-empty string' });
        patch.name = b.name.trim();
      }
      if (b.transform !== undefined) {
        if (!isTransform(b.transform)) return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'transform must be {position,rotation_deg,scale} each a [x,y,z] number triple' });
        patch.transform = b.transform;
      }
      if (b.tag !== undefined) {
        if (b.tag !== null && !isTag(b.tag)) return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'tag must be {entity_id, channel, label, thresholds[]} (or null to clear)' });
        patch.tag = b.tag === null ? undefined : sanitizeTag(b.tag);
      }
      if (b.behaviors !== undefined) {
        if (!isBehaviors(b.behaviors)) return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'behaviors must be an array of {behavior_id?, name, binding{entity_id,channel}, rules[]}' });
        patch.behaviors = sanitizeBehaviors(b.behaviors);
      }
      if (Object.keys(patch).length === 0 && !('tag' in b) && !('behaviors' in b)) {
        return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'empty patch — provide transform, tag, behaviors and/or name' });
      }

      if (patch.name !== undefined) node.name = patch.name;
      if (patch.transform !== undefined) node.transform = patch.transform;
      if ('tag' in b) node.tag = patch.tag;
      if ('behaviors' in b) node.behaviors = patch.behaviors;

      const actor = touch(s, req, ctx);
      ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'scene.node.update', object_type: 'scene', object_id: `${s.scene_id}/${node.node_id}`, ip: actor.ip });
      ctx.bus.publish(lifecycleTopic, 'scene.node.updated', { scene_id: s.scene_id, node_id: node.node_id, version: s.version });
      ctx.push('scene-update', { scene_id: s.scene_id, node_id: node.node_id, patch, version: s.version });
      return { scene_id: s.scene_id, version: s.version, node };
    },
  );

  // ---------- delete node ----------
  app.delete<{ Params: { id: string; nodeId: string } }>(
    '/api/v1/scenes/:id/nodes/:nodeId',
    { preHandler: requirePermission(ctx, 'scenes.write') },
    async (req, reply) => {
      const s = stores.scenes.get(req.params.id);
      if (!s) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `scene ${req.params.id} not found` });
      const removed = removeNode(s.nodes, req.params.nodeId);
      if (!removed) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `node ${req.params.nodeId} not found in scene ${s.scene_id}` });
      const actor = touch(s, req, ctx);
      ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'scene.node.delete', object_type: 'scene', object_id: `${s.scene_id}/${req.params.nodeId}`, ip: actor.ip });
      ctx.bus.publish(lifecycleTopic, 'scene.node.deleted', { scene_id: s.scene_id, node_id: req.params.nodeId, version: s.version });
      ctx.push('scene-update', { scene_id: s.scene_id, node_id: req.params.nodeId, patch: { deleted: true }, version: s.version });
      return { scene_id: s.scene_id, version: s.version, deleted: req.params.nodeId };
    },
  );
}

// ---------------- helpers ----------------

function identityTransform(): SceneNode['transform'] {
  return { position: [0, 0, 0], rotation_deg: [0, 0, 0], scale: [1, 1, 1] };
}

function touch(s: SceneDef, req: Parameters<typeof actorOf>[0], ctx: PlatformContext): ReturnType<typeof actorOf> {
  const actor = actorOf(req, ctx);
  s.version += 1;
  s.updated_at = new Date().toISOString();
  s.updated_by = actor.user;
  return actor;
}

function walk(nodes: SceneNode[], visit: (n: SceneNode) => void): void {
  for (const n of nodes) {
    visit(n);
    if (n.children?.length) walk(n.children, visit);
  }
}

function countNodes(nodes: SceneNode[]): number {
  let c = 0;
  walk(nodes, () => c++);
  return c;
}

function countTags(nodes: SceneNode[]): number {
  let c = 0;
  walk(nodes, (n) => { if (n.tag) c++; });
  return c;
}

function countBehaviors(nodes: SceneNode[]): number {
  let c = 0;
  walk(nodes, (n) => { c += n.behaviors?.length ?? 0; });
  return c;
}

function findNode(nodes: SceneNode[], nodeId: string): SceneNode | undefined {
  for (const n of nodes) {
    if (n.node_id === nodeId) return n;
    if (n.children?.length) {
      const hit = findNode(n.children, nodeId);
      if (hit) return hit;
    }
  }
  return undefined;
}

function removeNode(nodes: SceneNode[], nodeId: string): boolean {
  const idx = nodes.findIndex((n) => n.node_id === nodeId);
  if (idx >= 0) {
    nodes.splice(idx, 1);
    return true;
  }
  for (const n of nodes) {
    if (n.children?.length && removeNode(n.children, nodeId)) return true;
  }
  return false;
}

function isTriple(v: unknown): v is [number, number, number] {
  return Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'number' && Number.isFinite(x));
}

function isTransform(v: unknown): v is SceneNode['transform'] {
  if (typeof v !== 'object' || v === null) return false;
  const t = v as Record<string, unknown>;
  return isTriple(t.position) && isTriple(t.rotation_deg) && isTriple(t.scale);
}

function isTag(v: unknown): v is NonNullable<SceneNode['tag']> {
  if (typeof v !== 'object' || v === null) return false;
  const t = v as Record<string, unknown>;
  return (
    typeof t.entity_id === 'string' && t.entity_id.length > 0 &&
    typeof t.channel === 'string' && t.channel.length > 0 &&
    typeof t.label === 'string' &&
    Array.isArray(t.thresholds) &&
    t.thresholds.every((th) => typeof th === 'object' && th !== null && typeof (th as Record<string, unknown>).color === 'string')
  );
}

function sanitizeTag(t: NonNullable<SceneNode['tag']>): NonNullable<SceneNode['tag']> {
  return {
    entity_id: t.entity_id,
    channel: t.channel,
    label: t.label,
    thresholds: t.thresholds.map((th) => ({
      ...(typeof th.lt === 'number' ? { lt: th.lt } : {}),
      ...(typeof th.gte === 'number' ? { gte: th.gte } : {}),
      color: th.color,
    })),
  };
}

const RULE_WHEN = ['lt', 'lte', 'gt', 'gte', 'eq'];

function isBehaviors(v: unknown): v is SceneBehavior[] {
  if (!Array.isArray(v)) return false;
  return v.every((b) => {
    if (typeof b !== 'object' || b === null) return false;
    const x = b as Record<string, unknown>;
    const binding = x.binding as Record<string, unknown> | undefined;
    return (
      typeof x.name === 'string' &&
      typeof binding === 'object' && binding !== null &&
      typeof binding.entity_id === 'string' && typeof binding.channel === 'string' &&
      Array.isArray(x.rules) &&
      (x.rules as unknown[]).every((r) => {
        if (typeof r !== 'object' || r === null) return false;
        const rr = r as Record<string, unknown>;
        return RULE_WHEN.includes(String(rr.when)) && typeof rr.value === 'number' && typeof rr.then === 'object' && rr.then !== null;
      })
    );
  });
}

function sanitizeBehaviors(list: SceneBehavior[]): SceneBehavior[] {
  return list.map((b) => ({
    behavior_id: typeof b.behavior_id === 'string' && b.behavior_id ? b.behavior_id : `b-${ulid().toLowerCase()}`,
    name: b.name,
    binding: { entity_id: b.binding.entity_id, channel: b.binding.channel },
    rules: b.rules.map((r) => ({
      when: r.when,
      value: r.value,
      then: {
        ...(typeof r.then.color === 'string' ? { color: r.then.color } : {}),
        ...(typeof r.then.visible === 'boolean' ? { visible: r.then.visible } : {}),
        ...(typeof r.then.badge === 'string' ? { badge: r.then.badge } : {}),
        ...(typeof r.then.pulse === 'boolean' ? { pulse: r.then.pulse } : {}),
      },
    })),
  }));
}
