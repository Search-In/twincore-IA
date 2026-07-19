/**
 * Application shell (FR-VIZ-001): top navigation (workspace switcher, universal
 * search, role badge, theme), side navigation per §2 product structure, persistent
 * DATA_MODE banner, global time scrubber, and the universal twin-card tools panel.
 */

import { useEffect, useMemo, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import AppLayout from '@cloudscape-design/components/app-layout';
import Autosuggest from '@cloudscape-design/components/autosuggest';
import BreadcrumbGroup from '@cloudscape-design/components/breadcrumb-group';
import SideNavigation from '@cloudscape-design/components/side-navigation';
import TopNavigation from '@cloudscape-design/components/top-navigation';
import { applyMode, Mode } from '@cloudscape-design/global-styles';
import { ROLES, type RoleId } from '@twincore/shared';
import { api } from '../api/client';
import { bootLive } from '../state/live';
import { useSelection, useSession } from '../state/session';
import { BREADCRUMB_NAMES, NAV } from '../nav';
import { DataModeBanner } from './DataModeBanner';
import { TimeScrubber } from './TimeScrubber';
import { TwinCardPanel } from './TwinCardPanel';

interface EntityHit {
  entity_id: string;
  display_name: string;
  types: string[];
}

export function AppShell(): JSX.Element {
  const navigate = useNavigate();
  const location = useLocation();
  const { role, user, dark, theme, workspace, setRole, setDark } = useSession();
  const selectedEntity = useSelection((s) => s.selectedEntity);
  const select = useSelection((s) => s.select);
  const [searchValue, setSearchValue] = useState('');
  const [hits, setHits] = useState<EntityHit[]>([]);
  const [navOpen, setNavOpen] = useState(true);

  useEffect(() => bootLive(), []);
  useEffect(() => {
    applyMode(dark ? Mode.Dark : Mode.Light);
    document.documentElement.dataset.twcMode = dark ? 'dark' : 'light';
  }, [dark]);
  useEffect(() => {
    document.title = `${theme.product_name} — ${theme.product_suffix}`;
  }, [theme]);

  async function onSearch(value: string): Promise<void> {
    setSearchValue(value);
    if (value.length < 2) {
      setHits([]);
      return;
    }
    try {
      const res = await api.get<{ items: EntityHit[] }>(`/api/v1/entities?q=${encodeURIComponent(value)}&limit=8`);
      setHits(res.items);
    } catch {
      setHits([]);
    }
  }

  const breadcrumbs = useMemo(() => {
    const path = location.pathname;
    const crumbs = [{ text: workspace === 'sagarpur-port' ? 'Sagarpur Port' : workspace, href: '/' }];
    if (path !== '/') {
      const name = BREADCRUMB_NAMES[path];
      if (name) crumbs.push({ text: name, href: path });
      else {
        const parts = path.split('/').filter(Boolean);
        let acc = '';
        for (const p of parts) {
          acc += `/${p}`;
          crumbs.push({ text: BREADCRUMB_NAMES[acc] ?? p, href: acc });
        }
      }
    }
    return crumbs;
  }, [location.pathname, workspace]);

  const roleInfo = ROLES.find((r) => r.role_id === role);
  const isCanvasPage = location.pathname === '/map' || location.pathname.startsWith('/scenes/view');

  return (
    <>
      <div id="twc-topnav" style={{ position: 'sticky', top: 0, zIndex: 1000 }}>
        <TopNavigation
          identity={{
            href: '/',
            onFollow: (e) => {
              e.preventDefault();
              navigate('/');
            },
            title: theme.product_name,
            logo: {
              src:
                'data:image/svg+xml,' +
                encodeURIComponent(
                  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="${theme.color_accent}"/><path d="M8 22 L16 8 L24 22 M12 22 L16 15 L20 22" stroke="white" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
                ),
              alt: theme.product_name,
            },
          }}
          search={
            <Autosuggest
              onChange={({ detail }) => void onSearch(detail.value)}
              onSelect={({ detail }) => {
                const hit = hits.find((h) => `${h.display_name} (${h.entity_id})` === detail.value);
                if (hit) {
                  select(hit.entity_id);
                  setSearchValue('');
                }
              }}
              value={searchValue}
              options={hits.map((h) => ({ value: `${h.display_name} (${h.entity_id})`, description: h.types.join(', ') }))}
              placeholder="Search entities, berths, vessels, cranes…"
              ariaLabel="Universal search"
              empty="No matching twins"
            />
          }
          utilities={[
            {
              type: 'menu-dropdown',
              text: 'Sagarpur Port (demo)',
              iconName: 'multiscreen',
              ariaLabel: 'Workspace switcher',
              items: [
                { id: 'ws-sagarpur', text: 'Sagarpur Port (demo) — port@1.0' },
                { id: 'ws-new', text: 'New workspace from template…' },
              ],
              onItemClick: ({ detail }) => {
                if (detail.id === 'ws-new') navigate('/admin/templates');
              },
            },
            {
              type: 'button',
              iconName: dark ? 'star' : 'star-filled',
              ariaLabel: 'Toggle dark mode',
              onClick: () => setDark(!dark),
            },
            {
              type: 'menu-dropdown',
              text: `${user}`,
              description: `${roleInfo?.display_name ?? role} · ${workspace}`,
              iconName: 'user-profile',
              items: [
                {
                  id: 'roles',
                  text: 'Switch role (demo identity)',
                  items: ROLES.filter((r) => r.role_id !== 'api-machine').map((r) => ({
                    id: `role-${r.role_id}`,
                    text: r.display_name,
                    iconName: r.role_id === role ? 'check' : undefined,
                  })),
                },
                { id: 'sec', text: 'My access (RBAC matrix)', href: '/shield/rbac' },
                { id: 'credits', text: 'Credits & SBOM', href: '/admin/credits' },
              ],
              onItemClick: ({ detail }) => {
                if (detail.id.startsWith('role-')) {
                  const target = detail.id.slice(5) as RoleId;
                  void api.post('/api/v1/auth/role-switch', { role: target }).then(() => setRole(target));
                } else if (detail.href) {
                  navigate(detail.href);
                }
              },
            },
          ]}
        />
        <DataModeBanner />
      </div>

      <AppLayout
        navigation={
          <SideNavigation
            activeHref={location.pathname}
            header={{ href: '/', text: `${theme.product_name} Console` }}
            items={NAV.map((e) =>
              e.type === 'divider'
                ? { type: 'divider' as const }
                : e.type === 'link'
                  ? { type: 'link' as const, text: e.text!, href: e.href! }
                  : {
                      type: 'section' as const,
                      text: e.text!,
                      items: (e.items ?? []).map((i) => ({ type: 'link' as const, text: i.text, href: i.href })),
                    },
            )}
            onFollow={(e) => {
              e.preventDefault();
              navigate(e.detail.href);
            }}
          />
        }
        navigationOpen={navOpen}
        onNavigationChange={({ detail }) => setNavOpen(detail.open)}
        breadcrumbs={<BreadcrumbGroup items={breadcrumbs} onFollow={(e) => { e.preventDefault(); navigate(e.detail.href); }} />}
        content={
          <div className={isCanvasPage ? undefined : 'twc-content'}>
            <Outlet />
          </div>
        }
        tools={selectedEntity ? <TwinCardPanel entityId={selectedEntity} /> : undefined}
        toolsOpen={!!selectedEntity}
        onToolsChange={({ detail }) => {
          if (!detail.open) select(null);
        }}
        toolsWidth={420}
        disableContentPaddings={isCanvasPage}
        headerSelector="#twc-topnav"
        footerSelector="#twc-scrubber-root"
      />
      <div id="twc-scrubber-root">
        <TimeScrubber />
      </div>
    </>
  );
}
