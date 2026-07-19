/**
 * Telemetry read API (§6.4, §9.7): latest values + windowed history sampled from
 * the deterministic signal engine (Timescale continuous aggregates in compose
 * profile — same contract). Multi-series batch endpoint powers dashboards.
 */

import type { FastifyInstance } from 'fastify';
import { unitFor } from '@twincore/shared';
import type { PlatformContext } from '@twincore/platform-core';
import { requirePermission } from '@twincore/platform-core';

export async function registerTelemetry(app: FastifyInstance, ctx: PlatformContext): Promise<void> {
  app.get<{ Querystring: { entity: string; channel: string } }>(
    '/api/v1/telemetry/latest',
    { preHandler: requirePermission(ctx, 'entities.read') },
    async (req, reply) => {
      const { entity, channel } = req.query;
      const p = ctx.telemetry.latest(entity, channel);
      if (!p) return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `no channel ${channel} on ${entity}` });
      return p;
    },
  );

  app.get<{
    Querystring: { entity: string; channel: string; from?: string; to?: string; step_s?: string; agg?: 'avg' | 'min' | 'max' };
  }>('/api/v1/telemetry/history', { preHandler: requirePermission(ctx, 'entities.read') }, async (req) => {
    const { entity, channel } = req.query;
    const to = req.query.to ? Date.parse(req.query.to) : ctx.clock.nowMs();
    const from = req.query.from ? Date.parse(req.query.from) : to - 24 * 3600_000;
    const spanS = (to - from) / 1000;
    const stepS = req.query.step_s ? parseInt(req.query.step_s, 10) : Math.max(30, Math.round(spanS / 500));
    const points = ctx.telemetry.history(entity, channel, from, to, stepS * 1000, req.query.agg ?? 'avg');
    return {
      entity_id: entity,
      channel,
      unit: unitFor(channel),
      from: new Date(from).toISOString(),
      to: new Date(to).toISOString(),
      step_s: stepS,
      agg: req.query.agg ?? 'avg',
      data_mode: ctx.dataModeFor(entity),
      source_id: `sim://${entity}/${channel}`,
      ingested_at: new Date().toISOString(),
      points,
    };
  });

  app.post<{
    Body: { series: { entity: string; channel: string }[]; from?: string; to?: string; step_s?: number; agg?: 'avg' | 'min' | 'max' };
  }>('/api/v1/telemetry/history/batch', { preHandler: requirePermission(ctx, 'entities.read') }, async (req, reply) => {
    const b = req.body;
    if (!Array.isArray(b?.series) || b.series.length === 0 || b.series.length > 24) {
      return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'series: 1..24 required' });
    }
    const to = b.to ? Date.parse(b.to) : ctx.clock.nowMs();
    const from = b.from ? Date.parse(b.from) : to - 24 * 3600_000;
    const stepS = b.step_s ?? Math.max(30, Math.round((to - from) / 1000 / 400));
    return {
      from: new Date(from).toISOString(),
      to: new Date(to).toISOString(),
      step_s: stepS,
      series: b.series.map((s) => ({
        entity_id: s.entity,
        channel: s.channel,
        unit: unitFor(s.channel),
        data_mode: ctx.dataModeFor(s.entity),
        points: ctx.telemetry.history(s.entity, s.channel, from, to, stepS * 1000, b.agg ?? 'avg'),
      })),
    };
  });
}
