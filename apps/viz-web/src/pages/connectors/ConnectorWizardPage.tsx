/**
 * Connector Wizard — FR-ING-001, golden-path step 3 (D1-1).
 * choose → configure (form generated from config JSON Schema) → test → discover
 * schema → map fields to twin channels → review & activate. An activated MQTT
 * instance live-wires: real points stamped LIVE flow to the mapped twin within
 * seconds. Target narration: under three minutes.
 */

import { useEffect, useMemo, useState } from 'react';
import Alert from '@cloudscape-design/components/alert';
import Autosuggest from '@cloudscape-design/components/autosuggest';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Cards from '@cloudscape-design/components/cards';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Flashbar from '@cloudscape-design/components/flashbar';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import RadioGroup from '@cloudscape-design/components/radio-group';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table from '@cloudscape-design/components/table';
import Toggle from '@cloudscape-design/components/toggle';
import Wizard from '@cloudscape-design/components/wizard';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../../api/client';
import { useSelection } from '../../state/session';
import {
  DataModeBadge, UNIT_OPTIONS, fmtIst,
  type ConnectorInstanceView, type ConnectorMetaView, type DiagView, type DiscoveredField, type SchemaProp,
} from './shared';
import type { DataMode } from '../../state/types';

interface MappingRow {
  source_field: string;
  target_entity: string;
  target_channel: string;
  unit_from: string;
  unit_to: string;
  transform: string;
}

const EMPTY_ROW: MappingRow = { source_field: '', target_entity: '', target_channel: '', unit_from: '1', unit_to: '1', transform: '' };

export default function ConnectorWizardPage(): JSX.Element {
  const [params] = useSearchParams();
  const [catalog, setCatalog] = useState<ConnectorMetaView[]>([]);
  const [step, setStep] = useState(0);
  const [chosen, setChosen] = useState<ConnectorMetaView | null>(null);
  const [name, setName] = useState('');
  const [config, setConfig] = useState<Record<string, unknown>>({});
  const [configErrors, setConfigErrors] = useState<Record<string, string>>({});
  const [diag, setDiag] = useState<DiagView | null>(null);
  const [diagError, setDiagError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [fields, setFields] = useState<DiscoveredField[] | null>(null);
  const [discoverError, setDiscoverError] = useState<string | null>(null);
  const [rows, setRows] = useState<MappingRow[]>([]);
  const [dataMode, setDataMode] = useState<DataMode>('LIVE');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [created, setCreated] = useState<ConnectorInstanceView | null>(null);
  const [stepError, setStepError] = useState<string | null>(null);
  const navigate = useNavigate();
  const select = useSelection((s) => s.select);

  useEffect(() => {
    api.get<{ items: ConnectorMetaView[] }>('/api/v1/connectors/catalog')
      .then((r) => {
        setCatalog(r.items);
        const pre = params.get('connector');
        if (pre) {
          const meta = r.items.find((c) => c.connector_id === pre && c.phase === 'A');
          if (meta) chooseConnector(meta);
        }
      })
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function chooseConnector(meta: ConnectorMetaView): void {
    setChosen(meta);
    setName(`${meta.name} — new instance`);
    const defaults: Record<string, unknown> = {};
    for (const [key, prop] of Object.entries(meta.config_schema.properties ?? {})) {
      if (prop.default !== undefined) defaults[key] = prop.default;
    }
    setConfig(defaults);
    setConfigErrors({});
    setDiag(null);
    setDiagError(null);
    setFields(null);
    setRows([]);
  }

  function validateConfig(): boolean {
    if (!chosen) return false;
    const errors: Record<string, string> = {};
    for (const key of chosen.config_schema.required ?? []) {
      const v = config[key];
      if (v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0)) errors[key] = 'Required';
    }
    setConfigErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function runTest(): Promise<void> {
    if (!chosen) return;
    setTesting(true);
    setDiag(null);
    setDiagError(null);
    try {
      setDiag(await api.post<DiagView>('/api/v1/connectors/test', { connector_id: chosen.connector_id, config }));
    } catch (e) {
      setDiagError(e instanceof Error ? e.message : String(e));
    } finally {
      setTesting(false);
    }
  }

  async function runDiscover(): Promise<void> {
    if (!chosen) return;
    setDiscoverError(null);
    try {
      const r = await api.post<{ fields: DiscoveredField[] }>('/api/v1/connectors/discover', { connector_id: chosen.connector_id, config });
      setFields(r.fields);
      if (rows.length === 0) {
        const numeric = r.fields.find((f) => f.type === 'number');
        setRows([
          numeric
            ? {
                source_field: numeric.name,
                target_entity: chosen.connector_id === 'mqtt' ? 'twn-tide-t1' : '',
                target_channel: chosen.connector_id === 'mqtt' ? 'water_level' : '',
                unit_from: numeric.unit ?? '1',
                unit_to: numeric.unit ?? '1',
                transform: '',
              }
            : { ...EMPTY_ROW },
        ]);
      }
    } catch (e) {
      setDiscoverError(e instanceof Error ? e.message : String(e));
      setFields([]);
    }
  }

  const validRows = useMemo(
    () => rows.filter((r) => r.source_field && r.target_entity && r.target_channel),
    [rows],
  );

  async function submit(): Promise<void> {
    if (!chosen) return;
    setCreating(true);
    setCreateError(null);
    try {
      const inst = await api.post<ConnectorInstanceView>('/api/v1/connectors', {
        connector_id: chosen.connector_id,
        name,
        config,
        mappings: validRows.map((r) => ({
          source_field: r.source_field,
          target_entity_pattern: r.target_entity,
          target_channel: r.target_channel,
          unit_from: r.unit_from,
          unit_to: r.unit_to,
          transform: r.transform || undefined,
        })),
        data_mode_default: dataMode,
      });
      const activated = await api.post<ConnectorInstanceView>(`/api/v1/connectors/${inst.instance_id}/activate`);
      setCreated(activated);
    } catch (e) {
      setCreateError(e instanceof Error ? e.message : String(e));
    } finally {
      setCreating(false);
    }
  }

  if (created) {
    const target = validRows[0]?.target_entity;
    return (
      <ContentLayout header={<Header variant="h1">Connector Wizard</Header>}>
        <SpaceBetween size="l">
          <Flashbar
            items={[
              {
                type: 'success',
                content: `${created.name} is active. ${
                  created.connector_id === 'mqtt'
                    ? 'Points stamped LIVE are now flowing every 5 seconds — the twin card and the DATA_MODE banner pick up the LIVE chip within one refresh.'
                    : 'The instance is registered and audited.'
                }`,
                id: 'created',
              },
            ]}
          />
          <Container header={<Header variant="h2">What just happened</Header>}>
            <SpaceBetween size="m">
              <KeyValuePairs
                columns={3}
                items={[
                  { label: 'Instance', value: created.instance_id },
                  { label: 'Status', value: <StatusIndicator type="success">Active</StatusIndicator> },
                  { label: 'DATA_MODE default', value: <DataModeBadge mode={created.data_mode_default} /> },
                  { label: 'Mappings', value: String(created.mappings.length) },
                  { label: 'Created (IST)', value: fmtIst(created.created_at) },
                  { label: 'Source', value: String(created.config.broker ?? created.config.url ?? created.config.endpoint ?? '—') },
                ]}
              />
              <SpaceBetween direction="horizontal" size="xs">
                {target ? (
                  <Button variant="primary" onClick={() => select(target)}>
                    Open twin card — {target}
                  </Button>
                ) : null}
                <Button onClick={() => navigate('/connectors')}>Back to connectors</Button>
                <Button onClick={() => navigate('/connectors/schemas')}>Schema registry</Button>
              </SpaceBetween>
            </SpaceBetween>
          </Container>
        </SpaceBetween>
      </ContentLayout>
    );
  }

  const steps = [
    {
      title: 'Choose connector',
      description: 'Phase A connectors from the §6.2 catalog. Phase B entries are ROADMAP and not selectable.',
      content: (
        <SpaceBetween size="m">
          <Cards<ConnectorMetaView>
            items={catalog.filter((c) => c.phase === 'A')}
            trackBy="connector_id"
            selectionType="single"
            selectedItems={chosen ? [chosen] : []}
            onSelectionChange={({ detail }) => {
              const meta = detail.selectedItems[0];
              if (meta) chooseConnector(meta);
            }}
            cardsPerRow={[{ cards: 1 }, { minWidth: 700, cards: 2 }, { minWidth: 1100, cards: 3 }]}
            cardDefinition={{
              header: (c) => (
                <SpaceBetween direction="horizontal" size="xs">
                  <Box variant="strong">{c.name}</Box>
                  <Badge color="grey">{c.category}</Badge>
                </SpaceBetween>
              ),
              sections: [{ id: 'desc', content: (c) => <Box fontSize="body-s" color="text-body-secondary">{c.description}</Box> }],
            }}
          />
          {chosen ? (
            <FormField label="Instance name" description="Shown in the instances table and audit ledger.">
              <Input value={name} onChange={({ detail }) => setName(detail.value)} />
            </FormField>
          ) : null}
        </SpaceBetween>
      ),
    },
    {
      title: 'Configure',
      description: 'This form is generated from the connector config JSON Schema — required fields are marked.',
      content: chosen ? (
        <Container>
          <SpaceBetween size="m">
            {Object.entries(chosen.config_schema.properties ?? {}).map(([key, prop]) => (
              <ConfigField
                key={key}
                fieldKey={key}
                prop={prop}
                required={(chosen.config_schema.required ?? []).includes(key)}
                value={config[key]}
                error={configErrors[key]}
                onChange={(v) => {
                  setConfig((c) => ({ ...c, [key]: v }));
                  setConfigErrors((e) => {
                    const next = { ...e };
                    delete next[key];
                    return next;
                  });
                }}
              />
            ))}
          </SpaceBetween>
        </Container>
      ) : (
        <StatusIndicator type="warning">Choose a connector first.</StatusIndicator>
      ),
    },
    {
      title: 'Test connection',
      description: 'The connector runtime validates the config against the schema and probes the source.',
      content: (
        <Container>
          <SpaceBetween size="m">
            <Button variant="primary" onClick={() => void runTest()} loading={testing}>
              Run connection test
            </Button>
            {diagError ? <StatusIndicator type="error">{diagError}</StatusIndicator> : null}
            {diag ? (
              <SpaceBetween size="s">
                <StatusIndicator type={diag.ok ? 'success' : 'error'}>
                  {diag.ok ? `Connection ok — ${diag.latency_ms} ms` : 'Connection failed'}
                </StatusIndicator>
                <ul style={{ margin: 0, paddingInlineStart: '1.2em' }}>
                  {diag.details.map((d) => (
                    <li key={d}>
                      <Box fontSize="body-s" display="inline">{d}</Box>
                    </li>
                  ))}
                </ul>
                {diag.note ? <Box color="text-body-secondary" fontSize="body-s">{diag.note}</Box> : null}
              </SpaceBetween>
            ) : (
              <Box color="text-body-secondary">Run the test to continue — the wizard blocks until the diagnostic passes.</Box>
            )}
          </SpaceBetween>
        </Container>
      ),
    },
    {
      title: 'Discover schema',
      description: 'Discoverable fields, units and cadence read from the source (§6.1 describeSchema).',
      content: (
        <Container>
          <SpaceBetween size="m">
            {discoverError ? <StatusIndicator type="error">{discoverError}</StatusIndicator> : null}
            <Table<DiscoveredField>
              variant="embedded"
              items={fields ?? []}
              loading={fields === null}
              loadingText="Discovering source schema"
              trackBy="name"
              header={<Header variant="h3" counter={fields ? `(${fields.length})` : ''}>Discovered fields</Header>}
              columnDefinitions={[
                { id: 'name', header: 'Field', cell: (f) => <span className="twc-mono">{f.name}</span> },
                { id: 'type', header: 'Type', cell: (f) => f.type },
                { id: 'unit', header: 'Unit', cell: (f) => f.unit ?? '—' },
                { id: 'cadence', header: 'Cadence', cell: (f) => (f.cadence_s ? `${f.cadence_s} s` : '—') },
                { id: 'desc', header: 'Description', cell: (f) => f.description ?? '—' },
              ]}
              empty={<Box color="text-body-secondary" padding="s">No fields discovered.</Box>}
            />
          </SpaceBetween>
        </Container>
      ),
    },
    {
      title: 'Map fields',
      description: 'Bind source fields to twin entities and telemetry channels, with unit conversion and optional transform expressions.',
      content: (
        <Container>
          <SpaceBetween size="m">
            {rows.map((row, idx) => (
              <MappingRowEditor
                key={idx}
                row={row}
                fields={fields ?? []}
                onChange={(next) => setRows((rs) => rs.map((r, i) => (i === idx ? next : r)))}
                onRemove={() => setRows((rs) => rs.filter((_, i) => i !== idx))}
              />
            ))}
            <Button iconName="add-plus" onClick={() => setRows((rs) => [...rs, { ...EMPTY_ROW }])}>
              Add mapping
            </Button>
            <Box color="text-body-secondary" fontSize="body-s">
              At least one complete mapping (source field, target entity, channel) is required to continue.
            </Box>
          </SpaceBetween>
        </Container>
      ),
    },
    {
      title: 'Review & activate',
      description: 'Choose the DATA_MODE stamp for points from this source, then create and activate.',
      content: (
        <SpaceBetween size="m">
          <Container header={<Header variant="h3">DATA_MODE default</Header>}>
            <RadioGroup
              value={dataMode}
              onChange={({ detail }) => setDataMode(detail.value as DataMode)}
              items={[
                { value: 'LIVE', label: 'LIVE', description: 'Points arrive from a real source and are stamped LIVE at the edge.' },
                { value: 'CACHED', label: 'CACHED', description: 'Batch or delayed data — served from store, stamped CACHED.' },
                { value: 'SIMULATED', label: 'SIMULATED', description: 'Synthetic or replayed data — always labelled SIMULATED in every widget.' },
              ]}
            />
          </Container>
          <Container header={<Header variant="h3">Summary</Header>}>
            <SpaceBetween size="m">
              <KeyValuePairs
                columns={3}
                items={[
                  { label: 'Connector', value: chosen?.name ?? '—' },
                  { label: 'Instance name', value: name || '—' },
                  { label: 'DATA_MODE', value: <DataModeBadge mode={dataMode} /> },
                  { label: 'Test', value: diag?.ok ? <StatusIndicator type="success">Passed — {diag.latency_ms} ms</StatusIndicator> : <StatusIndicator type="warning">Not run</StatusIndicator> },
                  { label: 'Discovered fields', value: String(fields?.length ?? 0) },
                  { label: 'Mappings', value: String(validRows.length) },
                ]}
              />
              <Table<MappingRow>
                variant="embedded"
                items={validRows}
                trackBy={(r) => `${r.source_field}:${r.target_channel}`}
                columnDefinitions={[
                  { id: 's', header: 'Source', cell: (r) => <span className="twc-mono">{r.source_field}</span> },
                  { id: 'e', header: 'Entity', cell: (r) => r.target_entity },
                  { id: 'c', header: 'Channel', cell: (r) => r.target_channel },
                  { id: 'u', header: 'Unit', cell: (r) => `${r.unit_from} → ${r.unit_to}` },
                  { id: 't', header: 'Transform', cell: (r) => r.transform || '—' },
                ]}
                empty={<Box color="text-body-secondary" padding="s">No mappings.</Box>}
              />
              {chosen?.connector_id === 'mqtt' && dataMode === 'LIVE' ? (
                <Alert type="info" header="Live-wire moment">
                  On activation this MQTT instance starts delivering real points every 5 seconds, stamped LIVE with an
                  mqtt:// source id. Watch the mapped twin card and the global DATA_MODE banner flip to LIVE.
                </Alert>
              ) : null}
              {createError ? <StatusIndicator type="error">{createError}</StatusIndicator> : null}
            </SpaceBetween>
          </Container>
        </SpaceBetween>
      ),
    },
  ];

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Wire a new source to the twin in under three minutes: test, discover, map, activate — every step validated against the connector contract (FR-ING-001)."
        >
          Connector Wizard
        </Header>
      }
    >
      <Wizard
        steps={steps}
        activeStepIndex={step}
        onNavigate={({ detail }) => {
          setStepError(null);
          const target = detail.requestedStepIndex;
          if (target > 0 && !chosen) {
            setStepError('Choose a connector to continue.');
            return;
          }
          if (target > 1 && step === 1 && !validateConfig()) {
            setStepError('Fill the required configuration fields (marked Required).');
            return;
          }
          if (target > 2 && !diag?.ok) {
            setStepError('Run the connection test — the wizard blocks until it passes.');
            return;
          }
          if (target > 4 && validRows.length === 0) {
            setStepError('Add at least one complete field mapping.');
            return;
          }
          if (target === 3 && fields === null) void runDiscover();
          setStep(target);
        }}
        onSubmit={() => {
          if (validRows.length === 0) {
            setStepError('Add at least one complete field mapping.');
            return;
          }
          void submit();
        }}
        onCancel={() => navigate('/connectors')}
        isLoadingNextStep={creating}
        i18nStrings={{
          stepNumberLabel: (n) => `Step ${n}`,
          collapsedStepsLabel: (n, count) => `Step ${n} of ${count}`,
          navigationAriaLabel: 'Wizard steps',
          cancelButton: 'Cancel',
          previousButton: 'Previous',
          nextButton: 'Next',
          submitButton: 'Create & activate',
          optional: 'optional',
        }}
      />
      {stepError ? (
        <Box padding={{ top: 's' }}>
          <StatusIndicator type="error">{stepError}</StatusIndicator>
        </Box>
      ) : null}
    </ContentLayout>
  );
}

// ---------- generated form field (JSON Schema property → Cloudscape control) ----------

function ConfigField({
  fieldKey, prop, required, value, error, onChange,
}: {
  fieldKey: string;
  prop: SchemaProp;
  required: boolean;
  value: unknown;
  error?: string;
  onChange: (v: unknown) => void;
}): JSX.Element {
  const label = prop.title ?? fieldKey;
  const constraint = required ? 'Required' : undefined;

  if (prop.type === 'boolean') {
    return (
      <FormField label={label} description={prop.description} constraintText={constraint} errorText={error}>
        <Toggle checked={Boolean(value)} onChange={({ detail }) => onChange(detail.checked)}>
          {Boolean(value) ? 'Enabled' : 'Disabled'}
        </Toggle>
      </FormField>
    );
  }
  if (prop.enum && prop.enum.length > 0) {
    return (
      <FormField label={label} description={prop.description} constraintText={constraint} errorText={error}>
        <Select
          selectedOption={value !== undefined && value !== '' ? { value: String(value), label: String(value) } : null}
          onChange={({ detail }) => {
            const raw = detail.selectedOption.value ?? '';
            onChange(prop.type === 'number' || typeof prop.enum?.[0] === 'number' ? Number(raw) : raw);
          }}
          options={prop.enum.map((e) => ({ value: String(e), label: String(e) }))}
          placeholder={`Choose ${label.toLowerCase()}`}
        />
      </FormField>
    );
  }
  if (prop.type === 'array') {
    const display = Array.isArray(value) ? (value as unknown[]).map(String).join(', ') : String(value ?? '');
    return (
      <FormField label={label} description={prop.description ?? 'Comma-separated values'} constraintText={constraint} errorText={error}>
        <Input
          value={display}
          onChange={({ detail }) => onChange(detail.value.split(',').map((s) => s.trim()).filter(Boolean))}
          placeholder="value-1, value-2"
        />
      </FormField>
    );
  }
  if (prop.type === 'number' || prop.type === 'integer') {
    return (
      <FormField label={label} description={prop.description} constraintText={constraint} errorText={error}>
        <Input
          type="number"
          inputMode="decimal"
          value={value === undefined ? '' : String(value)}
          onChange={({ detail }) => onChange(detail.value === '' ? undefined : Number(detail.value))}
        />
      </FormField>
    );
  }
  return (
    <FormField label={label} description={prop.description} constraintText={constraint} errorText={error}>
      <Input value={String(value ?? '')} onChange={({ detail }) => onChange(detail.value)} />
    </FormField>
  );
}

// ---------- mapping row ----------

interface EntityOption {
  value: string;
  label: string;
  description?: string;
}

function MappingRowEditor({
  row, fields, onChange, onRemove,
}: {
  row: MappingRow;
  fields: DiscoveredField[];
  onChange: (r: MappingRow) => void;
  onRemove: () => void;
}): JSX.Element {
  const [entityOptions, setEntityOptions] = useState<EntityOption[]>([]);

  async function loadEntities(q: string): Promise<void> {
    if (!q) return;
    try {
      const r = await api.get<{ items: { entity_id: string; display_name: string; types: string[] }[] }>(
        `/api/v1/entities?q=${encodeURIComponent(q)}&limit=8`,
      );
      setEntityOptions(r.items.map((e) => ({ value: e.entity_id, label: e.entity_id, description: `${e.display_name} — ${e.types.join(', ')}` })));
    } catch {
      /* suggestions unavailable */
    }
  }

  return (
    <ColumnLayout columns={4}>
      <FormField label="Source field" constraintText="Required">
        <Select
          selectedOption={row.source_field ? { value: row.source_field, label: row.source_field } : null}
          onChange={({ detail }) => {
            const f = fields.find((x) => x.name === detail.selectedOption.value);
            onChange({ ...row, source_field: detail.selectedOption.value ?? '', unit_from: f?.unit ?? row.unit_from, unit_to: f?.unit ?? row.unit_to });
          }}
          options={fields.map((f) => ({ value: f.name, label: f.name, description: f.unit ? `${f.type}, ${f.unit}` : f.type }))}
          placeholder="Choose field"
        />
      </FormField>
      <FormField label="Target entity" constraintText="Required">
        <Autosuggest
          value={row.target_entity}
          onChange={({ detail }) => {
            onChange({ ...row, target_entity: detail.value });
            void loadEntities(detail.value);
          }}
          options={entityOptions}
          placeholder="twn-tide-t1"
          enteredTextLabel={(v) => `Use "${v}"`}
          ariaLabel="Target entity"
        />
      </FormField>
      <FormField label="Channel" constraintText="Required">
        <Input value={row.target_channel} onChange={({ detail }) => onChange({ ...row, target_channel: detail.value })} placeholder="water_level" />
      </FormField>
      <FormField label="Units / transform" secondaryControl={<Button iconName="remove" onClick={onRemove} ariaLabel="Remove mapping" />}>
        <SpaceBetween direction="horizontal" size="xs">
          <Select
            selectedOption={{ value: row.unit_from, label: row.unit_from }}
            onChange={({ detail }) => onChange({ ...row, unit_from: detail.selectedOption.value ?? '1' })}
            options={UNIT_OPTIONS.map((u) => ({ value: u, label: u }))}
            ariaLabel="Unit from"
          />
          <Select
            selectedOption={{ value: row.unit_to, label: row.unit_to }}
            onChange={({ detail }) => onChange({ ...row, unit_to: detail.selectedOption.value ?? '1' })}
            options={UNIT_OPTIONS.map((u) => ({ value: u, label: u }))}
            ariaLabel="Unit to"
          />
          <Input
            value={row.transform}
            onChange={({ detail }) => onChange({ ...row, transform: detail.value })}
            placeholder="x * 1.0 (optional)"
            ariaLabel="Transform expression"
          />
        </SpaceBetween>
      </FormField>
    </ColumnLayout>
  );
}
