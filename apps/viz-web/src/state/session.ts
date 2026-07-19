/** Session state: demo identity role, theme, selection. Persisted to localStorage. */

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { RoleId, ThemeTokens } from '@twincore/shared';
import { IA_TWINCORE_THEME } from '@twincore/shared';

interface SessionState {
  role: RoleId;
  user: string;
  dark: boolean;
  theme: ThemeTokens;
  workspace: string;
  setRole(role: RoleId, user?: string): void;
  setDark(dark: boolean): void;
  setTheme(theme: ThemeTokens): void;
  setWorkspace(ws: string): void;
}

const DEMO_USERS: Record<string, string> = {
  'platform-admin': 'asha.platform',
  'tenant-admin': 'dev.tenantadmin',
  'workspace-admin': 'meera.wsadmin',
  engineer: 'ravi.engineer',
  operator: 'priya.operator',
  analyst: 'arjun.analyst',
  auditor: 'nisha.auditor',
  viewer: 'guest.viewer',
};

export const useSession = create<SessionState>()(
  persist(
    (set) => ({
      role: 'operator',
      user: 'priya.operator',
      dark: true,
      theme: IA_TWINCORE_THEME,
      workspace: 'sagarpur-port',
      setRole: (role, user) => set({ role, user: user ?? DEMO_USERS[role] ?? 'demo.user' }),
      setDark: (dark) => set({ dark }),
      setTheme: (theme) => set({ theme }),
      setWorkspace: (workspace) => set({ workspace }),
    }),
    { name: 'twincore-session' },
  ),
);

/** Cross-surface entity selection → opens the universal twin card panel. */
interface SelectionState {
  selectedEntity: string | null;
  select(id: string | null): void;
}
export const useSelection = create<SelectionState>((set) => ({
  selectedEntity: null,
  select: (id) => set({ selectedEntity: id }),
}));
