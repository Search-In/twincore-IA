/**
 * Navigation model — the platform IA. Mirrors the §2 product structure so the
 * console reads like TwinMaker/iTwin: workspaces on top, modules in the side nav.
 * Fan-out slices own the page components; routes are registered in routes.tsx.
 */

export interface NavEntry {
  type: 'link' | 'section' | 'divider';
  text?: string;
  href?: string;
  items?: { type: 'link'; text: string; href: string }[];
}

export const NAV: NavEntry[] = [
  { type: 'link', text: 'Port Overview', href: '/' },
  { type: 'divider' },
  {
    type: 'section', text: 'Operations',
    items: [
      { type: 'link', text: 'Map Workspace', href: '/map' },
      { type: 'link', text: '3D Scenes', href: '/scenes' },
      { type: 'link', text: 'Dashboards', href: '/dashboards' },
      { type: 'link', text: 'Port Calls', href: '/port-calls' },
      { type: 'link', text: 'Alerts', href: '/alerts' },
      { type: 'link', text: 'Issues & Observations', href: '/issues' },
    ],
  },
  {
    type: 'section', text: 'Twin Registry',
    items: [
      { type: 'link', text: 'Entities', href: '/registry/entities' },
      { type: 'link', text: 'Twin Types (TDL)', href: '/registry/types' },
      { type: 'link', text: 'Ontology Packs', href: '/registry/ontology' },
      { type: 'link', text: 'Graph Explorer', href: '/graph' },
    ],
  },
  {
    type: 'section', text: 'Data & Integration',
    items: [
      { type: 'link', text: 'Connectors', href: '/connectors' },
      { type: 'link', text: 'Schema Registry', href: '/connectors/schemas' },
      { type: 'link', text: 'Dead-Letter Queue', href: '/connectors/dlq' },
      { type: 'link', text: 'Broker Console', href: '/brokers' },
      { type: 'link', text: 'Storage Tiers', href: '/ops/storage' },
      { type: 'link', text: 'Documents (DMS)', href: '/dms' },
    ],
  },
  {
    type: 'section', text: 'Fusion (GIS · BIM · Reality)',
    items: [
      { type: 'link', text: 'Layer Registry', href: '/fuse/layers' },
      { type: 'link', text: 'Engineering Models', href: '/fuse/models' },
      { type: 'link', text: 'Fusion Inspector', href: '/fuse/inspector' },
      { type: 'link', text: 'Geospatial Compliance (NGP-2022)', href: '/fuse/ngp' },
    ],
  },
  {
    type: 'section', text: 'Simulate',
    items: [
      { type: 'link', text: 'Scenario Studio', href: '/simulate' },
      { type: 'link', text: 'Runs & Compare', href: '/simulate/runs' },
      { type: 'link', text: 'Assumptions Register', href: '/simulate/assumptions' },
      { type: 'link', text: 'Workflows', href: '/workflows' },
    ],
  },
  {
    type: 'section', text: 'API',
    items: [
      { type: 'link', text: 'Developer Portal', href: '/portal' },
      { type: 'link', text: 'API Keys', href: '/portal/keys' },
      { type: 'link', text: 'Webhooks', href: '/portal/webhooks' },
      { type: 'link', text: 'OWASP API Top-10', href: '/portal/owasp' },
    ],
  },
  {
    type: 'section', text: 'Shield (Security & Privacy)',
    items: [
      { type: 'link', text: 'Roles & Access (RBAC)', href: '/shield/rbac' },
      { type: 'link', text: 'DPDP Module', href: '/shield/dpdp' },
      { type: 'link', text: 'Zones & Conduits', href: '/shield/zones' },
      { type: 'link', text: 'Audit Ledger', href: '/shield/audit' },
      { type: 'link', text: 'SIEM Export', href: '/shield/siem' },
      { type: 'link', text: 'Compliance Registers', href: '/shield/compliance' },
    ],
  },
  {
    type: 'section', text: 'Ops & Resilience',
    items: [
      { type: 'link', text: 'Platform Health', href: '/ops/health' },
      { type: 'link', text: 'DC-DR & BCP', href: '/ops/resilience' },
      { type: 'link', text: 'Backup & Restore Drill', href: '/ops/backup' },
      { type: 'link', text: 'Benchmarks (TB story)', href: '/ops/bench' },
    ],
  },
  {
    type: 'section', text: 'Admin',
    items: [
      { type: 'link', text: 'Template Gallery', href: '/admin/templates' },
      { type: 'link', text: 'Tenants & Workspaces', href: '/admin/tenants' },
      { type: 'link', text: 'White-Label Theming', href: '/admin/theming' },
      { type: 'link', text: 'Entitlements', href: '/admin/entitlements' },
      { type: 'link', text: 'Standards Matrix', href: '/admin/standards' },
      { type: 'link', text: 'Export Center', href: '/admin/export' },
      { type: 'link', text: 'SBOM & Credits', href: '/admin/credits' },
    ],
  },
];

export const BREADCRUMB_NAMES: Record<string, string> = Object.fromEntries(
  NAV.flatMap((e) => (e.type === 'link' && e.href ? [[e.href, e.text!] as [string, string]] : (e.items ?? []).map((i) => [i.href, i.text] as [string, string]))),
);
