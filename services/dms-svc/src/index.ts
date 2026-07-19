/**
 * dms-svc — Document Management System (§6.6, D1-1).
 * FR-DMS-001 spaces/folders, versioning, check-in/out, metadata, full-text search
 *            (demo-profile substring scan; Postgres tsvector in compose profile).
 * FR-DMS-002 documents link to twin entities (twin card shows linked docs).
 * FR-DMS-003 retention classes + legal hold; every access audited (feeds §13.6).
 * FR-DMS-004 preview: text excerpt in demo profile; PDF/images render in-browser
 *            in compose profile (object store); office docs download-only Phase A.
 * Follows the registry-svc exemplar pattern (SLICE_CONTRACT §Server pattern).
 */

import type { FastifyInstance } from 'fastify';
import type { DocumentMeta } from '@twincore/shared';
import type { PlatformContext } from '@twincore/platform-core';
import { actorOf, requirePermission } from '@twincore/platform-core';

const SEARCH_NOTE =
  'Demo-profile substring search over title + text excerpt; compose profile uses a Postgres tsvector full-text index. OCR of scanned documents is ROADMAP (Phase B).';
const STORAGE_NOTE =
  'Demo profile stores document metadata only; the binary object lands in MinIO (object store) in the compose profile. 5 GB max per file in the demo posture.';
const PREVIEW_NOTE =
  'Demo profile previews the indexed text excerpt. Compose profile renders PDF and images in-browser from the object store; office documents are download-only in Phase A.';

function nextRevision(rev: string): string {
  const code = rev.charCodeAt(0);
  return code >= 65 && code < 90 ? String.fromCharCode(code + 1) : `${rev}+1`;
}

export async function registerDms(app: FastifyInstance, ctx: PlatformContext): Promise<void> {
  const { stores } = ctx;
  const lifecycleTopic = `tw.${ctx.world.tenant_id}.${ctx.world.workspace_id}.lifecycle`;

  const notFound = (reply: { code(n: number): { send(b: unknown): unknown } }, id: string) =>
    reply.code(404).send({ statusCode: 404, error: 'Not Found', message: `document ${id} not found` });

  // ---------- FR-DMS-001: list + full-text search + metadata filters ----------
  app.get<{ Querystring: { q?: string; doc_class?: string; discipline?: string; space?: string; folder?: string } }>(
    '/api/v1/dms/documents',
    { preHandler: requirePermission(ctx, 'dms.read') },
    async (req) => {
      let list = [...stores.documents.values()];
      const { q, doc_class, discipline, space, folder } = req.query;
      if (doc_class) list = list.filter((d) => d.doc_class === doc_class);
      if (discipline) list = list.filter((d) => d.discipline === discipline);
      if (space) list = list.filter((d) => d.space === space);
      if (folder) list = list.filter((d) => d.folder === folder);
      if (q) {
        const needle = q.toLowerCase();
        list = list.filter(
          (d) => d.title.toLowerCase().includes(needle) || (d.text_excerpt ?? '').toLowerCase().includes(needle),
        );
      }
      list.sort((a, b) => (a.doc_id < b.doc_id ? -1 : 1));
      return { total: list.length, items: list, search_note: SEARCH_NOTE };
    },
  );

  // ---------- FR-DMS-003: every access audited — single-document view ----------
  app.get<{ Params: { id: string } }>(
    '/api/v1/dms/documents/:id',
    { preHandler: requirePermission(ctx, 'dms.read') },
    async (req, reply) => {
      const d = stores.documents.get(req.params.id);
      if (!d) return notFound(reply, req.params.id);
      const actor = actorOf(req, ctx);
      ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'dms.view', object_type: 'document', object_id: d.doc_id, ip: actor.ip });
      return d;
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/v1/dms/documents/:id/versions',
    { preHandler: requirePermission(ctx, 'dms.read') },
    async (req, reply) => {
      const d = stores.documents.get(req.params.id);
      if (!d) return notFound(reply, req.params.id);
      return { doc_id: d.doc_id, current_version: d.version, current_revision: d.revision, total: d.versions.length, items: d.versions };
    },
  );

  // ---------- FR-DMS-004: preview ----------
  app.get<{ Params: { id: string } }>(
    '/api/v1/dms/documents/:id/preview',
    { preHandler: requirePermission(ctx, 'dms.read') },
    async (req, reply) => {
      const d = stores.documents.get(req.params.id);
      if (!d) return notFound(reply, req.params.id);
      const actor = actorOf(req, ctx);
      ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'dms.preview', object_type: 'document', object_id: d.doc_id, ip: actor.ip });
      return { kind: 'text', doc_id: d.doc_id, content: d.text_excerpt ?? '(no text excerpt indexed for this document)', note: PREVIEW_NOTE };
    },
  );

  // ---------- FR-DMS-001: metadata upload (new document, v1) ----------
  app.post<{ Body: { title?: string; doc_class?: string; discipline?: string; folder?: string; filename?: string; size_bytes?: number } }>(
    '/api/v1/dms/documents',
    { preHandler: requirePermission(ctx, 'dms.write') },
    async (req, reply) => {
      // DTO whitelist — never spread req.body into stores (OWASP API-3).
      const b = req.body ?? {};
      if (!b.title || !b.doc_class) {
        return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'title and doc_class are required' });
      }
      const size = typeof b.size_bytes === 'number' && b.size_bytes >= 0 ? b.size_bytes : 0;
      if (size > 5 * 1024 ** 3) {
        return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'file exceeds the 5 GB demo limit per file' });
      }
      const actor = actorOf(req, ctx);
      const nextNum = [...stores.documents.keys()].reduce((mx, id) => {
        const n = parseInt(id.replace('doc-', ''), 10);
        return Number.isFinite(n) ? Math.max(mx, n) : mx;
      }, 0) + 1;
      const id = `doc-${String(nextNum).padStart(3, '0')}`;
      const now = new Date().toISOString();
      const doc: DocumentMeta = {
        doc_id: id,
        title: b.title,
        filename: b.filename || `${b.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`,
        doc_class: b.doc_class,
        discipline: b.discipline || 'General',
        revision: 'A',
        status: 'draft',
        size_bytes: size,
        content_type: 'application/pdf',
        space: 'sagarpur-operations',
        folder: b.folder || 'unfiled',
        version: 1,
        versions: [{ version: 1, revision: 'A', uploaded_at: now, uploaded_by: actor.user, note: 'Initial upload (metadata; object-store binary in compose profile)' }],
        linked_entities: [],
        retention_class: b.doc_class === 'certificate' ? 'statutory-10y' : 'standard-7y',
        legal_hold: false,
        uploaded_by: actor.user,
        uploaded_at: now,
        text_excerpt: `${b.title}. ${b.discipline ?? 'General'} ${b.doc_class} for Sagarpur Port (fictional demo content).`,
        tenant_id: ctx.world.tenant_id,
        workspace_id: ctx.world.workspace_id,
      };
      stores.documents.set(id, doc);
      ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'dms.upload', object_type: 'document', object_id: id, ip: actor.ip });
      ctx.bus.publish(lifecycleTopic, 'dms.created', { doc_id: id });
      return reply.code(201).send({ ...doc, storage_note: STORAGE_NOTE });
    },
  );

  // ---------- FR-DMS-001: check-out / check-in ----------
  app.post<{ Params: { id: string } }>(
    '/api/v1/dms/documents/:id/checkout',
    { preHandler: requirePermission(ctx, 'dms.write') },
    async (req, reply) => {
      const d = stores.documents.get(req.params.id);
      if (!d) return notFound(reply, req.params.id);
      if (d.checked_out_by) {
        return reply.code(409).send({ statusCode: 409, error: 'Conflict', message: `document is checked out by ${d.checked_out_by}` });
      }
      const actor = actorOf(req, ctx);
      d.checked_out_by = actor.user;
      ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'dms.checkout', object_type: 'document', object_id: d.doc_id, ip: actor.ip });
      ctx.bus.publish(lifecycleTopic, 'dms.checkout', { doc_id: d.doc_id, by: actor.user });
      return d;
    },
  );

  app.post<{ Params: { id: string }; Body: { note?: string } }>(
    '/api/v1/dms/documents/:id/checkin',
    { preHandler: requirePermission(ctx, 'dms.write') },
    async (req, reply) => {
      const d = stores.documents.get(req.params.id);
      if (!d) return notFound(reply, req.params.id);
      if (!d.checked_out_by) {
        return reply.code(409).send({ statusCode: 409, error: 'Conflict', message: 'document is not checked out' });
      }
      const actor = actorOf(req, ctx);
      d.checked_out_by = undefined;
      d.version += 1;
      d.revision = nextRevision(d.revision);
      d.status = 'issued';
      d.versions.push({
        version: d.version,
        revision: d.revision,
        uploaded_at: new Date().toISOString(),
        uploaded_by: actor.user,
        note: req.body?.note?.slice(0, 500) || `Check-in — revision ${d.revision}`,
      });
      ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'dms.checkin', object_type: 'document', object_id: d.doc_id, ip: actor.ip });
      ctx.bus.publish(lifecycleTopic, 'dms.checkin', { doc_id: d.doc_id, version: d.version });
      return d;
    },
  );

  // ---------- FR-DMS-002: link / unlink to twin entities ----------
  app.post<{ Params: { id: string }; Body: { entity_id?: string } }>(
    '/api/v1/dms/documents/:id/link',
    { preHandler: requirePermission(ctx, 'dms.write') },
    async (req, reply) => {
      const d = stores.documents.get(req.params.id);
      if (!d) return notFound(reply, req.params.id);
      const entityId = req.body?.entity_id;
      if (!entityId || !stores.entities.has(entityId)) {
        return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: `entity_id '${entityId ?? ''}' not found in the registry` });
      }
      if (d.linked_entities.includes(entityId)) {
        return reply.code(409).send({ statusCode: 409, error: 'Conflict', message: 'document is already linked to this entity' });
      }
      const actor = actorOf(req, ctx);
      d.linked_entities.push(entityId);
      ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'dms.link', object_type: 'document', object_id: d.doc_id, after_ref: entityId, ip: actor.ip });
      ctx.bus.publish(lifecycleTopic, 'dms.linked', { doc_id: d.doc_id, entity_id: entityId });
      return d;
    },
  );

  app.delete<{ Params: { id: string; entityId: string } }>(
    '/api/v1/dms/documents/:id/link/:entityId',
    { preHandler: requirePermission(ctx, 'dms.write') },
    async (req, reply) => {
      const d = stores.documents.get(req.params.id);
      if (!d) return notFound(reply, req.params.id);
      if (!d.linked_entities.includes(req.params.entityId)) {
        return reply.code(404).send({ statusCode: 404, error: 'Not Found', message: 'link not found on this document' });
      }
      const actor = actorOf(req, ctx);
      d.linked_entities = d.linked_entities.filter((e) => e !== req.params.entityId);
      ctx.audit({ actor: actor.user, actor_role: actor.role, action: 'dms.unlink', object_type: 'document', object_id: d.doc_id, before_ref: req.params.entityId, ip: actor.ip });
      ctx.bus.publish(lifecycleTopic, 'dms.unlinked', { doc_id: d.doc_id, entity_id: req.params.entityId });
      return d;
    },
  );

  // ---------- FR-DMS-003: retention & legal hold ----------
  app.patch<{ Params: { id: string }; Body: { retention_class?: string; legal_hold?: boolean } }>(
    '/api/v1/dms/documents/:id',
    { preHandler: requirePermission(ctx, 'dms.write') },
    async (req, reply) => {
      const d = stores.documents.get(req.params.id);
      if (!d) return notFound(reply, req.params.id);
      const b = req.body ?? {};
      if (b.retention_class === undefined && b.legal_hold === undefined) {
        return reply.code(400).send({ statusCode: 400, error: 'Bad Request', message: 'provide retention_class and/or legal_hold' });
      }
      const actor = actorOf(req, ctx);
      const before = `retention=${d.retention_class};hold=${d.legal_hold}`;
      if (typeof b.retention_class === 'string' && b.retention_class.length > 0) d.retention_class = b.retention_class.slice(0, 60);
      if (typeof b.legal_hold === 'boolean') d.legal_hold = b.legal_hold;
      ctx.audit({
        actor: actor.user, actor_role: actor.role, action: 'dms.retention_update', object_type: 'document', object_id: d.doc_id,
        before_ref: before, after_ref: `retention=${d.retention_class};hold=${d.legal_hold}`, ip: actor.ip,
      });
      ctx.bus.publish(lifecycleTopic, 'dms.retention_updated', { doc_id: d.doc_id, legal_hold: d.legal_hold });
      return d;
    },
  );
}
