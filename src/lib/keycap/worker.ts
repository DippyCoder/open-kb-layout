import Module, { type ManifoldToplevel } from "manifold-3d";
import wasmUrl from "manifold-3d/manifold.wasm?url";
import { createBuilder, type CapJob, type LegendOptions, type MoaParams } from "./geometry";

export interface BuildRequest {
  id: number;
  jobs: CapJob[];
  params: MoaParams;
  legend: LegendOptions;
  gap: number;
}

let ready: Promise<ReturnType<typeof createBuilder>> | null = null;

function load() {
  ready ??= Module({ locateFile: () => wasmUrl }).then((m: ManifoldToplevel) => {
    m.setup();
    return createBuilder(m);
  });
  return ready;
}

const post = (msg: unknown, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(msg, transfer);

self.onmessage = async (e: MessageEvent<BuildRequest>) => {
  const { id, jobs, params, legend, gap } = e.data;
  try {
    const builder = await load();
    const result = builder.sheet(jobs, params, legend, gap, (done) => post({ id, progress: done }));
    const transfer: Transferable[] = [result.body.positions.buffer, result.body.indices.buffer];
    if (result.legends) transfer.push(result.legends.positions.buffer, result.legends.indices.buffer);
    post({ id, result }, transfer);
  } catch (err) {
    post({ id, error: err instanceof Error ? err.message : String(err) });
  }
};
