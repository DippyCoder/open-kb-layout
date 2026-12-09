import type { Key } from "../layout";
import { labelLines } from "../../components/KeyboardView";
import { UNIT, legendAreas, type CapJob, type LegendShape, type MoaParams, type Poly } from "./geometry";

const PX_PER_MM = 28;
const MM_PER_KLE_PX = UNIT / 54;
const MIN_FONT_MM = 1.2;
const LINE = 1.12;
const PAD = 3;
const FONT = "Geist, -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif";
const WEIGHT = 600;

let ctx: CanvasRenderingContext2D | null = null;
let fontsReady: Promise<unknown> | null = null;

function context() {
  if (!ctx) {
    const canvas = document.createElement("canvas");
    ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  }
  return ctx;
}

const round2 = (v: number) => Math.round(v * 100) / 100;

function marchingSquares(a: Float32Array, w: number, h: number): [number, number][][] {
  const iso = 0.5;
  const adj = new Map<number, number[]>();
  const link = (p: number, q: number) => {
    (adj.get(p) ?? adj.set(p, []).get(p)!).push(q);
    (adj.get(q) ?? adj.set(q, []).get(q)!).push(p);
  };
  const point = (id: number): [number, number] => {
    const cell = id >> 1;
    const x = cell % w;
    const y = (cell - x) / w;
    const a0 = a[cell];
    if (id & 1) return [x, y + (iso - a0) / (a[cell + w] - a0)];
    return [x + (iso - a0) / (a[cell + 1] - a0), y];
  };
  for (let y = 0; y < h - 1; y++) {
    for (let x = 0; x < w - 1; x++) {
      const i = y * w + x;
      const tl = a[i], tr = a[i + 1], br = a[i + w + 1], bl = a[i + w];
      const c = (tl >= iso ? 8 : 0) | (tr >= iso ? 4 : 0) | (br >= iso ? 2 : 0) | (bl >= iso ? 1 : 0);
      if (c === 0 || c === 15) continue;
      const T = i * 2, B = (i + w) * 2, L = i * 2 + 1, R = (i + 1) * 2 + 1;
      const mid = (tl + tr + br + bl) / 4 >= iso;
      switch (c) {
        case 1: case 14: link(L, B); break;
        case 2: case 13: link(B, R); break;
        case 3: case 12: link(L, R); break;
        case 4: case 11: link(T, R); break;
        case 6: case 9: link(T, B); break;
        case 7: case 8: link(L, T); break;
        case 5:
          if (mid) { link(L, T); link(B, R); } else { link(L, B); link(T, R); }
          break;
        case 10:
          if (mid) { link(T, R); link(L, B); } else { link(L, T); link(B, R); }
          break;
      }
    }
  }
  const seen = new Set<number>();
  const loops: [number, number][][] = [];
  for (const start of adj.keys()) {
    if (seen.has(start)) continue;
    const loop: [number, number][] = [];
    let prev = -1;
    let cur = start;
    while (!seen.has(cur)) {
      seen.add(cur);
      loop.push(point(cur));
      const n = adj.get(cur)!;
      const next = n[0] !== prev ? n[0] : n[1];
      prev = cur;
      cur = next;
      if (cur === undefined) break;
    }
    if (loop.length >= 3) loops.push(loop);
  }
  return loops;
}

const signedArea = (p: Poly) => {
  let s = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) s += (p[j][0] - p[i][0]) * (p[j][1] + p[i][1]);
  return s / 2;
};

function inside(pt: [number, number], poly: Poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

function orient(loops: Poly[]): Poly[] {
  return loops.map((loop, i) => {
    let depth = 0;
    for (let j = 0; j < loops.length; j++) if (j !== i && inside(loop[0], loops[j])) depth++;
    const ccw = signedArea(loop) > 0;
    return ccw === (depth % 2 === 0) ? loop : [...loop].reverse();
  });
}

function rasterize(lines: string[], fontMm: number, col: number): Poly[] {
  const c = context();
  const px = fontMm * PX_PER_MM;
  const font = `${WEIGHT} ${px}px ${FONT}`;
  c.font = font;
  const widths = lines.map((l) => c.measureText(l).width);
  const lh = px * LINE;
  const W = Math.ceil(Math.max(1, ...widths) + PAD * 2 + 4);
  const H = Math.ceil(lines.length * lh + PAD * 2 + px * 0.4);
  c.canvas.width = W;
  c.canvas.height = H;
  c.clearRect(0, 0, W, H);
  c.font = font;
  c.fillStyle = "#000";
  c.textBaseline = "alphabetic";
  c.textAlign = col === 0 ? "left" : col === 2 ? "right" : "center";
  const x = col === 0 ? PAD + 2 : col === 2 ? W - PAD - 2 : W / 2;
  lines.forEach((l, i) => c.fillText(l, x, PAD + px * 0.95 + i * lh));
  const data = c.getImageData(0, 0, W, H).data;
  const alpha = new Float32Array(W * H);
  for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3] / 255;
  const loops = marchingSquares(alpha, W, H).map((loop) => loop.map(([lx, ly]) => [lx / PX_PER_MM, (H - ly) / PX_PER_MM] as [number, number]));
  return orient(loops);
}

function measure(lines: string[], fontMm: number) {
  const c = context();
  c.font = `${WEIGHT} ${fontMm * PX_PER_MM}px ${FONT}`;
  return Math.max(0, ...lines.map((l) => c.measureText(l).width)) / PX_PER_MM;
}

const fontPx = (size: number) => 6 + 2 * size;

export function keyLabelLines(label: string) {
  const lines = labelLines(label);
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  return lines;
}

export async function keyJob(k: Key, params: MoaParams, withLegends: boolean): Promise<CapJob> {
  const w = round2(k.w);
  const h = round2(k.h);
  if (!withLegends) return { w, h, legends: [] };
  fontsReady ??= document.fonts?.load(`${WEIGHT} 16px Geist`).catch(() => null) ?? Promise.resolve();
  await fontsReady;
  const areas = legendAreas(w, h, params);
  const blocks = k.labels.slice(0, 12).map((l, i) => {
    const lines = keyLabelLines(l ?? "");
    return lines.some((x) => x.trim()) ? (i >= 9 ? lines.slice(0, 1) : lines) : null;
  });
  const inRow = (row: number) => [0, 1, 2].filter((c) => blocks[row * 3 + c]).length;
  const rowsUsed = [0, 1, 2].filter((r) => inRow(r)).length;
  const legends: LegendShape[] = [];
  blocks.forEach((block, i) => {
    if (!block) return;
    const front = i >= 9;
    const row = Math.floor(i / 3);
    const area = front ? areas.front : areas.top;
    const maxW = area.w / Math.max(1, inRow(row));
    const maxH = front ? area.h : area.h / Math.max(1, rowsUsed);
    let size = fontPx(k.textSize[i] || k.defaultTextSize) * MM_PER_KLE_PX;
    if (front) size = Math.min(size * 0.85, area.h * 0.7);
    const width = measure(block, size);
    if (width > maxW) size *= maxW / width;
    size = Math.max(MIN_FONT_MM, Math.min(size, maxH / (block.length * LINE)));
    const polys = rasterize(block, size, i % 3);
    if (polys.length) legends.push({ slot: i, polys });
  });
  return { w, h, legends };
}

export function legendColor(k: Key) {
  const i = k.labels.findIndex((l) => l);
  return (i >= 0 && k.textColor[i]) || k.defaultTextColor;
}
