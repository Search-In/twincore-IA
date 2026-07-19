/**
 * Developer Portal (§12 FR-API-001/002, D1-3): rendered OpenAPI reference,
 * auth quickstart, try-it console with rate-limit header visibility, changelog.
 * White-label aware — product name comes from the tenant theme (FR-API-002).
 */

import { useEffect, useMemo, useState } from 'react';
import Alert from '@cloudscape-design/components/alert';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import ExpandableSection from '@cloudscape-design/components/expandable-section';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import Select, { type SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Spinner from '@cloudscape-design/components/spinner';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table from '@cloudscape-design/components/table';
import Tabs from '@cloudscape-design/components/tabs';
import { useNavigate } from 'react-router-dom';
import { api } from '../../api/client';
import { useSession } from '../../state/session';
import {
  EVALUATION_KEY, METHOD_COLOR, groupByTag, knownFullKey, useMintedSecrets,
  type ApiKeyView, type EndpointRow, type OpenApiSpec, type SpecParameter,
} from './portalShared';

/** Example substitutions so parameterised GET routes are executable in the console. */
const TRY_IT_EXAMPLES: Record<string, string> = {
  '/api/v1/entities': '/api/v1/entities?type=port.Berth&limit=5',
  '/api/v1/entities/{id}': '/api/v1/entities/twn-berth-b4',
  '/api/v1/entities/{id}/card': '/api/v1/entities/twn-qc-05/card',
  '/api/v1/telemetry/latest': '/api/v1/telemetry/latest?entity=twn-tide-t1&channel=water_level',
  '/api/v1/port-calls': '/api/v1/port-calls?window_h=48',
  '/api/v1/audit': '/api/v1/audit?limit=10',
};

interface TryItResult {
  url: string;
  status: number;
  statusText: string;
  headers: [string, string][];
  body: string;
  dataMode?: string;
  tookMs: number;
}

export default function PortalPage(): JSX.Element {
  const [spec, setSpec] = useState<OpenApiSpec | null>(null);
  const [specError, setSpecError] = useState<string | null>(null);
  const theme = useSession((s) => s.theme);
  const navigate = useNavigate();

  useEffect(() => {
    api.get<OpenApiSpec>('/api/v1/openapi.json').then(setSpec).catch((e: Error) => setSpecError(e.message));
  }, []);

  const productName = theme.product_name ?? 'IA TwinCore';
  const quickstart = [
    `# 1. Read-scoped evaluation credential (documented, rate-limited 120 req/min)`,
    `curl -s -H 'x-api-key: ${EVALUATION_KEY.full_key}' \\`,
    `  '${window.location.origin}/api/v1/entities?type=port.Berth&limit=5'`,
    ``,
    `# 2. Watch the traffic controls answer on every keyed call`,
    `curl -si -H 'x-api-key: ${EVALUATION_KEY.full_key}' \\`,
    `  '${window.location.origin}/api/v1/data-mode' | grep -i x-ratelimit`,
  ].join('\n');

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description={`Public API surface of ${productName} — every console action is available on /api/v1 (INV-6). Mint a key, call the platform, watch rate limits and audit respond.`}
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button onClick={() => navigate('/portal/keys')}>API keys</Button>
              <Button onClick={() => navigate('/portal/webhooks')}>Webhooks</Button>
              <Button onClick={() => navigate('/portal/owasp')}>OWASP Top-10 matrix</Button>
            </SpaceBetween>
          }
        >
          Developer Portal
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Container
          header={
            <Header
              variant="h2"
              description="Machine clients authenticate with an x-api-key header (self-service keys, secret shown once). Console sessions use the demo identity; the compose profile replaces it with Keycloak OIDC (FR-API-003)."
            >
              Authentication quickstart
            </Header>
          }
        >
          <SpaceBetween size="s">
            <pre className="twc-mono">{quickstart}</pre>
            <Box color="text-body-secondary" fontSize="body-s">
              Keys are scoped (entities.read, telemetry.read, graph.read, scenes.write, export.read) and tiered — standard 120, elevated
              600, internal 1,200 requests/min. Exceeding a tier returns 429 with X-RateLimit-Limit / -Remaining / -Reset headers
              (FR-API-004).
            </Box>
          </SpaceBetween>
        </Container>

        {specError ? (
          <Container>
            <StatusIndicator type="error">Failed to load the OpenAPI spec — {specError}</StatusIndicator>
          </Container>
        ) : !spec ? (
          <Container>
            <Spinner /> Loading OpenAPI 3.1 spec…
          </Container>
        ) : (
          <Tabs
            tabs={[
              { id: 'reference', label: 'Endpoint reference', content: <ReferenceTab spec={spec} /> },
              { id: 'tryit', label: 'Try-it console', content: <TryItConsole spec={spec} /> },
              { id: 'changelog', label: 'Changelog', content: <ChangelogTab /> },
            ]}
          />
        )}
      </SpaceBetween>
    </ContentLayout>
  );
}

// ---------------- Endpoint reference ----------------

function ReferenceTab({ spec }: { spec: OpenApiSpec }): JSX.Element {
  const groups = useMemo(() => groupByTag(spec), [spec]);
  const opCount = groups.reduce((n, g) => n + g.rows.length, 0);
  return (
    <SpaceBetween size="m">
      <Container
        header={
          <Header variant="h2" counter={`(${opCount} operations)`} description={spec.info.description}>
            {spec.info.title} — v{spec.info.version} (OpenAPI {spec.openapi})
          </Header>
        }
      >
        <SpaceBetween size="xs">
          {groups.map((g) => (
            <ExpandableSection
              key={g.tag}
              headerText={g.tag}
              headerCounter={`(${g.rows.length})`}
              headerDescription={g.description}
              variant="container"
            >
              <SpaceBetween size="m">
                {g.rows.map((row) => (
                  <EndpointCard key={`${row.method} ${row.path}`} row={row} />
                ))}
              </SpaceBetween>
            </ExpandableSection>
          ))}
        </SpaceBetween>
      </Container>
    </SpaceBetween>
  );
}

function EndpointCard({ row }: { row: EndpointRow }): JSX.Element {
  const params = row.op.parameters ?? [];
  const secured = (row.op.security ?? []).length > 0;
  return (
    <div>
      <SpaceBetween direction="horizontal" size="xs" alignItems="center">
        <Badge color={METHOD_COLOR[row.method] ?? 'grey'}>{row.method}</Badge>
        <span className="twc-mono">{row.path}</span>
        {secured ? <Badge color="grey">auth</Badge> : <Badge color="grey">public</Badge>}
      </SpaceBetween>
      <Box color="text-body-secondary" padding={{ top: 'xxs', bottom: params.length ? 'xs' : 'n' }}>
        {row.op.summary}
      </Box>
      {params.length > 0 && (
        <Table
          variant="embedded"
          items={params}
          trackBy={(p: SpecParameter) => `${p.in}:${p.name}`}
          columnDefinitions={[
            { id: 'name', header: 'Parameter', cell: (p: SpecParameter) => <span className="twc-mono">{p.name}</span> },
            { id: 'in', header: 'In', cell: (p: SpecParameter) => p.in },
            { id: 'type', header: 'Type', cell: (p: SpecParameter) => p.schema?.type ?? 'string' },
            { id: 'req', header: 'Required', cell: (p: SpecParameter) => (p.required ? 'yes' : 'no') },
            { id: 'desc', header: 'Description', cell: (p: SpecParameter) => p.description ?? '—' },
          ]}
        />
      )}
    </div>
  );
}

// ---------------- Try-it console ----------------

function TryItConsole({ spec }: { spec: OpenApiSpec }): JSX.Element {
  const role = useSession((s) => s.role);
  const user = useSession((s) => s.user);
  const minted = useMintedSecrets((s) => s.secrets);
  const [keys, setKeys] = useState<ApiKeyView[]>([]);
  const [endpoint, setEndpoint] = useState<SelectProps.Option | null>(null);
  const [credential, setCredential] = useState<SelectProps.Option>({ label: `Session role — ${role}`, value: 'session' });
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<TryItResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.get<{ items: ApiKeyView[] }>('/api/v1/portal/keys').then((r) => setKeys(r.items)).catch(() => undefined);
  }, []);

  const endpointOptions: SelectProps.Option[] = useMemo(() => {
    const opts: SelectProps.Option[] = [];
    for (const [path, methods] of Object.entries(spec.paths)) {
      const get = methods.get;
      if (!get) continue; // console executes read routes only — mutations belong to real clients
      const example = TRY_IT_EXAMPLES[path];
      if (path.includes('{') && !example) continue;
      opts.push({ label: path, value: example ?? path, description: get.summary, labelTag: get.tags?.[0] });
    }
    return opts.sort((a, b) => String(a.label).localeCompare(String(b.label)));
  }, [spec]);

  const credentialOptions: SelectProps.Option[] = useMemo(() => {
    const opts: SelectProps.Option[] = [{ label: `Session role — ${role}`, value: 'session', description: `Console identity ${user} via x-demo-role` }];
    for (const k of keys.filter((k) => !k.revoked)) {
      const full = knownFullKey(k.key_id, minted);
      opts.push({
        label: `${k.name} (${k.prefix})`,
        value: full ?? `unavailable:${k.key_id}`,
        description: full
          ? k.key_id === EVALUATION_KEY.key_id
            ? 'Documented evaluation key — read scopes'
            : 'Minted this session'
          : 'Secret shown once at mint — not available to this session',
        disabled: !full,
      });
    }
    return opts;
  }, [keys, minted, role, user]);

  const execute = async (): Promise<void> => {
    if (!endpoint?.value) return;
    setRunning(true);
    setError(null);
    const url = String(endpoint.value);
    const headers: Record<string, string> = {};
    if (credential.value === 'session') {
      headers['x-demo-role'] = role;
      headers['x-demo-user'] = user;
    } else {
      headers['x-api-key'] = String(credential.value);
    }
    const t0 = Date.now(); // UI latency measurement — not platform time
    try {
      // Raw fetch by design: the console impersonates an EXTERNAL API consumer
      // (custom x-api-key header + response-header inspection, which the shared
      // client does not expose). Path stays gateway-relative per INV-6.
      const res = await fetch(url, { headers });
      const text = await res.text();
      let pretty = text;
      let dataMode: string | undefined;
      try {
        const parsed = JSON.parse(text) as { data_mode?: string };
        pretty = JSON.stringify(parsed, null, 2);
        if (typeof parsed.data_mode === 'string') dataMode = parsed.data_mode;
      } catch {
        /* non-JSON body */
      }
      setResult({
        url,
        status: res.status,
        statusText: res.statusText,
        headers: [...res.headers.entries()],
        body: pretty.length > 6000 ? `${pretty.slice(0, 6000)}\n… (truncated)` : pretty,
        dataMode,
        tookMs: Date.now() - t0,
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRunning(false);
    }
  };

  const rateHeaders = result?.headers.filter(([k]) => k.toLowerCase().startsWith('x-ratelimit') || k.toLowerCase() === 'retry-after') ?? [];
  const otherHeaders = result?.headers.filter(([k]) => !k.toLowerCase().startsWith('x-ratelimit') && k.toLowerCase() !== 'retry-after') ?? [];

  return (
    <SpaceBetween size="m">
      <Container
        header={
          <Header
            variant="h2"
            description="Execute read routes against this workspace with your session identity or an API key. Keyed calls return X-RateLimit-* headers — run one repeatedly to watch the token bucket drain (FR-API-004)."
          >
            Try-it console
          </Header>
        }
      >
        <SpaceBetween size="m">
          <ColumnLayout columns={2}>
            <div>
              <Box variant="awsui-key-label">Endpoint (GET routes)</Box>
              <Select
                placeholder="Choose an endpoint"
                options={endpointOptions}
                selectedOption={endpoint}
                onChange={({ detail }) => setEndpoint(detail.selectedOption)}
                filteringType="auto"
              />
            </div>
            <div>
              <Box variant="awsui-key-label">Credential</Box>
              <Select
                options={credentialOptions}
                selectedOption={credential}
                onChange={({ detail }) => setCredential(detail.selectedOption)}
              />
            </div>
          </ColumnLayout>
          <SpaceBetween direction="horizontal" size="xs" alignItems="center">
            <Button variant="primary" onClick={() => void execute()} loading={running} disabled={!endpoint}>
              Execute request
            </Button>
            {endpoint?.value ? <span className="twc-mono">GET {String(endpoint.value)}</span> : null}
          </SpaceBetween>

          {error && <StatusIndicator type="error">Request failed — {error}</StatusIndicator>}

          {result && (
            <SpaceBetween size="s">
              <SpaceBetween direction="horizontal" size="xs" alignItems="center">
                <StatusIndicator type={result.status < 400 ? 'success' : 'error'}>
                  HTTP {result.status} {result.statusText}
                </StatusIndicator>
                <Badge color="grey">{result.tookMs} ms</Badge>
                {result.dataMode && (
                  <Badge color={result.dataMode === 'LIVE' ? 'green' : result.dataMode === 'CACHED' ? 'blue' : 'severity-medium'}>
                    {result.dataMode}
                  </Badge>
                )}
              </SpaceBetween>
              {rateHeaders.length > 0 && (
                <KeyValuePairs
                  columns={Math.min(4, rateHeaders.length)}
                  items={rateHeaders.map(([k, v]) => ({ label: k, value: <Badge color="blue">{v}</Badge> }))}
                />
              )}
              {rateHeaders.length === 0 && credential.value !== 'session' && result.status < 400 && (
                <Box color="text-body-secondary" fontSize="body-s">No rate-limit headers — this route is outside the keyed pipeline.</Box>
              )}
              <ExpandableSection headerText={`Response headers (${otherHeaders.length})`} variant="footer">
                <pre className="twc-mono">{otherHeaders.map(([k, v]) => `${k}: ${v}`).join('\n')}</pre>
              </ExpandableSection>
              <pre className="twc-mono">{result.body}</pre>
            </SpaceBetween>
          )}
        </SpaceBetween>
      </Container>
    </SpaceBetween>
  );
}

// ---------------- Changelog ----------------

interface ChangelogEntry {
  version: string;
  date: string;
  title: string;
  entries: string[];
}

function ChangelogTab(): JSX.Element {
  const [items, setItems] = useState<ChangelogEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.get<{ items: ChangelogEntry[] }>('/api/v1/portal/changelog').then((r) => setItems(r.items)).catch((e: Error) => setError(e.message));
  }, []);

  if (error) return <Container><StatusIndicator type="error">Failed to load changelog — {error}</StatusIndicator></Container>;
  if (!items) return <Container><Spinner /> Loading changelog…</Container>;

  return (
    <SpaceBetween size="m">
      <Alert type="info" header="Versioning policy">
        The /api/v1 surface is contract-frozen. Breaking changes require a version bump; the CI spec-diff gate blocks unversioned
        breaking changes (FR-API-001).
      </Alert>
      {items.map((c) => (
        <Container
          key={c.version}
          header={
            <Header variant="h2" description={`Released ${c.date}`} counter={`(${c.entries.length})`}>
              v{c.version} — {c.title}
            </Header>
          }
        >
          <ul>
            {c.entries.map((e, i) => (
              <li key={i}>
                <Box variant="span">{e}</Box>
              </li>
            ))}
          </ul>
        </Container>
      ))}
    </SpaceBetween>
  );
}
