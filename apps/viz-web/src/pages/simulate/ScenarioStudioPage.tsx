/**
 * Scenario Studio (§10.1, FR-SIM-001/002/003/004, D1-2).
 * Scenario-type gallery (engine badge, KPI list), scenario table with CRUD,
 * clone and Run-now, and a create/edit form GENERATED from each type's
 * parameter_schema (number→Input, boolean→Toggle, enum→Select,
 * berths_closed→Multiselect of berth polygons — the FR-SIM-004 spatial input).
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Cards from '@cloudscape-design/components/cards';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Flashbar, { type FlashbarProps } from '@cloudscape-design/components/flashbar';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import Modal from '@cloudscape-design/components/modal';
import Multiselect from '@cloudscape-design/components/multiselect';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Table from '@cloudscape-design/components/table';
import Toggle from '@cloudscape-design/components/toggle';
import { useNavigate } from 'react-router-dom';
import { api } from '../../api/client';
import {
  AssumptionChips, EngineBadge, SimulatedBadge, paramSummary,
  type AssumptionDto, type ScenarioDto, type ScenarioTypeDto, type SchemaProp,
} from './simShared';

interface BerthOption {
  entity_id: string;
  display_name: string;
}

export default function ScenarioStudioPage(): JSX.Element {
  const [types, setTypes] = useState<ScenarioTypeDto[]>([]);
  const [scenarios, setScenarios] = useState<ScenarioDto[]>([]);
  const [assumptions, setAssumptions] = useState<AssumptionDto[]>([]);
  const [berths, setBerths] = useState<BerthOption[]>([]);
  const [selected, setSelected] = useState<ScenarioDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [flash, setFlash] = useState<FlashbarProps.MessageDefinition[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ScenarioDto | null>(null);
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();

  // form state
  const [fName, setFName] = useState('');
  const [fDesc, setFDesc] = useState('');
  const [fTypeId, setFTypeId] = useState<string>('');
  const [fParams, setFParams] = useState<Record<string, unknown>>({});
  const [fAssumptions, setFAssumptions] = useState<string[]>([]);
  const [fSeed, setFSeed] = useState('4211');
  const [fHorizon, setFHorizon] = useState('168');
  const [fTags, setFTags] = useState('');
  const [fReplications, setFReplications] = useState('10');

  const notify = useCallback((type: 'error' | 'success', content: string): void => {
    const id = `${Date.now()}-${Math.random()}`;
    setFlash((f) => [...f, { id, type, content, dismissible: true, onDismiss: () => setFlash((g) => g.filter((m) => m.id !== id)) }]);
  }, []);

  const refresh = useCallback(async (): Promise<void> => {
    try {
      const [t, s, a, b] = await Promise.all([
        api.get<{ items: ScenarioTypeDto[] }>('/api/v1/sim/scenario-types'),
        api.get<{ items: ScenarioDto[] }>('/api/v1/sim/scenarios'),
        api.get<{ items: AssumptionDto[] }>('/api/v1/sim/assumptions'),
        api.get<{ items: BerthOption[] }>('/api/v1/entities?type=port.Berth'),
      ]);
      setTypes(t.items);
      setScenarios(s.items);
      setAssumptions(a.items);
      setBerths(b.items);
    } catch (e) {
      notify('error', e instanceof Error ? e.message : 'Failed to load Scenario Studio data');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const typeOf = useCallback((id: string): ScenarioTypeDto | undefined => types.find((t) => t.scenario_type_id === id), [types]);
  const activeType = typeOf(fTypeId);

  const schemaDefaults = useCallback((t: ScenarioTypeDto | undefined): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    for (const [k, prop] of Object.entries(t?.parameter_schema.properties ?? {})) {
      out[k] = prop.default ?? (prop.type === 'boolean' ? false : prop.type === 'array' ? [] : prop.enum?.[0] ?? 0);
    }
    return out;
  }, []);

  function openCreate(): void {
    setEditing(null);
    const t = types[0];
    setFName('');
    setFDesc('');
    setFTypeId(t?.scenario_type_id ?? '');
    setFParams(schemaDefaults(t));
    setFAssumptions([]);
    setFSeed(String(4000 + scenarios.length));
    setFHorizon('168');
    setFTags('');
    setFReplications('10');
    setModalOpen(true);
  }

  function openEdit(s: ScenarioDto): void {
    setEditing(s);
    setFName(s.name);
    setFDesc(s.description);
    setFTypeId(s.scenario_type_id);
    setFParams({ ...schemaDefaults(typeOf(s.scenario_type_id)), ...s.parameters });
    setFAssumptions(s.assumption_ids);
    setFSeed(String(s.seed));
    setFHorizon(String(s.horizon_hours));
    setFTags(s.tags.join(', '));
    setFReplications('10');
    setModalOpen(true);
  }

  async function save(runAfter: boolean): Promise<void> {
    setBusy(true);
    try {
      const body = {
        name: fName,
        description: fDesc,
        scenario_type_id: fTypeId,
        parameters: fParams,
        assumption_ids: fAssumptions,
        seed: parseInt(fSeed, 10) || 4211,
        horizon_hours: parseInt(fHorizon, 10) || 168,
        tags: fTags.split(',').map((t) => t.trim()).filter(Boolean),
      };
      const saved = editing
        ? await api.put<ScenarioDto>(`/api/v1/sim/scenarios/${editing.scenario_id}`, body)
        : await api.post<ScenarioDto>('/api/v1/sim/scenarios', body);
      notify('success', `Scenario '${saved.name}' saved`);
      setModalOpen(false);
      await refresh();
      if (runAfter) {
        await api.post('/api/v1/sim/runs', { scenario_id: saved.scenario_id, replications: parseInt(fReplications, 10) || 10 });
        navigate('/simulate/runs');
      }
    } catch (e) {
      notify('error', e instanceof Error ? e.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  }

  async function runSelected(): Promise<void> {
    const s = selected[0];
    if (!s) return;
    try {
      await api.post('/api/v1/sim/runs', { scenario_id: s.scenario_id, replications: 10 });
      navigate('/simulate/runs');
    } catch (e) {
      notify('error', e instanceof Error ? e.message : 'Run failed to start');
    }
  }

  async function cloneSelected(): Promise<void> {
    const s = selected[0];
    if (!s) return;
    try {
      await api.post(`/api/v1/sim/scenarios/${s.scenario_id}/clone`);
      notify('success', `Scenario '${s.name}' cloned`);
      await refresh();
    } catch (e) {
      notify('error', e instanceof Error ? e.message : 'Clone failed');
    }
  }

  async function deleteSelected(): Promise<void> {
    const s = selected[0];
    if (!s) return;
    try {
      await api.del(`/api/v1/sim/scenarios/${s.scenario_id}`);
      notify('success', `Scenario '${s.name}' deleted`);
      setSelected([]);
      await refresh();
    } catch (e) {
      notify('error', e instanceof Error ? e.message : 'Delete failed');
    }
  }

  const berthOptions = useMemo(
    () => berths.map((b) => ({ value: b.entity_id, label: b.display_name })),
    [berths],
  );
  const assumptionOptions = useMemo(
    () => assumptions.map((a) => ({ value: a.assumption_id, label: `${a.assumption_id} — ${a.statement.slice(0, 70)}…` })),
    [assumptions],
  );

  function renderParamField(key: string, prop: SchemaProp): JSX.Element {
    const label = key.replace(/_/g, ' ');
    if (key === 'berths_closed') {
      const value = Array.isArray(fParams[key]) ? (fParams[key] as string[]) : [];
      return (
        <FormField
          key={key}
          label={label}
          description="(spatial input: berth polygons — FR-SIM-004 map-edit parameters)"
        >
          <Multiselect
            selectedOptions={berthOptions.filter((o) => value.includes(o.value))}
            options={berthOptions}
            placeholder="All berths open"
            onChange={({ detail }) => setFParams((p) => ({ ...p, [key]: detail.selectedOptions.map((o) => o.value as string) }))}
          />
        </FormField>
      );
    }
    if (prop.type === 'boolean') {
      return (
        <FormField key={key} label={label}>
          <Toggle checked={!!fParams[key]} onChange={({ detail }) => setFParams((p) => ({ ...p, [key]: detail.checked }))}>
            {fParams[key] ? 'enabled' : 'disabled'}
          </Toggle>
        </FormField>
      );
    }
    if (prop.enum) {
      const val = String(fParams[key] ?? prop.enum[0]);
      return (
        <FormField key={key} label={label}>
          <Select
            selectedOption={{ value: val, label: val }}
            options={prop.enum.map((e) => ({ value: e, label: e }))}
            onChange={({ detail }) => setFParams((p) => ({ ...p, [key]: detail.selectedOption.value }))}
          />
        </FormField>
      );
    }
    const constraint = prop.minimum !== undefined || prop.maximum !== undefined ? `${prop.minimum ?? ''}–${prop.maximum ?? ''}` : undefined;
    return (
      <FormField key={key} label={label} constraintText={constraint}>
        <Input
          type="number"
          value={String(fParams[key] ?? '')}
          step={prop.type === 'integer' ? 1 : 0.1}
          onChange={({ detail }) =>
            setFParams((p) => ({ ...p, [key]: detail.value === '' ? '' : prop.type === 'integer' ? parseInt(detail.value, 10) : parseFloat(detail.value) }))
          }
        />
      </FormField>
    );
  }

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Author what-if scenarios from the six shipped Port Pack types, reference the assumptions register, and run n=10 seeded replications — every output is SIMULATED and traceable."
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button onClick={() => navigate('/simulate/assumptions')}>Assumptions register</Button>
              <Button variant="primary" onClick={() => navigate('/simulate/runs')}>Runs & compare</Button>
            </SpaceBetween>
          }
        >
          Scenario Studio
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Flashbar items={flash} />

        <Cards
          cardDefinition={{
            header: (t: ScenarioTypeDto) => (
              <SpaceBetween direction="horizontal" size="xs">
                <Box variant="h3">{t.display_name}</Box>
                <EngineBadge engine={t.engine} />
              </SpaceBetween>
            ),
            sections: [
              { id: 'desc', content: (t) => <Box color="text-body-secondary">{t.description}</Box> },
              {
                id: 'kpis',
                header: 'KPIs',
                content: (t) => (
                  <SpaceBetween size="xxs">
                    {t.kpis.map((k) => (
                      <Box key={k.key} fontSize="body-s">
                        {k.label} ({k.unit}) — {k.direction === 'lower_better' ? 'lower is better' : 'higher is better'}
                      </Box>
                    ))}
                  </SpaceBetween>
                ),
              },
            ],
          }}
          cardsPerRow={[{ cards: 1 }, { minWidth: 700, cards: 3 }]}
          items={types}
          loading={loading}
          loadingText="Loading scenario types"
          header={<Header variant="h2" counter={`(${types.length})`} description="SimPy models dispatch to sim-svc when reachable; ts-des models run in-process (engine parity, FR-SIM-010)">Scenario types — Port Pack</Header>}
          empty={<Box textAlign="center" padding="l">No scenario types registered.</Box>}
        />

        <Table
          header={
            <Header
              variant="h2"
              counter={`(${scenarios.length})`}
              description="Scenario = base snapshot + typed parameter set + assumption refs + seed + horizon (FR-SIM-001)"
              actions={
                <SpaceBetween direction="horizontal" size="xs">
                  <Button disabled={selected.length !== 1} onClick={() => void runSelected()}>Run now (10 reps)</Button>
                  <Button disabled={selected.length !== 1} onClick={() => void cloneSelected()}>Clone</Button>
                  <Button disabled={selected.length !== 1} onClick={() => selected[0] && openEdit(selected[0])}>Edit</Button>
                  <Button disabled={selected.length !== 1} onClick={() => void deleteSelected()}>Delete</Button>
                  <Button variant="primary" onClick={openCreate}>Create scenario</Button>
                </SpaceBetween>
              }
            >
              Scenarios
            </Header>
          }
          items={scenarios}
          trackBy="scenario_id"
          loading={loading}
          loadingText="Loading scenarios"
          selectionType="single"
          selectedItems={selected}
          onSelectionChange={({ detail }) => setSelected(detail.selectedItems as ScenarioDto[])}
          columnDefinitions={[
            { id: 'name', header: 'Name', cell: (s) => <Box fontWeight="bold">{s.name}</Box> },
            { id: 'type', header: 'Type', cell: (s) => typeOf(s.scenario_type_id)?.display_name ?? s.scenario_type_id },
            { id: 'engine', header: 'Engine', cell: (s) => <EngineBadge engine={typeOf(s.scenario_type_id)?.engine ?? 'ts-des'} /> },
            { id: 'params', header: 'Parameters', cell: (s) => <Box fontSize="body-s" color="text-body-secondary">{paramSummary(s.parameters)}</Box> },
            { id: 'assumptions', header: 'Assumptions', cell: (s) => <AssumptionChips ids={s.assumption_ids} /> },
            { id: 'seed', header: 'Seed', cell: (s) => <span className="twc-mono">{s.seed}</span> },
            { id: 'horizon', header: 'Horizon', cell: (s) => `${s.horizon_hours.toLocaleString('en-IN')} h` },
            { id: 'tags', header: 'Tags', cell: (s) => (s.tags.length ? s.tags.map((t) => <Badge key={t}>{t}</Badge>) : '—') },
          ]}
          empty={
            <Box textAlign="center" color="text-body-secondary" padding="l">
              <SpaceBetween size="xs">
                <Box>No scenarios yet — create your first what-if from a shipped scenario type.</Box>
                <Button onClick={openCreate}>Create scenario</Button>
              </SpaceBetween>
            </Box>
          }
        />

        <Box color="text-body-secondary" fontSize="body-s">
          All simulation outputs are labelled <SimulatedBadge /> and carry the referenced assumption ids — simulated results under stated assumptions, never baseline-improvement claims.
        </Box>
      </SpaceBetween>

      <Modal
        visible={modalOpen}
        size="large"
        onDismiss={() => setModalOpen(false)}
        header={editing ? `Edit scenario — ${editing.name}` : 'Create scenario'}
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" onClick={() => setModalOpen(false)}>Cancel</Button>
              <Button loading={busy} onClick={() => void save(false)}>Save</Button>
              <Button variant="primary" loading={busy} onClick={() => void save(true)}>Save & run now</Button>
            </SpaceBetween>
          </Box>
        }
      >
        <SpaceBetween size="m">
          <ColumnLayout columns={2}>
            <FormField label="Name">
              <Input value={fName} onChange={({ detail }) => setFName(detail.value)} placeholder="e.g. Berth 2 closure — monsoon week" />
            </FormField>
            <FormField label="Scenario type">
              <Select
                disabled={!!editing}
                selectedOption={activeType ? { value: activeType.scenario_type_id, label: activeType.display_name } : null}
                options={types.map((t) => ({ value: t.scenario_type_id, label: t.display_name }))}
                onChange={({ detail }) => {
                  const id = detail.selectedOption.value as string;
                  setFTypeId(id);
                  setFParams(schemaDefaults(typeOf(id)));
                }}
              />
            </FormField>
          </ColumnLayout>
          <FormField label="Description" stretch>
            <Input value={fDesc} onChange={({ detail }) => setFDesc(detail.value)} placeholder="One sentence a demo narrator can read aloud" />
          </FormField>
          {activeType ? (
            <Container header={<Header variant="h3" description={`Form generated from ${activeType.scenario_type_id} parameter_schema`}>Parameters</Header>}>
              <ColumnLayout columns={2}>
                {Object.entries(activeType.parameter_schema.properties ?? {}).map(([k, prop]) => renderParamField(k, prop))}
              </ColumnLayout>
            </Container>
          ) : null}
          <FormField label="Assumption references" description="Numbered register entries this scenario depends on (FR-SIM-040)" stretch>
            <Multiselect
              selectedOptions={assumptionOptions.filter((o) => fAssumptions.includes(o.value))}
              options={assumptionOptions}
              placeholder="Select assumptions"
              onChange={({ detail }) => setFAssumptions(detail.selectedOptions.map((o) => o.value as string))}
            />
          </FormField>
          <ColumnLayout columns={4}>
            <FormField label="Seed" description="Deterministic runs">
              <Input type="number" value={fSeed} onChange={({ detail }) => setFSeed(detail.value)} />
            </FormField>
            <FormField label="Horizon (h)">
              <Input type="number" value={fHorizon} onChange={({ detail }) => setFHorizon(detail.value)} />
            </FormField>
            <FormField label="Replications" description="For Run now">
              <Input type="number" value={fReplications} onChange={({ detail }) => setFReplications(detail.value)} />
            </FormField>
            <FormField label="Tags" description="Comma-separated">
              <Input value={fTags} onChange={({ detail }) => setFTags(detail.value)} placeholder="monsoon, what-if" />
            </FormField>
          </ColumnLayout>
        </SpaceBetween>
      </Modal>
    </ContentLayout>
  );
}
