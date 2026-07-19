/**
 * Map-mini widget (FR-VIZ-030): tiny static-projection canvas — port boundary,
 * berth polygons and live AIS vessel dots. The full situational map lives at
 * /map; this is the dashboard glance version.
 */

import { useEffect, useRef } from 'react';
import Box from '@cloudscape-design/components/box';
import { api } from '../../../api/client';
import { liveBus } from '../../../state/live';
import type { AisVessel } from '../../../state/types';

type Ring = [number, number][];
interface Fc { features: { geometry: { type: string; coordinates: unknown } }[] }

const PHASE_COLOR: Record<string, string> = { alongside: '#037f0c', inbound: '#0972d3', departing: '#0972d3', anchored: '#ff9900', at_sea: '#8d99a8' };

function rings(fc: Fc | null): Ring[] {
  if (!fc) return [];
  return fc.features.filter((f) => f.geometry.type === 'Polygon').map((f) => (f.geometry.coordinates as Ring[])[0]);
}

export function MapMiniWidget(): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const state = useRef<{ boundary: Ring[]; berths: Ring[]; vessels: AisVessel[] }>({ boundary: [], berths: [], vessels: [] });

  useEffect(() => {
    let cancelled = false;
    const draw = (): void => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.width = canvas.clientWidth || 300;
      canvas.height = 210;
      const g = canvas.getContext('2d');
      if (!g) return;
      const all = state.current.boundary.flat();
      if (!all.length) return;
      const [minX, maxX] = [Math.min(...all.map((p) => p[0])), Math.max(...all.map((p) => p[0]))];
      const [minY, maxY] = [Math.min(...all.map((p) => p[1])), Math.max(...all.map((p) => p[1]))];
      const pad = 10;
      const sx = (canvas.width - 2 * pad) / (maxX - minX);
      const sy = (canvas.height - 2 * pad) / (maxY - minY);
      const P = (p: [number, number]): [number, number] => [pad + (p[0] - minX) * sx, canvas.height - pad - (p[1] - minY) * sy];
      const poly = (ring: Ring, fill: string, stroke: string): void => {
        g.beginPath();
        ring.forEach((pt, i) => (i ? g.lineTo(...P(pt)) : g.moveTo(...P(pt))));
        g.closePath();
        g.fillStyle = fill;
        g.fill();
        g.strokeStyle = stroke;
        g.lineWidth = 1;
        g.stroke();
      };
      g.clearRect(0, 0, canvas.width, canvas.height);
      for (const r of state.current.boundary) poly(r, 'rgba(9,114,211,0.07)', 'rgba(9,114,211,0.55)');
      for (const r of state.current.berths) poly(r, 'rgba(3,127,12,0.28)', '#037f0c');
      for (const v of state.current.vessels) {
        const [x, y] = P(v.pos);
        if (x < 0 || y < 0 || x > canvas.width || y > canvas.height) continue;
        g.beginPath();
        g.arc(x, y, 3.4, 0, 2 * Math.PI);
        g.fillStyle = PHASE_COLOR[v.phase] ?? '#8d99a8';
        g.fill();
      }
    };
    void Promise.all([
      api.get<Fc>('/api/v1/layers/port_boundary/geojson').catch(() => null),
      api.get<Fc>('/api/v1/layers/berths/geojson').catch(() => null),
    ]).then(([boundary, berths]) => {
      if (cancelled) return;
      state.current.boundary = rings(boundary);
      state.current.berths = rings(berths);
      draw();
    });
    const off = liveBus.on('ais', (payload) => {
      state.current.vessels = (payload as { vessels?: AisVessel[] }).vessels ?? [];
      draw();
    });
    window.addEventListener('resize', draw);
    return () => {
      cancelled = true;
      off();
      window.removeEventListener('resize', draw);
    };
  }, []);

  return (
    <div>
      <canvas ref={canvasRef} style={{ width: '100%', height: 210, display: 'block' }} aria-label="Port mini map" />
      <Box fontSize="body-s" color="text-body-secondary" padding={{ top: 'xxs' }}>
        Boundary + berths (authored GeoJSON) · vessel dots: green alongside, blue moving, orange anchored
      </Box>
    </div>
  );
}
