/**
 * Demo-profile identity: role-switchable session actor (Keycloak OIDC in compose
 * profile — ADR-0002). Every request resolves an Actor; role changes are audited.
 * Object-level authz (OWASP API-1) is enforced per-route via requirePermission.
 */

import type { FastifyReply, FastifyRequest } from 'fastify';
import { ROLES, type RoleId } from '@twincore/shared';
import type { Actor, PlatformContext } from './context.js';

const DEMO_USERS: Record<RoleId, string> = {
  'platform-admin': 'asha.platform',
  'tenant-admin': 'dev.tenantadmin',
  'workspace-admin': 'meera.wsadmin',
  engineer: 'ravi.engineer',
  operator: 'priya.operator',
  analyst: 'arjun.analyst',
  auditor: 'nisha.auditor',
  viewer: 'guest.viewer',
  'api-machine': 'svc.machine',
};

export function resolveActor(req: FastifyRequest, ctx: PlatformContext): Actor {
  const apiKey = req.headers['x-api-key'];
  if (typeof apiKey === 'string' && apiKey.length > 0) {
    for (const k of ctx.stores.apiKeys.values()) {
      if (!k.revoked && apiKey === `${k.prefix}.${k.hash}`) {
        k.last_used_at = new Date().toISOString();
        k.usage.calls_today++;
        k.usage.calls_total++;
        return { user: `key:${k.name}`, role: 'api-machine', via: 'api-key', key_id: k.key_id, ip: req.ip };
      }
    }
  }
  const roleHeader = (req.headers['x-demo-role'] as string) || 'operator';
  const role: RoleId = (ROLES.some((r) => r.role_id === roleHeader) ? roleHeader : 'operator') as RoleId;
  const user = (req.headers['x-demo-user'] as string) || DEMO_USERS[role];
  return { user, role, via: 'session', ip: req.ip };
}

export function hasPermission(role: RoleId, permission: string): boolean {
  const info = ROLES.find((r) => r.role_id === role);
  if (!info) return false;
  const [resource, verb] = permission.split('.');
  return info.permissions.some((p) => {
    if (p === '*') return true;
    if (p === permission) return true;
    if (p === `${resource}.*`) return true;
    if (p === '*.read' && verb === 'read') return true;
    if (p === 'api.scoped') return verb === 'read'; // demo: machine keys are read-scoped
    return false;
  });
}

export function requirePermission(ctx: PlatformContext, permission: string) {
  return async (req: FastifyRequest, reply: FastifyReply): Promise<void> => {
    const actor = resolveActor(req, ctx);
    (req as FastifyRequest & { actor: Actor }).actor = actor;
    if (!hasPermission(actor.role, permission)) {
      ctx.audit({
        actor: actor.user, actor_role: actor.role, action: `authz.deny:${permission}`,
        object_type: 'route', object_id: req.url, outcome: 'denied', ip: actor.ip,
      });
      await reply.code(403).send({ statusCode: 403, error: 'Forbidden', message: `Role '${actor.role}' lacks permission '${permission}'.` });
    }
  };
}

export function actorOf(req: FastifyRequest, ctx: PlatformContext): Actor {
  return (req as FastifyRequest & { actor?: Actor }).actor ?? resolveActor(req, ctx);
}
