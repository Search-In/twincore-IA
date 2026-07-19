/**
 * Simulate slice — shared view types and small presentational helpers.
 * §10 (D1-2): INV-1 badges (SIMULATED + assumption chips) used by every
 * measurement widget in Scenario Studio, Runs & Compare and reports.
 */

import Badge from '@cloudscape-design/components/badge';

// ---------- DTOs (mirror orchestrator-svc/src/sim.ts payloads) ----------

export interface KpiDef {
  key: string;
  label: string;
  unit: string;
  direction: 'lower_better' | 'higher_better';
}

export interface SchemaProp {
  type?: string;
  enum?: string[];
  minimum?: number;
  maximum?: number;
  default?: unknown;
  items?: { type?: string };
}

export interface ScenarioTypeDto {
  scenario_type_id: string;
  display_name: string;
  description: string;
  engine: 'simpy' | 'ts-des';
  parameter_schema: { properties?: Record<string, SchemaProp> };
  kpis: KpiDef[];
}

export interface ScenarioDto {
  scenario_id: string;
  scenario_type_id: string;
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  spatial_inputs?: Record<string, unknown>;
  assumption_ids: string[];
  seed: number;
  horizon_hours: number;
  tags: string[];
  created_at: string;
  updated_at: string;
}

export interface RunKpi {
  mean: number;
  ci95: [number, number];
  unit: string;
  derivation: { inputs: string[]; method: string; assumption_ids: string[] };
}

export interface RunDto {
  run_id: string;
  scenario_id: string;
  scenario_name?: string;
  scenario_type_id?: string;
  state: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  progress_pct: number;
  engine: 'simpy' | 'ts-des';
  replications?: number;
  seeds: number[];
  started_at?: string;
  finished_at?: string;
  kpis?: Record<string, RunKpi>;
  assumption_ids: string[];
  error?: string;
}

export interface AssumptionDto {
  assumption_id: string;
  statement: string;
  rationale: string;
  source_ref: string;
  owner: string;
  status: 'draft' | 'reviewed' | 'approved' | 'retired';
  linked_scenarios: string[];
  updated_at: string;
}

export interface CompareKpi {
  label: string;
  unit: string;
  direction: 'lower_better' | 'higher_better';
  a: { mean: number; ci95: [number, number] };
  b: { mean: number; ci95: [number, number] };
  delta: number;
  delta_pct: number | null;
  better: 'a' | 'b' | 'tie';
}

export interface CompareDto {
  a: RunDto;
  b: RunDto;
  kpis: Record<string, CompareKpi>;
  assumption_ids: string[];
  timeline_a: { t_h: number; event: string }[];
  timeline_b: { t_h: number; event: string }[];
  statement: string;
}

// ---------- helpers ----------

export function fmtIst(iso?: string): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
  });
}

export function fmtNum(n: number, precision = 2): string {
  return n.toLocaleString('en-IN', { maximumFractionDigits: precision });
}

export function paramSummary(params: Record<string, unknown>): string {
  return Object.entries(params)
    .map(([k, v]) => `${k}=${Array.isArray(v) ? `[${v.length}]` : String(v)}`)
    .join(' · ');
}

export function EngineBadge({ engine }: { engine: 'simpy' | 'ts-des' }): JSX.Element {
  return <Badge color={engine === 'simpy' ? 'blue' : 'grey'}>{engine}</Badge>;
}

export function SimulatedBadge(): JSX.Element {
  return <Badge color="severity-medium">SIMULATED</Badge>;
}

export function AssumptionChips({ ids }: { ids: string[] }): JSX.Element {
  if (!ids.length) return <Badge color="grey">no assumptions</Badge>;
  return (
    <>
      {ids.map((id) => (
        <Badge key={id} color="grey">{id}</Badge>
      ))}
    </>
  );
}

export const STATUS_BADGE: Record<AssumptionDto['status'], 'grey' | 'blue' | 'green' | 'red'> = {
  draft: 'grey',
  reviewed: 'blue',
  approved: 'green',
  retired: 'red',
};
