/**
 * SceneCanvas — shared three.js surface for the Scene Viewer and Scene Composer
 * (§9.3/9.4/9.9, FR-VIZ-010/011/020/060; D1-2).
 * - Builds procedural node objects (assets.ts), disposes everything on unmount.
 * - Live tags: HTML chips projected from 3D anchors, threshold-colored, fed by
 *   the `telemetry` WS channel (TwinMaker scene-tag pattern, FR-VIZ-011).
 * - Behaviors: rule match → emissive tint + pulsing badge (alarm story).
 * - Crane trolley/spreader ride live trolley_pos / spreader_height.
 * - Compose mode: click-select, emissive highlight, ground-plane drag to move.
 * - WebXR when a device is present; desktop fly-through (WASD + drag) otherwise.
 */

import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { SceneDef, SceneNode } from '@twincore/shared';
import { liveBus } from '../../state/live';
import { useSession, useSelection } from '../../state/session';
import { animateCrane, applyTransform, buildNodeObject, buildVessel, craneEntityFor, disposeObject, thresholdColor } from './assets';

export interface SceneCanvasHandle {
  goHome(): void;
  enterVr(): Promise<void>;
}

export interface AlongsideCall {
  berth_id: string;
  vessel?: string;
}

const STYLE_ID = 'twc-scene-canvas-style';
const CSS = `
.twc-scene-chip {
  position: absolute; transform: translate(-50%, -100%); pointer-events: none;
  font: 12px/1.35 "Amazon Ember", "Helvetica Neue", Arial, sans-serif;
  background: rgba(22, 25, 31, 0.88); color: #f2f5f7; border: 1px solid rgba(255,255,255,0.22);
  border-left-width: 4px; border-radius: 4px; padding: 3px 8px; white-space: nowrap; z-index: 5;
}
.twc-scene-chip .twc-chip-value { font-weight: 700; font-variant-numeric: tabular-nums; }
.twc-scene-chip .twc-chip-mode { opacity: 0.75; font-size: 10px; letter-spacing: 0.4px; }
.twc-scene-badge {
  display: inline-block; margin-left: 6px; padding: 0 5px; border-radius: 3px;
  background: #d13212; color: #fff; font-weight: 700; font-size: 10px; letter-spacing: 0.5px;
}
.twc-scene-badge-pulse { animation: twcScenePulse 1.1s ease-in-out infinite; }
@keyframes twcScenePulse {
  0%, 100% { box-shadow: 0 0 0 0 rgba(209, 50, 18, 0.75); opacity: 1; }
  50% { box-shadow: 0 0 0 7px rgba(209, 50, 18, 0); opacity: 0.72; }
}
`;

/** Known berth quay stations in the two seeded geo scenes (scene-local metres). */
const BERTH_STATIONS: Record<string, Record<string, { pos: [number, number, number]; len: number }>> = {
  'scene-port-overview': {
    'twn-berth-b1': { pos: [-95, 0, -1150], len: 300 },
    'twn-berth-b2': { pos: [-95, 0, -790], len: 300 },
    'twn-berth-b3': { pos: [-95, 0, -430], len: 300 },
    'twn-berth-b4': { pos: [-95, 0, -70], len: 300 },
  },
  'scene-berth4': {
    'twn-berth-b4': { pos: [-100, 0, -70], len: 320 },
  },
};

interface ChipRec {
  el: HTMLDivElement;
  valueEl: HTMLSpanElement;
  badgeEl: HTMLSpanElement;
  anchor: THREE.Vector3;
  node: SceneNode;
  lastText: string;
}

export const SceneCanvas = forwardRef<SceneCanvasHandle, {
  scene: SceneDef;
  mode: 'view' | 'compose';
  selectedNodeId?: string | null;
  flyMode?: boolean;
  alongside?: AlongsideCall[];
  onSelectNode?: (nodeId: string | null) => void;
  onNodeMove?: (nodeId: string, position: [number, number, number]) => void;
  onXrSupport?: (supported: boolean) => void;
}>(function SceneCanvas({ scene, mode, selectedNodeId, flyMode = false, alongside = [], onSelectNode, onNodeMove, onXrSupport }, ref) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<{
    renderer: THREE.WebGLRenderer;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    three: THREE.Scene;
  } | null>(null);
  const nodeObjectsRef = useRef<Map<string, THREE.Object3D>>(new Map());
  const liveRef = useRef<Map<string, { value: number; mode: string; unit?: string }>>(new Map());
  const flyRef = useRef(flyMode);
  const dragCbRef = useRef(onNodeMove);
  const selectCbRef = useRef(onSelectNode);
  flyRef.current = flyMode;
  dragCbRef.current = onNodeMove;
  selectCbRef.current = onSelectNode;
  const dark = useSession((s) => s.dark);

  useImperativeHandle(ref, () => ({
    goHome() {
      const e = engineRef.current;
      if (!e) return;
      e.camera.position.set(...scene.camera_home.position);
      e.controls.target.set(...scene.camera_home.look_at);
      e.controls.update();
    },
    async enterVr() {
      const e = engineRef.current;
      const xr = (navigator as Navigator & { xr?: XRSystem }).xr;
      if (!e || !xr) return;
      const session = await xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor'] });
      e.renderer.xr.enabled = true;
      await e.renderer.xr.setSession(session);
    },
  }), [scene.camera_home]);

  // Live telemetry cache: `${entity}:${channel}` → latest value (SIMULATED-stamped).
  useEffect(() => {
    const apply = (payload: unknown): void => {
      const pts = (payload as { points?: { entity_id: string; channel: string; value: unknown; data_mode?: string; unit?: string }[] }).points ?? [];
      for (const p of pts) {
        if (typeof p.value === 'number') liveRef.current.set(`${p.entity_id}:${p.channel}`, { value: p.value, mode: p.data_mode ?? 'SIMULATED', unit: p.unit });
      }
    };
    const off1 = liveBus.on('telemetry', apply);
    const off2 = liveBus.on('telemetry-slow', apply);
    return () => { off1(); off2(); };
  }, []);

  // WebXR capability probe (FR-VIZ-060).
  useEffect(() => {
    const xr = (navigator as Navigator & { xr?: XRSystem }).xr;
    if (!xr) { onXrSupport?.(false); return; }
    let stale = false;
    xr.isSessionSupported('immersive-vr')
      .then((ok) => { if (!stale) onXrSupport?.(ok); })
      .catch(() => { if (!stale) onXrSupport?.(false); });
    return () => { stale = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Main engine lifecycle — rebuilt when the scene definition (version) or theme changes.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    if (!document.getElementById(STYLE_ID)) {
      const style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = CSS;
      document.head.appendChild(style);
    }

    const width = host.clientWidth || 800;
    const height = host.clientHeight || 500;
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    host.appendChild(renderer.domElement);

    const three = new THREE.Scene();
    const sky = dark ? 0x101820 : 0xcfe5f5;
    three.background = new THREE.Color(sky);
    three.fog = new THREE.Fog(sky, 2200, 9000);

    const camera = new THREE.PerspectiveCamera(52, width / height, 1, 20000);
    camera.position.set(...scene.camera_home.position);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...scene.camera_home.look_at);
    controls.maxPolarAngle = Math.PI / 2 - 0.02;
    controls.enableDamping = true;
    controls.update();

    const hemi = new THREE.HemisphereLight(dark ? 0x8fb4cc : 0xffffff, dark ? 0x1a2027 : 0x8a8272, dark ? 0.85 : 1.05);
    three.add(hemi);
    const sun = new THREE.DirectionalLight(dark ? 0xb9d2e0 : 0xfff4dd, dark ? 1.1 : 1.7);
    sun.position.set(-1200, 1600, 900);
    three.add(sun);

    // ---- build nodes ----
    const nodeObjects = new Map<string, THREE.Object3D>();
    nodeObjectsRef.current = nodeObjects;
    const chipsHost = document.createElement('div');
    chipsHost.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none;';
    host.appendChild(chipsHost);
    const chips: ChipRec[] = [];
    const waterMats: THREE.MeshLambertMaterial[] = [];
    const cranes: { group: THREE.Group; entity?: string }[] = [];
    const behaviorTargets: { node: SceneNode; obj: THREE.Object3D; chip?: ChipRec }[] = [];

    const addNodeTree = (nodes: SceneNode[], parent: THREE.Object3D): void => {
      for (const n of nodes) {
        const obj = buildNodeObject(n, dark);
        parent.add(obj);
        nodeObjects.set(n.node_id, obj);
        obj.traverse((o) => {
          const mat = (o as THREE.Mesh).material as THREE.MeshLambertMaterial | undefined;
          if (o.userData.water && mat) waterMats.push(mat);
        });
        if (n.asset_ref === 'crane-sts') cranes.push({ group: obj as THREE.Group, entity: craneEntityFor(n) });
        if (n.tag) {
          const el = document.createElement('div');
          el.className = 'twc-scene-chip';
          const label = document.createElement('span');
          label.textContent = `${n.tag.label} `;
          const valueEl = document.createElement('span');
          valueEl.className = 'twc-chip-value';
          valueEl.textContent = '—';
          const modeEl = document.createElement('span');
          modeEl.className = 'twc-chip-mode';
          modeEl.textContent = ' SIMULATED';
          const badgeEl = document.createElement('span');
          badgeEl.className = 'twc-scene-badge';
          badgeEl.style.display = 'none';
          el.append(label, valueEl, modeEl, badgeEl);
          chipsHost.appendChild(el);
          const box = new THREE.Box3().setFromObject(obj);
          const anchorY = Number.isFinite(box.max.y) ? box.max.y + 6 : n.transform.position[1] + 12;
          const chip: ChipRec = { el, valueEl, badgeEl, anchor: new THREE.Vector3(n.transform.position[0], anchorY, n.transform.position[2]), node: n, lastText: '' };
          chips.push(chip);
          if (n.behaviors?.length) behaviorTargets.push({ node: n, obj, chip });
        } else if (n.behaviors?.length) {
          behaviorTargets.push({ node: n, obj });
        }
        if (n.children?.length) addNodeTree(n.children, obj);
      }
    };
    addNodeTree(scene.nodes, three);

    // ---- vessels alongside (nice-to-have, seeded geo scenes only) ----
    const stations = BERTH_STATIONS[scene.scene_id] ?? {};
    for (const call of alongside) {
      const st = stations[call.berth_id];
      if (!st) continue;
      const hull = buildVessel(st.len);
      hull.position.set(...st.pos);
      three.add(hull);
      nodeObjects.set(`vessel:${call.berth_id}`, hull);
    }

    // ---- selection highlight ----
    const setEmissive = (objId: string | null): void => {
      for (const [id, obj] of nodeObjects) {
        const on = id === objId;
        obj.traverse((o) => {
          const mat = (o as THREE.Mesh).material as THREE.MeshLambertMaterial | undefined;
          if (mat && mat.emissive !== undefined && !(o as THREE.Mesh).userData.water) {
            if (on) {
              if (o.userData.prevEmissive === undefined) o.userData.prevEmissive = mat.emissive.getHex();
              mat.emissive.setHex(0x0972d3);
              mat.emissiveIntensity = 0.5;
            } else if (o.userData.prevEmissive !== undefined) {
              mat.emissive.setHex(o.userData.prevEmissive as number);
              mat.emissiveIntensity = 1;
              delete o.userData.prevEmissive;
            }
          }
        });
      }
    };
    (host as HTMLDivElement & { __setEmissive?: (id: string | null) => void }).__setEmissive = setEmissive;
    if (mode === 'compose' && selectedNodeId) setEmissive(selectedNodeId);

    // ---- pointer interaction: select + ground-plane drag (compose), twin card (view) ----
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    let dragging: { nodeId: string; obj: THREE.Object3D; offset: THREE.Vector3 } | null = null;
    let downAt = 0;

    const nodeIdAt = (ev: PointerEvent): { nodeId: string; obj: THREE.Object3D } | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.set(((ev.clientX - rect.left) / rect.width) * 2 - 1, -((ev.clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(three.children, true);
      for (const h of hits) {
        let o: THREE.Object3D | null = h.object;
        while (o) {
          if (typeof o.userData.nodeId === 'string') return { nodeId: o.userData.nodeId, obj: o };
          o = o.parent;
        }
      }
      return null;
    };

    const groundPoint = (ev: PointerEvent): THREE.Vector3 | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.set(((ev.clientX - rect.left) / rect.width) * 2 - 1, -((ev.clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      const out = new THREE.Vector3();
      return raycaster.ray.intersectPlane(groundPlane, out) ? out : null;
    };

    const onPointerDown = (ev: PointerEvent): void => {
      downAt = Date.now();
      if (mode !== 'compose') return;
      const hit = nodeIdAt(ev);
      if (hit && hit.nodeId === selectedNodeId && hit.nodeId !== 'n-terrain') {
        const gp = groundPoint(ev);
        if (gp) {
          dragging = { nodeId: hit.nodeId, obj: hit.obj, offset: hit.obj.position.clone().sub(gp) };
          controls.enabled = false;
        }
      }
    };
    const onPointerMove = (ev: PointerEvent): void => {
      if (!dragging) return;
      const gp = groundPoint(ev);
      if (!gp) return;
      const next = gp.add(dragging.offset);
      dragging.obj.position.x = next.x;
      dragging.obj.position.z = next.z;
      dragCbRef.current?.(dragging.nodeId, [Math.round(next.x * 10) / 10, dragging.obj.position.y, Math.round(next.z * 10) / 10]);
    };
    const onPointerUp = (ev: PointerEvent): void => {
      if (dragging) {
        dragging = null;
        controls.enabled = !flyRef.current;
        return;
      }
      // Click (not orbit-drag): select node / open twin card.
      if (Date.now() - downAt > 260) return;
      const hit = nodeIdAt(ev);
      if (mode === 'compose') {
        selectCbRef.current?.(hit ? hit.nodeId : null);
      } else if (hit) {
        const node = hit.obj.userData.node as SceneNode | undefined;
        const entity = node?.tag?.entity_id ?? node?.behaviors?.[0]?.binding.entity_id ?? craneEntityFor(node ?? ({ name: '' } as SceneNode));
        if (entity) useSelection.getState().select(entity);
      }
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    // ---- desktop fly-through (WASD + drag look, FR-VIZ-060 fallback) ----
    const keys = new Set<string>();
    const onKeyDown = (ev: KeyboardEvent): void => { if (flyRef.current) keys.add(ev.code); };
    const onKeyUp = (ev: KeyboardEvent): void => { keys.delete(ev.code); };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    let looking = false;
    const onFlyDown = (ev: PointerEvent): void => { if (flyRef.current && ev.button === 0 && !dragging) looking = true; };
    const onFlyMove = (ev: PointerEvent): void => {
      if (!flyRef.current || !looking) return;
      const euler = new THREE.Euler(0, 0, 0, 'YXZ');
      euler.setFromQuaternion(camera.quaternion);
      euler.y -= ev.movementX * 0.0024;
      euler.x -= ev.movementY * 0.0024;
      euler.x = Math.max(-1.45, Math.min(1.45, euler.x));
      camera.quaternion.setFromEuler(euler);
    };
    const onFlyUp = (): void => { looking = false; };
    renderer.domElement.addEventListener('pointerdown', onFlyDown);
    renderer.domElement.addEventListener('pointermove', onFlyMove);
    window.addEventListener('pointerup', onFlyUp);

    // ---- resize ----
    const onResize = (): void => {
      const w = host.clientWidth, h = host.clientHeight;
      if (!w || !h) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const resizeObs = new ResizeObserver(onResize);
    resizeObs.observe(host);

    // ---- render loop (setAnimationLoop → WebXR-compatible) ----
    const v3 = new THREE.Vector3();
    let tPrev = performance.now();
    renderer.setAnimationLoop(() => {
      const tNow = performance.now();
      const dt = Math.min(0.1, (tNow - tPrev) / 1000);
      tPrev = tNow;

      // Water shimmer (pure UI animation — wall clock is fine here).
      const shimmer = 0.84 + Math.sin(tNow / 1400) * 0.05;
      for (const m of waterMats) m.opacity = shimmer;

      // Crane kinematics from live telemetry.
      for (const c of cranes) {
        if (!c.entity) continue;
        const trolley = liveRef.current.get(`${c.entity}:trolley_pos`)?.value;
        const spreader = liveRef.current.get(`${c.entity}:spreader_height`)?.value;
        animateCrane(c.group, trolley, spreader, Math.min(1, dt * 2.2));
      }

      // Behaviors: rule match → tint + badge (alarm red pulse, FR-VIZ-011).
      for (const bt of behaviorTargets) {
        let active: { color?: string; badge?: string; pulse?: boolean } | null = null;
        for (const b of bt.node.behaviors ?? []) {
          const v = liveRef.current.get(`${b.binding.entity_id}:${b.binding.channel}`)?.value;
          if (typeof v !== 'number') continue;
          for (const r of b.rules) {
            const hitRule =
              r.when === 'lt' ? v < r.value :
              r.when === 'lte' ? v <= r.value :
              r.when === 'gt' ? v > r.value :
              r.when === 'gte' ? v >= r.value : v === r.value;
            if (hitRule) active = r.then;
          }
        }
        const pulse = active?.pulse ? 0.35 + 0.3 * Math.abs(Math.sin(tNow / 260)) : 0.45;
        bt.obj.traverse((o) => {
          const mat = (o as THREE.Mesh).material as THREE.MeshLambertMaterial | undefined;
          if (!mat || mat.emissive === undefined || o.userData.water) return;
          if (active?.color) {
            if (o.userData.prevBehaviorEmissive === undefined) o.userData.prevBehaviorEmissive = mat.emissive.getHex();
            mat.emissive.set(active.color);
            mat.emissiveIntensity = pulse;
          } else if (o.userData.prevBehaviorEmissive !== undefined) {
            mat.emissive.setHex(o.userData.prevBehaviorEmissive as number);
            mat.emissiveIntensity = 1;
            delete o.userData.prevBehaviorEmissive;
          }
        });
        if (bt.chip) {
          if (active?.badge) {
            bt.chip.badgeEl.textContent = active.badge;
            bt.chip.badgeEl.style.display = 'inline-block';
            bt.chip.badgeEl.className = active.pulse ? 'twc-scene-badge twc-scene-badge-pulse' : 'twc-scene-badge';
          } else {
            bt.chip.badgeEl.style.display = 'none';
          }
        }
      }

      // Tag chips: project anchors, update value text + threshold color.
      const rect = renderer.domElement;
      for (const chip of chips) {
        v3.copy(chip.anchor).project(camera);
        const behind = v3.z > 1;
        if (behind || v3.x < -1.05 || v3.x > 1.05 || v3.y < -1.05 || v3.y > 1.05) {
          chip.el.style.display = 'none';
          continue;
        }
        chip.el.style.display = 'block';
        chip.el.style.left = `${((v3.x + 1) / 2) * rect.clientWidth}px`;
        chip.el.style.top = `${((1 - v3.y) / 2) * rect.clientHeight}px`;
        const tag = chip.node.tag!;
        const live = liveRef.current.get(`${tag.entity_id}:${tag.channel}`);
        if (live) {
          const text = `${live.value.toLocaleString('en-IN', { maximumFractionDigits: 1 })}${live.unit && live.unit !== '1' ? ` ${live.unit}` : ''}`;
          if (text !== chip.lastText) {
            chip.lastText = text;
            chip.valueEl.textContent = text;
            chip.el.style.borderLeftColor = thresholdColor(live.value, tag.thresholds) ?? '#5f6b7a';
          }
        }
      }

      // Fly-through translation.
      if (flyRef.current) {
        const speed = (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 900 : 260) * dt;
        const fwd = new THREE.Vector3();
        camera.getWorldDirection(fwd);
        const right = new THREE.Vector3().crossVectors(fwd, camera.up).normalize();
        if (keys.has('KeyW')) camera.position.addScaledVector(fwd, speed);
        if (keys.has('KeyS')) camera.position.addScaledVector(fwd, -speed);
        if (keys.has('KeyA')) camera.position.addScaledVector(right, -speed);
        if (keys.has('KeyD')) camera.position.addScaledVector(right, speed);
        if (keys.has('KeyQ')) camera.position.y -= speed;
        if (keys.has('KeyE')) camera.position.y += speed;
        camera.position.y = Math.max(2, camera.position.y);
      } else {
        controls.update();
      }

      renderer.render(three, camera);
    });

    engineRef.current = { renderer, camera, controls, three };

    return () => {
      renderer.setAnimationLoop(null);
      resizeObs.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointerdown', onFlyDown);
      renderer.domElement.removeEventListener('pointermove', onFlyMove);
      window.removeEventListener('pointerup', onFlyUp);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      for (const obj of nodeObjects.values()) disposeObject(obj);
      three.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
      });
      controls.dispose();
      renderer.dispose();
      chipsHost.remove();
      renderer.domElement.remove();
      engineRef.current = null;
      nodeObjectsRef.current = new Map();
    };
    // Rebuild on scene identity/version change, theme flip, alongside set, or mode.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene.scene_id, scene.version, dark, mode, JSON.stringify(alongside)]);

  // Selection highlight without engine rebuild.
  useEffect(() => {
    const host = hostRef.current as (HTMLDivElement & { __setEmissive?: (id: string | null) => void }) | null;
    host?.__setEmissive?.(mode === 'compose' ? (selectedNodeId ?? null) : null);
  }, [selectedNodeId, mode, scene.version, dark]);

  // Fly mode toggles orbit controls.
  useEffect(() => {
    const e = engineRef.current;
    if (e) e.controls.enabled = !flyMode;
  }, [flyMode]);

  /** Imperative transform update during composer edits (no PATCH round-trip needed). */
  useEffect(() => {
    const objs = nodeObjectsRef.current;
    // Re-apply authoritative transforms whenever the scene def changes.
    const applyTree = (nodes: SceneNode[]): void => {
      for (const n of nodes) {
        const obj = objs.get(n.node_id);
        if (obj) applyTransform(obj, n);
        if (n.children?.length) applyTree(n.children);
      }
    };
    applyTree(scene.nodes);
  }, [scene]);

  return <div ref={hostRef} style={{ position: 'absolute', inset: 0, overflow: 'hidden' }} />;
});
