import { useEffect, useRef, useState } from "react";
import type { CapMesh } from "../lib/keycap/geometry";

const VERT = `
attribute vec3 aPos;
attribute vec3 aNormal;
uniform mat4 uMvp;
uniform mat4 uRot;
varying vec3 vNormal;
void main() {
  vNormal = (uRot * vec4(aNormal, 0.0)).xyz;
  gl_Position = uMvp * vec4(aPos, 1.0);
}`;

const FRAG = `
precision mediump float;
uniform vec3 uColor;
varying vec3 vNormal;
void main() {
  vec3 n = normalize(vNormal);
  float key = max(dot(n, normalize(vec3(0.4, 0.8, 0.6))), 0.0);
  float fill = max(dot(n, normalize(vec3(-0.6, -0.2, 0.5))), 0.0);
  float rim = pow(1.0 - max(n.z, 0.0), 3.0) * 0.15;
  vec3 c = uColor * (0.32 + 0.62 * key + 0.22 * fill) + rim;
  gl_FragColor = vec4(c, 1.0);
}`;

type Mat = Float32Array;

function mul(a: Mat, b: Mat): Mat {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
  return o;
}

const perspective = (fov: number, aspect: number, near: number, far: number): Mat => {
  const f = 1 / Math.tan(fov / 2);
  const nf = 1 / (near - far);
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
};
const translate = (x: number, y: number, z: number): Mat => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
const rotX = (a: number): Mat => {
  const c = Math.cos(a), s = Math.sin(a);
  return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]);
};
const rotZ = (a: number): Mat => {
  const c = Math.cos(a), s = Math.sin(a);
  return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
};

function flatten(mesh: CapMesh) {
  const { positions: p, indices: idx } = mesh;
  const pos = new Float32Array(idx.length * 3);
  const nrm = new Float32Array(idx.length * 3);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    [a, b, c].forEach((v, i) => {
      const o = (t + i) * 3;
      for (let d = 0; d < 3; d++) {
        pos[o + d] = p[v + d];
        min[d] = Math.min(min[d], p[v + d]);
        max[d] = Math.max(max[d], p[v + d]);
      }
      nrm[o] = nx;
      nrm[o + 1] = ny;
      nrm[o + 2] = nz;
    });
  }
  const center = min.map((v, i) => (v + max[i]) / 2);
  const radius = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2;
  return { pos, nrm, count: idx.length, center, radius };
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h.slice(0, 6);
  const n = parseInt(full, 16);
  if (!Number.isFinite(n)) return [0.8, 0.8, 0.8];
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export interface PreviewPart {
  mesh: CapMesh;
  color: string;
}

export function KeycapPreview({ parts, busy }: { parts: PreviewPart[]; busy: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const glRef = useRef<{
    gl: WebGLRenderingContext;
    prog: WebGLProgram;
  } | null>(null);
  const model = useRef<{
    items: { posBuf: WebGLBuffer; nrmBuf: WebGLBuffer; count: number; color: string }[];
    center: number[];
    radius: number;
  } | null>(null);
  const view = useRef({ yaw: -0.5, pitch: 0.62, vYaw: 0, vPitch: 0 });
  const frame = useRef(0);
  const [unsupported, setUnsupported] = useState(false);

  const draw = () => {
    const g = glRef.current;
    const canvas = canvasRef.current;
    const m = model.current;
    if (!g || !canvas) return;
    const { gl, prog } = g;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (!m) return;
    const aspect = w / h;
    const fov = 0.6;
    const fit = m.radius / Math.sin(fov / 2) / Math.min(1, aspect) * 1.02;
    const rot = mul(rotX(-Math.PI / 2 + view.current.pitch), rotZ(view.current.yaw));
    const mvp = mul(
      perspective(fov, aspect, fit * 0.1, fit * 4),
      mul(translate(0, 0, -fit), mul(rot, translate(-m.center[0], -m.center[1], -m.center[2]))),
    );
    gl.useProgram(prog);
    gl.uniformMatrix4fv(gl.getUniformLocation(prog, "uMvp"), false, mvp);
    gl.uniformMatrix4fv(gl.getUniformLocation(prog, "uRot"), false, rot);
    for (const item of m.items) {
      for (const [buf, name] of [
        [item.posBuf, "aPos"],
        [item.nrmBuf, "aNormal"],
      ] as const) {
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        const loc = gl.getAttribLocation(prog, name);
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 0, 0);
      }
      gl.uniform3fv(gl.getUniformLocation(prog, "uColor"), hexToRgb(item.color));
      gl.drawArrays(gl.TRIANGLES, 0, item.count);
    }
  };

  const request = () => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(draw);
  };

  useEffect(() => {
    const canvas = canvasRef.current!;
    const gl = canvas.getContext("webgl", { antialias: true, alpha: true, premultipliedAlpha: true });
    if (!gl) {
      setUnsupported(true);
      return;
    }
    const shader = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    glRef.current = { gl, prog };
    const ro = new ResizeObserver(request);
    ro.observe(canvas);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(frame.current);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      glRef.current = null;
    };
  }, []);

  useEffect(() => {
    const g = glRef.current;
    if (!g) return;
    const { gl } = g;
    for (const item of model.current?.items ?? []) {
      gl.deleteBuffer(item.posBuf);
      gl.deleteBuffer(item.nrmBuf);
    }
    if (!parts.length) {
      model.current = null;
      request();
      return;
    }
    const flat = parts.map((p) => ({ ...flatten(p.mesh), color: p.color }));
    const items = flat.map((f) => {
      const upload = (data: Float32Array) => {
        const buf = gl.createBuffer()!;
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        return buf;
      };
      return { posBuf: upload(f.pos), nrmBuf: upload(f.nrm), count: f.count, color: f.color };
    });
    model.current = { items, center: flat[0].center, radius: flat[0].radius };
    request();
  }, [parts]);

  const drag = useRef<{ id: number; x: number; y: number; t: number } | null>(null);

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    cancelAnimationFrame(frame.current);
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp };
    view.current.vYaw = view.current.vPitch = 0;
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = (e.clientX - d.x) * 0.01;
    const dy = (e.clientY - d.y) * 0.01;
    const dt = Math.max(1, e.timeStamp - d.t);
    const v = view.current;
    v.yaw += dx;
    v.pitch = Math.max(-1.4, Math.min(1.5, v.pitch + dy));
    v.vYaw = v.vYaw * 0.4 + (dx / dt) * 0.6;
    v.vPitch = v.vPitch * 0.4 + (dy / dt) * 0.6;
    drag.current = { ...d, x: e.clientX, y: e.clientY, t: e.timeStamp };
    request();
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (reducedMotion() || e.timeStamp - d.t > 80) return;
    let last = performance.now();
    const coast = (now: number) => {
      const v = view.current;
      const dt = Math.min(48, now - last);
      last = now;
      const decay = Math.pow(0.996, dt);
      v.vYaw *= decay;
      v.vPitch *= decay;
      v.yaw += v.vYaw * dt;
      v.pitch = Math.max(-1.4, Math.min(1.5, v.pitch + v.vPitch * dt));
      draw();
      if (Math.abs(v.vYaw) + Math.abs(v.vPitch) > 0.00005) frame.current = requestAnimationFrame(coast);
    };
    frame.current = requestAnimationFrame(coast);
  };

  return (
    <div className={`kc-preview${busy ? " busy" : ""}`}>
      <canvas
        ref={canvasRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        aria-label="Keycap preview, drag to rotate"
        role="img"
      />
      {unsupported && <span className="kc-note small dim">Preview needs WebGL. Export still works.</span>}
      {busy && <span className="ld-ring sm kc-spin" />}
    </div>
  );
}
