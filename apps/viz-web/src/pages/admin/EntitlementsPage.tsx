/**
 * Entitlements (FR-LIC-003, §16) — signed license per tenant: edition, module
 * feature gates, seats, expiry, Ed25519 signature line, grace period, and the
 * telemetry-free offline-operation posture (Gov-friendly).
 */

import { useEffect, useState } from 'react';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import ColumnLayout from '@cloudscape-design/components/column-layout';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import KeyValuePairs from '@cloudscape-design/components/key-value-pairs';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Spinner from '@cloudscape-design/components/spinner';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import type { Entitlement } from '@twincore/shared';
import { api } from '../../api/client';

interface ModuleGate {
  key: string;
  label: string;
  enabled: boolean;
}

interface Verification {
  algorithm: string;
  status: string;
  offline_operation: string;
}

const ist = (iso: string): string =>
  new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });

const EDITION_COLOR: Record<string, 'green' | 'blue' | 'grey'> = { enterprise: 'green', standard: 'blue', evaluation: 'grey' };

export default function EntitlementsPage(): JSX.Element {
  const [licenses, setLicenses] = useState<Entitlement[]>([]);
  const [verification, setVerification] = useState<Verification | null>(null);
  const [modulesByTenant, setModulesByTenant] = useState<Record<string, ModuleGate[]>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get<{ items: Entitlement[]; verification: Verification }>('/api/v1/entitlements')
      .then(async (r) => {
        setLicenses(r.items);
        setVerification(r.verification);
        const gates: Record<string, ModuleGate[]> = {};
        for (const lic of r.items) {
          const m = await api.get<{ modules: ModuleGate[] }>(`/api/v1/entitlements/modules?tenant=${lic.tenant_id}`);
          gates[lic.tenant_id] = m.modules;
        }
        setModulesByTenant(gates);
      })
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, []);

  return (
    <ContentLayout
      header={
        <Header variant="h1" description="Signed license files declare tenant, edition, modules, seats, and expiry. Feature gates render locked cards with upgrade hints — never broken screens.">
          Entitlements
        </Header>
      }
    >
      <SpaceBetween size="l">
        {loading ? (
          <Box textAlign="center" padding="xl"><Spinner size="large" /></Box>
        ) : (
          licenses.map((lic) => (
            <Container
              key={lic.tenant_id}
              header={
                <Header
                  variant="h2"
                  actions={<Badge color={EDITION_COLOR[lic.edition] ?? 'grey'}>{lic.edition}</Badge>}
                  description={`License for tenant ${lic.tenant_id}`}
                >
                  {lic.tenant_id}
                </Header>
              }
            >
              <SpaceBetween size="m">
                <KeyValuePairs
                  columns={4}
                  items={[
                    { label: 'Seats', value: lic.seats.toLocaleString('en-IN') },
                    { label: 'Expiry (IST)', value: ist(lic.expiry) },
                    { label: 'Grace period', value: `${lic.grace_days} days` },
                    { label: 'Signature', value: <Box variant="code" fontSize="body-s">{lic.signature}</Box> },
                  ]}
                />
                <Box variant="h3">Module gates</Box>
                <ColumnLayout columns={4} variant="text-grid">
                  {(modulesByTenant[lic.tenant_id] ?? []).map((m) => (
                    <div key={m.key}>
                      {m.enabled ? (
                        <StatusIndicator type="success">{m.label}</StatusIndicator>
                      ) : (
                        <StatusIndicator type="stopped" colorOverride="grey">{m.label} — locked</StatusIndicator>
                      )}
                      <Box variant="small" color="text-body-secondary">{m.key}</Box>
                    </div>
                  ))}
                </ColumnLayout>
              </SpaceBetween>
            </Container>
          ))
        )}

        <Container header={<Header variant="h2">How feature gating works</Header>}>
          <SpaceBetween size="s">
            <Box>
              The entitlement service verifies an <strong>Ed25519-signed license file</strong> declaring tenant, edition, enabled modules, seats, and expiry.
              Middleware gates each module route; the UI renders locked states with upgrade hints instead of hiding or breaking screens.
            </Box>
            {verification ? (
              <KeyValuePairs
                columns={2}
                items={[
                  { label: 'Signature algorithm', value: verification.algorithm },
                  { label: 'Verification status (this profile)', value: verification.status },
                ]}
              />
            ) : null}
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Offline operation</Header>}>
          <Box>
            {verification?.offline_operation ??
              'License verification is fully offline: no phone-home, no telemetry. Expiry is enforced locally with the declared grace period — suitable for air-gapped and Government deployments.'}
          </Box>
        </Container>
      </SpaceBetween>
    </ContentLayout>
  );
}
