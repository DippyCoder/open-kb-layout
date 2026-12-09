import type { CapJob, LegendOptions, MoaParams, SheetResult } from "./geometry";

type Pending = { resolve: (r: SheetResult) => void; reject: (e: Error) => void; onProgress?: (done: number) => void };
type Reply = { id: number; result?: SheetResult; progress?: number; error?: string };

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, Pending>();
const cache = new Map<string, Promise<SheetResult>>();
const CACHE_LIMIT = 16;

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (e: MessageEvent<Reply>) => {
    const p = pending.get(e.data.id);
    if (!p) return;
    if (e.data.progress !== undefined) {
      p.onProgress?.(e.data.progress);
      return;
    }
    pending.delete(e.data.id);
    if (e.data.result) p.resolve(e.data.result);
    else p.reject(new Error(e.data.error ?? "Keycap generation failed"));
  };
  worker.onerror = (e) => {
    for (const p of pending.values()) p.reject(new Error(e.message || "Keycap generator crashed"));
    pending.clear();
    cache.clear();
    worker?.terminate();
    worker = null;
  };
  return worker;
}

export function buildSheet(
  jobs: CapJob[],
  params: MoaParams,
  legend: LegendOptions,
  gap: number,
  onProgress?: (done: number) => void,
): Promise<SheetResult> {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject, onProgress });
    getWorker().postMessage({ id, jobs, params, legend, gap });
  });
}

export function buildPreview(job: CapJob, params: MoaParams, legend: LegendOptions): Promise<SheetResult> {
  const key = JSON.stringify([job, params, legend]);
  let hit = cache.get(key);
  if (!hit) {
    hit = buildSheet([job], params, legend, 0);
    hit.catch(() => cache.delete(key));
    cache.set(key, hit);
    if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!);
  }
  return hit;
}
