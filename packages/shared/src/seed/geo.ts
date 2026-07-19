/**
 * Geometry helpers for the fictional Sagarpur Port AOI.
 * INV-5: all geometry EPSG:4326; metric math via local equirectangular approximation
 * (adequate at port scale; PostGIS ST_Transform handles it in the compose profile).
 */

export const DEG_LAT_M = 110_574; // metres per degree latitude at ~18°N
export function degLonM(lat: number): number {
  return 111_320 * Math.cos((lat * Math.PI) / 180);
}

export type LonLat = [number, number];

export function offsetMetres(origin: LonLat, dxM: number, dyM: number): LonLat {
  return [origin[0] + dxM / degLonM(origin[1]), origin[1] + dyM / DEG_LAT_M];
}

export function distanceM(a: LonLat, b: LonLat): number {
  const dx = (b[0] - a[0]) * degLonM((a[1] + b[1]) / 2);
  const dy = (b[1] - a[1]) * DEG_LAT_M;
  return Math.hypot(dx, dy);
}

export function bearingDeg(a: LonLat, b: LonLat): number {
  const dx = (b[0] - a[0]) * degLonM((a[1] + b[1]) / 2);
  const dy = (b[1] - a[1]) * DEG_LAT_M;
  return ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
}

export function interpolate(a: LonLat, b: LonLat, t: number): LonLat {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/** Position along a polyline at fraction t of its total length. */
export function alongLine(line: LonLat[], t: number): { pos: LonLat; heading: number } {
  const segs: number[] = [];
  let total = 0;
  for (let i = 0; i < line.length - 1; i++) {
    const d = distanceM(line[i], line[i + 1]);
    segs.push(d);
    total += d;
  }
  let target = Math.min(Math.max(t, 0), 1) * total;
  for (let i = 0; i < segs.length; i++) {
    if (target <= segs[i] || i === segs.length - 1) {
      const f = segs[i] === 0 ? 0 : target / segs[i];
      return { pos: interpolate(line[i], line[i + 1], f), heading: bearingDeg(line[i], line[i + 1]) };
    }
    target -= segs[i];
  }
  return { pos: line[line.length - 1], heading: 0 };
}

export function pointInPolygon(p: LonLat, ring: LonLat[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function rectPolygon(center: LonLat, wM: number, hM: number, rotDeg = 0): LonLat[] {
  const cos = Math.cos((rotDeg * Math.PI) / 180);
  const sin = Math.sin((rotDeg * Math.PI) / 180);
  const corners: [number, number][] = [
    [-wM / 2, -hM / 2],
    [wM / 2, -hM / 2],
    [wM / 2, hM / 2],
    [-wM / 2, hM / 2],
    [-wM / 2, -hM / 2],
  ];
  return corners.map(([x, y]) => offsetMetres(center, x * cos - y * sin, x * sin + y * cos));
}
