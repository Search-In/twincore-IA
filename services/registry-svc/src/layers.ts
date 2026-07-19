/**
 * Layer registry API (FR-FUS-001) — demo-profile home for the §8.1 registry.
 * (Compose profile: fuse-svc/Python serves this; contract identical.)
 * Payload endpoint streams the authored GeoJSON per layer.
 */

import type { FastifyInstance } from 'fastify';
import type { PlatformContext } from '@twincore/platform-core';
import { requirePermission } from '@twincore/platform-core';

export async function registerLayers(app: FastifyInstance, ctx: PlatformContext): Promise<void> {
  app.get('/api/v1/layers', { preHandler: requirePermission(ctx, 'entities.read') }, async () => ({
    total: ctx.stores.layers.size,
    items: [...ctx.stores.layers.values()],
  }));

  app.get<{ Params: { id: string } }>('/api/v1/layers/:id', { preHandler: requirePermission(ctx, 'entities.read') }, async (req, reply) => {
    const l = ctx.stores.layers.get(req.params.id);
    if (!l) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `layer ${req.params.id} not found` });
    return l;
  });

  app.get<{ Params: { id: string } }>('/api/v1/layers/:id/geojson', { preHandler: requirePermission(ctx, 'entities.read') }, async (req, reply) => {
    const payload = ctx.stores.layerPayloads.get(req.params.id);
    if (!payload) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `layer ${req.params.id} has no vector payload` });
    return payload;
  });

  // OGC API-Features style read (§15.1 "In (read)"): /collections/{id}/items
  app.get('/api/v1/ogc/collections', async () => ({
    collections: [...ctx.stores.layers.keys()]
      .filter((id) => ctx.stores.layerPayloads.has(id))
      .map((id) => ({ id, links: [{ rel: 'items', href: `/api/v1/ogc/collections/${id}/items` }] })),
  }));
  app.get<{ Params: { id: string } }>('/api/v1/ogc/collections/:id/items', async (req, reply) => {
    const payload = ctx.stores.layerPayloads.get(req.params.id);
    if (!payload) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: 'collection not found' });
    return payload;
  });
}
