/**
 * Alerts console — §11 FR-RUL-001/002/004 (D1-2 workflow, D1-4 audit feed).
 * Severity summary tiles, live alert queue (WS channel 'alerts') with lifecycle
 * actions, rule management with per-kind editors, and the notification fan-out
 * panel. Every action on this page emits an audit event (FR-RUL-004).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import CloudscapeAlert from '@cloudscape-design/components/alert';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ButtonDropdown from '@cloudscape-design/components/button-dropdown';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Flashbar from '@cloudscape-design/components/flashbar';
import type { FlashbarProps } from '@cloudscape-design/components/flashbar';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import Link from '@cloudscape-design/components/link';
import Modal from '@cloudscape-design/components/modal';
import PropertyFilter from '@cloudscape-design/components/property-filter';
import type { PropertyFilterProps } from '@cloudscape-design/components/property-filter';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table from '@cloudscape-design/components/table';
import Tabs from '@cloudscape-design/components/tabs';
import Textarea from '@cloudscape-design/components/textarea';
import Toggle from '@cloudscape-design/components/toggle';
import { useNavigate } from 'react-router-dom';
import { api } from '../../api/client';
import { liveBus } from '../../state/live';
import { useSelection } from '../../state/session';

// ---------- view types ----------

type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info';
type AlertState = 'raised' | 'acked' | 'assigned' | 'resolved';

interface AlertItem {
  alert_id: string;
  rule_id?: string;
  entity_id: string;
  severity: Severity;
  state: AlertState;
  title: string;
  detail: string;
  raised_at: string;
  acked_at?: string;
  assigned_to?: string;
  resolved_at?: string;
  notes: { ts: string; author: string; text: string }[];
  data_mode: string;
}

interface RuleItem {
  rule_id: string;
  name: string;
  kind: 'threshold' | 'rate_of_change' | 'spatial' | 'temporal' | 'composite';
  enabled: boolean;
  severity: Severity;
  target: { entity_ids?: string[]; type_ids?: string[]; channel?: string };
  config: Record<string, unknown>;
  updated_at: string;
}

interface RulesResponse {
  total: number;
  items: RuleItem[];
  engine: { evaluation_interval_s: number; last_run_at: string | null; evaluations: number; active_conditions: number };
}

interface Summary {
  open_total: number;
  by_severity: Record<Severity, number>;
  by_state: Record<AlertState, number>;
}

const SEVERITIES: Severity[] = ['critical', 'high', 'medium', 'low', 'info'];
const SEV_COLOR: Record<Severity, 'severity-critical' | 'severity-high' | 'severity-medium' | 'severity-low' | 'severity-neutral'> = {
  critical: 'severity-critical', high: 'severity-high', medium: 'severity-medium', low: 'severity-low', info: 'severity-neutral',
};
const STATE_INDICATOR: Record<AlertState, 'warning' | 'in-progress' | 'pending' | 'success'> = {
  raised: 'warning', acked: 'in-progress', assigned: 'pending', resolved: 'success',
};
const KIND_COLOR: Record<RuleItem['kind'], 'blue' | 'green' | 'grey' | 'severity-neutral'> = {
  threshold: 'blue', spatial: 'green', temporal: 'grey', composite: 'severity-neutral', rate_of_change: 'grey',
};

const DEMO_ASSIGNEES = ['priya.operator', 'ravi.engineer', 'meera.wsadmin', 'arjun.analyst', 'asha.platform'];
const CHANNEL_OPTIONS = ['wind_speed', 'visibility', 'water_level', 'current_speed', 'queue_len', 'txn_per_hr', 'avg_speed', 'flow', 'los_class', 'alarm_active', 'occupancy', 'utilization', 'sog'];
const TYPE_OPTIONS = ['port.MetStation', 'port.TideStation', 'port.GateLane', 'port.Corridor', 'port.QuayCrane', 'port.Berth', 'port.YardBlock', 'port.Vessel'];
const EMPTY_QUERY: PropertyFilterProps.Query = { tokens: [], operation: 'and' };

function ist(iso?: string): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
}

interface RuleForm {
  rule_id?: string;
  kind: RuleItem['kind'];
  name: string;
  severity: Severity;
  type_id: string;
  channel: string;
  gte: string;
  lte: string;
  hysteresis: string;
  pair_distance_m: string;
  no_data_min: string;
}

const BLANK_FORM: RuleForm = { kind: 'threshold', name: '', severity: 'medium', type_id: TYPE_OPTIONS[0], channel: CHANNEL_OPTIONS[0], gte: '', lte: '', hysteresis: '0', pair_distance_m: '250', no_data_min: '5' };

export default function AlertsPage(): JSX.Element {
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [rules, setRules] = useState<RuleItem[]>([]);
  const [engineInfo, setEngineInfo] = useState<RulesResponse['engine'] | null>(null);
  const [entityNames, setEntityNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [messages, setMessages] = useState<FlashbarProps.MessageDefinition[]>([]);
  const [query, setQuery] = useState<PropertyFilterProps.Query>(EMPTY_QUERY);
  const [sevFilter, setSevFilter] = useState<Severity | null>(null);
  const [flashIds, setFlashIds] = useState<Set<string>>(new Set());
  const [assignFor, setAssignFor] = useState<AlertItem | null>(null);
  const [assignee, setAssignee] = useState(DEMO_ASSIGNEES[0]);
  const [assignNote, setAssignNote] = useState('');
  const [resolveFor, setResolveFor] = useState<AlertItem | null>(null);
  const [resolveNote, setResolveNote] = useState('');
  const [resolveErr, setResolveErr] = useState('');
  const [ruleForm, setRuleForm] = useState<RuleForm | null>(null);
  const [ruleErr, setRuleErr] = useState('');
  const [busy, setBusy] = useState(false);
  const select = useSelection((s) => s.select);
  const navigate = useNavigate();
  const msgSeq = useRef(0);

  const addFlash = useCallback((type: 'success' | 'error', content: string): void => {
    const id = `m${msgSeq.current++}`;
    setMessages((prev) => [
      { type, content, dismissible: true, id, onDismiss: () => setMessages((m) => m.filter((x) => x.id !== id)) },
      ...prev.slice(0, 3),
    ]);
  }, []);

  const refreshAlerts = useCallback((): void => {
    api.get<{ items: AlertItem[] }>('/api/v1/alerts?limit=300').then((r) => setAlerts(r.items)).catch((e: Error) => addFlash('error', e.message));
    api.get<Summary>('/api/v1/alerts/summary').then(setSummary).catch(() => undefined);
  }, [addFlash]);

  const refreshRules = useCallback((): void => {
    api.get<RulesResponse>('/api/v1/rules').then((r) => {
      setRules(r.items);
      setEngineInfo(r.engine);
    }).catch((e: Error) => addFlash('error', e.message));
  }, [addFlash]);

  useEffect(() => {
    Promise.allSettled([
      api.get<{ items: AlertItem[] }>('/api/v1/alerts?limit=300').then((r) => setAlerts(r.items)),
      api.get<Summary>('/api/v1/alerts/summary').then(setSummary),
      api.get<RulesResponse>('/api/v1/rules').then((r) => { setRules(r.items); setEngineInfo(r.engine); }),
      api.get<{ items: { entity_id: string; display_name: string }[] }>('/api/v1/entities?limit=1200').then((r) => {
        setEntityNames(Object.fromEntries(r.items.map((e) => [e.entity_id, e.display_name])));
      }),
    ]).then(() => setLoading(false));
  }, []);

  // Live queue: raised alerts prepend with a subtle flash; updates replace in place.
  useEffect(() => {
    const off = liveBus.on('alerts', (payload) => {
      const p = payload as { kind: 'raised' | 'updated' | 'resolved'; alert: AlertItem };
      if (!p?.alert) return;
      setAlerts((prev) => {
        const rest = prev.filter((a) => a.alert_id !== p.alert.alert_id);
        return p.kind === 'raised' ? [p.alert, ...rest] : prev.map((a) => (a.alert_id === p.alert.alert_id ? p.alert : a));
      });
      if (p.kind === 'raised') {
        setFlashIds((prev) => new Set(prev).add(p.alert.alert_id));
        setTimeout(() => setFlashIds((prev) => { const n = new Set(prev); n.delete(p.alert.alert_id); return n; }), 2600);
      }
      api.get<Summary>('/api/v1/alerts/summary').then(setSummary).catch(() => undefined);
    });
    return off;
  }, []);

  const run = useCallback(async (fn: () => Promise<unknown>, ok?: string): Promise<void> => {
    setBusy(true);
    try {
      await fn();
      if (ok) addFlash('success', ok);
    } catch (e) {
      addFlash('error', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, [addFlash]);

  const applyAlert = useCallback((a: AlertItem): void => {
    setAlerts((prev) => prev.map((x) => (x.alert_id === a.alert_id ? a : x)));
    api.get<Summary>('/api/v1/alerts/summary').then(setSummary).catch(() => undefined);
  }, []);

  // ---------- filtering ----------
  const filtered = useMemo(() => {
    let list = alerts;
    if (sevFilter) list = list.filter((a) => a.severity === sevFilter);
    for (const t of query.tokens) {
      const v = String(t.value ?? '').toLowerCase();
      if (!v) continue;
      if (t.propertyKey === 'severity') list = list.filter((a) => a.severity === v);
      else if (t.propertyKey === 'state') list = list.filter((a) => (v === 'open' ? a.state !== 'resolved' : a.state === v));
      else if (t.propertyKey === 'rule') list = list.filter((a) => a.rule_id === t.value);
      else if (t.propertyKey === 'entity') list = list.filter((a) => a.entity_id === t.value);
      else list = list.filter((a) => `${a.title} ${a.detail} ${a.entity_id}`.toLowerCase().includes(v));
    }
    return list;
  }, [alerts, sevFilter, query]);

  const ruleName = useCallback((id?: string): string => rules.find((r) => r.rule_id === id)?.name ?? id ?? '—', [rules]);

  // ---------- rule form ----------
  const openRuleForm = (kind: RuleItem['kind'], rule?: RuleItem): void => {
    setRuleErr('');
    if (!rule) {
      setRuleForm({ ...BLANK_FORM, kind });
      return;
    }
    const cfg = rule.config as { gte?: number; lte?: number; hysteresis?: number; pair_distance_m?: number; no_data_min?: number };
    setRuleForm({
      rule_id: rule.rule_id,
      kind: rule.kind,
      name: rule.name,
      severity: rule.severity,
      type_id: rule.target.type_ids?.[0] ?? TYPE_OPTIONS[0],
      channel: rule.target.channel ?? CHANNEL_OPTIONS[0],
      gte: cfg.gte !== undefined ? String(cfg.gte) : '',
      lte: cfg.lte !== undefined ? String(cfg.lte) : '',
      hysteresis: String(cfg.hysteresis ?? 0),
      pair_distance_m: String(cfg.pair_distance_m ?? 250),
      no_data_min: String(cfg.no_data_min ?? 5),
    });
  };

  const submitRule = (): void => {
    if (!ruleForm) return;
    const f = ruleForm;
    if (!f.name.trim()) return setRuleErr('Rule name is required.');
    const num = (s: string): number | undefined => (s.trim() === '' ? undefined : Number(s));
    let target: RuleItem['target'] = { type_ids: [f.type_id] };
    let config: Record<string, unknown> = {};
    if (f.kind === 'threshold') {
      const gte = num(f.gte);
      const lte = num(f.lte);
      const hysteresis = num(f.hysteresis) ?? 0;
      if ((gte === undefined && lte === undefined) || Number.isNaN(gte ?? 0) || Number.isNaN(lte ?? 0)) return setRuleErr('Provide a numeric ≥ and/or ≤ bound.');
      if (Number.isNaN(hysteresis) || hysteresis < 0) return setRuleErr('Hysteresis must be a number ≥ 0.');
      target = { type_ids: [f.type_id], channel: f.channel };
      config = { gte, lte, hysteresis };
    } else if (f.kind === 'spatial') {
      const d = num(f.pair_distance_m);
      if (d === undefined || Number.isNaN(d) || d <= 0) return setRuleErr('Pair distance must be a number > 0 m.');
      target = { type_ids: ['port.Vessel'] };
      config = { pair_distance_m: d, within_layer: 'channel' };
    } else if (f.kind === 'temporal') {
      const m = num(f.no_data_min);
      if (m === undefined || Number.isNaN(m) || m < 1) return setRuleErr('Silence window must be ≥ 1 minute.');
      target = { type_ids: [f.type_id], channel: f.channel };
      config = { no_data_min: m, flip_data_mode: 'CACHED' };
    }
    const body = { name: f.name.trim(), kind: f.kind, severity: f.severity, target, config };
    void run(async () => {
      if (f.rule_id) await api.patch(`/api/v1/rules/${f.rule_id}`, body);
      else await api.post('/api/v1/rules', body);
      setRuleForm(null);
      refreshRules();
    }, f.rule_id ? `Rule updated — ${f.name}` : `Rule created — ${f.name}`);
  };

  const targetSummary = (r: RuleItem): string => {
    const who = r.target.entity_ids?.length ? `${r.target.entity_ids.length} entities` : (r.target.type_ids ?? []).join(', ');
    return r.target.channel ? `${who} · ${r.target.channel}` : who || '—';
  };

  const configSummary = (r: RuleItem): string => {
    const c = r.config as { gte?: number; lte?: number; hysteresis?: number; pair_distance_m?: number; no_data_min?: number; op?: string; rules?: string[] };
    if (r.kind === 'threshold') {
      const parts = [c.gte !== undefined ? `≥ ${c.gte}` : '', c.lte !== undefined ? `≤ ${c.lte}` : ''].filter(Boolean).join(', ');
      return `${parts} (hys ${c.hysteresis ?? 0})`;
    }
    if (r.kind === 'spatial') return `pair < ${c.pair_distance_m ?? 250} m in channel`;
    if (r.kind === 'temporal') return `${c.no_data_min ?? 5} min silence → CACHED`;
    if (r.kind === 'composite') return `${c.op ?? 'all'} of ${(c.rules ?? []).length} sub-rules`;
    return '—';
  };

  // ---------- render ----------
  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Rule-driven alerting for Sagarpur Port — threshold, AIS-proximity and stale-data rules evaluated every 5 seconds on the platform clock. All triggering telemetry is SIMULATED and labelled."
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button iconName="refresh" onClick={() => { refreshAlerts(); refreshRules(); }}>Refresh</Button>
              <Button onClick={() => navigate('/issues')}>Issues & observations</Button>
            </SpaceBetween>
          }
        >
          Alerts
        </Header>
      }
    >
      <style>{'@keyframes twcAlertFlash{from{background-color:rgba(9,114,211,0.35)}to{background-color:transparent}}.twc-flash{animation:twcAlertFlash 2.4s ease-out;border-radius:4px;padding:0 4px;margin:0 -4px}'}</style>
      <SpaceBetween size="l">
        <Flashbar items={messages} />

        <Container
          header={
            <Header
              variant="h2"
              description="Open alerts by severity — click a tile to filter the queue."
              actions={<Badge color="severity-medium">Trigger telemetry: SIMULATED</Badge>}
            >
              Severity summary
            </Header>
          }
        >
          <ColumnLayout columns={5} variant="text-grid">
            {SEVERITIES.map((sev) => (
              <div
                key={sev}
                onClick={() => setSevFilter((cur) => (cur === sev ? null : sev))}
                style={{ cursor: 'pointer' }}
                role="button"
                aria-pressed={sevFilter === sev}
              >
                <Badge color={SEV_COLOR[sev]}>{sev}</Badge>
                <Box fontSize="display-l" fontWeight="bold" padding={{ top: 'xxs' }}>
                  {(summary?.by_severity[sev] ?? 0).toLocaleString('en-IN')}
                </Box>
                <Box fontSize="body-s" color={sevFilter === sev ? 'text-status-info' : 'text-body-secondary'}>
                  {sevFilter === sev ? 'filtering — click to clear' : 'open'}
                </Box>
              </div>
            ))}
          </ColumnLayout>
        </Container>

        <Tabs
          tabs={[
            {
              id: 'alerts',
              label: `Alert queue (${summary?.open_total ?? 0} open)`,
              content: (
                <SpaceBetween size="m">
                  <Table
                    header={
                      <Header
                        variant="h2"
                        counter={`(${filtered.length})`}
                        description="Newest first. Raised alerts stream in live over the 'alerts' WebSocket channel — no refresh needed."
                      >
                        Alert queue
                      </Header>
                    }
                    filter={
                      <PropertyFilter
                        query={query}
                        onChange={({ detail }) => setQuery(detail)}
                        filteringPlaceholder="Filter alerts by severity, state, rule or text"
                        filteringProperties={[
                          { key: 'severity', propertyLabel: 'Severity', groupValuesLabel: 'Severities', operators: ['='] },
                          { key: 'state', propertyLabel: 'State', groupValuesLabel: 'States', operators: ['='] },
                          { key: 'rule', propertyLabel: 'Rule', groupValuesLabel: 'Rules', operators: ['='] },
                          { key: 'entity', propertyLabel: 'Entity', groupValuesLabel: 'Entities', operators: ['='] },
                        ]}
                        filteringOptions={[
                          ...SEVERITIES.map((s) => ({ propertyKey: 'severity', value: s })),
                          ...['open', 'raised', 'acked', 'assigned', 'resolved'].map((s) => ({ propertyKey: 'state', value: s })),
                          ...rules.map((r) => ({ propertyKey: 'rule', value: r.rule_id, label: r.name })),
                          ...[...new Set(alerts.map((a) => a.entity_id))].map((e) => ({ propertyKey: 'entity', value: e, label: entityNames[e] ?? e })),
                        ]}
                        countText={`${filtered.length} matches`}
                      />
                    }
                    variant="container"
                    loading={loading}
                    loadingText="Loading alerts"
                    items={filtered}
                    trackBy="alert_id"
                    resizableColumns
                    wrapLines
                    columnDefinitions={[
                      {
                        id: 'severity', header: 'Severity', width: 110,
                        cell: (a) => <Badge color={SEV_COLOR[a.severity]}>{a.severity}</Badge>,
                      },
                      {
                        id: 'title', header: 'Alert', minWidth: 260,
                        cell: (a) => (
                          <span className={flashIds.has(a.alert_id) ? 'twc-flash' : undefined}>
                            <Box variant="span" fontWeight="bold">{a.title}</Box>
                            <Box variant="span" fontSize="body-s" color="text-body-secondary" display="block">{a.detail.length > 140 ? `${a.detail.slice(0, 140)}…` : a.detail}</Box>
                          </span>
                        ),
                      },
                      {
                        id: 'entity', header: 'Entity', width: 180,
                        cell: (a) => <Link onFollow={() => select(a.entity_id)}>{entityNames[a.entity_id] ?? a.entity_id}</Link>,
                      },
                      {
                        id: 'state', header: 'State', width: 120,
                        cell: (a) => <StatusIndicator type={STATE_INDICATOR[a.state]}>{a.state}</StatusIndicator>,
                      },
                      { id: 'raised', header: 'Raised (IST)', width: 140, cell: (a) => ist(a.raised_at) },
                      { id: 'assigned', header: 'Assignee', width: 130, cell: (a) => a.assigned_to ?? '—' },
                      {
                        id: 'rule', header: 'Rule', width: 170,
                        cell: (a) => (a.rule_id ? <Badge color="grey">{ruleName(a.rule_id)}</Badge> : '—'),
                      },
                      {
                        id: 'actions', header: 'Actions', width: 110,
                        cell: (a) => (
                          <ButtonDropdown
                            expandToViewport
                            variant="inline-icon"
                            ariaLabel={`Actions for ${a.alert_id}`}
                            items={[
                              { id: 'ack', text: 'Acknowledge', disabled: a.state !== 'raised' },
                              { id: 'assign', text: 'Assign…', disabled: a.state === 'resolved' },
                              { id: 'resolve', text: 'Resolve…', disabled: a.state === 'resolved' },
                            ]}
                            onItemClick={({ detail }) => {
                              if (detail.id === 'ack') void run(async () => applyAlert(await api.post<AlertItem>(`/api/v1/alerts/${a.alert_id}/ack`)), 'Alert acknowledged');
                              if (detail.id === 'assign') { setAssignFor(a); setAssignee(DEMO_ASSIGNEES[0]); setAssignNote(''); }
                              if (detail.id === 'resolve') { setResolveFor(a); setResolveNote(''); setResolveErr(''); }
                            }}
                          />
                        ),
                      },
                    ]}
                    empty={
                      <Box textAlign="center" color="text-body-secondary" padding="l">
                        <b>No alerts match this view.</b>
                        <Box variant="p" color="text-body-secondary">
                          The engine evaluates every enabled rule each 5 s — lower a threshold on the Rules tab to see a raise, or clear the filters above.
                        </Box>
                      </Box>
                    }
                  />
                </SpaceBetween>
              ),
            },
            {
              id: 'rules',
              label: `Rules (${rules.length})`,
              content: (
                <Table
                  header={
                    <Header
                      variant="h2"
                      counter={`(${rules.length})`}
                      description={engineInfo ? `Engine: every ${engineInfo.evaluation_interval_s} s · last run ${ist(engineInfo.last_run_at ?? undefined)} IST · ${engineInfo.evaluations.toLocaleString('en-IN')} evaluations · ${engineInfo.active_conditions} active conditions.` : 'Evaluation engine status loading.'}
                      actions={
                        <ButtonDropdown
                          variant="primary"
                          items={[
                            { id: 'threshold', text: 'Threshold rule' },
                            { id: 'spatial', text: 'Spatial rule (AIS proximity)' },
                            { id: 'temporal', text: 'Temporal rule (stale data)' },
                            { id: 'composite', text: 'Composite rule (ROADMAP editor)' },
                          ]}
                          onItemClick={({ detail }) => openRuleForm(detail.id as RuleItem['kind'])}
                        >
                          Create rule
                        </ButtonDropdown>
                      }
                    >
                      Rules
                    </Header>
                  }
                  variant="container"
                  loading={loading}
                  loadingText="Loading rules"
                  items={rules}
                  trackBy="rule_id"
                  wrapLines
                  columnDefinitions={[
                    {
                      id: 'name', header: 'Rule', minWidth: 240,
                      cell: (r) => (
                        <>
                          <Box variant="span" fontWeight="bold">{r.name}</Box>
                          <Box variant="span" fontSize="body-s" color="text-body-secondary" display="block">{r.rule_id}</Box>
                        </>
                      ),
                    },
                    { id: 'kind', header: 'Kind', width: 120, cell: (r) => <Badge color={KIND_COLOR[r.kind]}>{r.kind}</Badge> },
                    { id: 'target', header: 'Target', width: 220, cell: (r) => targetSummary(r) },
                    { id: 'config', header: 'Condition', width: 190, cell: (r) => configSummary(r) },
                    { id: 'severity', header: 'Severity', width: 110, cell: (r) => <Badge color={SEV_COLOR[r.severity]}>{r.severity}</Badge> },
                    {
                      id: 'enabled', header: 'Enabled', width: 110,
                      cell: (r) => (
                        <Toggle
                          checked={r.enabled}
                          disabled={busy}
                          onChange={({ detail }) =>
                            void run(async () => {
                              const updated = await api.patch<RuleItem>(`/api/v1/rules/${r.rule_id}`, { enabled: detail.checked });
                              setRules((prev) => prev.map((x) => (x.rule_id === updated.rule_id ? updated : x)));
                            }, `${r.name} ${detail.checked ? 'enabled' : 'disabled'}`)
                          }
                        />
                      ),
                    },
                    {
                      id: 'edit', header: 'Edit', width: 90,
                      cell: (r) => <Button variant="inline-link" onClick={() => openRuleForm(r.kind, r)}>Edit</Button>,
                    },
                  ]}
                  empty={
                    <Box textAlign="center" color="text-body-secondary" padding="l">
                      <b>No rules yet.</b>
                      <Box variant="p">Create your first threshold rule — pick a channel and a bound, and the engine starts evaluating it within 5 s.</Box>
                    </Box>
                  }
                />
              ),
            },
            {
              id: 'notifications',
              label: 'Notifications',
              content: (
                <Container
                  header={
                    <Header variant="h2" description="FR-RUL-002 — where a raised alert fans out. Scope is stated honestly per channel.">
                      Notification fan-out
                    </Header>
                  }
                >
                  <ColumnLayout columns={3} variant="text-grid">
                    <div>
                      <Box variant="awsui-key-label">In-app feed</Box>
                      <StatusIndicator type="success">Active</StatusIndicator>
                      <Box variant="p" fontSize="body-s" color="text-body-secondary">
                        This console — alerts stream over WebSocket channel <code>alerts</code> and prepend to the queue live. Every raise/resolve is also published to bus topic <code>tw.&lt;tenant&gt;.&lt;workspace&gt;.alerts</code>.
                      </Box>
                    </div>
                    <div>
                      <Box variant="awsui-key-label">Email</Box>
                      <StatusIndicator type="stopped">Stub (demo profile)</StatusIndicator>
                      <Box variant="p" fontSize="body-s" color="text-body-secondary">
                        The demo profile records email intents in the audit trail only — no mail leaves this environment. The compose profile wires an SMTP relay with per-severity routing.
                      </Box>
                    </div>
                    <div>
                      <Box variant="awsui-key-label">Webhooks</Box>
                      <StatusIndicator type="info">Configurable</StatusIndicator>
                      <Box variant="p" fontSize="body-s" color="text-body-secondary">
                        HMAC-signed webhook subscriptions with retries and DLQ are managed in the developer portal —{' '}
                        <Link onFollow={() => navigate('/portal/webhooks')}>Portal → Webhooks</Link>. Subscribe to <code>alert.raised</code> / <code>alert.resolved</code> event types.
                      </Box>
                    </div>
                  </ColumnLayout>
                </Container>
              ),
            },
          ]}
        />

        <Box fontSize="body-s" color="text-body-secondary">
          FR-RUL-004 — every rule change and alert lifecycle action on this page emits a tamper-evident audit event. Inspect the ledger in Shield → Audit trail.
        </Box>
      </SpaceBetween>

      {/* Assign modal */}
      <Modal
        visible={!!assignFor}
        onDismiss={() => setAssignFor(null)}
        header={`Assign alert — ${assignFor?.title ?? ''}`}
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" onClick={() => setAssignFor(null)}>Cancel</Button>
              <Button
                variant="primary"
                loading={busy}
                onClick={() => {
                  const a = assignFor;
                  if (!a) return;
                  void run(async () => {
                    applyAlert(await api.post<AlertItem>(`/api/v1/alerts/${a.alert_id}/assign`, { assignee, note: assignNote || undefined }));
                    setAssignFor(null);
                  }, `Assigned to ${assignee}`);
                }}
              >
                Assign
              </Button>
            </SpaceBetween>
          </Box>
        }
      >
        <SpaceBetween size="m">
          <FormField label="Assignee" description="Demo workspace users — Keycloak directory in the compose profile.">
            <Select
              selectedOption={{ value: assignee, label: assignee }}
              options={DEMO_ASSIGNEES.map((u) => ({ value: u, label: u }))}
              onChange={({ detail }) => setAssignee(detail.selectedOption.value ?? DEMO_ASSIGNEES[0])}
            />
          </FormField>
          <FormField label="Note" description="Optional — appended to the alert's note trail." stretch>
            <Input value={assignNote} onChange={({ detail }) => setAssignNote(detail.value)} placeholder="Handover context for the assignee" />
          </FormField>
        </SpaceBetween>
      </Modal>

      {/* Resolve modal */}
      <Modal
        visible={!!resolveFor}
        onDismiss={() => setResolveFor(null)}
        header={`Resolve alert — ${resolveFor?.title ?? ''}`}
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" onClick={() => setResolveFor(null)}>Cancel</Button>
              <Button
                variant="primary"
                loading={busy}
                onClick={() => {
                  const a = resolveFor;
                  if (!a) return;
                  if (!resolveNote.trim()) { setResolveErr('A resolution note is required.'); return; }
                  void run(async () => {
                    applyAlert(await api.post<AlertItem>(`/api/v1/alerts/${a.alert_id}/resolve`, { note: resolveNote.trim() }));
                    setResolveFor(null);
                  }, 'Alert resolved');
                }}
              >
                Resolve
              </Button>
            </SpaceBetween>
          </Box>
        }
      >
        <FormField label="Resolution note" errorText={resolveErr} description="Required — recorded on the alert and in the audit ledger." stretch>
          <Textarea value={resolveNote} onChange={({ detail }) => { setResolveNote(detail.value); setResolveErr(''); }} rows={3} placeholder="What was done, by whom, and the confirmed state" />
        </FormField>
      </Modal>

      {/* Rule create/edit modal */}
      <Modal
        visible={!!ruleForm}
        onDismiss={() => setRuleForm(null)}
        header={ruleForm?.rule_id ? `Edit rule — ${ruleForm.name}` : `Create ${ruleForm?.kind ?? ''} rule`}
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" onClick={() => setRuleForm(null)}>Cancel</Button>
              <Button variant="primary" loading={busy} disabled={ruleForm?.kind === 'composite'} onClick={submitRule}>
                {ruleForm?.rule_id ? 'Save changes' : 'Create rule'}
              </Button>
            </SpaceBetween>
          </Box>
        }
      >
        {ruleForm && (
          <SpaceBetween size="m">
            {ruleErr && <CloudscapeAlert type="error">{ruleErr}</CloudscapeAlert>}
            <FormField label="Name" stretch>
              <Input value={ruleForm.name} onChange={({ detail }) => setRuleForm({ ...ruleForm, name: detail.value })} placeholder="Operator-readable rule name" />
            </FormField>
            <FormField label="Severity">
              <Select
                selectedOption={{ value: ruleForm.severity, label: ruleForm.severity }}
                options={SEVERITIES.map((s) => ({ value: s, label: s }))}
                onChange={({ detail }) => setRuleForm({ ...ruleForm, severity: (detail.selectedOption.value ?? 'medium') as Severity })}
              />
            </FormField>
            {ruleForm.kind === 'threshold' && (
              <>
                <ColumnLayout columns={2}>
                  <FormField label="Target twin type">
                    <Select
                      selectedOption={{ value: ruleForm.type_id, label: ruleForm.type_id }}
                      options={TYPE_OPTIONS.map((t) => ({ value: t, label: t }))}
                      onChange={({ detail }) => setRuleForm({ ...ruleForm, type_id: detail.selectedOption.value ?? TYPE_OPTIONS[0] })}
                    />
                  </FormField>
                  <FormField label="Channel">
                    <Select
                      selectedOption={{ value: ruleForm.channel, label: ruleForm.channel }}
                      options={CHANNEL_OPTIONS.map((c) => ({ value: c, label: c }))}
                      onChange={({ detail }) => setRuleForm({ ...ruleForm, channel: detail.selectedOption.value ?? CHANNEL_OPTIONS[0] })}
                    />
                  </FormField>
                </ColumnLayout>
                <ColumnLayout columns={3}>
                  <FormField label="Raise when ≥" description="Leave empty to skip">
                    <Input value={ruleForm.gte} inputMode="decimal" onChange={({ detail }) => setRuleForm({ ...ruleForm, gte: detail.value })} placeholder="e.g. 17" />
                  </FormField>
                  <FormField label="Raise when ≤" description="Leave empty to skip">
                    <Input value={ruleForm.lte} inputMode="decimal" onChange={({ detail }) => setRuleForm({ ...ruleForm, lte: detail.value })} placeholder="e.g. 1" />
                  </FormField>
                  <FormField label="Hysteresis" description="Clear band below/above the bound">
                    <Input value={ruleForm.hysteresis} inputMode="decimal" onChange={({ detail }) => setRuleForm({ ...ruleForm, hysteresis: detail.value })} />
                  </FormField>
                </ColumnLayout>
              </>
            )}
            {ruleForm.kind === 'spatial' && (
              <>
                <FormField label="Pair distance (m)" description="Raise when two transiting vessels are closer than this. Evaluated against the Main Approach Channel layer.">
                  <Input value={ruleForm.pair_distance_m} inputMode="numeric" onChange={({ detail }) => setRuleForm({ ...ruleForm, pair_distance_m: detail.value })} />
                </FormField>
                <CloudscapeAlert type="info">
                  Spatial context is the <b>channel</b> layer — only vessels in inbound/departing transit are paired. Positions are SIMULATED AIS.
                </CloudscapeAlert>
              </>
            )}
            {ruleForm.kind === 'temporal' && (
              <>
                <ColumnLayout columns={2}>
                  <FormField label="Target twin type">
                    <Select
                      selectedOption={{ value: ruleForm.type_id, label: ruleForm.type_id }}
                      options={TYPE_OPTIONS.map((t) => ({ value: t, label: t }))}
                      onChange={({ detail }) => setRuleForm({ ...ruleForm, type_id: detail.selectedOption.value ?? TYPE_OPTIONS[0] })}
                    />
                  </FormField>
                  <FormField label="Channel">
                    <Select
                      selectedOption={{ value: ruleForm.channel, label: ruleForm.channel }}
                      options={CHANNEL_OPTIONS.map((c) => ({ value: c, label: c }))}
                      onChange={({ detail }) => setRuleForm({ ...ruleForm, channel: detail.selectedOption.value ?? CHANNEL_OPTIONS[0] })}
                    />
                  </FormField>
                </ColumnLayout>
                <FormField label="Silence window (minutes)" description="Raise when a LIVE-wired stream stops for this long; the stream's DATA_MODE flips to CACHED (informational).">
                  <Input value={ruleForm.no_data_min} inputMode="numeric" onChange={({ detail }) => setRuleForm({ ...ruleForm, no_data_min: detail.value })} />
                </FormField>
              </>
            )}
            {ruleForm.kind === 'composite' && (
              <CloudscapeAlert type="info" header="Composite editor — ROADMAP">
                The rule data model stores boolean composition over sub-rules (all/any), and the API accepts composite definitions. The visual composite editor and evaluator ship on the roadmap; this demo profile evaluates threshold, spatial and temporal kinds.
              </CloudscapeAlert>
            )}
          </SpaceBetween>
        )}
      </Modal>
    </ContentLayout>
  );
}
