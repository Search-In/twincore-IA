/**
 * Widget renderer dispatch (FR-VIZ-030): one component per widget kind.
 * The frame (static grid Container or BoardItem) owns the header + DATA_MODE
 * chip; this renders only the body.
 */

import type { DashboardWidget } from '@twincore/shared';
import { AlertListWidget } from './AlertListWidget';
import { GaugeWidget } from './GaugeWidget';
import { KpiWidget } from './KpiWidget';
import { MapMiniWidget } from './MapMiniWidget';
import { TableWidget } from './TableWidget';
import { IframeWidget, MarkdownWidget, SceneMiniWidget } from './TextWidgets';
import { TimeseriesWidget } from './TimeseriesWidget';

export function WidgetContent({ widget }: { widget: DashboardWidget }): JSX.Element {
  switch (widget.kind) {
    case 'kpi': return <KpiWidget widget={widget} />;
    case 'timeseries': return <TimeseriesWidget widget={widget} />;
    case 'gauge': return <GaugeWidget widget={widget} />;
    case 'table': return <TableWidget widget={widget} />;
    case 'alert-list': return <AlertListWidget />;
    case 'map-mini': return <MapMiniWidget />;
    case 'scene-mini': return <SceneMiniWidget widget={widget} />;
    case 'markdown': return <MarkdownWidget widget={widget} />;
    case 'iframe': return <IframeWidget />;
  }
}
