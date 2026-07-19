/**
 * White-Label Theming (FR-LIC-002, §16) — the 30-second brand flip. Presets and
 * custom tokens PUT to the tenant; the shell re-reads theme tokens immediately
 * (product name, accent, footer legal). Config, not code.
 */

import { useEffect, useState } from 'react';
import Alert from '@cloudscape-design/components/alert';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Flashbar, { type FlashbarProps } from '@cloudscape-design/components/flashbar';
import FormField from '@cloudscape-design/components/form-field';
import Header from '@cloudscape-design/components/header';
import Input from '@cloudscape-design/components/input';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Textarea from '@cloudscape-design/components/textarea';
import type { ThemeTokens } from '@twincore/shared';
import { api, ApiError } from '../../api/client';
import { useSession } from '../../state/session';

interface TenantRow {
  tenant_id: string;
  display_name: string;
  theme: ThemeTokens;
}

export default function ThemingPage(): JSX.Element {
  const [tenant, setTenant] = useState<TenantRow | null>(null);
  const [flash, setFlash] = useState<FlashbarProps.MessageDefinition[]>([]);
  const [busy, setBusy] = useState(false);
  const sessionTheme = useSession((s) => s.theme);

  const [productName, setProductName] = useState('');
  const [productSuffix, setProductSuffix] = useState('');
  const [vendorName, setVendorName] = useState('');
  const [accent, setAccent] = useState('#0972d3');
  const [footerLegal, setFooterLegal] = useState('');

  useEffect(() => {
    api.get<{ items: TenantRow[] }>('/api/v1/tenants').then((r) => {
      const t = r.items[0] ?? null; // platform tenant owns the console brand in demo-lite
      setTenant(t);
      if (t) {
        setProductName(t.theme.product_name);
        setProductSuffix(t.theme.product_suffix);
        setVendorName(t.theme.vendor_name);
        setAccent(t.theme.color_accent);
        setFooterLegal(t.theme.footer_legal);
      }
    }).catch(() => undefined);
  }, []);

  function applyLocally(theme: ThemeTokens): void {
    useSession.getState().setTheme(theme);
    document.documentElement.style.setProperty('--twc-accent', theme.color_accent);
  }

  async function put(body: Record<string, unknown>, label: string): Promise<void> {
    if (!tenant) return;
    setBusy(true);
    try {
      const res = await api.put<{ theme: ThemeTokens }>(`/api/v1/tenants/${tenant.tenant_id}/theme`, body);
      applyLocally(res.theme);
      setTenant({ ...tenant, theme: res.theme });
      setFlash([{
        type: 'success',
        dismissible: true,
        onDismiss: () => setFlash([]),
        id: 'theme-ok',
        header: `${label} applied in one call`,
        content: 'Renaming the product for a licensee is config, not code — shell title, wordmark, accent, and legal strings all re-read from theme tokens.',
      }]);
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : 'theme update failed';
      setFlash([{
        type: 'error',
        dismissible: true,
        onDismiss: () => setFlash([]),
        id: 'theme-err',
        header: 'Theme update rejected',
        content: e instanceof ApiError && e.statusCode === 403 ? `${msg} Switch role to Tenant Admin or Platform Admin in the top navigation.` : msg,
      }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <ContentLayout
      header={
        <Header variant="h1" description="Theme JSON per tenant drives the entire UI, portal, and reports (FR-LIC-002). Flip from IA TwinCore to a neutral client brand live — the 30-second white-label demo.">
          White-Label Theming
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Flashbar items={flash} />

        <Container header={<Header variant="h2" description="Tokens currently served to every surface of this console.">Current theme</Header>}>
          <KeyValuePairs
            columns={3}
            items={[
              { label: 'Product name', value: sessionTheme.product_name },
              { label: 'Suffix', value: sessionTheme.product_suffix },
              { label: 'Vendor', value: sessionTheme.vendor_name },
              {
                label: 'Accent',
                value: (
                  <SpaceBetween direction="horizontal" size="xs">
                    <span style={{ display: 'inline-block', width: 16, height: 16, borderRadius: 3, background: sessionTheme.color_accent, verticalAlign: 'middle' }} />
                    <Box variant="code" display="inline">{sessionTheme.color_accent}</Box>
                  </SpaceBetween>
                ),
              },
              { label: 'Theme id', value: <Badge color="grey">{sessionTheme.theme_id}</Badge> },
              { label: 'Portal domain', value: <Box variant="code">{sessionTheme.portal_domain}</Box> },
              { label: 'Footer legal', value: <Box variant="small">{sessionTheme.footer_legal}</Box> },
            ]}
          />
        </Container>

        <Container
          header={
            <Header
              variant="h2"
              description="One click per preset — the PUT is audited and pushed to every connected client."
              actions={
                <SpaceBetween direction="horizontal" size="xs">
                  <Button loading={busy} onClick={() => void put({ theme_id: 'ia-twincore' }, 'IA TwinCore brand')}>Apply IA TwinCore</Button>
                  <Button loading={busy} variant="primary" onClick={() => void put({ theme_id: 'neutral-client' }, 'Neutral client brand')}>
                    Apply neutral client brand
                  </Button>
                </SpaceBetween>
              }
            >
              Preset flip
            </Header>
          }
        >
          <Box color="text-body-secondary">
            The neutral preset (“Port Digital Twin — Operations Platform”) demonstrates licensee delivery without inventing a client identity — no real names, per the honesty rules.
          </Box>
        </Container>

        <Container header={<Header variant="h2" description="Edit tokens directly and save as a custom theme for this tenant.">Custom tokens</Header>}>
          <SpaceBetween size="m">
            <ColumnLayout columns={2}>
              <FormField label="Product name">
                <Input value={productName} onChange={({ detail }) => setProductName(detail.value)} />
              </FormField>
              <FormField label="Product suffix">
                <Input value={productSuffix} onChange={({ detail }) => setProductSuffix(detail.value)} />
              </FormField>
              <FormField label="Vendor name">
                <Input value={vendorName} onChange={({ detail }) => setVendorName(detail.value)} />
              </FormField>
              <FormField label="Accent color" description="Primary action / brand accent token.">
                <SpaceBetween direction="horizontal" size="xs">
                  <input
                    type="color"
                    value={accent}
                    onChange={(e) => setAccent(e.target.value)}
                    aria-label="Accent color"
                    style={{ width: 36, height: 28, padding: 0, border: '1px solid #7d8998', borderRadius: 4, background: 'transparent' }}
                  />
                  <Box variant="code" display="inline">{accent}</Box>
                  <Box display="inline" padding={{ left: 's' }}>
                    <span style={{ display: 'inline-block', padding: '2px 10px', borderRadius: 4, background: accent, color: '#ffffff', fontSize: 12 }}>
                      {productName || 'Preview'}
                    </span>
                  </Box>
                </SpaceBetween>
              </FormField>
            </ColumnLayout>
            <FormField label="Footer legal" stretch>
              <Textarea rows={2} value={footerLegal} onChange={({ detail }) => setFooterLegal(detail.value)} />
            </FormField>
            <Button
              loading={busy}
              onClick={() =>
                void put(
                  {
                    theme_id: `custom-${Date.now()}`,
                    product_name: productName,
                    product_suffix: productSuffix,
                    vendor_name: vendorName,
                    logo_text: productName,
                    color_accent: accent,
                    color_accent_dark: accent,
                    footer_legal: footerLegal,
                  },
                  'Custom theme',
                )
              }
            >
              Save & apply custom theme
            </Button>
            <Alert type="info">
              In the deployment profile the same tokens feed the API portal, PDF reports, and e-mail templates; logo assets and portal domain are additional token fields.
            </Alert>
          </SpaceBetween>
        </Container>
      </SpaceBetween>
    </ContentLayout>
  );
}
