/**
 * SceneViewerPage — full-bleed 3D viewer (§9.3/9.9, FR-VIZ-010/011/060; D1-2).
 * Live scene tags + behaviors, crane kinematics from telemetry, vessels alongside,
 * scene-update push (+15 s poll fallback) so a curl PATCH shows up ≤ 30 s,
 * WebXR entry when a device is present, desktop fly-through otherwise.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import Badge from '@cloudscape-design/components/badge';
import Box from '@cloudscape-design/components/box';
import Button from '@cloudscape-design/components/button';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Spinner from '@cloudscape-design/components/spinner';
import StatusIndicator from '@cloudscape-design/components/status-indicator';
import Toggle from '@cloudscape-design/components/toggle';
import { useNavigate, useParams } from 'react-router-dom';
import { api, ApiError } from '../../api/client';
import { liveBus } from '../../state/live';
import type { SceneDef } from '@twincore/shared';
import { SceneCanvas, type AlongsideCall, type SceneCanvasHandle } from './SceneCanvas';

interface PortCallRow {
  berth_id: string;
  vessel?: string;
  status: string;
}

export default function SceneViewerPage(): JSX.Element {
  const { sceneId } = useParams<{ sceneId: string }>();
  const [scene, setScene] = useState<SceneDef | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fly, setFly] = useState(false);
  const [xrSupported, setXrSupported] = useState<boolean | null>(null);
  const [alongside, setAlongside] = useState<AlongsideCall[]>([]);
  const canvasRef = useRef<SceneCanvasHandle | null>(null);
  const versionRef = useRef(0);
  const navigate = useNavigate();

  const load = useCallback((): void => {
    if (!sceneId) return;
    api.get<SceneDef>(`/api/v1/scenes/${sceneId}`)
      .then((s) => {
        setError(null);
        if (s.version !== versionRef.current) {
          versionRef.current = s.version;
          setScene(s);
        }
      })
      .catch((e: ApiError) => setError(e.message));
  }, [sceneId]);

  // Initial load + 15 s poll fallback + live scene-update push (≤ 30 s guarantee).
  useEffect(() => {
    versionRef.current = 0;
    load();
    const poll = setInterval(load, 15_000);
    const off = liveBus.on('scene-update', (payload) => {
      const p = payload as { scene_id?: string };
      if (p.scene_id === sceneId) load();
    });
    return () => { clearInterval(poll); off(); };
  }, [sceneId, load]);

  // Vessels alongside → hulls at their berth (SIMULATED schedule).
  useEffect(() => {
    let stale = false;
    const fetchCalls = (): void => {
      api.get<{ items: PortCallRow[] }>('/api/v1/port-calls?window_h=24')
        .then((r) => {
          if (stale) return;
          setAlongside(r.items.filter((c) => c.status === 'alongside').map((c) => ({ berth_id: c.berth_id, vessel: c.vessel })));
        })
        .catch(() => undefined);
    };
    fetchCalls();
    const t = setInterval(fetchCalls, 60_000);
    return () => { stale = true; clearInterval(t); };
  }, [sceneId]);

  if (error) {
    return (
      <Box padding="xl">
        <SpaceBetween size="m">
          <StatusIndicator type="error">{error}</StatusIndicator>
          <Button onClick={() => navigate('/scenes')}>Back to scene library</Button>
        </SpaceBetween>
      </Box>
    );
  }

  return (
    <div className="twc-canvas-page">
      {scene ? (
        <SceneCanvas
          ref={canvasRef}
          scene={scene}
          mode="view"
          flyMode={fly}
          alongside={alongside}
          onXrSupport={setXrSupported}
        />
      ) : (
        <Box textAlign="center" padding="xxl"><Spinner size="large" /></Box>
      )}

      {/* Top bar overlay */}
      <div
        style={{
          position: 'absolute', top: 0, left: 0, right: 0, zIndex: 10,
          display: 'flex', alignItems: 'center', gap: 12, padding: '6px 14px',
          background: 'linear-gradient(rgba(10, 14, 18, 0.82), rgba(10, 14, 18, 0.45), transparent)',
        }}
      >
        <SpaceBetween direction="horizontal" size="s" alignItems="center">
          <Box variant="h3" color="inherit">
            <span style={{ color: '#f2f5f7' }}>{scene?.name ?? 'Scene'}</span>
          </Box>
          <Badge color="severity-medium">SIMULATED</Badge>
          {scene && <Badge color="grey">v{scene.version}</Badge>}
        </SpaceBetween>
        <div style={{ flex: 1 }} />
        <SpaceBetween direction="horizontal" size="xs" alignItems="center">
          <div style={{ background: 'rgba(22,25,31,0.7)', borderRadius: 6, padding: '2px 10px' }}>
            <Toggle checked={fly} onChange={(e) => setFly(e.detail.checked)}>
              <span style={{ color: '#f2f5f7' }}>Fly mode (WASD + drag)</span>
            </Toggle>
          </div>
          {xrSupported ? (
            <Button variant="primary" onClick={() => void canvasRef.current?.enterVr()}>Enter VR</Button>
          ) : null}
          <Button onClick={() => canvasRef.current?.goHome()}>Home</Button>
          <Button onClick={() => navigate(`/scenes/compose/${sceneId}`)}>Composer</Button>
          <Button onClick={() => navigate('/map')}>2D</Button>
          <Button onClick={() => navigate('/scenes')}>Library</Button>
        </SpaceBetween>
      </div>

      {/* Bottom-left status strip */}
      <div
        style={{
          position: 'absolute', bottom: 10, left: 12, zIndex: 10,
          background: 'rgba(22,25,31,0.78)', border: '1px solid rgba(255,255,255,0.16)',
          borderRadius: 6, padding: '6px 12px', color: '#d5dbdb', fontSize: 12, maxWidth: 440,
        }}
      >
        {xrSupported === false && (
          <div>WebXR device not detected — desktop fly-through available.</div>
        )}
        {xrSupported && <div>WebXR ready — Enter VR renders this scene immersively.</div>}
        <div>
          Tags and crane motion are driven by SIMULATED telemetry; click a tagged asset to open its twin card.
          {alongside.length > 0 && ` ${alongside.length} vessel${alongside.length > 1 ? 's' : ''} alongside.`}
        </div>
      </div>
    </div>
  );
}
