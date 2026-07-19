/**
 * Dashboard view + layout editor (§9.6 FR-VIZ-030, D1-2).
 * View mode renders the widget grid statically (exact saved geometry); the
 * "Edit layout" toggle swaps in @cloudscape-design/board-components for
 * drag/resize, add-widget and per-widget settings, saved via PATCH (widgets
 * replace wholesale). Every widget header carries its DATA_MODE chip (INV-1).
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import BreadcrumbGroup from '@cloudscape-design/components/breadcrumb-group';
import Button from '@cloudscape-design/components/button';
import ButtonDropdown from '@cloudscape-design/components/button-dropdown';
import Container from '@cloudscape-design/components/container';
import ContentLayout from '@cloudscape-design/components/content-layout';
import Flashbar, { type FlashbarProps } from '@cloudscape-design/components/flashbar';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Spinner from '@cloudscape-design/components/spinner';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Board, { type BoardProps } from '@cloudscape-design/board-components/board';
import BoardItem from '@cloudscape-design/board-components/board-item';
import { useNavigate, useParams } from 'react-router-dom';
import type { DashboardDef, DashboardWidget } from '@twincore/shared';
import { ApiError, api } from '../../api/client';
import { AddWidgetModal } from './widgets/AddWidgetModal';
import { DataModeChip } from './widgets/common';
import { WidgetContent } from './widgets/WidgetContent';

type Item = BoardProps.Item<DashboardWidget>;

const BOARD_I18N: BoardProps.I18nStrings<DashboardWidget> = {
  liveAnnouncementDndStarted: (op) => (op === 'resize' ? 'Resizing widget' : 'Dragging widget'),
  liveAnnouncementDndItemReordered: () => 'Widget moved',
  liveAnnouncementDndItemResized: () => 'Widget resized',
  liveAnnouncementDndItemInserted: () => 'Widget inserted',
  liveAnnouncementDndCommitted: (op) => `${op} committed`,
  liveAnnouncementDndDiscarded: (op) => `${op} discarded`,
  liveAnnouncementItemRemoved: (op) => `Removed ${op.item.data.title}`,
  navigationAriaLabel: 'Board navigation',
  navigationAriaDescription: 'Click on a widget to move focus',
  navigationItemAriaLabel: (item) => (item ? item.data.title : 'Empty'),
};
const ITEM_I18N = { dragHandleAriaLabel: 'Drag handle', resizeHandleAriaLabel: 'Resize handle' };

const toItems = (widgets: DashboardWidget[]): Item[] =>
  widgets.map((w) => ({
    id: w.widget_id,
    rowSpan: Math.max(2, w.grid.h * 2),
    columnSpan: Math.max(1, Math.min(4, w.grid.w)),
    columnOffset: { 4: Math.max(0, Math.min(3, w.grid.x)) },
    data: w,
  }));

export default function DashboardViewPage(): JSX.Element {
  const { dashboardId } = useParams<{ dashboardId: string }>();
  const [dash, setDash] = useState<DashboardDef | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [edit, setEdit] = useState(false);
  const [items, setItems] = useState<Item[]>([]);
  const [addOpen, setAddOpen] = useState(false);
  const [configId, setConfigId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [flash, setFlash] = useState<FlashbarProps.MessageDefinition[]>([]);
  const navigate = useNavigate();

  useEffect(() => {
    setDash(null);
    setError(null);
    setEdit(false);
    api.get<DashboardDef>(`/api/v1/dashboards/${dashboardId}`)
      .then((d) => { setDash(d); setItems(toItems(d.widgets)); })
      .catch((e: unknown) => setError(e instanceof ApiError ? e.message : 'Failed to load dashboard'));
  }, [dashboardId]);

  const note = useCallback((type: 'success' | 'error', content: string): void => {
    setFlash([{ type, content, dismissible: true, onDismiss: () => setFlash([]), id: `${Date.now()}` }]);
  }, []);

  const save = (): void => {
    if (!dash) return;
    setSaving(true);
    const widgets: DashboardWidget[] = items.map((it, idx) => ({
      ...it.data,
      grid: {
        x: (it.columnOffset as Record<number, number> | undefined)?.[4] ?? it.data.grid.x,
        y: idx,
        w: it.columnSpan ?? it.data.grid.w,
        h: Math.max(1, Math.round((it.rowSpan ?? it.data.grid.h * 2) / 2)),
      },
    }));
    api.patch<DashboardDef>(`/api/v1/dashboards/${dash.dashboard_id}`, { widgets })
      .then((d) => {
        setDash(d);
        setItems(toItems(d.widgets));
        setEdit(false);
        note('success', `Layout saved — ${d.widgets.length} widgets (audited).`);
      })
      .catch((e: unknown) => note('error', e instanceof ApiError ? e.message : 'Save failed'))
      .finally(() => setSaving(false));
  };

  const viewWidgets = useMemo(
    () => (dash ? [...dash.widgets].sort((a, b) => a.grid.y - b.grid.y || a.grid.x - b.grid.x) : []),
    [dash],
  );
  const configWidget = configId ? items.find((it) => it.id === configId)?.data : undefined;

  if (error) {
    return (
      <ContentLayout header={<Header variant="h1">Dashboard</Header>}>
        <Container>
          <SpaceBetween size="s">
            <StatusIndicator type="error">{error}</StatusIndicator>
            <Button onClick={() => navigate('/dashboards')}>Back to dashboards</Button>
          </SpaceBetween>
        </Container>
      </ContentLayout>
    );
  }
  if (!dash) {
    return (
      <ContentLayout header={<Header variant="h1">Dashboard</Header>}>
        <Box textAlign="center" padding="xxl"><Spinner size="large" /></Box>
      </ContentLayout>
    );
  }

  return (
    <ContentLayout
      header={
        <SpaceBetween size="xs">
          <BreadcrumbGroup
            items={[{ text: 'Dashboards', href: '/dashboards' }, { text: dash.name, href: '#' }]}
            onFollow={(e) => { if (e.detail.href === '/dashboards') { e.preventDefault(); navigate('/dashboards'); } }}
          />
          <Header
            variant="h1"
            description={`${dash.description || 'Composed dashboard.'} Updated ${new Date(dash.updated_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })} IST by ${dash.updated_by}.`}
            actions={
              edit ? (
                <SpaceBetween direction="horizontal" size="xs">
                  <Button iconName="add-plus" onClick={() => setAddOpen(true)}>Add widget</Button>
                  <Button onClick={() => { setItems(toItems(dash.widgets)); setEdit(false); }}>Cancel</Button>
                  <Button variant="primary" loading={saving} onClick={save}>Save layout</Button>
                </SpaceBetween>
              ) : (
                <SpaceBetween direction="horizontal" size="xs">
                  {dash.template ? <Badge color="blue">template</Badge> : null}
                  <Button iconName="edit" onClick={() => { setItems(toItems(dash.widgets)); setEdit(true); }}>Edit layout</Button>
                </SpaceBetween>
              )
            }
          >
            {dash.name}
          </Header>
        </SpaceBetween>
      }
    >
      <SpaceBetween size="m">
        <Flashbar items={flash} />

        {!edit ? (
          viewWidgets.length === 0 ? (
            <Container>
              <Box textAlign="center" padding="xxl">
                <SpaceBetween size="s">
                  <Box fontWeight="bold">This dashboard is empty</Box>
                  <Box color="text-body-secondary">Switch to edit mode and add your first widget — KPI tiles and time-series charts are the usual start.</Box>
                  <Button variant="primary" onClick={() => { setItems(toItems(dash.widgets)); setEdit(true); setAddOpen(true); }}>Add widget</Button>
                </SpaceBetween>
              </Box>
            </Container>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gridAutoRows: 'minmax(140px, auto)', gap: 16 }}>
              {viewWidgets.map((w) => (
                <div key={w.widget_id} style={{ gridColumn: `${Math.min(3, w.grid.x) + 1} / span ${Math.min(4, w.grid.w)}`, gridRow: `span ${w.grid.h}`, minWidth: 0 }}>
                  <Container
                    fitHeight
                    header={
                      <Header variant="h3" actions={<DataModeChip mode={w.data_mode} />}>
                        {w.title}
                      </Header>
                    }
                  >
                    <WidgetContent widget={w} />
                  </Container>
                </div>
              ))}
            </div>
          )
        ) : (
          <Board<DashboardWidget>
            items={items}
            i18nStrings={BOARD_I18N}
            onItemsChange={({ detail }) => setItems([...detail.items])}
            empty={
              <Box textAlign="center" padding="xxl">
                <SpaceBetween size="s">
                  <Box fontWeight="bold">No widgets</Box>
                  <Button variant="primary" onClick={() => setAddOpen(true)}>Add widget</Button>
                </SpaceBetween>
              </Box>
            }
            renderItem={(item, actions) => (
              <BoardItem
                i18nStrings={ITEM_I18N}
                header={
                  <Header variant="h3" actions={<DataModeChip mode={item.data.data_mode} />}>
                    {item.data.title}
                  </Header>
                }
                settings={
                  <ButtonDropdown
                    variant="icon"
                    ariaLabel={`Settings for ${item.data.title}`}
                    items={[
                      { id: 'configure', text: 'Configure' },
                      { id: 'remove', text: 'Remove' },
                    ]}
                    onItemClick={({ detail }) => {
                      if (detail.id === 'remove') actions.removeItem();
                      if (detail.id === 'configure') setConfigId(item.id as string);
                    }}
                  />
                }
              >
                <WidgetContent widget={item.data} />
              </BoardItem>
            )}
          />
        )}
      </SpaceBetween>

      <AddWidgetModal
        open={addOpen || configWidget !== undefined}
        initial={configWidget}
        onDismiss={() => { setAddOpen(false); setConfigId(null); }}
        onSubmit={(w) => {
          if (configWidget) {
            setItems((prev) => prev.map((it) => (it.id === configWidget.widget_id ? { ...it, data: w } : it)));
          } else {
            setItems((prev) => [
              ...prev,
              { id: w.widget_id, rowSpan: Math.max(2, w.grid.h * 2), columnSpan: Math.max(1, Math.min(4, w.grid.w)), data: w },
            ]);
          }
          setAddOpen(false);
          setConfigId(null);
        }}
      />
    </ContentLayout>
  );
}
