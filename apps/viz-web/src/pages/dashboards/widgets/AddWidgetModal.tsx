/**
 * Add/configure widget modal (FR-VIZ-030): kind tiles, then a binding form —
 * entity Autosuggest (/api/v1/entities?q=), channel Select by entity family
 * (channelsFor), aggregate and window. Emits a complete DashboardWidget.
 */

import { useEffect, useState } from 'react';
import Autosuggest from '@cloudscape-design/components/autosuggest';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import FormField from '@cloudscape-design/components/form-field';
import Input from '@cloudscape-design/components/input';
import Modal from '@cloudscape-design/components/modal';
import Select from '@cloudscape-design/components/select';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Textarea from '@cloudscape-design/components/textarea';
import Tiles from '@cloudscape-design/components/tiles';
import TokenGroup from '@cloudscape-design/components/token-group';
import { channelsFor, unitFor, type DashboardWidget, type WidgetKind } from '@twincore/shared';
import { api } from '../../../api/client';
import { KIND_META } from './common';

interface EntityHit { entity_id: string; display_name: string; types: string[] }
interface SeriesRef { entity_id: string; channel: string }

const AGG_OPTIONS = [
  { value: 'raw', label: 'raw (latest)' },
  { value: 'avg', label: 'avg' },
  { value: 'min', label: 'min' },
  { value: 'max', label: 'max' },
  { value: 'sum', label: 'sum' },
];
const WINDOW_OPTIONS = [
  { value: '3600', label: '1 h' },
  { value: '21600', label: '6 h' },
  { value: '86400', label: '24 h' },
  { value: '345600', label: '96 h' },
];
const SOURCE_OPTIONS = [
  { value: 'port-calls', label: 'Port calls (schedule window)' },
  { value: 'corridor-los', label: 'Corridor LOS (12 segments)' },
  { value: 'broker-topics', label: 'Broker topics (bus stats)' },
];

export function AddWidgetModal({
  open,
  initial,
  onDismiss,
  onSubmit,
}: {
  open: boolean;
  initial?: DashboardWidget;
  onDismiss: () => void;
  onSubmit: (w: DashboardWidget) => void;
}): JSX.Element {
  const [kind, setKind] = useState<WidgetKind>('kpi');
  const [title, setTitle] = useState('');
  const [entityText, setEntityText] = useState('');
  const [entityId, setEntityId] = useState('');
  const [entityOptions, setEntityOptions] = useState<{ value: string; label: string; description: string }[]>([]);
  const [entityLoading, setEntityLoading] = useState(false);
  const [channel, setChannel] = useState('');
  const [agg, setAgg] = useState('raw');
  const [windowS, setWindowS] = useState('86400');
  const [series, setSeries] = useState<SeriesRef[]>([]);
  const [source, setSource] = useState('port-calls');
  const [text, setText] = useState('');
  const [gaugeMax, setGaugeMax] = useState('100');

  useEffect(() => {
    if (!open) return;
    setKind(initial?.kind ?? 'kpi');
    setTitle(initial?.title ?? '');
    setEntityId(initial?.binding?.entity_id ?? '');
    setEntityText(initial?.binding?.entity_id ?? '');
    setChannel(initial?.binding?.channel ?? '');
    setAgg(initial?.binding?.agg ?? 'raw');
    setWindowS(String(initial?.binding?.window_s ?? 86400));
    setSeries((initial?.options?.channels as SeriesRef[] | undefined) ?? []);
    setSource((initial?.options?.source as string | undefined) ?? 'port-calls');
    setText((initial?.options?.text as string | undefined) ?? '');
    setGaugeMax(String((initial?.options?.max as number | undefined) ?? 100));
    setEntityOptions([]);
  }, [open, initial]);

  const loadEntities = (q: string): void => {
    setEntityLoading(true);
    api.get<{ items: EntityHit[] }>(`/api/v1/entities?q=${encodeURIComponent(q)}&limit=12`)
      .then((r) => setEntityOptions(r.items.map((e) => ({ value: e.entity_id, label: e.display_name, description: e.entity_id }))))
      .catch(() => setEntityOptions([]))
      .finally(() => setEntityLoading(false));
  };

  const channels = entityId ? channelsFor(entityId) : [];
  const needsBinding = kind === 'kpi' || kind === 'gauge' || kind === 'timeseries';
  const valid =
    kind === 'timeseries' ? series.length > 0 || (!!entityId && !!channel)
    : kind === 'kpi' || kind === 'gauge' ? !!entityId && !!channel
    : kind === 'markdown' ? text.trim().length > 0
    : true;

  const submit = (): void => {
    const meta = KIND_META.find((k) => k.kind === kind)!;
    const w: DashboardWidget = {
      widget_id: initial?.widget_id ?? `w-${Math.random().toString(36).slice(2, 8)}`,
      kind,
      title: title.trim() || meta.label,
      grid: initial?.grid ?? { x: 0, y: 999, w: meta.defaultGrid.w, h: meta.defaultGrid.h },
      data_mode: kind === 'alert-list' || kind === 'iframe' ? 'LIVE' : 'SIMULATED',
    };
    if (kind === 'kpi' || kind === 'gauge') {
      w.binding = { entity_id: entityId, channel, ...(agg !== 'raw' ? { agg: agg as 'avg' | 'min' | 'max' | 'sum' } : {}) };
      if (kind === 'gauge') w.options = { max: Number(gaugeMax) || 100 };
    }
    if (kind === 'timeseries') {
      const list = series.length ? series : [{ entity_id: entityId, channel }];
      w.binding = { window_s: Number(windowS) || 86400, ...(agg === 'avg' || agg === 'min' || agg === 'max' ? { agg: agg as 'avg' | 'min' | 'max' } : {}) };
      w.options = { channels: list };
    }
    if (kind === 'table') w.options = { source };
    if (kind === 'markdown') w.options = { text: text.trim() };
    onSubmit(w);
  };

  return (
    <Modal
      visible={open}
      onDismiss={onDismiss}
      size="medium"
      header={initial ? 'Configure widget' : 'Add widget'}
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button onClick={onDismiss}>Cancel</Button>
            <Button variant="primary" disabled={!valid} onClick={submit}>
              {initial ? 'Apply' : 'Add widget'}
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <FormField label="Widget kind" stretch>
          <Tiles
            value={kind}
            columns={3}
            onChange={({ detail }) => setKind(detail.value as WidgetKind)}
            items={KIND_META.map((k) => ({ value: k.kind, label: k.label, description: k.description }))}
          />
        </FormField>
        <FormField label="Title" description="Shown in the widget header.">
          <Input value={title} onChange={({ detail }) => setTitle(detail.value)} placeholder={KIND_META.find((k) => k.kind === kind)?.label} />
        </FormField>

        {needsBinding ? (
          <>
            <FormField label="Entity" description="Search the twin registry by name or id.">
              <Autosuggest
                value={entityText}
                options={entityOptions}
                statusType={entityLoading ? 'loading' : 'finished'}
                loadingText="Searching registry…"
                empty="No entities match"
                placeholder="e.g. Berth 4, twn-qc-05, Corridor S02"
                onChange={({ detail }) => {
                  setEntityText(detail.value);
                  const hit = entityOptions.find((o) => o.value === detail.value);
                  setEntityId(hit ? hit.value : detail.value.startsWith('twn-') ? detail.value : '');
                  setChannel('');
                }}
                onLoadItems={({ detail }) => loadEntities(detail.filteringText)}
              />
            </FormField>
            <FormField label="Channel" description="Telemetry channels for this entity family.">
              <Select
                selectedOption={channel ? { value: channel, label: `${channel} (${unitFor(channel)})` } : null}
                placeholder={entityId ? 'Choose channel' : 'Pick an entity first'}
                disabled={!channels.length}
                options={channels.map((c) => ({ value: c, label: `${c} (${unitFor(c)})` }))}
                onChange={({ detail }) => setChannel(detail.selectedOption.value ?? '')}
              />
            </FormField>
            <FormField label="Aggregate">
              <Select
                selectedOption={AGG_OPTIONS.find((o) => o.value === agg) ?? AGG_OPTIONS[0]}
                options={AGG_OPTIONS}
                onChange={({ detail }) => setAgg(detail.selectedOption.value ?? 'raw')}
              />
            </FormField>
          </>
        ) : null}

        {kind === 'timeseries' ? (
          <>
            <FormField label="Window">
              <Select
                selectedOption={WINDOW_OPTIONS.find((o) => o.value === windowS) ?? WINDOW_OPTIONS[2]}
                options={WINDOW_OPTIONS}
                onChange={({ detail }) => setWindowS(detail.selectedOption.value ?? '86400')}
              />
            </FormField>
            <FormField label="Series" description="Add the current entity + channel as a chart series.">
              <SpaceBetween size="xs">
                <Button disabled={!entityId || !channel} onClick={() => setSeries((s) => [...s, { entity_id: entityId, channel }])}>
                  Add series
                </Button>
                <TokenGroup
                  items={series.map((s) => ({ label: `${s.entity_id} · ${s.channel}`, dismissLabel: `Remove ${s.entity_id}` }))}
                  onDismiss={({ detail }) => setSeries((s) => s.filter((_, i) => i !== detail.itemIndex))}
                />
              </SpaceBetween>
            </FormField>
          </>
        ) : null}

        {kind === 'gauge' ? (
          <FormField label="Scale maximum" description="Gauge arc full-scale value (occupancy uses 1).">
            <Input type="number" value={gaugeMax} onChange={({ detail }) => setGaugeMax(detail.value)} />
          </FormField>
        ) : null}

        {kind === 'table' ? (
          <FormField label="Row source">
            <Select
              selectedOption={SOURCE_OPTIONS.find((o) => o.value === source) ?? SOURCE_OPTIONS[0]}
              options={SOURCE_OPTIONS}
              onChange={({ detail }) => setSource(detail.selectedOption.value ?? 'port-calls')}
            />
          </FormField>
        ) : null}

        {kind === 'markdown' ? (
          <FormField label="Text" description="Plain paragraphs — newline separated (no markdown engine by design).">
            <Textarea value={text} rows={5} onChange={({ detail }) => setText(detail.value)} />
          </FormField>
        ) : null}

        {kind === 'alert-list' || kind === 'map-mini' || kind === 'scene-mini' || kind === 'iframe' ? (
          <Box color="text-body-secondary" fontSize="body-s">No further configuration — this widget binds to its platform source automatically.</Box>
        ) : null}
      </SpaceBetween>
    </Modal>
  );
}
