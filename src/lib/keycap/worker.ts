import Module, { type ManifoldToplevel } from "manifold-3d";
import wasmUrl from "manifold-3d/manifold.wasm?url";
import { buildKeycap, type CapSize, type MoaParams } from "./geometry";

export interface BuildRequest {
  id: number;
  size: CapSize;
  params: MoaParams;
}

let ready: Promise<ManifoldToplevel> | null = null;

function load() {
  ready ??= Module({ locateFile: () => wasmUrl }).then((m) => {
    m.setup();
    return m;
  });
  return ready;
}

self.onmessage = async (e: MessageEvent<BuildRequest>) => {
  const { id, size, params } = e.data;
  try {
    const mesh = buildKeycap(await load(), size, params);
    (self as unknown as Worker).postMessage({ id, mesh }, [mesh.positions.buffer, mesh.indices.buffer]);
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
};
