/**
 * Text-family widgets (FR-VIZ-030/031): scene-mini link card, markdown-lite
 * paragraphs (no md library — newline split by design) and the honest
 * "Powered by Grafana" iframe placeholder for the compose profile.
 */

import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useNavigate } from 'react-router-dom';
import type { DashboardWidget } from '@twincore/shared';

export function SceneMiniWidget({ widget }: { widget: DashboardWidget }): JSX.Element {
  const navigate = useNavigate();
  const sceneId = (widget.options?.scene_id as string | undefined) ?? 'scene-port-overview';
  return (
    <SpaceBetween size="s">
      <Box color="text-body-secondary">
        {(widget.options?.description as string | undefined) ??
          'Port Overview 3D — terrain, quays, cranes and live vessel positions with entity tags.'}
      </Box>
      <Button onClick={() => navigate(`/scenes/view/${sceneId}`)}>Open 3D scene</Button>
    </SpaceBetween>
  );
}

export function MarkdownWidget({ widget }: { widget: DashboardWidget }): JSX.Element {
  const text = (widget.options?.text as string | undefined) ?? '';
  if (!text.trim()) {
    return (
      <Box color="text-body-secondary" textAlign="center" padding="m">
        Empty text block — open widget settings to add content.
      </Box>
    );
  }
  return (
    <div>
      {text.split(/\n+/).map((para, i) => (
        <Box key={i} variant="p">{para}</Box>
      ))}
    </div>
  );
}

export function IframeWidget(): JSX.Element {
  return (
    <div style={{ border: '1px dashed rgba(128,128,128,0.55)', borderRadius: 8, minHeight: 160, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <Box textAlign="center" padding="l">
        <Box fontWeight="bold">Powered by Grafana — embedded ops dashboard (compose profile)</Box>
        <Box color="text-body-secondary" fontSize="body-s" padding={{ top: 'xxs' }}>
          Demo-lite renders native widgets; the compose profile auth-proxies the provisioned Grafana panel into this frame (FR-VIZ-031).
        </Box>
      </Box>
    </div>
  );
}
