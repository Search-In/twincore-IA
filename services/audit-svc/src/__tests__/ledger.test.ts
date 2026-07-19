import { describe, expect, it } from 'vitest';
import type { AuditRecord } from '@twincore/shared';
import { appendRecord, toSyslog, verifyChain } from '../ledger.js';

const base = {
  ts: '2026-07-19T10:00:00.000Z',
  tenant_id: 'intelligent-assist',
  workspace_id: 'sagarpur-port',
  actor: 'priya.operator',
  actor_role: 'operator',
  action: 'entity.update',
  object_type: 'entity',
  object_id: 'twn-qc-05',
  ip: '127.0.0.1',
  outcome: 'success' as const,
};

describe('hash-chained audit ledger (FR-SEC-030)', () => {
  it('appends a verifiable chain', () => {
    const ledger: AuditRecord[] = [];
    for (let i = 0; i < 5; i++) appendRecord(ledger, { ...base, object_id: `obj-${i}` });
    const res = verifyChain(ledger);
    expect(res.ok).toBe(true);
    expect(res.checked).toBe(5);
  });
  it('detects tampering at the exact record', () => {
    const ledger: AuditRecord[] = [];
    for (let i = 0; i < 5; i++) appendRecord(ledger, { ...base, object_id: `obj-${i}` });
    ledger[2].actor = 'attacker';
    const res = verifyChain(ledger);
    expect(res.ok).toBe(false);
    expect(res.broken_at).toBe(3);
  });
  it('emits RFC5424-shaped syslog lines', () => {
    const ledger: AuditRecord[] = [];
    const rec = appendRecord(ledger, base);
    const line = toSyslog(rec);
    expect(line).toMatch(/^<13[24]>1 /);
    expect(line).toContain('actor="priya.operator"');
    expect(line).toContain('outcome="success"');
  });
});
