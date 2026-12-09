import type { CrossSection, Manifold, ManifoldToplevel, Vec2, Vec3 } from "manifold-3d";

export const UNIT = 19.05;

export interface MoaParams {
  height: number;
  dishDepth: number;
  wall: number;
  roof: number;
  stemClearance: number;
}

export const DEFAULT_PARAMS: MoaParams = {
  height: 9.8,
  dishDepth: 0.85,
  wall: 1.3,
  roof: 1.4,
  stemClearance: 0,
};

export interface CapSize {
  w: number;
  h: number;
}

export interface CapMesh {
  positions: Float32Array;
  indices: Uint32Array;
}

export type LegendMode = "none" | "engrave" | "emboss" | "inlay";

export interface LegendOptions {
  mode: LegendMode;
  depth: number;
}

export type Poly = Vec2[];

export interface LegendShape {
  slot: number;
  polys: Poly[];
}

export interface CapJob {
  w: number;
  h: number;
  legends: LegendShape[];
}

export interface SheetResult {
  body: CapMesh;
  legends: CapMesh | null;
}

const GAP = UNIT - 18;
const TOP_INSET = 18 - 14.2;
const BASE_RADIUS = 2.6;
const TOP_RADIUS = 4.6;
const BULGE = 0.45;
const SHOULDER = 1.1;

const STEM_DIAMETER = 5.5;
const CROSS_LENGTH = 4.15;
const CROSS_H = 1.2;
const CROSS_V = 1.35;
const CROSS_DEPTH = 4.2;
const LEAD_IN = 0.25;

const CORNER_STEPS = 24;
const EDGE_STEPS = 12;

type Ring = number[][];

const linspace = (a: number, b: number, n: number) => Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));

export function normalizeSize(size: CapSize): CapSize {
  const r = (v: number) => Math.round(v * 100) / 100;
  const w = r(Math.max(size.w, size.h));
  const h = r(Math.min(size.w, size.h));
  return { w, h };
}

export function sizeLabel(size: CapSize) {
  const { w, h } = normalizeSize(size);
  return h === 1 ? `${w}u` : `${w}x${h}u`;
}

export function stabilizerOffset(units: number): number | null {
  if (units < 2) return null;
  if (units < 3) return 11.938;
  const table: [number, number][] = [
    [3, 19.05],
    [6, 47.625],
    [6.25, 50],
    [7, 57.15],
    [8, 66.675],
  ];
  let best = table[0];
  for (const t of table) if (Math.abs(t[0] - units) < Math.abs(best[0] - units)) best = t;
  return best[1];
}

function roundedRect(wx: number, wy: number, radius: number): number[][] {
  const hx = wx / 2;
  const hy = wy / 2;
  const r = Math.min(radius, hx - 0.01, hy - 0.01);
  const cx = hx - r;
  const cy = hy - r;
  const quads: [number, number][] = [
    [1, 1],
    [-1, 1],
    [-1, -1],
    [1, -1],
  ];
  const pts: number[][] = [];
  quads.forEach(([sx, sy], q) => {
    const angles = linspace(0, Math.PI / 2, CORNER_STEPS).map((a) => a + (q * Math.PI) / 2);
    const arc = angles.map((a) => [sx * cx + r * Math.cos(a), sy * cy + r * Math.sin(a)]);
    pts.push(...arc);
    const [nx, ny] = quads[(q + 1) % 4];
    const last = angles[angles.length - 1];
    const start = arc[arc.length - 1];
    const end = [nx * cx + r * Math.cos(last), ny * cy + r * Math.sin(last)];
    for (const t of linspace(0, 1, EDGE_STEPS).slice(1, -1))
      pts.push([start[0] + (end[0] - start[0]) * t, start[1] + (end[1] - start[1]) * t]);
  });
  return pts;
}

const ring = (wx: number, wy: number, r: number, z: number): Ring => roundedRect(wx, wy, r).map(([x, y]) => [x, y, z]);

function loft(m: ManifoldToplevel, rings: Ring[], apexZ: number): Manifold {
  const n = rings[0].length;
  const verts = rings.flat();
  verts.push([0, 0, rings[0][0][2]], [0, 0, apexZ]);
  const bottom = verts.length - 2;
  const top = verts.length - 1;
  const faces: number[] = [];
  for (let k = 0; k < rings.length - 1; k++) {
    const a = k * n;
    const b = (k + 1) * n;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      faces.push(a + i, a + j, b + j, a + i, b + j, b + i);
    }
  }
  const last = (rings.length - 1) * n;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    faces.push(bottom, j, i, top, last + i, last + j);
  }
  const mesh = new m.Mesh({ numProp: 3, vertProperties: new Float32Array(verts.flat()), triVerts: new Uint32Array(faces) });
  const solid = new m.Manifold(mesh);
  const status = solid.status();
  if (status !== "NoError") throw new Error(`Keycap loft failed: ${status}`);
  return solid;
}

function shape(size: CapSize) {
  const baseX = size.w * UNIT - GAP;
  const baseY = size.h * UNIT - GAP;
  return (t: number) => {
    const grow = 4 * BULGE * t * (1 - t) - TOP_INSET * t;
    return { wx: baseX + grow, wy: baseY + grow, r: BASE_RADIUS + (TOP_RADIUS - BASE_RADIUS) * t };
  };
}

function outerShell(m: ManifoldToplevel, size: CapSize, p: MoaParams) {
  const profile = shape(size);
  const shoulderStart = p.height - SHOULDER;
  const rings = linspace(0, 1, 40).map((t) => {
    const s = profile(t);
    return ring(s.wx, s.wy, s.r, t * shoulderStart);
  });
  const { wx, wy, r } = profile(1);
  const lean = (TOP_INSET + 4 * BULGE) / 2 / shoulderStart;
  const insetEnd = SHOULDER * 1.3;
  const fall = (2 * p.dishDepth) / (Math.min(wx, wy) / 2 - insetEnd);
  const p0 = [0, shoulderStart];
  const p3 = [insetEnd, p.height];
  const p1 = [p0[0] + 0.7 * lean, p0[1] + 0.7];
  const p2 = [p3[0] - 0.8, p3[1] + 0.8 * fall];
  const curve = linspace(0, 1, 24).map((t) => {
    const u = 1 - t;
    const c = [u ** 3, 3 * u * u * t, 3 * u * t * t, t ** 3];
    return [0, 1].map((d) => c[0] * p0[d] + c[1] * p1[d] + c[2] * p2[d] + c[3] * p3[d]);
  });
  const maxZ = Math.max(...curve.map((c) => c[1]));
  for (const c of curve) c[1] = shoulderStart + ((c[1] - shoulderStart) * (p.height - shoulderStart)) / (maxZ - shoulderStart);
  for (const [inset, z] of curve.slice(1)) rings.push(ring(wx - 2 * inset, wy - 2 * inset, r - inset * 0.5, z));

  const edge = rings[rings.length - 1];
  const edgeZ = edge[0][2];
  for (const s of linspace(1, 0, 40).slice(1, -1)) {
    const z = edgeZ - p.dishDepth * (1 - s * s);
    rings.push(edge.map(([x, y]) => [x * s, y * s, z]));
  }
  return loft(m, rings, edgeZ - p.dishDepth);
}

function cavity(m: ManifoldToplevel, size: CapSize, p: MoaParams, ceiling: number) {
  const profile = shape(size);
  const rings = linspace(0, 1, 30).map((t) => {
    const s = profile((t * ceiling) / (p.height - SHOULDER));
    return ring(s.wx - 2 * p.wall, s.wy - 2 * p.wall, Math.max(s.r - p.wall * 0.5, 1), t * ceiling);
  });
  rings.unshift(rings[0].map(([x, y, z]) => [x, y, z - 0.5]));
  return loft(m, rings, ceiling);
}

function box(m: ManifoldToplevel, x: number, y: number, z: number, z0: number) {
  return m.Manifold.cube([x, y, z], true).translate([0, 0, z0 + z / 2]);
}

function crossCut(m: ManifoldToplevel, clearance: number) {
  const len = CROSS_LENGTH + clearance;
  const ch = CROSS_H + clearance;
  const cv = CROSS_V + clearance;
  const parts: Manifold[] = [box(m, len, ch, CROSS_DEPTH + 0.5, -0.5), box(m, cv, len, CROSS_DEPTH + 0.5, -0.5)];
  for (const [x, y] of [
    [len, ch],
    [cv, len],
  ]) {
    const pts: Vec3[] = [];
    for (const [z, g] of [
      [-0.01, LEAD_IN],
      [LEAD_IN, 0],
    ])
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) pts.push([sx * (x / 2 + g), sy * (y / 2 + g), z]);
    parts.push(m.Manifold.hull(pts));
  }
  return m.Manifold.union(parts);
}

const LEGEND_MARGIN = 1.5;
const FRONT_CORNER = 3.2;

export function legendAreas(w: number, h: number, p: MoaParams) {
  const insetEnd = SHOULDER * 1.3;
  const top = (u: number) => u * UNIT - GAP - TOP_INSET - 2 * insetEnd - 2 * LEGEND_MARGIN;
  const low = 1.4;
  const high = p.height - SHOULDER - 1.4;
  return {
    top: { w: top(w), h: top(h) },
    front: { w: w * UNIT - GAP - TOP_INSET / 2 - 2 * FRONT_CORNER, h: high - low, z: (low + high) / 2 },
  };
}

function footprint(size: CapSize) {
  return { x: size.w * UNIT - GAP, y: size.h * UNIT - GAP };
}

function meshOf(solid: Manifold): CapMesh {
  const mesh = solid.getMesh();
  const np = mesh.numProp;
  const count = mesh.vertProperties.length / np;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = mesh.vertProperties[i * np];
    positions[i * 3 + 1] = mesh.vertProperties[i * np + 1];
    positions[i * 3 + 2] = mesh.vertProperties[i * np + 2];
  }
  return { positions, indices: new Uint32Array(mesh.triVerts) };
}

interface Base {
  cap: Manifold;
  shell: Manifold;
  bands: Map<string, Manifold>;
}

export function createBuilder(m: ManifoldToplevel) {
  let paramsKey = "";
  const bases = new Map<string, Base>();

  const clear = () => {
    for (const b of bases.values()) {
      b.cap.delete();
      b.shell.delete();
      for (const band of b.bands.values()) band.delete();
    }
    bases.clear();
  };

  function base(w: number, h: number, p: MoaParams): Base {
    const key = JSON.stringify(p);
    if (key !== paramsKey) {
      clear();
      paramsKey = key;
    }
    const id = `${w}x${h}`;
    let b = bases.get(id);
    if (b) return b;
    const size = normalizeSize({ w, h });
    const turn = h > w ? 90 : 0;
    const ceiling = p.height - p.dishDepth - p.roof;
    const stab = stabilizerOffset(size.w);
    const xs = stab === null ? [0] : [-stab, 0, stab];
    const tmp: Manifold[] = [];
    const t = <T extends Manifold>(v: T) => (tmp.push(v), v);
    try {
      const shell = outerShell(m, size, p);
      const hollow = t(cavity(m, size, p, ceiling));
      const stem = t(m.Manifold.cylinder(ceiling + 0.3, STEM_DIAMETER / 2, STEM_DIAMETER / 2, 96));
      const cut = t(crossCut(m, p.stemClearance));
      const stems = t(m.Manifold.union(xs.map((x) => t(stem.translate([x, 0, 0])))));
      const cuts = t(m.Manifold.union(xs.map((x) => t(cut.translate([x, 0, 0])))));
      let cap = t(t(t(shell.subtract(hollow)).add(stems)).subtract(cuts));
      const status = cap.status();
      if (status !== "NoError") throw new Error(`Keycap build failed: ${status}`);
      let outer = shell;
      if (turn) {
        cap = cap.rotate([0, 0, turn]);
        outer = t(shell).rotate([0, 0, turn]);
      } else {
        tmp.splice(tmp.indexOf(cap), 1);
      }
      b = { cap, shell: outer, bands: new Map() };
      bases.set(id, b);
      return b;
    } finally {
      for (const v of tmp) v.delete();
    }
  }

  function band(b: Base, kind: "topIn" | "topOut" | "frontIn" | "frontOut", d: number) {
    const id = `${kind}:${d}`;
    let v = b.bands.get(id);
    if (v) return v;
    const shift: Vec3 = kind === "topIn" ? [0, 0, -d] : kind === "topOut" ? [0, 0, d] : kind === "frontIn" ? [0, d, 0] : [0, -d, 0];
    const moved = b.shell.translate(shift);
    v = kind.endsWith("In") ? b.shell.subtract(moved) : moved.subtract(b.shell);
    moved.delete();
    b.bands.set(id, v);
    return v;
  }

  function place(cs: CrossSection, slot: number, area: { w: number; h: number }, cy = 0) {
    const { min, max } = cs.bounds();
    const col = slot % 3;
    const row = slot >= 9 ? 1 : Math.floor(slot / 3);
    const dx = col === 0 ? -area.w / 2 - min[0] : col === 2 ? area.w / 2 - max[0] : -(min[0] + max[0]) / 2;
    const dy = row === 0 ? area.h / 2 - max[1] : row === 2 ? -area.h / 2 - min[1] : -(min[1] + max[1]) / 2;
    return cs.translate([dx, dy + cy]);
  }

  function legendSolid(job: CapJob, b: Base, p: MoaParams, opts: LegendOptions): Manifold | null {
    const areas = legendAreas(job.w, job.h, p);
    const tmp: { delete(): void }[] = [];
    const t = <T extends { delete(): void }>(v: T) => (tmp.push(v), v);
    try {
      const top: CrossSection[] = [];
      const front: CrossSection[] = [];
      for (const shape of job.legends) {
        if (!shape.polys.length) continue;
        const cs = t(t(new m.CrossSection(shape.polys)).simplify(0.008));
        if (cs.isEmpty()) continue;
        if (shape.slot < 9) top.push(t(place(cs, shape.slot, areas.top)));
        else front.push(t(place(cs, shape.slot, areas.front, areas.front.z)));
      }
      if (!top.length && !front.length) return null;
      const outward = opts.mode === "emboss";
      const parts: Manifold[] = [];
      if (top.length) {
        const span = p.dishDepth + opts.depth + 4;
        const prism = t(t(m.CrossSection.union(top)).extrude(span)).translate([0, 0, p.height - p.dishDepth - 2]);
        t(prism);
        parts.push(t(prism.intersect(band(b, outward ? "topOut" : "topIn", opts.depth))));
      }
      if (front.length) {
        const span = (Math.min(job.w, job.h) * UNIT) / 2 + 2;
        const prism = t(t(t(m.CrossSection.union(front)).extrude(span)).rotate([90, 0, 0]));
        parts.push(t(prism.intersect(band(b, outward ? "frontOut" : "frontIn", opts.depth))));
      }
      return parts.length === 1 ? parts[0].translate([0, 0, 0]) : m.Manifold.union(parts);
    } finally {
      for (const v of tmp) v.delete();
    }
  }

  function buildOne(job: CapJob, p: MoaParams, opts: LegendOptions): { body: Manifold; legend: Manifold | null } {
    const b = base(job.w, job.h, p);
    const turn = job.h > job.w ? -90 : 0;
    const legend = opts.mode === "none" || !job.legends.length ? null : legendSolid(job, b, p, opts);
    let body: Manifold;
    if (!legend) body = b.cap.rotate([0, 0, turn]);
    else if (opts.mode === "emboss") body = b.cap.add(legend);
    else body = b.cap.subtract(legend);
    if (turn && legend) {
      const r = body.rotate([0, 0, turn]);
      body.delete();
      body = r;
    }
    let keepLegend: Manifold | null = null;
    if (legend && opts.mode === "inlay") keepLegend = legend.rotate([0, 0, turn]);
    legend?.delete();
    return { body, legend: keepLegend };
  }

  function sheet(jobs: CapJob[], p: MoaParams, opts: LegendOptions, gap: number, onProgress?: (done: number) => void): SheetResult {
    if (!jobs.length) throw new Error("No keycaps to build");
    const fp = footprint(normalizeSize(jobs[0]));
    const cols = Math.max(1, Math.min(jobs.length, Math.ceil(Math.sqrt((jobs.length * (fp.y + gap)) / (fp.x + gap)))));
    const rows = Math.ceil(jobs.length / cols);
    const sx = fp.x + gap;
    const sy = fp.y + gap;
    const bodies: Manifold[] = [];
    const legends: Manifold[] = [];
    try {
      jobs.forEach((job, i) => {
        const x = (i % cols) * sx - ((cols - 1) * sx) / 2;
        const y = ((rows - 1) * sy) / 2 - Math.floor(i / cols) * sy;
        const one = buildOne(job, p, opts);
        bodies.push(one.body.translate([x, y, 0]));
        one.body.delete();
        if (one.legend) {
          legends.push(one.legend.translate([x, y, 0]));
          one.legend.delete();
        }
        onProgress?.(i + 1);
      });
      const all = bodies.length === 1 ? bodies[0] : m.Manifold.union(bodies);
      const status = all.status();
      if (status !== "NoError") throw new Error(`Keycap build failed: ${status}`);
      const body = meshOf(all);
      if (all !== bodies[0]) all.delete();
      let legendMesh: CapMesh | null = null;
      if (legends.length) {
        const l = legends.length === 1 ? legends[0] : m.Manifold.union(legends);
        legendMesh = meshOf(l);
        if (l !== legends[0]) l.delete();
      }
      return { body, legends: legendMesh };
    } finally {
      for (const v of bodies) v.delete();
      for (const v of legends) v.delete();
    }
  }

  return { sheet, dispose: clear };
}
