/**
 * Runs & Compare (§10.2–10.3, FR-SIM-010/020, D1-2).
 * Live run table (progress streamed on 'sim-progress'), select exactly two
 * completed runs for a side-by-side KPI comparison with 95% CIs, grouped-bar
 * SVGs, timeline extracts, and a print-friendly Scenario Report that embeds
 * the assumptions register extract and the DATA_MODE statement on every page.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import ExpandableSection from '@cloudscape-design/components/expandable-section';
import Flashbar, { type FlashbarProps } from '@cloudscape-design/components/flashbar';
import Header from '@cloudscape-design/components/header';
import Icon from '@cloudscape-design/components/icon';
import Modal from '@cloudscape-design/components/modal';
import ProgressBar from '@cloudscape-design/components/progress-bar';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table from '@cloudscape-design/components/table';
import { useNavigate } from 'react-router-dom';
import { api } from '../../api/client';
import { liveBus, usePlatformClock } from '../../state/live';
import {
  AssumptionChips, EngineBadge, SimulatedBadge, fmtIst, fmtNum, paramSummary,
  type AssumptionDto, type CompareDto, type RunDto, type ScenarioDto,
} from './simShared';

const STATE_INDICATOR: Record<RunDto['state'], 'pending' | 'in-progress' | 'success' | 'error' | 'stopped'> = {
  queued: 'pending', running: 'in-progress', completed: 'success', failed: 'error', cancelled: 'stopped',
};

const PRINT_CSS = `
@media print {
  body * { visibility: hidden !important; }
  .twc-report, .twc-report * { visibility: visible !important; }
  .twc-report { position: absolute !important; left: 0; top: 0; width: 100%; background: #fff !important; color: #000 !important; }
  .twc-report table { page-break-inside: auto; }
  .twc-report-footer { position: fixed; bottom: 0; left: 0; right: 0; visibility: visible !important; background: #fff !important; color: #000 !important; }
}
.twc-report table { border-collapse: collapse; width: 100%; }
.twc-report th, .twc-report td { border: 1px solid #aab7b8; padding: 4px 8px; text-align: left; font-size: 12px; }
`;

function KpiBars({ label, unit, a, b }: { label: string; unit: string; a: { mean: number; ci95: [number, number] }; b: { mean: number; ci95: [number, number] } }): JSX.Element {
  const max = Math.max(a.ci95[1], b.ci95[1], 1e-9) * 1.12;
  const W = 240;
  const x = (v: number): number => Math.max(0, (v / max) * (W - 60));
  const bar = (v: { mean: number; ci95: [number, number] }, y: number, color: string, tag: string): JSX.Element => (
    <g>
      <rect x={30} y={y} width={x(v.mean)} height={14} fill={color} rx={2} />
      <line x1={30 + x(v.ci95[0])} x2={30 + x(v.ci95[1])} y1={y + 7} y2={y + 7} stroke="currentColor" strokeWidth={1.5} />
      <line x1={30 + x(v.ci95[0])} x2={30 + x(v.ci95[0])} y1={y + 3} y2={y + 11} stroke="currentColor" strokeWidth={1.5} />
      <line x1={30 + x(v.ci95[1])} x2={30 + x(v.ci95[1])} y1={y + 3} y2={y + 11} stroke="currentColor" strokeWidth={1.5} />
      <text x={4} y={y + 11} fontSize={11} fill="currentColor">{tag}</text>
      <text x={34 + x(v.ci95[1])} y={y + 11} fontSize={11} fill="currentColor">{fmtNum(v.mean)}</text>
    </g>
  );
  return (
    <div>
      <Box fontSize="body-s" fontWeight="bold">{label} ({unit})</Box>
      <svg width={W} height={52} role="img" aria-label={`${label} comparison`}>
        {bar(a, 6, '#0972d3', 'A')}
        {bar(b, 28, '#ff9900', 'B')}
      </svg>
    </div>
  );
}

export default function RunsPage(): JSX.Element {
  const [runs, setRuns] = useState<RunDto[]>([]);
  const [scenarios, setScenarios] = useState<ScenarioDto[]>([]);
  const [assumptions, setAssumptions] = useState<AssumptionDto[]>([]);
  const [selected, setSelected] = useState<RunDto[]>([]);
  const [compare, setCompare] = useState<CompareDto | null>(null);
  const [compareLoading, setCompareLoading] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [flash, setFlash] = useState<FlashbarProps.MessageDefinition[]>([]);
  const navigate = useNavigate();
  const { nowMs } = usePlatformClock();

  const notify = useCallback((type: 'error' | 'success', content: string): void => {
    const id = `${Date.now()}-${Math.random()}`;
    setFlash((f) => [...f, { id, type, content, dismissible: true, onDismiss: () => setFlash((g) => g.filter((m) => m.id !== id)) }]);
  }, []);

  const refresh = useCallback(async (): Promise<void> => {
    try {
      const [r, s, a] = await Promise.all([
        api.get<{ items: RunDto[] }>('/api/v1/sim/runs'),
        api.get<{ items: ScenarioDto[] }>('/api/v1/sim/scenarios'),
        api.get<{ items: AssumptionDto[] }>('/api/v1/sim/assumptions'),
      ]);
      setRuns(r.items);
      setScenarios(s.items);
      setAssumptions(a.items);
    } catch (e) {
      notify('error', e instanceof Error ? e.message : 'Failed to load runs');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void refresh();
    const off = liveBus.on('sim-progress', (payload) => {
      const p = payload as { run_id: string; progress_pct: number; state: RunDto['state']; engine: RunDto['engine'] };
      setRuns((rs) => rs.map((r) => (r.run_id === p.run_id ? { ...r, progress_pct: p.progress_pct, state: p.state, engine: p.engine } : r)));
      if (p.state === 'completed' || p.state === 'failed') void refresh();
    });
    return off;
  }, [refresh]);

  // Compare when exactly two completed runs are selected (FR-SIM-020).
  useEffect(() => {
    const [a, b] = selected;
    if (selected.length === 2 && a.state === 'completed' && b.state === 'completed') {
      setCompareLoading(true);
      api.get<CompareDto>(`/api/v1/sim/compare?a=${a.run_id}&b=${b.run_id}`)
        .then(setCompare)
        .catch((e) => notify('error', e instanceof Error ? e.message : 'Compare failed'))
        .finally(() => setCompareLoading(false));
    } else {
      setCompare(null);
    }
  }, [selected, notify]);

  const scenarioOf = useCallback((id: string): ScenarioDto | undefined => scenarios.find((s) => s.scenario_id === id), [scenarios]);
  const compareRows = useMemo(() => (compare ? Object.entries(compare.kpis) : []), [compare]);
  const reportAssumptions = useMemo(
    () => (compare ? assumptions.filter((a) => compare.assumption_ids.includes(a.assumption_id)) : []),
    [compare, assumptions],
  );

  const deltaCell = (row: (typeof compareRows)[number][1]): JSX.Element => {
    if (row.better === 'tie') return <Box color="text-body-secondary">±0</Box>;
    const improved = row.better === 'b';
    const arrow = row.delta > 0 ? 'caret-up-filled' : 'caret-down-filled';
    return (
      <Box color={improved ? 'text-status-success' : 'text-status-error'}>
        <Icon name={arrow} size="small" /> {row.delta > 0 ? '+' : ''}{fmtNum(row.delta)} {row.unit}
        {row.delta_pct !== null ? ` (${row.delta_pct > 0 ? '+' : ''}${fmtNum(row.delta_pct, 1)}%)` : ''}{' '}
        <Box display="inline" fontSize="body-s" color="text-body-secondary">
          {improved ? 'B better' : 'A better'}
        </Box>
      </Box>
    );
  };

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Every run executes n seeded replications and streams progress live; select exactly two completed runs for a KPI comparison with 95% confidence intervals. All results are SIMULATED under stated assumptions."
          actions={<Button variant="primary" onClick={() => navigate('/simulate')}>Scenario Studio</Button>}
        >
          Runs & Compare
        </Header>
      }
    >
      <style>{PRINT_CSS}</style>
      <SpaceBetween size="l">
        <Flashbar items={flash} />

        <Table
          header={
            <Header
              variant="h2"
              counter={`(${runs.length})`}
              description="Progress streams on the 'sim-progress' channel; engine badge shows simpy (sim-svc) vs ts-des (in-process) execution"
              actions={
                <SpaceBetween direction="horizontal" size="xs">
                  <Badge color="severity-medium">DATA_MODE: SIMULATED</Badge>
                  <Button
                    disabled={!compare}
                    variant="primary"
                    onClick={() => setReportOpen(true)}
                  >
                    Scenario Report
                  </Button>
                </SpaceBetween>
              }
            >
              Simulation runs
            </Header>
          }
          items={runs}
          trackBy="run_id"
          loading={loading}
          loadingText="Loading runs"
          selectionType="multi"
          selectedItems={selected}
          onSelectionChange={({ detail }) => setSelected((detail.selectedItems as RunDto[]).slice(-2))}
          columnDefinitions={[
            { id: 'id', header: 'Run', cell: (r) => <span className="twc-mono">{r.run_id}</span> },
            { id: 'scenario', header: 'Scenario', cell: (r) => r.scenario_name ?? r.scenario_id },
            { id: 'engine', header: 'Engine', cell: (r) => <EngineBadge engine={r.engine} /> },
            {
              id: 'state', header: 'State',
              cell: (r) => <StatusIndicator type={STATE_INDICATOR[r.state]}>{r.state}{r.error ? ` — ${r.error}` : ''}</StatusIndicator>,
            },
            {
              id: 'progress', header: 'Progress',
              cell: (r) => <ProgressBar value={r.progress_pct} variant="standalone" description={r.state === 'running' ? 'replications executing' : undefined} />,
              minWidth: 180,
            },
            { id: 'reps', header: 'Replications', cell: (r) => r.seeds.length },
            { id: 'started', header: 'Started (IST)', cell: (r) => fmtIst(r.started_at) },
            {
              id: 'kpis', header: 'KPIs',
              cell: (r) =>
                r.kpis
                  ? `${Object.keys(r.kpis).length} KPIs · ${Object.entries(r.kpis).slice(0, 1).map(([k, v]) => `${k}=${fmtNum(v.mean)} ${v.unit}`).join('')}`
                  : '—',
            },
          ]}
          empty={
            <Box textAlign="center" color="text-body-secondary" padding="l">
              <SpaceBetween size="xs">
                <Box>No runs yet — start one from Scenario Studio to see live replication progress here.</Box>
                <Button onClick={() => navigate('/simulate')}>Open Scenario Studio</Button>
              </SpaceBetween>
            </Box>
          }
        />

        {selected.length === 2 && (selected[0].state !== 'completed' || selected[1].state !== 'completed') ? (
          <Container>
            <StatusIndicator type="pending">Both selected runs must be completed before comparison.</StatusIndicator>
          </Container>
        ) : null}

        {compareLoading ? (
          <Container>
            <StatusIndicator type="loading">Computing comparison…</StatusIndicator>
          </Container>
        ) : null}

        {compare ? (
          <Container
            header={
              <Header
                variant="h2"
                description={`A = ${compare.a.scenario_name} (${compare.a.run_id}) · B = ${compare.b.scenario_name} (${compare.b.run_id}) — deltas coloured by each KPI's better-direction`}
                actions={
                  <SpaceBetween direction="horizontal" size="xs">
                    <SimulatedBadge />
                    <Button variant="primary" onClick={() => setReportOpen(true)}>Scenario Report</Button>
                  </SpaceBetween>
                }
              >
                Comparison
              </Header>
            }
          >
            <SpaceBetween size="l">
              <Table
                variant="embedded"
                items={compareRows}
                trackBy={([k]) => k}
                columnDefinitions={[
                  { id: 'kpi', header: 'KPI', cell: ([, row]) => <Box fontWeight="bold">{row.label}</Box> },
                  {
                    id: 'a', header: `A — ${compare.a.scenario_name}`,
                    cell: ([, row]) => `${fmtNum(row.a.mean)} ${row.unit} (CI ${fmtNum(row.a.ci95[0])}–${fmtNum(row.a.ci95[1])})`,
                  },
                  {
                    id: 'b', header: `B — ${compare.b.scenario_name}`,
                    cell: ([, row]) => `${fmtNum(row.b.mean)} ${row.unit} (CI ${fmtNum(row.b.ci95[0])}–${fmtNum(row.b.ci95[1])})`,
                  },
                  { id: 'delta', header: 'Δ (B − A)', cell: ([, row]) => deltaCell(row) },
                  { id: 'dir', header: 'Direction', cell: ([, row]) => (row.direction === 'lower_better' ? 'lower is better' : 'higher is better') },
                ]}
                empty={<Box padding="l">No shared KPIs between the two runs (different scenario types).</Box>}
              />

              <ColumnLayout columns={Math.min(4, Math.max(1, compareRows.length))}>
                {compareRows.map(([k, row]) => (
                  <KpiBars key={k} label={row.label} unit={row.unit} a={row.a} b={row.b} />
                ))}
              </ColumnLayout>

              <Box>
                <Box variant="awsui-key-label">Assumptions in effect (union of both runs)</Box>
                <AssumptionChips ids={compare.assumption_ids} />{' '}
                <Button variant="inline-link" onClick={() => navigate('/simulate/assumptions')}>Open register</Button>
              </Box>

              <ExpandableSection headerText="Run timelines (first replication)" variant="container">
                <ColumnLayout columns={2}>
                  {[{ tag: 'A', run: compare.a, tl: compare.timeline_a }, { tag: 'B', run: compare.b, tl: compare.timeline_b }].map(({ tag, run, tl }) => (
                    <div key={tag}>
                      <Box variant="awsui-key-label">{tag} — {run.scenario_name}</Box>
                      <pre className="twc-mono" style={{ maxHeight: 280, overflow: 'auto', fontSize: 12 }}>
                        {tl.length ? tl.map((e) => `t+${String(e.t_h.toFixed(1)).padStart(6)} h  ${e.event}`).join('\n') : 'No timeline events recorded.'}
                      </pre>
                    </div>
                  ))}
                </ColumnLayout>
              </ExpandableSection>

              <Box color="text-body-secondary" fontSize="body-s">{compare.statement}</Box>
            </SpaceBetween>
          </Container>
        ) : (
          <Container>
            <Box textAlign="center" color="text-body-secondary" padding="l">
              Select exactly two completed runs above to compare KPI means with 95% confidence intervals (FR-SIM-020).
            </Box>
          </Container>
        )}
      </SpaceBetween>

      <Modal
        visible={reportOpen && !!compare}
        size="max"
        onDismiss={() => setReportOpen(false)}
        header="Scenario Report — print preview"
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" onClick={() => setReportOpen(false)}>Close</Button>
              <Button variant="primary" iconName="download" onClick={() => window.print()}>Print / Save as PDF</Button>
            </SpaceBetween>
          </Box>
        }
      >
        {compare ? (
          <div className="twc-report" style={{ padding: 8, paddingBottom: 48 }}>
            <h2 style={{ marginBottom: 4 }}>IA TwinCore — Scenario Report</h2>
            <p style={{ fontSize: 12 }}>
              Workspace: Sagarpur Port (fictional demo workspace) · Generated {new Date(nowMs).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: false })} IST ·
              DATA_MODE: SIMULATED · Engines: A={compare.a.engine}, B={compare.b.engine}
            </p>

            <h3>Runs</h3>
            <table>
              <thead>
                <tr><th>Slot</th><th>Scenario</th><th>Run</th><th>Engine</th><th>Replications</th><th>Seed</th><th>Horizon</th><th>Parameters</th></tr>
              </thead>
              <tbody>
                {[{ tag: 'A', run: compare.a }, { tag: 'B', run: compare.b }].map(({ tag, run }) => {
                  const scn = scenarioOf(run.scenario_id);
                  return (
                    <tr key={tag}>
                      <td>{tag}</td>
                      <td>{run.scenario_name}</td>
                      <td>{run.run_id}</td>
                      <td>{run.engine}</td>
                      <td>{run.seeds.length}</td>
                      <td>{scn?.seed ?? '—'}</td>
                      <td>{scn ? `${scn.horizon_hours} h` : '—'}</td>
                      <td>{scn ? paramSummary(scn.parameters) : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            <h3>KPI comparison (mean ± 95% CI across replications)</h3>
            <table>
              <thead>
                <tr><th>KPI</th><th>Unit</th><th>A mean (CI)</th><th>B mean (CI)</th><th>Δ (B − A)</th><th>Direction</th><th>Better</th></tr>
              </thead>
              <tbody>
                {compareRows.map(([k, row]) => (
                  <tr key={k}>
                    <td>{row.label}</td>
                    <td>{row.unit}</td>
                    <td>{fmtNum(row.a.mean)} ({fmtNum(row.a.ci95[0])}–{fmtNum(row.a.ci95[1])})</td>
                    <td>{fmtNum(row.b.mean)} ({fmtNum(row.b.ci95[0])}–{fmtNum(row.b.ci95[1])})</td>
                    <td>{row.delta > 0 ? '+' : ''}{fmtNum(row.delta)}{row.delta_pct !== null ? ` (${row.delta_pct > 0 ? '+' : ''}${fmtNum(row.delta_pct, 1)}%)` : ''}</td>
                    <td>{row.direction === 'lower_better' ? 'lower is better' : 'higher is better'}</td>
                    <td>{row.better === 'tie' ? 'tie' : row.better.toUpperCase()}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <h3>Assumptions register extract (FR-SIM-040)</h3>
            <table>
              <thead>
                <tr><th>Id</th><th>Statement</th><th>Rationale</th><th>Source</th><th>Owner</th><th>Status</th></tr>
              </thead>
              <tbody>
                {reportAssumptions.map((a) => (
                  <tr key={a.assumption_id}>
                    <td>{a.assumption_id}</td>
                    <td>{a.statement}</td>
                    <td>{a.rationale}</td>
                    <td>{a.source_ref}</td>
                    <td>{a.owner}</td>
                    <td>{a.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <h3>Timeline extract (first replication)</h3>
            {[{ tag: 'A', run: compare.a, tl: compare.timeline_a }, { tag: 'B', run: compare.b, tl: compare.timeline_b }].map(({ tag, run, tl }) => (
              <div key={tag}>
                <p style={{ fontSize: 12, fontWeight: 600, margin: '6px 0 2px' }}>{tag} — {run.scenario_name}</p>
                <pre className="twc-mono" style={{ fontSize: 11, whiteSpace: 'pre-wrap' }}>
                  {tl.slice(0, 30).map((e) => `t+${e.t_h.toFixed(1)} h  ${e.event}`).join('\n') || 'No timeline events recorded.'}
                </pre>
              </div>
            ))}

            <div className="twc-report-footer" style={{ borderTop: '1px solid #aab7b8', padding: '6px 8px', fontSize: 11 }}>
              Simulated results under stated assumptions — IA TwinCore. DATA_MODE: SIMULATED (no live or recorded measurements are represented in this report; FR-SIM-020).
            </div>
          </div>
        ) : null}
      </Modal>
    </ContentLayout>
  );
}
