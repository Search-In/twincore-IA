/**
 * Webhooks — outbound subscriptions with delivery log (§12 FR-API-005, D1-3).
 * URL creation runs the SSRF egress-deny policy (OWASP API-7) — a 400 here is
 * the control working, and the page says so. Deliveries are HMAC-SHA256 signed;
 * demo profile records simulated deliveries (no network egress).
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import Alert from '@cloudscape-design/components/alert';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ContentLayout from '@cloudscape-design/components/content-layout';
import CopyToClipboard from '@cloudscape-design/components/copy-to-clipboard';
import Flashbar, { type FlashbarProps } from '@cloudscape-design/components/flashbar';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import Modal from '@cloudscape-design/components/modal';
import SpaceBetween from '@cloudscape-design/components/space-between';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table from '@cloudscape-design/components/table';
import { useNavigate } from 'react-router-dom';
import { api, ApiError } from '../../api/client';
import { fmtIst, type WebhookDelivery, type WebhookView } from './portalShared';

interface WebhookListResponse {
  total: number;
  items: WebhookView[];
  egress_policy: string;
}

interface CreatedWebhook extends WebhookView {
  signing_secret: string;
  secret_notice: string;
}

/** Expandable-row union: subscription rows expand into their delivery rows. */
type Row =
  | { rid: string; kind: 'sub'; sub: WebhookView }
  | { rid: string; kind: 'delivery'; sub: WebhookView; d: WebhookDelivery };

export default function WebhooksPage(): JSX.Element {
  const [subs, setSubs] = useState<WebhookView[]>([]);
  const [policy, setPolicy] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Row[]>([]);
  const [expanded, setExpanded] = useState<Row[]>([]);
  const [flash, setFlash] = useState<FlashbarProps.MessageDefinition[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [created, setCreated] = useState<CreatedWebhook | null>(null);
  const navigate = useNavigate();

  // form
  const [name, setName] = useState('');
  const [url, setUrl] = useState('https://');
  const [topic, setTopic] = useState('tw.*.*.alerts');
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(() => {
    setLoading(true);
    api
      .get<WebhookListResponse>('/api/v1/portal/webhooks')
      .then((r) => {
        setSubs(r.items);
        setPolicy(r.egress_policy);
      })
      .catch((e: Error) => setFlash([{ type: 'error', content: `Failed to load webhooks — ${e.message}`, dismissible: true, id: 'load-err', onDismiss: () => setFlash([]) }]))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => refresh(), [refresh]);

  const rows: Row[] = useMemo(() => subs.map((sub) => ({ rid: sub.webhook_id, kind: 'sub', sub })), [subs]);

  const childRows = useCallback(
    (row: Row): Row[] =>
      row.kind === 'sub'
        ? row.sub.deliveries.map((d) => ({ rid: `${row.sub.webhook_id}:${d.event_id}`, kind: 'delivery' as const, sub: row.sub, d }))
        : [],
    [],
  );

  const selectedSub = selected[0]?.kind === 'sub' ? selected[0].sub : null;

  const doCreate = async (): Promise<void> => {
    setBusy(true);
    setFormError(null);
    try {
      const res = await api.post<CreatedWebhook>('/api/v1/portal/webhooks', { name, url, topic_filter: topic });
      setCreateOpen(false);
      setName('');
      setUrl('https://');
      setCreated(res);
      refresh();
    } catch (e) {
      setFormError(e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const doTest = async (): Promise<void> => {
    if (!selectedSub) return;
    setBusy(true);
    try {
      await api.post(`/api/v1/portal/webhooks/${selectedSub.webhook_id}/test`);
      setFlash([{ type: 'success', content: `Simulated signed delivery recorded for '${selectedSub.name}' — expand the row to inspect ts, status and signature.`, dismissible: true, id: 'tested', onDismiss: () => setFlash([]) }]);
      refresh();
    } catch (e) {
      setFlash([{ type: 'error', content: `Test failed — ${e instanceof ApiError ? e.message : String(e)}`, dismissible: true, id: 'test-err', onDismiss: () => setFlash([]) }]);
    } finally {
      setBusy(false);
    }
  };

  const doDelete = async (): Promise<void> => {
    if (!selectedSub) return;
    setBusy(true);
    try {
      await api.del(`/api/v1/portal/webhooks/${selectedSub.webhook_id}`);
      setSelected([]);
      setFlash([{ type: 'success', content: `Subscription '${selectedSub.name}' deleted (audited).`, dismissible: true, id: 'deleted', onDismiss: () => setFlash([]) }]);
      refresh();
    } catch (e) {
      setFlash([{ type: 'error', content: `Delete failed — ${e instanceof ApiError ? e.message : String(e)}`, dismissible: true, id: 'del-err', onDismiss: () => setFlash([]) }]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Outbound event subscriptions on the platform bus (topic filters like tw.*.*.alerts). Deliveries are HMAC-SHA256 signed with a per-subscription secret. Demo profile records simulated deliveries — the compose profile POSTs with retries and a dead-letter queue."
          actions={<Button onClick={() => navigate('/portal')}>Developer portal</Button>}
        >
          Webhooks
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Flashbar items={flash} />
        <Table
          header={
            <Header
              variant="h2"
              counter={`(${subs.length})`}
              description="Expand a subscription to see its delivery log — timestamp, HTTP status, attempt, signature."
              actions={
                <SpaceBetween direction="horizontal" size="xs">
                  <Button iconName="refresh" onClick={refresh} ariaLabel="Refresh webhooks" />
                  <Button disabled={!selectedSub} onClick={() => void doTest()} loading={busy && !!selectedSub}>
                    Send test event
                  </Button>
                  <Button disabled={!selectedSub} onClick={() => void doDelete()}>
                    Delete
                  </Button>
                  <Button variant="primary" onClick={() => setCreateOpen(true)}>
                    Create subscription
                  </Button>
                </SpaceBetween>
              }
            >
              Subscriptions
            </Header>
          }
          variant="container"
          items={rows}
          trackBy="rid"
          loading={loading}
          loadingText="Loading webhook subscriptions"
          selectionType="single"
          selectedItems={selected}
          onSelectionChange={({ detail }) => setSelected(detail.selectedItems as Row[])}
          isItemDisabled={(row: Row) => row.kind === 'delivery'}
          expandableRows={{
            getItemChildren: childRows,
            isItemExpandable: (row: Row) => row.kind === 'sub' && row.sub.deliveries.length > 0,
            expandedItems: expanded,
            onExpandableItemToggle: ({ detail }) =>
              setExpanded((prev) =>
                detail.expanded ? [...prev, detail.item as Row] : prev.filter((r) => r.rid !== (detail.item as Row).rid),
              ),
          }}
          columnDefinitions={[
            {
              id: 'name',
              header: 'Subscription / delivery',
              cell: (row: Row) =>
                row.kind === 'sub' ? (
                  <SpaceBetween direction="horizontal" size="xs" alignItems="center">
                    <span>{row.sub.name}</span>
                    {!row.sub.active && <Badge color="grey">inactive</Badge>}
                  </SpaceBetween>
                ) : (
                  <span className="twc-mono">{fmtIst(row.d.ts)}</span>
                ),
            },
            {
              id: 'target',
              header: 'Target URL / event',
              cell: (row: Row) => <span className="twc-mono">{row.kind === 'sub' ? row.sub.url : row.d.event_id}</span>,
            },
            {
              id: 'topic',
              header: 'Topic filter / status',
              cell: (row: Row) =>
                row.kind === 'sub' ? (
                  <span className="twc-mono">{row.sub.topic_filter}</span>
                ) : row.d.status === 200 ? (
                  <StatusIndicator type="success">200 (simulated)</StatusIndicator>
                ) : (
                  <StatusIndicator type="error">{String(row.d.status)}</StatusIndicator>
                ),
            },
            {
              id: 'count',
              header: 'Deliveries / attempt',
              cell: (row: Row) => (row.kind === 'sub' ? row.sub.delivery_count.toLocaleString('en-IN') : `attempt ${row.d.attempt}`),
            },
            {
              id: 'sig',
              header: 'Secret hint / signature',
              cell: (row: Row) => (
                <span className="twc-mono">
                  {row.kind === 'sub' ? row.sub.secret_hint : `${row.d.signature.slice(0, 26)}…${row.d.signature.slice(-6)}`}
                </span>
              ),
            },
            {
              id: 'created',
              header: 'Created (IST)',
              cell: (row: Row) => (row.kind === 'sub' ? fmtIst(row.sub.created_at) : '—'),
            },
          ]}
          empty={
            <Box textAlign="center" color="text-body-secondary" padding="l">
              <SpaceBetween size="xs" alignItems="center">
                <Box variant="strong">No webhook subscriptions</Box>
                <Box color="text-body-secondary">Subscribe an endpoint to receive HMAC-signed alert events from the bus.</Box>
                <Button onClick={() => setCreateOpen(true)}>Create subscription</Button>
              </SpaceBetween>
            </Box>
          }
        />

        <Alert type="info" header="Egress policy (OWASP API-7 — SSRF)">
          {policy ||
            'Outbound webhook targets must be public http(s) URLs. Localhost, RFC-1918/link-local ranges and .internal/.local hosts are denied before storage.'}
        </Alert>
      </SpaceBetween>

      {/* Create modal */}
      <Modal
        visible={createOpen}
        onDismiss={() => setCreateOpen(false)}
        header="Create webhook subscription"
        footer={
          <Box float="right">
            <SpaceBetween direction="horizontal" size="xs">
              <Button variant="link" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button variant="primary" onClick={() => void doCreate()} loading={busy} disabled={!name.trim() || !url.trim()}>
                Create
              </Button>
            </SpaceBetween>
          </Box>
        }
      >
        <SpaceBetween size="m">
          {formError && (
            <Alert type="error" header="Rejected by the egress policy — this is the SSRF control (OWASP API-7)">
              <SpaceBetween size="xs">
                <Box>{formError}</Box>
                <Box color="text-body-secondary" fontSize="body-s">
                  Try http://169.254.169.254/ or http://localhost:4400/ to see the deny in action — then use a public https URL.
                </Box>
              </SpaceBetween>
            </Alert>
          )}
          <FormField label="Name">
            <Input value={name} onChange={({ detail }) => setName(detail.value)} placeholder="e.g. tos-alert-bridge" />
          </FormField>
          <FormField
            label="Target URL"
            description="Validated against the SSRF egress-deny policy before it is stored — private and loopback targets return 400."
          >
            <Input value={url} onChange={({ detail }) => setUrl(detail.value)} placeholder="https://example.com/hooks/twincore" />
          </FormField>
          <FormField label="Topic filter" description="Canonical bus topics: tw.{tenant}.{workspace}.alerts — wildcards allowed.">
            <Input value={topic} onChange={({ detail }) => setTopic(detail.value)} />
          </FormField>
        </SpaceBetween>
      </Modal>

      {/* Secret-once modal */}
      <Modal
        visible={!!created}
        onDismiss={() => setCreated(null)}
        header="Subscription created — store the signing secret"
        footer={
          <Box float="right">
            <Button variant="primary" onClick={() => setCreated(null)}>I have stored it</Button>
          </Box>
        }
      >
        {created && (
          <SpaceBetween size="m">
            <Alert type="warning" header="Shown once">
              {created.secret_notice} The table will only show {created.secret_hint}.
            </Alert>
            <FormField label="Signing secret">
              <SpaceBetween direction="horizontal" size="xs" alignItems="center">
                <span className="twc-mono">{created.signing_secret}</span>
                <CopyToClipboard
                  variant="icon"
                  textToCopy={created.signing_secret}
                  copySuccessText="Secret copied"
                  copyErrorText="Copy failed — select and copy manually"
                  copyButtonAriaLabel="Copy signing secret"
                />
              </SpaceBetween>
            </FormField>
            <Box color="text-body-secondary" fontSize="body-s">
              Verify each delivery: signature header is sha256=HMAC-SHA256(raw_body, secret). Compare with a constant-time equality
              check on your receiver.
            </Box>
          </SpaceBetween>
        )}
      </Modal>
    </ContentLayout>
  );
}
