import { normalizeSize, type CapMesh, type CapSize, type MoaParams } from "./geometry";

type Pending = { resolve: (m: CapMesh) => void; reject: (e: Error) => void };

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, Pending>();
const cache = new Map<string, Promise<CapMesh>>();
const CACHE_LIMIT = 24;

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (e: MessageEvent<{ id: number; mesh?: CapMesh; error?: string }>) => {
    const p = pending.get(e.data.id);
    if (!p) return;
    pending.delete(e.data.id);
    if (e.data.mesh) p.resolve(e.data.mesh);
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

export function buildCap(size: CapSize, params: MoaParams): Promise<CapMesh> {
  const s = normalizeSize(size);
  const key = JSON.stringify([s, params]);
  let hit = cache.get(key);
  if (!hit) {
    hit = new Promise<CapMesh>((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      getWorker().postMessage({ id, size: s, params });
    });
    hit.catch(() => cache.delete(key));
    cache.set(key, hit);
    if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!);
  }
  return hit;
}
