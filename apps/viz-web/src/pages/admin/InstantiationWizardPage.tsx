/**
 * Workspace Instantiation Wizard (FR-LIC-005; §18 golden-path finale; the
 * 15-minute test §0.3). Five steps: identity → branding → geography → packs →
 * review; POST /api/v1/workspaces, then live 'workspace-ready' push → next steps.
 */

import { useEffect, useMemo, useState } from 'react';
import Alert from '@cloudscape-design/components/alert';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Link from '@cloudscape-design/components/link';
import Multiselect from '@cloudscape-design/components/multiselect';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Spinner from '@cloudscape-design/components/spinner';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Tiles from '@cloudscape-design/components/tiles';
import Toggle from '@cloudscape-design/components/toggle';
import Wizard from '@cloudscape-design/components/wizard';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { ThemeTokens } from '@twincore/shared';
import { api, ApiError } from '../../api/client';
import { liveBus } from '../../state/live';

interface CreatedWorkspace {
  workspace_id: string;
  display_name: string;
  status: string;
  note?: string;
}

const CRS_OPTIONS = [
  { value: 'EPSG:32643', label: 'EPSG:32643 — UTM 43N (west-coast India default)' },
  { value: 'EPSG:32644', label: 'EPSG:32644 — UTM 44N' },
  { value: 'EPSG:4326', label: 'EPSG:4326 — WGS84 geographic' },
];

const PACK_OPTIONS = [
  { value: 'core@1.0.0', label: 'core@1.0.0', description: 'Base twin types: Site, Asset, Sensor, Zone (always installed)' },
  { value: 'port@1.0.0', label: 'port@1.0.0', description: 'Port vertical: berths, cranes, yard, gates, corridor, vessels' },
];

function slugPreview(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || '—';
}

export default function InstantiationWizardPage(): JSX.Element {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [step, setStep] = useState(0);
  const [phase, setPhase] = useState<'form' | 'provisioning' | 'ready'>('form');
  const [error, setError] = useState('');
  const [created, setCreated] = useState<CreatedWorkspace | null>(null);

  const [displayName, setDisplayName] = useState('');
  const [template, setTemplate] = useState(params.get('template') === 'blank' ? 'blank' : 'port');
  const [themes, setThemes] = useState<ThemeTokens[]>([]);
  const [themeId, setThemeId] = useState('neutral-client');
  const [crs, setCrs] = useState('EPSG:32643');
  const [aoi, setAoi] = useState({ w: '72.62', s: '18.82', e: '72.78', n: '18.96' });
  const [packs, setPacks] = useState<string[]>(['core@1.0.0', 'port@1.0.0']);
  const [sampleData, setSampleData] = useState(false); // OFF by default — client workspaces start clean

  useEffect(() => {
    api.get<{ items: ThemeTokens[] }>('/api/v1/themes').then((r) => setThemes(r.items)).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (phase !== 'provisioning' || !created) return;
    const off = liveBus.on('workspace-ready', (payload) => {
      if ((payload as { workspace_id?: string }).workspace_id === created.workspace_id) setPhase('ready');
    });
    // Fallback poll in case the WS frame raced the subscription.
    const t = setInterval(() => {
      api.get<{ items: { workspace_id: string; status: string }[] }>('/api/v1/workspaces').then((r) => {
        if (r.items.find((w) => w.workspace_id === created.workspace_id)?.status === 'ready') setPhase('ready');
      }).catch(() => undefined);
    }, 3000);
    return () => {
      off();
      clearInterval(t);
    };
  }, [phase, created]);

  const theme = themes.find((t) => t.theme_id === themeId);
  const bbox = useMemo(() => {
    const w = parseFloat(aoi.w), s = parseFloat(aoi.s), e = parseFloat(aoi.e), n = parseFloat(aoi.n);
    return Number.isFinite(w) && Number.isFinite(s) && Number.isFinite(e) && Number.isFinite(n) && w < e && s < n ? { w, s, e, n } : null;
  }, [aoi]);

  async function submit(): Promise<void> {
    setError('');
    if (!displayName.trim()) {
      setError('Workspace display name is required (step 1).');
      setStep(0);
      return;
    }
    try {
      const body = {
        display_name: displayName.trim(),
        template,
        theme_id: themeId,
        crs,
        timezone: 'Asia/Kolkata',
        aoi: bbox
          ? { type: 'Polygon' as const, coordinates: [[[bbox.w, bbox.s], [bbox.e, bbox.s], [bbox.e, bbox.n], [bbox.w, bbox.n], [bbox.w, bbox.s]] as [number, number][]] }
          : undefined,
        ontology_packs: packs,
        sample_data: sampleData,
      };
      const ws = await api.post<CreatedWorkspace>('/api/v1/workspaces', body);
      setCreated(ws);
      setPhase('provisioning');
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : 'workspace creation failed';
      setError(e instanceof ApiError && e.statusCode === 403 ? `${msg} Switch role to Tenant Admin or Platform Admin in the top navigation.` : msg);
    }
  }

  if (phase === 'provisioning') {
    return (
      <ContentLayout header={<Header variant="h1">Provisioning workspace</Header>}>
        <Container>
          <SpaceBetween size="m">
            <Box textAlign="center" padding="xl">
              <Spinner size="large" />
              <Box variant="h3" padding={{ top: 's' }}>
                Provisioning “{created?.display_name}” — schema, object-store prefix, ontology packs…
              </Box>
              <Box color="text-body-secondary">Waiting for the live workspace-ready event.</Box>
            </Box>
          </SpaceBetween>
        </Container>
      </ContentLayout>
    );
  }

  if (phase === 'ready') {
    return (
      <ContentLayout header={<Header variant="h1">Workspace ready</Header>}>
        <SpaceBetween size="l">
          <Container header={<Header variant="h2">“{created?.display_name}” is provisioned</Header>}>
            <SpaceBetween size="m">
              <StatusIndicator type="success">
                Workspace {created?.workspace_id} is ready — template {template}, theme {theme?.product_name ?? themeId}, sample data {sampleData ? 'on' : 'off (clean start)'}
              </StatusIndicator>
              {created?.note ? <Alert type="info">{created.note}</Alert> : null}
              <Box variant="h3">Next steps</Box>
              <ColumnLayout columns={3} variant="text-grid">
                <div>
                  <Box variant="awsui-key-label">1. Wire the first data source</Box>
                  <Link onFollow={() => navigate('/connectors/wizard')}>Open the connector wizard</Link>
                  <Box variant="small" color="text-body-secondary">MQTT, OPC UA, Kafka, AIS, HTTP, file drop — first twin lights up live.</Box>
                </div>
                <div>
                  <Box variant="awsui-key-label">2. Invite users & assign roles</Box>
                  <Link onFollow={() => navigate('/shield/rbac')}>Open RBAC administration</Link>
                  <Box variant="small" color="text-body-secondary">Eight platform roles; least privilege by default.</Box>
                </div>
                <div>
                  <Box variant="awsui-key-label">3. Apply the client brand</Box>
                  <Link onFollow={() => navigate('/admin/theming')}>Open white-label theming</Link>
                  <Box variant="small" color="text-body-secondary">Renaming the product for a licensee is config, not code.</Box>
                </div>
              </ColumnLayout>
              <SpaceBetween direction="horizontal" size="xs">
                <Button variant="primary" onClick={() => navigate('/admin/tenants')}>View tenants & workspaces</Button>
                <Button onClick={() => navigate('/admin/templates')}>Back to gallery</Button>
              </SpaceBetween>
            </SpaceBetween>
          </Container>
        </SpaceBetween>
      </ContentLayout>
    );
  }

  return (
    <ContentLayout
      header={
        <Header variant="h1" description="Five steps from template to live workspace — the same flow delivers a client programme workspace on this substrate.">
          New Workspace
        </Header>
      }
    >
      <SpaceBetween size="m">
        {error ? <Alert type="error" header="Cannot create workspace">{error}</Alert> : null}
        <Wizard
          activeStepIndex={step}
          onNavigate={({ detail }) => setStep(detail.requestedStepIndex)}
          onSubmit={() => void submit()}
          onCancel={() => navigate('/admin/templates')}
          i18nStrings={{
            stepNumberLabel: (n) => `Step ${n}`,
            collapsedStepsLabel: (n, count) => `Step ${n} of ${count}`,
            cancelButton: 'Cancel',
            previousButton: 'Previous',
            nextButton: 'Next',
            submitButton: 'Create workspace',
            optional: 'optional',
          }}
          steps={[
            {
              title: 'Name & template',
              content: (
                <Container>
                  <SpaceBetween size="m">
                    <FormField label="Workspace display name" description="Client-facing name; the workspace id is derived as a slug." errorText={!displayName.trim() && step > 0 ? 'Required' : undefined}>
                      <Input value={displayName} onChange={({ detail }) => setDisplayName(detail.value)} placeholder="e.g. Western Seaboard Port Programme" autoFocus />
                    </FormField>
                    <KeyValuePairs columns={2} items={[{ label: 'Workspace id (derived)', value: <Box variant="code">{slugPreview(displayName)}</Box> }, { label: 'Tenant', value: 'intelligent-assist' }]} />
                    <FormField label="Template">
                      <Tiles
                        value={template}
                        onChange={({ detail }) => setTemplate(detail.value)}
                        items={[
                          { value: 'port', label: 'Port Accelerator', description: 'Port ontology, dashboards, scenes, scenario types' },
                          { value: 'blank', label: 'Blank', description: 'Core ontology only — start clean' },
                        ]}
                      />
                    </FormField>
                  </SpaceBetween>
                </Container>
              ),
            },
            {
              title: 'Branding',
              content: (
                <Container>
                  <SpaceBetween size="m">
                    <FormField label="Theme" description="White-label tokens (FR-LIC-002): product name, accent, legal strings — configuration, not code.">
                      <Select
                        selectedOption={theme ? { value: theme.theme_id, label: `${theme.product_name} — ${theme.product_suffix}` } : null}
                        onChange={({ detail }) => setThemeId(detail.selectedOption.value ?? 'neutral-client')}
                        options={themes.map((t) => ({ value: t.theme_id, label: `${t.product_name} — ${t.product_suffix}` }))}
                        placeholder="Choose a theme"
                      />
                    </FormField>
                    {theme ? (
                      <SpaceBetween direction="horizontal" size="s">
                        <span style={{ display: 'inline-block', width: 18, height: 18, borderRadius: 3, background: theme.color_accent, verticalAlign: 'middle' }} />
                        <Box display="inline" fontWeight="bold">{theme.product_name}</Box>
                        <Box display="inline" color="text-body-secondary">{theme.product_suffix}</Box>
                        <Badge color="grey">{theme.theme_id}</Badge>
                        <Box display="inline" variant="small" color="text-body-secondary">vendor: {theme.vendor_name}</Box>
                      </SpaceBetween>
                    ) : null}
                  </SpaceBetween>
                </Container>
              ),
            },
            {
              title: 'Geography',
              content: (
                <Container>
                  <SpaceBetween size="m">
                    <FormField label="Coordinate reference system" description="Working CRS for engineering data; geometry is stored EPSG:4326 (INV-5).">
                      <Select
                        selectedOption={CRS_OPTIONS.find((o) => o.value === crs) ?? null}
                        onChange={({ detail }) => setCrs(detail.selectedOption.value ?? 'EPSG:32643')}
                        options={CRS_OPTIONS}
                      />
                    </FormField>
                    <FormField label="Area of interest (bounding box, degrees)" description="Simple numeric W/S/E/N bounds in this profile; polygon drawing on the ArcGIS map in the deployment profile — stated honestly.">
                      <ColumnLayout columns={4}>
                        <FormField label="West"><Input type="number" step={0.01} value={aoi.w} onChange={({ detail }) => setAoi({ ...aoi, w: detail.value })} /></FormField>
                        <FormField label="South"><Input type="number" step={0.01} value={aoi.s} onChange={({ detail }) => setAoi({ ...aoi, s: detail.value })} /></FormField>
                        <FormField label="East"><Input type="number" step={0.01} value={aoi.e} onChange={({ detail }) => setAoi({ ...aoi, e: detail.value })} /></FormField>
                        <FormField label="North"><Input type="number" step={0.01} value={aoi.n} onChange={({ detail }) => setAoi({ ...aoi, n: detail.value })} /></FormField>
                      </ColumnLayout>
                    </FormField>
                    {bbox ? (
                      <svg width="240" height="150" role="img" aria-label="AOI preview">
                        <rect x="4" y="4" width="232" height="142" fill="none" stroke="#7d8998" strokeDasharray="4 3" />
                        <rect x="52" y="34" width="136" height="82" fill="rgba(9,114,211,0.18)" stroke="#0972d3" strokeWidth="1.5" />
                        <text x="120" y="28" textAnchor="middle" fontSize="10" fill="#7d8998">N {bbox.n.toFixed(2)}</text>
                        <text x="120" y="130" textAnchor="middle" fontSize="10" fill="#7d8998">S {bbox.s.toFixed(2)}</text>
                        <text x="46" y="78" textAnchor="end" fontSize="10" fill="#7d8998">W {bbox.w.toFixed(2)}</text>
                        <text x="194" y="78" fontSize="10" fill="#7d8998">E {bbox.e.toFixed(2)}</text>
                      </svg>
                    ) : (
                      <StatusIndicator type="warning">Bounds must be numeric with W &lt; E and S &lt; N — AOI will be omitted otherwise.</StatusIndicator>
                    )}
                  </SpaceBetween>
                </Container>
              ),
            },
            {
              title: 'Ontology & data',
              content: (
                <Container>
                  <SpaceBetween size="m">
                    <FormField label="Ontology packs" description="core is always installed; add vertical packs as licensed.">
                      <Multiselect
                        selectedOptions={PACK_OPTIONS.filter((o) => packs.includes(o.value))}
                        onChange={({ detail }) => {
                          const next = detail.selectedOptions.map((o) => o.value as string);
                          setPacks(next.includes('core@1.0.0') ? next : ['core@1.0.0', ...next]);
                        }}
                        options={PACK_OPTIONS}
                        keepOpen={false}
                      />
                    </FormField>
                    <FormField label="Sample data" description="Client workspaces start clean — sample data is for internal demo workspaces only.">
                      <Toggle checked={sampleData} onChange={({ detail }) => setSampleData(detail.checked)}>
                        Install fictional Sagarpur sample data {sampleData ? '' : '(off — recommended for client workspaces)'}
                      </Toggle>
                    </FormField>
                  </SpaceBetween>
                </Container>
              ),
            },
            {
              title: 'Review & create',
              content: (
                <Container>
                  <SpaceBetween size="m">
                    <KeyValuePairs
                      columns={3}
                      items={[
                        { label: 'Display name', value: displayName || '—' },
                        { label: 'Workspace id', value: <Box variant="code">{slugPreview(displayName)}</Box> },
                        { label: 'Template', value: template },
                        { label: 'Theme', value: theme ? `${theme.product_name} (${theme.theme_id})` : themeId },
                        { label: 'CRS / timezone', value: `${crs} / Asia/Kolkata` },
                        { label: 'AOI', value: bbox ? `[${bbox.w}, ${bbox.s}] – [${bbox.e}, ${bbox.n}]` : 'none' },
                        { label: 'Ontology packs', value: packs.join(', ') },
                        { label: 'Sample data', value: sampleData ? 'on (demo workspace)' : 'off — clean client start' },
                      ]}
                    />
                    <Alert type="info">
                      Creation is audited and takes a few seconds; you will see the live workspace-ready event, then guided next steps (first connector, users, branding).
                    </Alert>
                  </SpaceBetween>
                </Container>
              ),
            },
          ]}
        />
      </SpaceBetween>
    </ContentLayout>
  );
}
