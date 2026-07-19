/**
 * Procedural 3D asset builders for TwinCore scenes (§9.3/9.4, FR-VIZ-010/020; D1-2).
 * Every builder returns a THREE.Group whose meshes/materials are created here and
 * disposed by disposeObject() on unmount. Animated sub-parts (crane trolley,
 * spreader, water) are exposed via userData so the canvas loop can drive them
 * from live telemetry without traversals per frame.
 */

import * as THREE from 'three';
import type { SceneNode } from '@twincore/shared';

export const ACCENT = { blue: 0x0972d3, green: 0x037f0c, orange: 0xff9900, red: 0xd13212, purple: 0x7d2e68, teal: 0x0d7d87 };

/** Asset Library shown in the composer add-node modal (FR-VIZ-020). */
export const ASSET_LIBRARY: { asset_ref: string; kind: SceneNode['kind']; name: string; description: string }[] = [
  { asset_ref: 'crane-sts', kind: 'gltf', name: 'STS crane (Meridian MHI-65)', description: 'Ship-to-shore portal crane. Trolley and spreader animate from live trolley_pos / spreader_height telemetry.' },
  { asset_ref: 'warehouse', kind: 'gltf', name: 'Warehouse (gabled)', description: 'Gabled storage shed, scalable footprint for CFS and transit sheds.' },
  { asset_ref: 'container_stack_grid', kind: 'procedural', name: 'Container yard block', description: 'Instanced container stacks, deterministic heights and colors — one draw call.' },
  { asset_ref: 'vessel', kind: 'procedural', name: 'Container vessel hull', description: 'Hull, deckhouse and deck stacks; placed alongside when a port call is active.' },
  { asset_ref: 'quay', kind: 'procedural', name: 'Quay structure', description: 'Continuous quay deck with crane rails and fender line.' },
  { asset_ref: 'berth-deck', kind: 'gltf', name: 'Berth deck (BIM slab)', description: 'Single-berth apron slab standing in for a converted IFC deck element.' },
  { asset_ref: 'buoy', kind: 'procedural', name: 'Navigation buoy', description: 'Lateral mark with lamp; pairs with aids-to-navigation twins.' },
  { asset_ref: 'tag', kind: 'tag', name: 'Tag anchor', description: 'Pure telemetry anchor — renders as a live overlay chip bound to an entity channel.' },
];

// ---------------- materials ----------------

function lambert(color: number, opts?: { transparent?: boolean; opacity?: number; emissive?: number }): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ color });
  if (opts?.transparent) { m.transparent = true; m.opacity = opts.opacity ?? 1; }
  if (opts?.emissive !== undefined) m.emissive = new THREE.Color(opts.emissive);
  return m;
}

function box(w: number, h: number, d: number, color: number): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), lambert(color));
  mesh.position.y = h / 2;
  return mesh;
}

// ---------------- terrain & water ----------------

export function buildTerrain(dark: boolean): THREE.Group {
  const g = new THREE.Group();
  // Water sheet — animated subtle opacity in the render loop (userData.water).
  const waterMat = lambert(dark ? 0x0d3a5c : 0x9cc7e8, { transparent: true, opacity: 0.88 });
  const water = new THREE.Mesh(new THREE.PlaneGeometry(14000, 14000), waterMat);
  water.rotation.x = -Math.PI / 2;
  water.position.set(-2000, -0.45, 0);
  water.userData.water = true;
  g.add(water);
  // Landside slab (east of the quay line).
  const land = new THREE.Mesh(new THREE.BoxGeometry(5200, 1.2, 14000), lambert(dark ? 0x2a2f33 : 0xb9b2a4));
  land.position.set(2600, -0.6, 0);
  g.add(land);
  return g;
}

export function buildQuay(dark: boolean): THREE.Group {
  const g = new THREE.Group();
  const deck = new THREE.Mesh(new THREE.BoxGeometry(140, 1.6, 1750), lambert(dark ? 0x4a4f55 : 0x9aa0a6));
  deck.position.set(25, 0.8, 0);
  g.add(deck);
  // Crane rails
  for (const x of [8, 38]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.5, 1750), lambert(0x8c9196));
    rail.position.set(x, 1.85, 0);
    g.add(rail);
  }
  // Fender line at the cope
  const fender = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.2, 1750), lambert(0x1b1f22));
  fender.position.set(-45, 1.1, 0);
  g.add(fender);
  return g;
}

export function buildBerthDeck(dark: boolean): THREE.Group {
  const g = new THREE.Group();
  const deck = new THREE.Mesh(new THREE.BoxGeometry(140, 1.6, 400), lambert(dark ? 0x50565c : 0xa7adb3));
  deck.position.set(25, 0.8, 0);
  g.add(deck);
  for (const x of [8, 38]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.5, 400), lambert(0x8c9196));
    rail.position.set(x, 1.85, 0);
    g.add(rail);
  }
  const fender = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.2, 400), lambert(0x1b1f22));
  fender.position.set(-45, 1.1, 0);
  g.add(fender);
  // Bollards
  for (let z = -180; z <= 180; z += 60) {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(1, 1.3, 1.6, 10), lambert(0x30353a));
    b.position.set(-40, 2.4, z);
    g.add(b);
  }
  return g;
}

// ---------------- STS crane ----------------

/**
 * Meridian Heavy Industries STS portal crane. Local frame: legs spread along X
 * (rail gauge), boom cantilevers along +Z; the seeded yaw of 270° turns the boom
 * to face the water (-X world). userData: { trolley, spreader, cable } — trolley
 * rides local Z from `trolley_pos` (m), spreader block rides `spreader_height` (m).
 */
export function buildCraneSts(): THREE.Group {
  const g = new THREE.Group();
  const frame = 0x0d7d87; // teal frame
  const legH = 44;
  for (const [x, z] of [[-11, -9], [11, -9], [-11, 9], [11, 9]] as [number, number][]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(1.8, legH, 1.8), lambert(frame));
    leg.position.set(x, legH / 2, z);
    g.add(leg);
  }
  // Portal sill + top beams
  for (const y of [10, legH]) {
    for (const z of [-9, 9]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(24, 1.6, 1.6), lambert(frame));
      beam.position.set(0, y, z);
      g.add(beam);
    }
  }
  // Machinery house
  const house = new THREE.Mesh(new THREE.BoxGeometry(14, 6, 12), lambert(0x365562));
  house.position.set(0, legH + 3.4, -14);
  g.add(house);
  // Boom: backreach z −22 → outreach z +58, at boom level.
  const boomY = legH + 3;
  const boom = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.4, 82), lambert(frame));
  boom.position.set(0, boomY, 17);
  g.add(boom);
  // A-frame tie
  const apex = legH + 16;
  const tie = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 40, 8), lambert(0x87969c));
  tie.position.set(0, (apex + boomY) / 2, 28);
  tie.rotation.x = Math.PI / 2.6;
  g.add(tie);
  const mast = new THREE.Mesh(new THREE.BoxGeometry(2, 16, 2), lambert(frame));
  mast.position.set(0, legH + 8, -2);
  g.add(mast);
  // Trolley (moves along boom, local Z = trolley_pos m)
  const trolley = new THREE.Mesh(new THREE.BoxGeometry(4.5, 1.8, 5), lambert(0xff9900));
  trolley.position.set(0, boomY - 2.2, 12);
  trolley.userData.isTrolley = true;
  g.add(trolley);
  // Hoist cable (scaled in Y each frame to reach the spreader)
  const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 1, 6), lambert(0x22262a));
  cable.position.set(0, boomY - 10, 12);
  g.add(cable);
  // Spreader block (rides spreader_height m above deck)
  const spreader = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.2, 6.2), lambert(0xd8b400));
  spreader.position.set(0, 12, 12);
  g.add(spreader);
  g.userData.trolley = trolley;
  g.userData.spreader = spreader;
  g.userData.cable = cable;
  g.userData.boomY = boomY;
  return g;
}

/** Drive crane kinematics from telemetry (called from the render loop, lerped). */
export function animateCrane(crane: THREE.Group, trolleyPosM: number | undefined, spreaderHeightM: number | undefined, lerp: number): void {
  const trolley = crane.userData.trolley as THREE.Mesh | undefined;
  const spreader = crane.userData.spreader as THREE.Mesh | undefined;
  const cable = crane.userData.cable as THREE.Mesh | undefined;
  const boomY = (crane.userData.boomY as number | undefined) ?? 47;
  if (trolley && typeof trolleyPosM === 'number') {
    const targetZ = Math.min(56, Math.max(-18, trolleyPosM - 8)); // sensor 8–63 m → boom −18..56
    trolley.position.z += (targetZ - trolley.position.z) * lerp;
  }
  if (spreader && trolley) {
    if (typeof spreaderHeightM === 'number') {
      const targetY = Math.min(boomY - 4, Math.max(3, spreaderHeightM));
      spreader.position.y += (targetY - spreader.position.y) * lerp;
    }
    spreader.position.z = trolley.position.z;
    if (cable) {
      const top = boomY - 3;
      const len = Math.max(0.5, top - spreader.position.y);
      cable.scale.y = len;
      cable.position.set(0, top - len / 2, trolley.position.z);
    }
  }
}

// ---------------- warehouse ----------------

export function buildWarehouse(dark: boolean): THREE.Group {
  const g = new THREE.Group();
  const w = 64, d = 130, wallH = 11;
  const walls = new THREE.Mesh(new THREE.BoxGeometry(w, wallH, d), lambert(dark ? 0x5d6b74 : 0xc8cdd2));
  walls.position.y = wallH / 2;
  g.add(walls);
  // Gabled roof: two tilted slabs meeting at a ridge.
  const slope = Math.hypot(w / 2, 6);
  for (const s of [-1, 1]) {
    const slab = new THREE.Mesh(new THREE.BoxGeometry(slope + 1, 0.6, d + 2), lambert(0x8a4a2b));
    slab.position.set((s * w) / 4, wallH + 3, 0);
    slab.rotation.z = s * Math.atan2(6, w / 2);
    g.add(slab);
  }
  // Roller doors
  for (const z of [-40, 0, 40]) {
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.4, 7, 10), lambert(0x3d444b));
    door.position.set(w / 2 + 0.1, 3.5, z);
    g.add(door);
  }
  return g;
}

// ---------------- container yard ----------------

function hashInt(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

const BOX_COLORS = [ACCENT.blue, ACCENT.green, ACCENT.orange, ACCENT.red, ACCENT.purple, ACCENT.teal, 0x6b7278];

/** Instanced container stacks: rows×bays grid, deterministic heights/colors from seedKey. */
export function buildContainerStackGrid(seedKey: string): THREE.Group {
  const g = new THREE.Group();
  const rows = 6, bays = 22, tiersMax = 5;
  const cw = 2.44, ch = 2.59, cl = 6.06;
  const count = rows * bays * tiersMax;
  const geo = new THREE.BoxGeometry(cl, ch, cw);
  const mat = new THREE.MeshLambertMaterial();
  const inst = new THREE.InstancedMesh(geo, mat, count);
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  let i = 0;
  for (let r = 0; r < rows; r++) {
    for (let b = 0; b < bays; b++) {
      const h = 1 + (hashInt(`${seedKey}:${r}:${b}`) % tiersMax);
      for (let t = 0; t < h; t++) {
        dummy.position.set(b * (cl + 1.2), t * ch + ch / 2, r * (cw + 3.2));
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
        color.setHex(BOX_COLORS[hashInt(`${seedKey}:${r}:${b}:${t}`) % BOX_COLORS.length]);
        inst.setColorAt(i, color);
        i++;
      }
    }
  }
  inst.count = i;
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  inst.position.set(-((bays * (cl + 1.2)) / 2), 0, -((rows * (cw + 3.2)) / 2));
  g.add(inst);
  return g;
}

// ---------------- vessel ----------------

export function buildVessel(lengthM = 300): THREE.Group {
  const g = new THREE.Group();
  const beam = lengthM / 7.2;
  const hullH = 16;
  const hull = new THREE.Mesh(new THREE.BoxGeometry(beam, hullH, lengthM * 0.86), lambert(0x14343f));
  hull.position.y = hullH / 2 - 6; // draft below waterline
  g.add(hull);
  // Bow (tapered)
  const bow = new THREE.Mesh(new THREE.CylinderGeometry(0.1, beam / 2, lengthM * 0.14, 4, 1), lambert(0x14343f));
  bow.rotation.x = -Math.PI / 2;
  bow.rotation.y = Math.PI / 4;
  bow.position.set(0, hullH / 2 - 6, lengthM * 0.5);
  g.add(bow);
  // Deck stripe
  const deck = new THREE.Mesh(new THREE.BoxGeometry(beam + 0.4, 1, lengthM * 0.86), lambert(0x9aa5ab));
  deck.position.y = hullH - 5.5;
  g.add(deck);
  // Deckhouse aft
  const house = new THREE.Mesh(new THREE.BoxGeometry(beam * 0.8, 22, 14), lambert(0xd9dde0));
  house.position.set(0, hullH - 5 + 11, -lengthM * 0.32);
  g.add(house);
  // Deck container stacks (instanced)
  const geo = new THREE.BoxGeometry(6.06, 2.59, 2.44);
  const mat = new THREE.MeshLambertMaterial();
  const rowsAcross = Math.max(2, Math.floor(beam / 3) - 2);
  const baysAlong = Math.floor((lengthM * 0.55) / 7.5);
  const inst = new THREE.InstancedMesh(geo, mat, rowsAcross * baysAlong * 3);
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  let i = 0;
  for (let b = 0; b < baysAlong; b++) {
    for (let r = 0; r < rowsAcross; r++) {
      const tiers = 1 + (hashInt(`v:${b}:${r}`) % 3);
      for (let t = 0; t < tiers; t++) {
        dummy.position.set((r - (rowsAcross - 1) / 2) * 2.9, hullH - 4.6 + t * 2.59 + 1.3, lengthM * 0.36 - b * 7.5);
        dummy.rotation.y = Math.PI / 2;
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
        color.setHex(BOX_COLORS[hashInt(`v:${b}:${r}:${t}`) % BOX_COLORS.length]);
        inst.setColorAt(i, color);
        i++;
      }
    }
  }
  inst.count = i;
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  g.add(inst);
  return g;
}

// ---------------- buoy ----------------

export function buildBuoy(portSide: boolean): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.8, 3, 12), lambert(portSide ? ACCENT.red : ACCENT.green));
  body.position.y = 1.2;
  g.add(body);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 4, 8), lambert(0x30353a));
  pole.position.y = 4.5;
  g.add(pole);
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.6, 10, 10), lambert(portSide ? ACCENT.red : ACCENT.green, { emissive: portSide ? ACCENT.red : ACCENT.green }));
  lamp.position.y = 6.8;
  g.add(lamp);
  return g;
}

// ---------------- tag anchor ----------------

export function buildTagAnchor(): THREE.Group {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 10, 8), lambert(0x5f6b7a, { transparent: true, opacity: 0.8 }));
  pole.position.y = 5;
  g.add(pole);
  const orb = new THREE.Mesh(new THREE.SphereGeometry(1.1, 12, 12), lambert(ACCENT.blue, { emissive: 0x064a86 }));
  orb.position.y = 10.5;
  g.add(orb);
  return g;
}

// ---------------- node factory ----------------

/** Build the THREE object for one SceneNode (kind/asset_ref dispatch). */
export function buildNodeObject(node: SceneNode, dark: boolean): THREE.Object3D {
  let obj: THREE.Object3D;
  if (node.kind === 'terrain') obj = buildTerrain(dark);
  else if (node.kind === 'light') {
    const l = new THREE.PointLight(0xfff2d9, 8000, 600);
    l.position.set(0, 40, 0);
    const holder = new THREE.Group();
    holder.add(l);
    obj = holder;
  } else if (node.kind === 'tag') obj = buildTagAnchor();
  else {
    switch (node.asset_ref) {
      case 'crane-sts': obj = buildCraneSts(); break;
      case 'warehouse': obj = buildWarehouse(dark); break;
      case 'container_stack_grid': obj = buildContainerStackGrid(node.node_id); break;
      case 'vessel': obj = buildVessel(280); break;
      case 'quay': obj = buildQuay(dark); break;
      case 'berth-deck': obj = buildBerthDeck(dark); break;
      case 'buoy': obj = buildBuoy(hashInt(node.node_id) % 2 === 0); break;
      default: obj = node.kind === 'group' ? new THREE.Group() : buildPlaceholder();
    }
  }
  applyTransform(obj, node);
  obj.userData.nodeId = node.node_id;
  obj.userData.node = node;
  return obj;
}

function buildPlaceholder(): THREE.Group {
  const g = new THREE.Group();
  const m = new THREE.Mesh(new THREE.BoxGeometry(8, 8, 8), lambert(0x5f6b7a, { transparent: true, opacity: 0.6 }));
  m.position.y = 4;
  g.add(m);
  return g;
}

export function applyTransform(obj: THREE.Object3D, node: SceneNode): void {
  const t = node.transform;
  obj.position.set(t.position[0], t.position[1], t.position[2]);
  obj.rotation.set(
    THREE.MathUtils.degToRad(t.rotation_deg[0]),
    THREE.MathUtils.degToRad(t.rotation_deg[1]),
    THREE.MathUtils.degToRad(t.rotation_deg[2]),
  );
  obj.scale.set(t.scale[0], t.scale[1], t.scale[2]);
}

/** Deep dispose: geometries + materials (arrays included) under root. */
export function disposeObject(root: THREE.Object3D): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const mat = (mesh as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
    else if (mat) mat.dispose();
  });
}

/** Evaluate tag thresholds → chip color (first matching rule wins, seed order). */
export function thresholdColor(value: number, thresholds: { lt?: number; gte?: number; color: string }[]): string | undefined {
  for (const t of thresholds) {
    if (typeof t.gte === 'number' && value >= t.gte) return t.color;
    if (typeof t.lt === 'number' && value < t.lt) return t.color;
  }
  return undefined;
}

/** Entity a crane node is bound to (tag → behavior → QC-name convention). */
export function craneEntityFor(node: SceneNode): string | undefined {
  if (node.tag?.entity_id.startsWith('twn-qc-')) return node.tag.entity_id;
  const b = node.behaviors?.find((x) => x.binding.entity_id.startsWith('twn-qc-'));
  if (b) return b.binding.entity_id;
  const m = node.name.match(/QC-?(\d+)/i);
  if (m) return `twn-qc-${m[1].padStart(2, '0')}`;
  return undefined;
}
