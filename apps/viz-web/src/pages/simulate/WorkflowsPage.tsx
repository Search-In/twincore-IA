/**
 * Workflow Orchestration (§10.5, FR-SIM-031, D1-2).
 * Shipped XState-style definitions rendered as read-only SVG state diagrams
 * (boxes + arrows + SLA labels — orchestration capabilities literally drawn),
 * plus a live instances table with platform-clock SLA countdowns and
 * event-validated advance actions ('workflow-update' channel).
 */

import { useCallback, useEffect, useState } from 'react';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ButtonDropdown from '@cloudscape-design/components/button-dropdown';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Flashbar, { type FlashbarProps } from '@cloudscape-design/components/flashbar';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import Link from '@cloudscape-design/components/link';
import Modal from '@cloudscape-design/components/modal';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table from '@cloudscape-design/components/table';
import { api } from '../../api/client';
import { liveBus, usePlatformClock } from '../../state/live';
import { useSelection } from '../../state/session';
import { fmtIst } from './simShared';

interface WorkflowStateDef {
  description: string;
  sla_minutes?: number;
  final?: boolean;
  on: Record<string, string>;
}

interface WorkflowDef {
  definition_id: string;
  name: string;
  description: string;
  initial: string;
  states: Record<string, WorkflowStateDef>;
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
  history: { ts: string; event: string; from: string; to: string; actor: string }[];
}

/** Linear state order for the diagram: walk from `initial` via first transition. */
function stateOrder(def: WorkflowDef): string[] {
  const order = [def.initial];
  const seen = new Set(order);
  let cursor = def.initial;
  while (true) {
    const next = Object.values(def.states[cursor]?.on ?? {})[0];
    if (!next || seen.has(next)) break;
    order.push(next);
    seen.add(next);
    cursor = next;
  }
  for (const s of Object.keys(def.states)) if (!seen.has(s)) order.push(s);
  return order;
}

function StateDiagram({ def }: { def: WorkflowDef }): JSX.Element {
  const order = stateOrder(def);
  const BW = 172;
  const BH = 66;
  const GAP = 92;
  const X0 = 12;
  const Y0 = 26;
  const width = X0 * 2 + order.length * BW + (order.length - 1) * GAP;
  return (
    <div style={{ overflowX: 'auto' }}>
      <svg width={width} height={132} role="img" aria-label={`${def.name} state diagram`} style={{ color: 'inherit' }}>
        <defs>
          <marker id={`arrow-${def.definition_id}`} markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
            <path d="M0,0 L8,4 L0,8 z" fill="#8d99a8" />
          </marker>
        </defs>
        {order.map((name, i) => {
          const sd = def.states[name];
          const x = X0 + i * (BW + GAP);
          const event = Object.keys(sd.on)[0];
          return (
            <g key={name}>
              <rect x={x} y={Y0} width={BW} height={BH} rx={8} fill="none" stroke={sd.final ? '#037f0c' : i === 0 ? '#0972d3' : '#8d99a8'} strokeWidth={1.6} />
              <text x={x + BW / 2} y={Y0 + 26} textAnchor="middle" fontSize={13} fontWeight={600} fill="currentColor">{name}</text>
              <text x={x + BW / 2} y={Y0 + 46} textAnchor="middle" fontSize={11} fill="#8d99a8">
                {sd.final ? 'final state' : sd.sla_minutes ? `SLA ${sd.sla_minutes.toLocaleString('en-IN')} min` : 'no SLA'}
              </text>
              {event ? (
                <>
                  <line x1={x + BW} y1={Y0 + BH / 2} x2={x + BW + GAP - 8} y2={Y0 + BH / 2} stroke="#8d99a8" strokeWidth={1.4} markerEnd={`url(#arrow-${def.definition_id})`} />
                  <text x={x + BW + GAP / 2} y={Y0 + BH / 2 - 8} textAnchor="middle" fontSize={10} className="twc-mono" fill="currentColor">{event}</text>
                </>
              ) : null}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export default function WorkflowsPage(): JSX.Element {
  const [defs, setDefs] = useState<WorkflowDef[]>([]);
  const [instances, setInstances] = useState<WorkflowInstance[]>([]);
  const [loading, setLoading] = useState(true);
  const [flash, setFlash] = useState<FlashbarProps.MessageDefinition[]>([]);
  const [startOpen, setStartOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fDef, setFDef] = useState('alert-response');
  const [fTitle, setFTitle] = useState('');
  const [fEntity, setFEntity] = useState('');
  const select = useSelection((s) => s.select);
  const { nowMs } = usePlatformClock();

  const notify = useCallback((type: 'error' | 'success', content: string): void => {
    const id = `${Date.now()}-${Math.random()}`;
    setFlash((f) => [...f, { id, type, content, dismissible: true, onDismiss: () => setFlash((g) => g.filter((m) => m.id !== id)) }]);
  }, []);

  const refresh = useCallback(async (): Promise<void> => {
    try {
      const [d, i] = await Promise.all([
        api.get<{ items: WorkflowDef[] }>('/api/v1/workflows/definitions'),
        api.get<{ items: WorkflowInstance[] }>('/api/v1/workflows/instances'),
      ]);
      setDefs(d.items);
      setInstances(i.items);
    } catch (e) {
      notify('error', e instanceof Error ? e.message : 'Failed to load workflows');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void refresh();
    const off = liveBus.on('workflow-update', (payload) => {
      const inst = payload as WorkflowInstance;
      setInstances((list) => {
        const idx = list.findIndex((x) => x.instance_id === inst.instance_id);
        if (idx === -1) return [inst, ...list];
        const next = [...list];
        next[idx] = inst;
        return next;
      });
    });
    return off;
  }, [refresh]);

  const defOf = useCallback((id: string): WorkflowDef | undefined => defs.find((d) => d.definition_id === id), [defs]);

  function slaCell(inst: WorkflowInstance): JSX.Element {
    if (inst.final) return <StatusIndicator type="success">complete</StatusIndicator>;
    if (!inst.sla_due_at || !inst.sla_minutes) return <Box color="text-body-secondary">no SLA</Box>;
    const remainingMin = (Date.parse(inst.sla_due_at) - nowMs) / 60_000;
    const label =
      Math.abs(remainingMin) >= 90
        ? `${(Math.abs(remainingMin) / 60).toLocaleString('en-IN', { maximumFractionDigits: 1 })} h`
        : `${Math.abs(Math.round(remainingMin)).toLocaleString('en-IN')} min`;
    if (remainingMin < 0) return <StatusIndicator type="error">overdue {label}</StatusIndicator>;
    if (remainingMin < inst.sla_minutes * 0.25) return <StatusIndicator type="warning">{label} left</StatusIndicator>;
    return <StatusIndicator type="in-progress">{label} left</StatusIndicator>;
  }

  async function advance(inst: WorkflowInstance, event: string): Promise<void> {
    try {
      const updated = await api.post<WorkflowInstance>(`/api/v1/workflows/instances/${inst.instance_id}/advance`, { event });
      setInstances((list) => list.map((x) => (x.instance_id === updated.instance_id ? updated : x)));
      notify('success', `${inst.instance_id}: ${event} → ${updated.state}`);
    } catch (e) {
      notify('error', e instanceof Error ? e.message : 'Advance failed');
    }
  }

  async function startInstance(): Promise<void> {
    setBusy(true);
    try {
      await api.post('/api/v1/workflows/instances', { definition_id: fDef, title: fTitle, entity_id: fEntity || undefined });
      notify('success', 'Workflow instance started');
      setStartOpen(false);
      setFTitle('');
      setFEntity('');
      await refresh();
    } catch (e) {
      notify('error', e instanceof Error ? e.message : 'Start failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Shipped orchestration workflows drawn as read-only state diagrams with per-state SLA timers; instances advance through validated events, audited and streamed live (FR-SIM-031)."
          actions={<Button variant="primary" onClick={() => setStartOpen(true)}>Start instance</Button>}
        >
          Workflow Orchestration
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Flashbar items={flash} />

        {defs.map((def) => (
          <Container
            key={def.definition_id}
            header={
              <Header variant="h2" description={def.description} counter={`(${Object.keys(def.states).length} states)`}>
                {def.name} <Box display="inline" fontSize="body-s" color="text-body-secondary">· {def.definition_id}</Box>
              </Header>
            }
          >
            <StateDiagram def={def} />
          </Container>
        ))}
        {!defs.length && !loading ? (
          <Container>
            <Box textAlign="center" color="text-body-secondary" padding="l">No workflow definitions registered.</Box>
          </Container>
        ) : null}

        <Table
          header={
            <Header
              variant="h2"
              counter={`(${instances.length})`}
              description="SLA countdowns derive from server-side platform-clock timestamps — never the browser clock"
            >
              Instances
            </Header>
          }
          items={instances}
          trackBy="instance_id"
          loading={loading}
          loadingText="Loading instances"
          columnDefinitions={[
            { id: 'id', header: 'Instance', cell: (i) => <span className="twc-mono">{i.instance_id}</span> },
            { id: 'def', header: 'Workflow', cell: (i) => defOf(i.definition_id)?.name ?? i.definition_id },
            { id: 'title', header: 'Title', cell: (i) => i.title },
            {
              id: 'entity', header: 'Entity',
              cell: (i) => (i.entity_id ? <Link onFollow={() => select(i.entity_id!)}>{i.entity_id}</Link> : '—'),
            },
            {
              id: 'state', header: 'State',
              cell: (i) => <Badge color={i.final ? 'green' : i.state === defOf(i.definition_id)?.initial ? 'red' : 'blue'}>{i.state}</Badge>,
            },
            { id: 'entered', header: 'State entered (IST)', cell: (i) => fmtIst(i.state_entered_at) },
            { id: 'sla', header: 'SLA countdown', cell: (i) => slaCell(i) },
            {
              id: 'advance', header: 'Advance',
              cell: (i) => {
                const events = Object.keys(defOf(i.definition_id)?.states[i.state]?.on ?? {});
                return (
                  <ButtonDropdown
                    disabled={!events.length}
                    expandToViewport
                    items={events.map((e) => ({ id: e, text: e }))}
                    onItemClick={({ detail }) => void advance(i, detail.id)}
                  >
                    {events.length ? 'Advance' : 'Final'}
                  </ButtonDropdown>
                );
              },
            },
          ]}
          empty={
            <Box textAlign="center" color="text-body-secondary" padding="l">
              <SpaceBetween size="xs">
                <Box>No workflow instances — start one against an alert or a scenario pipeline.</Box>
                <Button onClick={() => setStartOpen(true)}>Start instance</Button>
              </SpaceBetween>
            </Box>
          }
        />
      </SpaceBetween>

      <Modal
        visible={startOpen}
        onDismiss={() => setStartOpen(false)}
        header="Start workflow instance"
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" onClick={() => setStartOpen(false)}>Cancel</Button>
              <Button variant="primary" loading={busy} onClick={() => void startInstance()}>Start</Button>
            </SpaceBetween>
          </Box>
        }
      >
        <SpaceBetween size="m">
          <FormField label="Workflow definition">
            <Select
              selectedOption={{ value: fDef, label: defOf(fDef)?.name ?? fDef }}
              options={defs.map((d) => ({ value: d.definition_id, label: d.name }))}
              onChange={({ detail }) => setFDef(detail.selectedOption.value as string)}
            />
          </FormField>
          <FormField label="Title" description="What is this instance about?">
            <Input value={fTitle} onChange={({ detail }) => setFTitle(detail.value)} placeholder="e.g. RTG-07 gearbox vibration alert" />
          </FormField>
          <ColumnLayout columns={1}>
            <FormField label="Entity reference (optional)" description="Twin entity id this workflow acts on">
              <Input value={fEntity} onChange={({ detail }) => setFEntity(detail.value)} placeholder="twn-qc-05" />
            </FormField>
          </ColumnLayout>
        </SpaceBetween>
      </Modal>
    </ContentLayout>
  );
}
