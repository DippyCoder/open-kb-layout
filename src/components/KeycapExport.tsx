import { useEffect, useMemo, useRef, useState } from "react";
import { Download } from "lucide-react";
import type { Key, Layout } from "../lib/layout";
import { DEFAULT_PARAMS, normalizeSize, sizeLabel, type CapMesh, type CapSize, type MoaParams } from "../lib/keycap/geometry";
import { buildCap } from "../lib/keycap/client";
import { stlBinary, zipStore } from "../lib/keycap/files";
import { downloadBlob, slug } from "../lib/files";
import { NumField } from "../pages/EditorPanel";
import { KeycapPreview } from "./KeycapPreview";
import { Modal, type ToastKind } from "./ui";

type Scope = "selection" | "all";

interface Group {
  label: string;
  size: CapSize;
  count: number;
  color: string;
}

const printable = (k: Key) => !k.decal && !k.knob;
const irregular = (k: Key) => k.stepped || k.x2 !== 0 || k.y2 !== 0 || k.w2 !== k.w || k.h2 !== k.h;

function groupKeys(keys: Key[]): Group[] {
  const map = new Map<string, Group>();
  for (const k of keys) {
    const size = normalizeSize({ w: k.w, h: k.h });
    const label = sizeLabel(size);
    const g = map.get(label);
    if (g) g.count++;
    else map.set(label, { label, size, count: 1, color: k.color });
  }
  return [...map.values()].sort((a, b) => a.size.w - b.size.w || a.size.h - b.size.h);
}

const PARAM_FIELDS: { key: keyof MoaParams; label: string; min: number; max: number; step: number }[] = [
  { key: "height", label: "Height (mm)", min: 6, max: 16, step: 0.1 },
  { key: "dishDepth", label: "Dish depth (mm)", min: 0, max: 2, step: 0.05 },
  { key: "wall", label: "Wall (mm)", min: 0.8, max: 3, step: 0.1 },
  { key: "roof", label: "Roof (mm)", min: 0.8, max: 3, step: 0.1 },
  { key: "stemClearance", label: "Stem fit (mm)", min: -0.2, max: 0.4, step: 0.05 },
];

export function KeycapExport({
  open,
  onClose,
  layout,
  selected,
  toast,
}: {
  open: boolean;
  onClose: () => void;
  layout: Layout;
  selected: number[];
  toast: (msg: string, kind?: ToastKind) => void;
}) {
  const [scope, setScope] = useState<Scope>("selection");
  const [params, setParams] = useState<MoaParams>(DEFAULT_PARAMS);
  const [active, setActive] = useState("");
  const [mesh, setMesh] = useState<CapMesh | null>(null);
  const [building, setBuilding] = useState(false);
  const [error, setError] = useState("");
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const ticket = useRef(0);

  useEffect(() => {
    if (open) setScope(selected.length ? "selection" : "all");
  }, [open]);

  const keys = useMemo(() => {
    const src = scope === "selection" ? selected.map((i) => layout.keys[i]).filter(Boolean) : layout.keys;
    return src.filter(printable);
  }, [scope, selected, layout.keys]);
  const groups = useMemo(() => groupKeys(keys), [keys]);
  const current = groups.find((g) => g.label === active) ?? groups[0];
  const hasIrregular = keys.some(irregular);

  useEffect(() => {
    if (!open || !current) return;
    const t = ++ticket.current;
    setBuilding(true);
    setError("");
    const timer = setTimeout(() => {
      buildCap(current.size, params)
        .then((m) => t === ticket.current && setMesh(m))
        .catch((e: Error) => t === ticket.current && setError(e.message))
        .finally(() => t === ticket.current && setBuilding(false));
    }, 120);
    return () => clearTimeout(timer);
  }, [open, current?.label, params]);

  const base = slug(layout.meta.name);

  async function exportGroups(list: Group[]) {
    if (!list.length || progress) return;
    setProgress({ done: 0, total: list.length });
    try {
      const files: { name: string; data: Uint8Array }[] = [];
      for (const g of list) {
        const m = await buildCap(g.size, params);
        files.push({ name: `moa-${g.label}-x${g.count}.stl`, data: stlBinary(m, `MOA keycap ${g.label}`) });
        setProgress({ done: files.length, total: list.length });
      }
      if (files.length === 1) {
        downloadBlob(new Blob([files[0].data as Uint8Array<ArrayBuffer>], { type: "model/stl" }), `${base}-moa-${list[0].label}.stl`);
      } else {
        const total = list.reduce((s, g) => s + g.count, 0);
        const summary = [`MOA keycaps for ${layout.meta.name || "untitled layout"}`, `${total} keycaps in ${list.length} sizes`, ""]
          .concat(list.map((g) => `${g.label.padEnd(10)} x${g.count}`))
          .join("\n");
        files.push({ name: "quantities.txt", data: new TextEncoder().encode(summary + "\n") });
        downloadBlob(zipStore(files), `${base}-moa-keycaps.zip`);
      }
      toast(files.length === 1 ? "Keycap STL exported" : `Exported ${list.length} keycap sizes`, "ok");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Export failed", "err");
    } finally {
      setProgress(null);
    }
  }

  const total = groups.reduce((s, g) => s + g.count, 0);
  const busyLabel = progress ? `Generating ${progress.done + 1 > progress.total ? progress.total : progress.done + 1} of ${progress.total}` : "";

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="MOA keycap generator"
      wide
      actions={
        <>
          <button className="btn ghost" onClick={onClose}>
            Close
          </button>
          {groups.length > 1 && (
            <button className="btn" disabled={!current || !!progress} onClick={() => current && exportGroups([current])}>
              {current?.label} only
            </button>
          )}
          <button className="btn primary" disabled={!groups.length || !!progress} onClick={() => exportGroups(groups)}>
            {progress ? <span className="ld-ring sm" /> : <Download />}
            {progress ? busyLabel : groups.length > 1 ? `Download ZIP (${groups.length} sizes)` : "Download STL"}
          </button>
        </>
      }
    >
      {open && (
      <div className="kc">
        <div className="kc-view">
          <KeycapPreview mesh={groups.length ? mesh : null} color={current?.color ?? "#cccccc"} busy={building} />
          {error && <p className="hint err small">{error}</p>}
        </div>
        <div className="kc-side">
          <span className="seg" role="radiogroup" aria-label="Which keys">
            <button role="radio" aria-checked={scope === "selection"} disabled={!selected.length} onClick={() => setScope("selection")}>
              Selected keys
            </button>
            <button role="radio" aria-checked={scope === "all"} onClick={() => setScope("all")}>
              All keys
            </button>
          </span>

          {groups.length ? (
            <div className="kc-sizes">
              <span className="cap">
                {total} {total === 1 ? "keycap" : "keycaps"}, {groups.length} {groups.length === 1 ? "size" : "sizes"}
              </span>
              <div className="chips">
                {groups.map((g) => (
                  <button key={g.label} className="chip" aria-pressed={g.label === current?.label} onClick={() => setActive(g.label)}>
                    {g.label}
                    <span className="kc-count">x{g.count}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <p className="muted small">
              {scope === "selection" ? "Select one or more keys in the editor to export them." : "This layout has no printable keys."}
            </p>
          )}

          <div className="kc-params">
            {PARAM_FIELDS.map((f) => (
              <NumField
                key={f.key}
                label={f.label}
                value={params[f.key]}
                step={f.step}
                min={f.min}
                max={f.max}
                onChange={(v) => setParams((p) => ({ ...p, [f.key]: v }))}
              />
            ))}
            <button className="btn sm ghost kc-reset" onClick={() => setParams(DEFAULT_PARAMS)}>
              Reset
            </button>
          </div>

          <p className="dim small">
            Cherry MX stem, stabilizer stems from 2u. Keys with the same size share one file, the count is in the file name.
            {hasIrregular && " ISO Enter and other stepped or two-part keys use their main rectangle."}
          </p>
        </div>
      </div>
      )}
    </Modal>
  );
}
