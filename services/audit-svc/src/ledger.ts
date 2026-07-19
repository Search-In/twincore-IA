/**
 * Append-only, hash-chained audit ledger (FR-SEC-030, D1-4).
 * record.hash = sha256(prev_hash + canonical(record)) — tamper-evident; the
 * verify endpoint re-walks the chain and reports the first broken link.
 */

import { createHash } from 'node:crypto';
import type { AuditRecord } from '@twincore/shared';

export function computeHash(prevHash: string, rec: Omit<AuditRecord, 'hash' | 'prev_hash' | 'seq'>, seq: number): string {
  const canonical = JSON.stringify({
    seq,
    prev: prevHash,
    ts: rec.ts,
    tenant: rec.tenant_id,
    ws: rec.workspace_id,
    actor: rec.actor,
    role: rec.actor_role,
    action: rec.action,
    ot: rec.object_type,
    oid: rec.object_id,
    outcome: rec.outcome,
    ip: rec.ip,
  });
  return createHash('sha256').update(prevHash + canonical).digest('hex');
}

export const GENESIS_HASH = createHash('sha256').update('twincore-audit-genesis').digest('hex');

export function appendRecord(
  ledger: AuditRecord[],
  input: Omit<AuditRecord, 'hash' | 'prev_hash' | 'seq'>,
): AuditRecord {
  const seq = ledger.length + 1;
  const prev_hash = ledger.length ? ledger[ledger.length - 1].hash : GENESIS_HASH;
  const record: AuditRecord = { ...input, seq, prev_hash, hash: computeHash(prev_hash, input, seq) };
  ledger.push(record);
  return record;
}

export function verifyChain(ledger: AuditRecord[]): { ok: boolean; broken_at?: number; checked: number } {
  let prev = GENESIS_HASH;
  for (let i = 0; i < ledger.length; i++) {
    const r = ledger[i];
    const { hash: _h, prev_hash: _p, seq: _s, ...body } = r;
    const expect = computeHash(prev, body as Omit<AuditRecord, 'hash' | 'prev_hash' | 'seq'>, r.seq);
    if (r.prev_hash !== prev || r.hash !== expect) return { ok: false, broken_at: r.seq, checked: i };
    prev = r.hash;
  }
  return { ok: true, checked: ledger.length };
}

/** RFC5424-style syslog line for SIEM export (§13.6). */
export function toSyslog(r: AuditRecord): string {
  const pri = r.outcome === 'denied' ? '<132>' : '<134>'; // local0.warning / local0.info
  return `${pri}1 ${r.ts} twincore audit-svc ${r.seq} ${r.action} [audit@twincore tenant="${r.tenant_id}" ws="${r.workspace_id}" actor="${r.actor}" role="${r.actor_role}" object="${r.object_type}/${r.object_id}" outcome="${r.outcome}" ip="${r.ip}"] hash=${r.hash.slice(0, 16)}`;
}
