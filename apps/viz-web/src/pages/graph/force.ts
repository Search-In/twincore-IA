/**
 * force.ts — dependency-free force-directed layout for the Graph Explorer
 * canvas (§9.5, FR-REG-012, D1-1/D1-5). Inverse-square repulsion + edge
 * springs + mild centering + velocity damping; alpha cooling so the sim
 * settles and the rAF loop can idle. Drag-pinned nodes hold position.
 */

export interface SimNode {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number; // render radius (degree-scaled by the caller)
  pinned: boolean;
}

export interface SimEdge {
  source: string;
  target: string;
}

const REPULSION = 2600; // inverse-square charge
const SPRING_K = 0.035; // edge spring stiffness
const SPRING_LEN = 110; // edge rest length, px
const CENTER_K = 0.015; // pull toward canvas centre
const DAMPING = 0.82; // velocity retention per tick
const ALPHA_DECAY = 0.9925;
const ALPHA_MIN = 0.02;
const MAX_SPEED = 14;

export class ForceSim {
  nodes: SimNode[] = [];
  alpha = 0;
  private byId = new Map<string, SimNode>();
  private edges: SimEdge[] = [];

  node(id: string): SimNode | undefined {
    return this.byId.get(id);
  }

  /** Replace the graph, keeping positions of surviving nodes; newcomers spawn near a linked peer. */
  setGraph(nodes: { id: string; r: number }[], edges: SimEdge[], width: number, height: number): void {
    const next = new Map<string, SimNode>();
    const cx = width / 2;
    const cy = height / 2;
    for (const n of nodes) {
      const prev = this.byId.get(n.id);
      if (prev) {
        prev.r = n.r;
        next.set(n.id, prev);
        continue;
      }
      // Spawn near an already-placed neighbour when possible (stable expand UX).
      const link = edges.find((e) => e.source === n.id || e.target === n.id);
      const peer = link ? this.byId.get(link.source === n.id ? link.target : link.source) : undefined;
      const ox = peer ? peer.x : cx;
      const oy = peer ? peer.y : cy;
      const a = Math.random() * Math.PI * 2;
      const d = peer ? 60 + Math.random() * 50 : 80 + Math.random() * Math.min(width, height) * 0.3;
      next.set(n.id, { id: n.id, x: ox + Math.cos(a) * d, y: oy + Math.sin(a) * d, vx: 0, vy: 0, r: n.r, pinned: prev ? (prev as SimNode).pinned : false });
    }
    this.byId = next;
    this.nodes = [...next.values()];
    this.edges = edges.filter((e) => next.has(e.source) && next.has(e.target));
    this.reheat();
  }

  reheat(unpin = false): void {
    if (unpin) for (const n of this.nodes) n.pinned = false;
    this.alpha = 1;
  }

  /** One physics step. Returns true while the layout is still hot. */
  tick(width: number, height: number): boolean {
    if (this.alpha < ALPHA_MIN || this.nodes.length === 0) return false;
    const ns = this.nodes;
    // Pairwise repulsion (n is small — demo graphs stay in the low hundreds).
    for (let i = 0; i < ns.length; i++) {
      for (let j = i + 1; j < ns.length; j++) {
        const a = ns[i];
        const b = ns[j];
        let dx = a.x - b.x;
        let dy = a.y - b.y;
        let d2 = dx * dx + dy * dy;
        if (d2 < 1) {
          dx = Math.random() - 0.5;
          dy = Math.random() - 0.5;
          d2 = 1;
        }
        const f = (REPULSION * this.alpha) / d2;
        const d = Math.sqrt(d2);
        const fx = (dx / d) * f;
        const fy = (dy / d) * f;
        a.vx += fx;
        a.vy += fy;
        b.vx -= fx;
        b.vy -= fy;
      }
    }
    // Edge springs.
    for (const e of this.edges) {
      const a = this.byId.get(e.source)!;
      const b = this.byId.get(e.target)!;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.max(Math.sqrt(dx * dx + dy * dy), 1);
      const f = SPRING_K * (d - SPRING_LEN) * this.alpha;
      const fx = (dx / d) * f;
      const fy = (dy / d) * f;
      a.vx += fx;
      a.vy += fy;
      b.vx -= fx;
      b.vy -= fy;
    }
    // Centering + integrate.
    const cx = width / 2;
    const cy = height / 2;
    for (const n of ns) {
      if (n.pinned) {
        n.vx = 0;
        n.vy = 0;
        continue;
      }
      n.vx = (n.vx + (cx - n.x) * CENTER_K * this.alpha) * DAMPING;
      n.vy = (n.vy + (cy - n.y) * CENTER_K * this.alpha) * DAMPING;
      const sp = Math.hypot(n.vx, n.vy);
      if (sp > MAX_SPEED) {
        n.vx = (n.vx / sp) * MAX_SPEED;
        n.vy = (n.vy / sp) * MAX_SPEED;
      }
      n.x += n.vx;
      n.y += n.vy;
    }
    this.alpha *= ALPHA_DECAY;
    return this.alpha >= ALPHA_MIN;
  }
}
