/**
 * API Keys — self-service credentials (§12 FR-API-002/004, D1-3).
 * Mint (secret shown ONCE), inspect usage/throttling, revoke (audited).
 * The masked-key column is the OWASP API-6 sensitive-flow control in action.
 */

import { useCallback, useEffect, useState } from 'react';
import Alert from '@cloudscape-design/components/alert';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import CopyToClipboard from '@cloudscape-design/components/copy-to-clipboard';
import Flashbar, { type FlashbarProps } from '@cloudscape-design/components/flashbar';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import Modal from '@cloudscape-design/components/modal';
import Multiselect, { type MultiselectProps } from '@cloudscape-design/components/multiselect';
import Select, { type SelectProps } from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table from '@cloudscape-design/components/table';
import { useNavigate } from 'react-router-dom';
import { api, ApiError } from '../../api/client';
import { EVALUATION_KEY, fmtIst, useMintedSecrets, type ApiKeyView, type MintedKeyResponse } from './portalShared';

const SCOPE_OPTIONS: MultiselectProps.Option[] = [
  { value: 'entities.read', label: 'entities.read', description: 'Registry entities, twin cards, relationships' },
  { value: 'telemetry.read', label: 'telemetry.read', description: 'Latest and historical channel data' },
  { value: 'graph.read', label: 'graph.read', description: 'Knowledge-graph queries' },
  { value: 'scenes.write', label: 'scenes.write', description: '3D scene node patches' },
  { value: 'export.read', label: 'export.read', description: 'Exporters (GeoJSON, CSV, glTF)' },
];

const TIER_OPTIONS: SelectProps.Option[] = [
  { value: 'standard', label: 'standard', description: '120 req/min · 10,000 calls/day' },
  { value: 'elevated', label: 'elevated', description: '600 req/min · 1,00,000 calls/day' },
  { value: 'internal', label: 'internal', description: '1,200 req/min · 10,00,000 calls/day' },
];

export default function KeysPage(): JSX.Element {
  const [keys, setKeys] = useState<ApiKeyView[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<ApiKeyView[]>([]);
  const [flash, setFlash] = useState<FlashbarProps.MessageDefinition[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [revokeOpen, setRevokeOpen] = useState(false);
  const [minted, setMinted] = useState<MintedKeyResponse | null>(null);
  const remember = useMintedSecrets((s) => s.remember);
  const navigate = useNavigate();

  // create form state
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<readonly MultiselectProps.Option[]>([SCOPE_OPTIONS[0], SCOPE_OPTIONS[1]]);
  const [tier, setTier] = useState<SelectProps.Option>(TIER_OPTIONS[0]);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(() => {
    setLoading(true);
    api
      .get<{ items: ApiKeyView[] }>('/api/v1/portal/keys')
      .then((r) => {
        setKeys(r.items);
        setSelected((sel) => (sel.length ? r.items.filter((k) => k.key_id === sel[0].key_id) : []));
      })
      .catch((e: Error) => setFlash([{ type: 'error', content: `Failed to load keys — ${e.message}`, dismissible: true, id: 'load-err', onDismiss: () => setFlash([]) }]))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => refresh(), [refresh]);

  const doCreate = async (): Promise<void> => {
    setBusy(true);
    setFormError(null);
    try {
      const res = await api.post<MintedKeyResponse>('/api/v1/portal/keys', {
        name,
        scopes: scopes.map((s) => s.value),
        tier: tier.value,
      });
      remember(res.key_id, res.full_key);
      setCreateOpen(false);
      setName('');
      setMinted(res);
      refresh();
    } catch (e) {
      setFormError(e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const doRevoke = async (): Promise<void> => {
    if (!selected[0]) return;
    setBusy(true);
    try {
      await api.post(`/api/v1/portal/keys/${selected[0].key_id}/revoke`);
      setRevokeOpen(false);
      setFlash([{ type: 'success', content: `Key '${selected[0].name}' revoked — the action is in the audit ledger; calls with it now return 401.`, dismissible: true, id: 'revoked', onDismiss: () => setFlash([]) }]);
      refresh();
    } catch (e) {
      setFlash([{ type: 'error', content: `Revoke failed — ${e instanceof ApiError ? e.message : String(e)}`, dismissible: true, id: 'revoke-err', onDismiss: () => setFlash([]) }]);
      setRevokeOpen(false);
    } finally {
      setBusy(false);
    }
  };

  const curlFor = (fullKey: string): string =>
    `curl -si -H 'x-api-key: ${fullKey}' \\\n  '${window.location.origin}/api/v1/entities?type=port.Berth&limit=5'`;

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Self-service machine credentials scoped to this workspace. Secrets are shown once at mint and stored masked — prefix and last four characters only. Every keyed call is metered; every mint and revoke is audited."
          actions={<Button onClick={() => navigate('/portal')}>Developer portal</Button>}
        >
          API Keys
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Flashbar items={flash} />
        <Table
          header={
            <Header
              variant="h2"
              counter={`(${keys.length})`}
              actions={
                <SpaceBetween direction="horizontal" size="xs">
                  <Button iconName="refresh" onClick={refresh} ariaLabel="Refresh keys" />
                  <Button disabled={!selected[0] || selected[0].revoked} onClick={() => setRevokeOpen(true)}>
                    Revoke
                  </Button>
                  <Button variant="primary" onClick={() => setCreateOpen(true)}>
                    Create key
                  </Button>
                </SpaceBetween>
              }
              description="Usage counters update as keys call the API — throttled requests raise the throttled column (FR-API-004)."
            >
              Workspace keys
            </Header>
          }
          items={keys}
          trackBy="key_id"
          loading={loading}
          loadingText="Loading keys"
          selectionType="single"
          selectedItems={selected}
          onSelectionChange={({ detail }) => setSelected(detail.selectedItems as ApiKeyView[])}
          variant="container"
          columnDefinitions={[
            {
              id: 'name',
              header: 'Name',
              cell: (k: ApiKeyView) => (
                <SpaceBetween direction="horizontal" size="xs" alignItems="center">
                  <span>{k.name}</span>
                  {k.key_id === EVALUATION_KEY.key_id && <Badge color="blue">evaluation key</Badge>}
                </SpaceBetween>
              ),
            },
            { id: 'key', header: 'Key (masked)', cell: (k: ApiKeyView) => <span className="twc-mono">{k.masked_key}</span> },
            {
              id: 'scopes',
              header: 'Scopes',
              cell: (k: ApiKeyView) => (
                <SpaceBetween direction="horizontal" size="xxs">
                  {k.scopes.map((s) => (
                    <Badge key={s} color="grey">{s}</Badge>
                  ))}
                </SpaceBetween>
              ),
            },
            { id: 'tier', header: 'Tier', cell: (k: ApiKeyView) => k.tier },
            { id: 'limit', header: 'Limit/min', cell: (k: ApiKeyView) => k.rate_limit_per_min.toLocaleString('en-IN') },
            {
              id: 'usage',
              header: 'Calls today / total',
              cell: (k: ApiKeyView) => `${k.usage.calls_today.toLocaleString('en-IN')} / ${k.usage.calls_total.toLocaleString('en-IN')}`,
            },
            {
              id: 'throttled',
              header: 'Throttled today',
              cell: (k: ApiKeyView) =>
                k.usage.throttled_today > 0 ? (
                  <StatusIndicator type="warning">{k.usage.throttled_today.toLocaleString('en-IN')}</StatusIndicator>
                ) : (
                  '0'
                ),
            },
            { id: 'last', header: 'Last used (IST)', cell: (k: ApiKeyView) => fmtIst(k.last_used_at) },
            {
              id: 'status',
              header: 'Status',
              cell: (k: ApiKeyView) =>
                k.revoked ? <StatusIndicator type="stopped">Revoked</StatusIndicator> : <StatusIndicator type="success">Active</StatusIndicator>,
            },
          ]}
          empty={
            <Box textAlign="center" color="text-body-secondary" padding="l">
              <SpaceBetween size="xs" alignItems="center">
                <Box variant="strong">No API keys yet</Box>
                <Box color="text-body-secondary">Mint your first key to call the platform from outside the console.</Box>
                <Button onClick={() => setCreateOpen(true)}>Create key</Button>
              </SpaceBetween>
            </Box>
          }
        />

        <Container header={<Header variant="h2" description="The seeded read-scoped credential every evaluator can use immediately.">Evaluation key</Header>}>
          <SpaceBetween size="xs">
            <pre className="twc-mono">{curlFor(EVALUATION_KEY.full_key)}</pre>
            <Box color="text-body-secondary" fontSize="body-s">
              The evaluation key is documented on purpose. Keys you mint are secret-once: the server stores them masked and cannot show
              them again — that behaviour is the OWASP API-6 control, visible on the matrix page.
            </Box>
          </SpaceBetween>
        </Container>
      </SpaceBetween>

      {/* Create modal */}
      <Modal
        visible={createOpen}
        onDismiss={() => setCreateOpen(false)}
        header="Create API key"
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button variant="primary" onClick={() => void doCreate()} loading={busy} disabled={!name.trim() || scopes.length === 0}>
                Mint key
              </Button>
            </SpaceBetween>
          </Box>
        }
      >
        <SpaceBetween size="m">
          {formError && <Alert type="error" header="Could not mint key">{formError}</Alert>}
          <FormField label="Name" description="Shown in the key table and in audit records.">
            <Input value={name} onChange={({ detail }) => setName(detail.value)} placeholder="e.g. yard-planning-batch" />
          </FormField>
          <FormField label="Scopes" description="Least privilege: grant only what the client needs.">
            <Multiselect
              options={SCOPE_OPTIONS}
              selectedOptions={scopes}
              onChange={({ detail }) => setScopes(detail.selectedOptions)}
              placeholder="Choose scopes"
            />
          </FormField>
          <FormField label="Tier" description="Sets the token-bucket rate limit and daily quota (FR-API-004).">
            <Select options={TIER_OPTIONS} selectedOption={tier} onChange={({ detail }) => setTier(detail.selectedOption)} />
          </FormField>
        </SpaceBetween>
      </Modal>

      {/* Secret-once modal */}
      <Modal
        visible={!!minted}
        onDismiss={() => setMinted(null)}
        header="Key minted — store the secret now"
        footer={
          <Box float="right">
            <Button variant="primary" onClick={() => setMinted(null)}>I have stored it</Button>
          </Box>
        }
      >
        {minted && (
          <SpaceBetween size="m">
            <Alert type="warning" header="Shown once">
              {minted.secret_notice} The table will only ever show {minted.prefix}.…{minted.full_key.slice(-4)}.
            </Alert>
            <FormField label="Full key">
              <SpaceBetween direction="horizontal" size="xs" alignItems="center">
                <span className="twc-mono">{minted.full_key}</span>
                <CopyToClipboard
                  variant="icon"
                  textToCopy={minted.full_key}
                  copySuccessText="Key copied"
                  copyErrorText="Copy failed — select and copy manually"
                  copyButtonAriaLabel="Copy full API key"
                />
              </SpaceBetween>
            </FormField>
            <FormField label="Test it" description="Keyed calls return X-RateLimit-* headers; usage appears in the table.">
              <pre className="twc-mono">{curlFor(minted.full_key)}</pre>
            </FormField>
          </SpaceBetween>
        )}
      </Modal>

      {/* Revoke confirm */}
      <Modal
        visible={revokeOpen}
        onDismiss={() => setRevokeOpen(false)}
        header="Revoke API key"
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" onClick={() => setRevokeOpen(false)}>Cancel</Button>
              <Button variant="primary" onClick={() => void doRevoke()} loading={busy}>Revoke key</Button>
            </SpaceBetween>
          </Box>
        }
      >
        {selected[0] && (
          <SpaceBetween size="s">
            <Box>
              Revoke <Box variant="strong" display="inline">{selected[0].name}</Box> ({selected[0].masked_key})? Calls using it will
              immediately return 401. This action is recorded in the audit ledger and cannot be undone.
            </Box>
          </SpaceBetween>
        )}
      </Modal>
    </ContentLayout>
  );
}
