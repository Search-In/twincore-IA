/**
 * Route registry. Each slice owns its page directory; routes here are stable.
 * All pages lazy-load (code splitting keeps first meaningful paint < 3 s, FR-VIZ-002).
 */

import { Suspense, lazy, type ComponentType } from 'react';
import { createBrowserRouter } from 'react-router-dom';
import Box from '@cloudscape-design/components/box';
import Spinner from '@cloudscape-design/components/spinner';
import { AppShell } from './components/AppShell';

function page(loader: () => Promise<{ default: ComponentType }>): JSX.Element {
  const C = lazy(loader);
  return (
    <Suspense
      fallback={
        <Box textAlign="center" padding="xxl">
          <Spinner size="large" />
        </Box>
      }
    >
      <C />
    </Suspense>
  );
}

export const router = createBrowserRouter([
  {
    path: '/',
    element: <AppShell />,
    children: [
      { index: true, element: page(() => import('./pages/overview/OverviewPage')) },
      // Operations
      { path: 'map', element: page(() => import('./pages/map/MapPage')) },
      { path: 'scenes', element: page(() => import('./pages/scenes/ScenesPage')) },
      { path: 'scenes/view/:sceneId', element: page(() => import('./pages/scenes/SceneViewerPage')) },
      { path: 'scenes/compose/:sceneId', element: page(() => import('./pages/scenes/SceneComposerPage')) },
      { path: 'dashboards', element: page(() => import('./pages/dashboards/DashboardsPage')) },
      { path: 'dashboards/:dashboardId', element: page(() => import('./pages/dashboards/DashboardViewPage')) },
      { path: 'port-calls', element: page(() => import('./pages/portcalls/PortCallsPage')) },
      { path: 'alerts', element: page(() => import('./pages/rules/AlertsPage')) },
      { path: 'issues', element: page(() => import('./pages/rules/IssuesPage')) },
      // Registry
      { path: 'registry/entities', element: page(() => import('./pages/registry/EntitiesPage')) },
      { path: 'registry/types', element: page(() => import('./pages/registry/TypesPage')) },
      { path: 'registry/ontology', element: page(() => import('./pages/registry/OntologyPage')) },
      { path: 'graph', element: page(() => import('./pages/graph/GraphExplorerPage')) },
      // Data & integration
      { path: 'connectors', element: page(() => import('./pages/connectors/ConnectorsPage')) },
      { path: 'connectors/wizard', element: page(() => import('./pages/connectors/ConnectorWizardPage')) },
      { path: 'connectors/schemas', element: page(() => import('./pages/connectors/SchemasPage')) },
      { path: 'connectors/dlq', element: page(() => import('./pages/connectors/DlqPage')) },
      { path: 'brokers', element: page(() => import('./pages/connectors/BrokersPage')) },
      { path: 'dms', element: page(() => import('./pages/dms/DmsPage')) },
      // Fuse
      { path: 'fuse/layers', element: page(() => import('./pages/fuse/LayersPage')) },
      { path: 'fuse/models', element: page(() => import('./pages/fuse/ModelsPage')) },
      { path: 'fuse/inspector', element: page(() => import('./pages/fuse/FusionInspectorPage')) },
      { path: 'fuse/ngp', element: page(() => import('./pages/fuse/NgpCompliancePage')) },
      // Simulate
      { path: 'simulate', element: page(() => import('./pages/simulate/ScenarioStudioPage')) },
      { path: 'simulate/runs', element: page(() => import('./pages/simulate/RunsPage')) },
      { path: 'simulate/assumptions', element: page(() => import('./pages/simulate/AssumptionsPage')) },
      { path: 'workflows', element: page(() => import('./pages/simulate/WorkflowsPage')) },
      // API portal
      { path: 'portal', element: page(() => import('./pages/portal/PortalPage')) },
      { path: 'portal/keys', element: page(() => import('./pages/portal/KeysPage')) },
      { path: 'portal/webhooks', element: page(() => import('./pages/portal/WebhooksPage')) },
      { path: 'portal/owasp', element: page(() => import('./pages/portal/OwaspPage')) },
      // Shield
      { path: 'shield/rbac', element: page(() => import('./pages/shield/RbacPage')) },
      { path: 'shield/dpdp', element: page(() => import('./pages/shield/DpdpPage')) },
      { path: 'shield/zones', element: page(() => import('./pages/shield/ZonesPage')) },
      { path: 'shield/audit', element: page(() => import('./pages/shield/AuditPage')) },
      { path: 'shield/siem', element: page(() => import('./pages/shield/SiemPage')) },
      { path: 'shield/compliance', element: page(() => import('./pages/shield/CompliancePage')) },
      // Ops
      { path: 'ops/health', element: page(() => import('./pages/ops/HealthPage')) },
      { path: 'ops/resilience', element: page(() => import('./pages/ops/ResiliencePage')) },
      { path: 'ops/backup', element: page(() => import('./pages/ops/BackupPage')) },
      { path: 'ops/storage', element: page(() => import('./pages/ops/StoragePage')) },
      { path: 'ops/bench', element: page(() => import('./pages/ops/BenchPage')) },
      // Admin
      { path: 'admin/templates', element: page(() => import('./pages/admin/TemplateGalleryPage')) },
      { path: 'admin/templates/new', element: page(() => import('./pages/admin/InstantiationWizardPage')) },
      { path: 'admin/tenants', element: page(() => import('./pages/admin/TenantsPage')) },
      { path: 'admin/theming', element: page(() => import('./pages/admin/ThemingPage')) },
      { path: 'admin/entitlements', element: page(() => import('./pages/admin/EntitlementsPage')) },
      { path: 'admin/standards', element: page(() => import('./pages/admin/StandardsPage')) },
      { path: 'admin/export', element: page(() => import('./pages/admin/ExportCenterPage')) },
      { path: 'admin/credits', element: page(() => import('./pages/admin/CreditsPage')) },
    ],
  },
]);
