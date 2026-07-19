/**
 * Shield — RBAC & permissions (FR-SEC-001/002, D1-4).
 * Renders the live permission matrix the server enforces (hasPermission per route):
 * 9 built-in role cards with ABAC restriction badges, a resource × role grid,
 * and the attribute-condition model (zone tags, data classification, DATA_MODE).
 */

import { useEffect, useState } from 'react';
import Alert from '@cloudscape-design/components/alert';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Cards from '@cloudscape-design/components/cards';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Spinner from '@cloudscape-design/components/spinner';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Table from '@cloudscape-design/components/table';
import type { RoleId } from '@twincore/shared';
import { api, ApiError } from '../../api/client';
import { useSession } from '../../state/session';

interface MatrixRole {
  role_id: RoleId;
  display_name: string;
  description: string;
  permissions: string[];
  restrictions: { live_ot_data?: boolean; personal_data_unmasked?: boolean };
}

interface MatrixResource {
  resource: string;
  label: string;
  cells: Record<RoleId, 'write' | 'read' | 'none'>;
}

interface RbacMatrix {
  roles: MatrixRole[];
  resources: MatrixResource[];
  attribute_conditions: {
    description: string;
    attributes: { attribute: string; effect: string }[];
    role_flags: ({ role_id: RoleId } & { live_ot_data?: boolean; personal_data_unmasked?: boolean })[];
  };
  source: string;
}

function cellContent(v: 'write' | 'read' | 'none'): JSX.Element {
  if (v === 'write') {
    return (
      <Box color="text-status-success" fontWeight="bold" textAlign="center">
        &#10003; write
      </Box>
    );
  }
  if (v === 'read') {
    return (
      <Box color="text-status-info" textAlign="center">
        read
      </Box>
    );
  }
  return (
    <Box color="text-status-inactive" textAlign="center">
      &mdash;
    </Box>
  );
}

export default function RbacPage(): JSX.Element {
  const currentRole = useSession((s) => s.role);
  const [matrix, setMatrix] = useState<RbacMatrix | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<RbacMatrix>('/api/v1/rbac/matrix')
      .then(setMatrix)
      .catch((e: unknown) => setError(e instanceof ApiError ? e.message : 'RBAC matrix unavailable'));
  }, []);

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Nine built-in roles with a dot-namespaced permission model — this grid is computed live by the same hasPermission() the server runs on every route, so what you see here is what is enforced."
        >
          RBAC & permissions
        </Header>
      }
    >
      <SpaceBetween size="l">
        <Alert type="info" header="Role switching">
          Switch the session role from the identity menu in the top navigation — every switch is an audited event, and this page re-highlights your active role. Try Viewer, then open the Audit ledger to see the enforcement denial appear (FR-SEC-001, FR-SEC-002).
        </Alert>

        {error ? <StatusIndicator type="error">{error}</StatusIndicator> : null}
        {!matrix && !error ? <Spinner size="large" /> : null}

        {matrix ? (
          <>
            <Cards
              cardDefinition={{
                header: (r: MatrixRole) => (
                  <SpaceBetween direction="horizontal" size="xs" alignItems="center">
                    <Box fontWeight="bold">{r.display_name}</Box>
                    {r.role_id === currentRole ? <Badge color="blue">current session</Badge> : null}
                  </SpaceBetween>
                ),
                sections: [
                  { id: 'desc', content: (r: MatrixRole) => <Box color="text-body-secondary">{r.description}</Box> },
                  {
                    id: 'restrictions',
                    header: 'Attribute conditions',
                    content: (r: MatrixRole) => (
                      <SpaceBetween direction="horizontal" size="xs">
                        {r.restrictions.personal_data_unmasked ? (
                          <Badge color="green">personal data unmasked</Badge>
                        ) : (
                          <Badge color="grey">personal data masked</Badge>
                        )}
                        {r.restrictions.live_ot_data === false ? <Badge color="red">no LIVE OT data</Badge> : null}
                        <Badge color="grey">{`${r.permissions.length} grants`}</Badge>
                      </SpaceBetween>
                    ),
                  },
                  {
                    id: 'perms',
                    header: 'Permission grants',
                    content: (r: MatrixRole) => <span className="twc-mono">{r.permissions.join('  ')}</span>,
                  },
                ],
              }}
              cardsPerRow={[{ cards: 1 }, { minWidth: 560, cards: 2 }, { minWidth: 900, cards: 3 }]}
              items={matrix.roles}
              trackBy="role_id"
              header={
                <Header variant="h2" counter={`(${matrix.roles.length})`} description="Built-in roles — Keycloak group-mapped in the compose profile; demo identity is header-based">
                  Roles
                </Header>
              }
            />

            <Table
              header={
                <Header
                  variant="h2"
                  counter={`(${matrix.resources.length} resources)`}
                  description={`Computed from ${matrix.source}`}
                >
                  Permission matrix — resource &times; role
                </Header>
              }
              items={matrix.resources}
              trackBy="resource"
              resizableColumns
              stickyHeader
              wrapLines={false}
              columnDefinitions={[
                {
                  id: 'resource',
                  header: 'Resource',
                  cell: (row: MatrixResource) => <Box fontWeight="bold">{row.label}</Box>,
                },
                ...matrix.roles.map((r) => ({
                  id: r.role_id,
                  header:
                    r.role_id === currentRole ? (
                      <SpaceBetween direction="horizontal" size="xxs" alignItems="center">
                        <span>{r.display_name}</span>
                        <Badge color="blue">you</Badge>
                      </SpaceBetween>
                    ) : (
                      r.display_name
                    ),
                  cell: (row: MatrixResource) => cellContent(row.cells[r.role_id]),
                  width: 118,
                })),
              ]}
              empty={
                <Box textAlign="center" color="text-body-secondary" padding="l">
                  Matrix unavailable — the audit service publishes it at /api/v1/rbac/matrix.
                </Box>
              }
            />

            <Table
              header={
                <Header variant="h2" description={matrix.attribute_conditions.description}>
                  ABAC attribute conditions
                </Header>
              }
              variant="container"
              items={matrix.attribute_conditions.attributes}
              trackBy="attribute"
              columnDefinitions={[
                { id: 'attribute', header: 'Attribute', cell: (a) => <span className="twc-mono">{a.attribute}</span>, width: 260 },
                { id: 'effect', header: 'Effect', cell: (a) => a.effect },
              ]}
            />
          </>
        ) : null}
      </SpaceBetween>
    </ContentLayout>
  );
}
