import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download } from "lucide-react";
import type { Key, Layout } from "../lib/layout";
import {
  DEFAULT_PARAMS,
  normalizeSize,
  sizeLabel,
  type CapSize,
  type LegendMode,
  type LegendOptions,
  type MoaParams,
  type SheetResult,
} from "../lib/keycap/geometry";
import { buildPreview, buildSheet } from "../lib/keycap/client";
import { keyJob, keyLabelLines, legendColor } from "../lib/keycap/legends";
import { stlBinary, zipStore } from "../lib/keycap/files";
import { downloadBlob, slug } from "../lib/files";
import { NumField } from "../pages/EditorPanel";
import { KeycapPreview, type PreviewPart } from "./KeycapPreview";
import { Modal, type ToastKind } from "./ui";

type Scope = "selection" | "all";

interface Group {
  label: string;
  size: CapSize;
  keys: Key[];
}

const printable = (k: Key) => !k.decal && !k.knob;
const irregular = (k: Key) => k.stepped || k.x2 !== 0 || k.y2 !== 0 || k.w2 !== k.w || k.h2 !== k.h;
const hasLegend = (k: Key) => k.labels.some((l) => l && keyLabelLines(l).some((x) => x.trim()));

function groupKeys(keys: Key[]): Group[] {
  const map = new Map<string, Group>();
  for (const k of keys) {
    const size = normalizeSize({ w: k.w, h: k.h });
    const label = sizeLabel(size);
    const g = map.get(label);
    if (g) g.keys.push(k);
    else map.set(label, { label, size, keys: [k] });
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

const MODES: { id: LegendMode; label: string }[] = [
  { id: "none", label: "None" },
  { id: "engrave", label: "Engraved" },
  { id: "emboss", label: "Embossed" },
  { id: "inlay", label: "Multicolor" },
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
  const [legend, setLegend] = useState<LegendOptions>({ mode: "engrave", depth: 0.5 });
  const [gap, setGap] = useState(3);
  const [active, setActive] = useState("");
  const [index, setIndex] = useState(0);
  const [parts, setParts] = useState<PreviewPart[]>([]);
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
  const key = current?.keys[Math.min(index, current.keys.length - 1)];
  const total = keys.length;
  const anyLegend = keys.some(hasLegend);
  const multi = groups.some((g) => g.keys.length > 1);

  useEffect(() => setIndex(0), [current?.label, scope]);

  useEffect(() => {
    if (!open || !key) {
      setParts([]);
      return;
    }
    const t = ++ticket.current;
    setBuilding(true);
    setError("");
    const timer = setTimeout(async () => {
      try {
        const job = await keyJob(key, params, legend.mode !== "none");
        const r = await buildPreview(job, params, legend);
        if (t !== ticket.current) return;
        const next: PreviewPart[] = [{ mesh: r.body, color: key.color }];
        if (r.legends) next.push({ mesh: r.legends, color: legendColor(key) });
        setParts(next);
      } catch (e) {
        if (t === ticket.current) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (t === ticket.current) setBuilding(false);
      }
    }, 120);
    return () => clearTimeout(timer);
  }, [open, key, params, legend]);

  const base = slug(layout.meta.name);

  async function exportGroups(list: Group[]) {
    if (!list.length || progress) return;
    const count = list.reduce((s, g) => s + g.keys.length, 0);
    let before = 0;
    setProgress({ done: 0, total: count });
    try {
      const files: { name: string; data: Uint8Array }[] = [];
      for (const g of list) {
        const jobs = [];
        for (const k of g.keys) jobs.push(await keyJob(k, params, legend.mode !== "none"));
        const r: SheetResult = await buildSheet(jobs, params, legend, gap, (done) => setProgress({ done: before + done, total: count }));
        before += g.keys.length;
        const stem = `moa-${g.label}-x${g.keys.length}`;
        if (r.legends) {
          files.push({ name: `${stem}-body.stl`, data: stlBinary(r.body, `MOA keycaps ${g.label} body`) });
          files.push({ name: `${stem}-legends.stl`, data: stlBinary(r.legends, `MOA keycaps ${g.label} legends`) });
        } else {
          files.push({ name: `${stem}.stl`, data: stlBinary(r.body, `MOA keycaps ${g.label}`) });
        }
      }
      if (files.length === 1) {
        downloadBlob(new Blob([files[0].data as Uint8Array<ArrayBuffer>], { type: "model/stl" }), `${base}-${files[0].name}`);
      } else {
        const summary = [
          `MOA keycaps for ${layout.meta.name || "untitled layout"}`,
          `${count} keycaps in ${list.length} ${list.length === 1 ? "size" : "sizes"}, one STL per size`,
          legend.mode === "inlay" ? "Multicolor: load each body and legends pair as one object with two parts" : "",
          "",
          ...list.map((g) => `${g.label.padEnd(10)} x${g.keys.length}`),
        ].join("\n");
        files.push({ name: "quantities.txt", data: new TextEncoder().encode(summary + "\n") });
        downloadBlob(zipStore(files), `${base}-moa-keycaps.zip`);
      }
      toast(`Exported ${count} ${count === 1 ? "keycap" : "keycaps"}`, "ok");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Export failed", "err");
    } finally {
      setProgress(null);
    }
  }

  const fileCount = groups.length * (legend.mode === "inlay" && anyLegend ? 2 : 1);
  const mainLabel = progress
    ? `Building ${Math.min(progress.done + 1, progress.total)} of ${progress.total}`
    : fileCount > 1
      ? `Download ZIP (${groups.length} ${groups.length === 1 ? "size" : "sizes"})`
      : "Download STL";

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
            {mainLabel}
          </button>
        </>
      }
    >
      {open && (
        <div className="kc">
          <div className="kc-view">
            <KeycapPreview parts={parts} busy={building} />
            {current && current.keys.length > 1 && (
              <div className="kc-step">
                <button className="btn sm icon ghost" aria-label="Previous keycap" onClick={() => setIndex((i) => (i - 1 + current.keys.length) % current.keys.length)}>
                  <ChevronLeft />
                </button>
                <span className="small dim">
                  {current.label} {Math.min(index, current.keys.length - 1) + 1} of {current.keys.length}
                </span>
                <button className="btn sm icon ghost" aria-label="Next keycap" onClick={() => setIndex((i) => (i + 1) % current.keys.length)}>
                  <ChevronRight />
                </button>
              </div>
            )}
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
                      <span className="kc-count">x{g.keys.length}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <p className="muted small">
                {scope === "selection" ? "Select one or more keys in the editor to export them." : "This layout has no printable keys."}
              </p>
            )}

            <div className="kc-sizes">
              <span className="cap">Legends</span>
              <span className="seg mini kc-modes" role="radiogroup" aria-label="Legend style">
                {MODES.map((m) => (
                  <button key={m.id} role="radio" aria-checked={legend.mode === m.id} onClick={() => setLegend((l) => ({ ...l, mode: m.id }))}>
                    {m.label}
                  </button>
                ))}
              </span>
            </div>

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
              {legend.mode !== "none" && (
                <NumField
                  label="Legend depth (mm)"
                  value={legend.depth}
                  step={0.1}
                  min={0.2}
                  max={1}
                  onChange={(v) => setLegend((l) => ({ ...l, depth: v }))}
                />
              )}
              {multi && <NumField label="Gap (mm)" value={gap} step={0.5} min={0.5} max={20} onChange={setGap} />}
              <button
                className="btn sm ghost kc-reset"
                onClick={() => {
                  setParams(DEFAULT_PARAMS);
                  setLegend((l) => ({ ...l, depth: 0.5 }));
                  setGap(3);
                }}
              >
                Reset
              </button>
            </div>

            <p className="dim small">
              Cherry MX stem, stabilizer stems from 2u. Each size is one STL with every keycap of that size laid out in a grid.
              {legend.mode === "inlay" && " Multicolor adds a matching legends STL per size: load both as one object with two parts and give the legends their own filament."}
              {keys.some(irregular) && " ISO Enter and other stepped or two-part keys use their main rectangle."}
            </p>
          </div>
        </div>
      )}
    </Modal>
  );
}

