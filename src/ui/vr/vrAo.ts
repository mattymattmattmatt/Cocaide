// Soft shading for VR and the phone walk: the occlusion field (src/geom/aoField.ts) worked out in a worker from what VR shows of the model
// (faces hidden left out, moved furniture where it was put), uploaded as a 3D texture, and read by the model's and
// the lawn's materials for each pixel. The shading darkens the sky's light fully and the sun's partly, so a corner in
// the sun still shows. Built again a moment after what is shown changes (the roof off, a sofa carried); until then
// the last one stays. Off, the materials are as they were; on leaving VR they are given back untouched.

import * as THREE from "three";
import { AO_FLOOR, AO_STEPS, AO_STRENGTH, buildAoField, type AoField } from "../../geom/aoField";

export interface AoSource {
  /** Positions (mm, the model's frame unless `matrix` moves them there) and the index (null: unindexed triangles). */
  pos: ArrayLike<number>;
  index: ArrayLike<number> | null;
  matrix?: THREE.Matrix4 | null;
}

const SHADED = new Set(["MeshStandardMaterial", "MeshPhysicalMaterial", "MeshLambertMaterial", "MeshPhongMaterial"]);
const WAIT = 350;

const glslSteps = AO_STEPS.map(([s, w]) => `aoStep(${s.toFixed(3)} * aoRadius, ${w.toFixed(3)}, n, e);`).join("\n      ");

const VERTEX_HEAD = /* glsl */ `
uniform mat4 aoToField;
varying vec3 vAoP;
varying vec3 vAoN;`;
const VERTEX_BODY = /* glsl */ `
{
  vec4 aoW = modelMatrix * vec4(transformed, 1.0);
  vAoP = (aoToField * aoW).xyz;
  vAoN = mat3(aoToField) * (mat3(modelMatrix) * objectNormal);
}`;
const FRAGMENT_HEAD = /* glsl */ `
uniform highp sampler3D aoField;
uniform vec3 aoMin;
uniform vec3 aoSize;
uniform float aoRadius;
uniform float aoFar;
uniform float aoGround;
uniform float aoOn;
varying vec3 vAoP;
varying vec3 vAoN;
float aoDist(vec3 q) {
  vec3 uvw = (q - aoMin) / aoSize;
  if (any(lessThan(uvw, vec3(0.0))) || any(greaterThan(uvw, vec3(1.0)))) return aoFar;
  return texture(aoField, uvw).r * aoFar;
}
void aoStep(float h, float w, vec3 n, inout float e) {
  vec3 q = vAoP + n * h;
  float d = min(aoDist(q), max(0.0, q.z - aoGround));
  e += w * clamp((h - d) / h, 0.0, 1.0);
}
float vrAo() {
  vec3 n = normalize(vAoN);
  n = gl_FrontFacing ? n : -n;
  float e = 0.0;
  ${glslSteps}
  return max(${AO_FLOOR.toFixed(3)}, 1.0 - ${AO_STRENGTH.toFixed(3)} * e);
}`;
const FRAGMENT_BODY = /* glsl */ `
if (aoOn > 0.5) {
  float vao = vrAo();
  reflectedLight.indirectDiffuse *= vao;
  reflectedLight.indirectSpecular *= vao;
  reflectedLight.directDiffuse *= mix(1.0, vao, 0.55);
  reflectedLight.directSpecular *= mix(1.0, vao, 0.55);
}`;

/**
 * The renderer's programs for a material dropped (built again on its next draw), so shading it or giving it back
 * always compiles afresh. Not just needsUpdate: three keeps each material's programs by key and, going back to one
 * it has, skips onBeforeCompile and keeps the uniforms of whichever program it built last. Shaded again on a second
 * visit after the desk had built a new plain program, the shaded program would run without the field's uniforms:
 * its 3D texture left on unit 0 with a 2D one, which the GPU refuses to draw (the faces gone, the edges left).
 */
function forget(mat: THREE.Material): void {
  mat.dispose();
  mat.needsUpdate = true;
}

export class VrAo {
  on = true;
  /** The field shown (null: not built yet, or nothing to build from). */
  field: AoField | null = null;
  /** How long the last build took (ms), and whether one is under way. */
  ms = 0;
  building = false;
  builds = 0;
  /** Shader programs built with the shading (for tests). */
  compiled = 0;
  /**
   * Why the shading couldn't run here (a GPU whose compiler refuses it), or null. Then it is taken off the materials
   * for good on this page, so the model draws as it did: a material whose program fails isn't drawn at all, which
   * would leave a house of edges.
   */
  failure: string | null = null;
  private uniforms = {
    aoField: { value: VrAo.empty() as THREE.Data3DTexture },
    aoToField: { value: new THREE.Matrix4() },
    aoMin: { value: new THREE.Vector3() },
    aoSize: { value: new THREE.Vector3(1, 1, 1) },
    aoRadius: { value: 600 },
    aoFar: { value: 630 },
    aoGround: { value: -1e9 },
    aoOn: { value: 0 },
  };
  private patched: { mat: THREE.Material; before: unknown; key: unknown }[] = [];
  private timer = 0;
  private job = 0;
  private worker: Worker | null = null;
  private workerFailed = false;

  constructor(
    private sources: () => AoSource[],
    private materials: () => THREE.Material[],
  ) {}

  private static empty(): THREE.Data3DTexture {
    const t = new THREE.Data3DTexture(new Uint8Array([255]), 1, 1, 1);
    t.format = THREE.RedFormat;
    t.needsUpdate = true;
    return t;
  }

  /** Start: shade the materials and build the field for what is shown now. */
  start(): void {
    clearTimeout(this.timer);
    if (this.failure) return;
    if (this.on) this.patch();
    this.build();
  }

  /** What is shown changed: build again once it settles. */
  dirty(): void {
    clearTimeout(this.timer);
    if (this.failure) return;
    this.timer = window.setTimeout(() => this.build(), WAIT);
  }

  /** Off takes the shading out of the materials altogether (as they were); on puts it back. */
  setOn(on: boolean): void {
    this.on = on;
    this.uniforms.aoOn.value = on && this.field ? 1 : 0;
    if (!on) this.unpatch();
    else if (!this.failure && (this.field || this.building)) this.patch();
  }

  /** Each frame: where the field's frame is (the model mesh's world matrix), and the ground's height in it (null: none). */
  update(fieldFrame: THREE.Matrix4, ground: number | null): void {
    this.uniforms.aoToField.value.copy(fieldFrame).invert();
    this.uniforms.aoGround.value = ground ?? -1e9;
    // Materials made since (the model rebuilt in VR): shaded too.
    if (this.on && !this.failure && this.materials().some((m) => SHADED.has(m.type) && !this.patched.some((p) => p.mat === m))) this.patch();
  }

  /**
   * After a frame: whether a shaded material's program failed to build or link here; if so the shading comes off (the
   * model drawn plain again) and true is returned, once, with the reason in `failure`.
   */
  check(renderer: THREE.WebGLRenderer): boolean {
    if (this.failure || !this.patched.length) return false;
    type Diag = { runnable: boolean; programLog: string; vertexShader: { log: string }; fragmentShader: { log: string } };
    for (const p of this.patched) {
      const prog = (renderer.properties.get(p.mat) as { currentProgram?: { diagnostics?: Diag; cacheKey?: string } }).currentProgram;
      const d = prog?.diagnostics;
      if (!d || d.runnable || !prog?.cacheKey?.includes("vr-ao-1")) continue;
      const log = [d.fragmentShader.log, d.vertexShader.log, d.programLog].map((t) => (t ?? "").trim()).find((t) => t) ?? "the shader didn't build";
      this.failure = log.replace(/\s+/g, " ").slice(0, 240);
      console.warn("Soft shading off: its shader failed here.", log);
      this.stop();
      return true;
    }
    return false;
  }

  stop(): void {
    clearTimeout(this.timer);
    this.job++;
    this.worker?.terminate();
    this.worker = null;
    this.unpatch();
    this.uniforms.aoField.value.dispose();
    this.uniforms.aoField.value = VrAo.empty();
    this.uniforms.aoOn.value = 0;
    this.field = null;
    this.building = false;
  }

  private unpatch(): void {
    for (const p of this.patched) {
      const m = p.mat as unknown as Record<string, unknown>;
      if (p.before === undefined) delete m.onBeforeCompile;
      else m.onBeforeCompile = p.before;
      if (p.key === undefined) delete m.customProgramCacheKey;
      else m.customProgramCacheKey = p.key;
      forget(p.mat);
    }
    this.patched = [];
  }

  /** For tests: materials shaded, programs built with it, and whether it is drawing. */
  info() {
    return { materials: this.patched.length, compiled: this.compiled, drawing: this.uniforms.aoOn.value === 1, failure: this.failure };
  }

  private patch(): void {
    const u = this.uniforms;
    for (const mat of this.materials()) {
      if (!SHADED.has(mat.type) || this.patched.some((p) => p.mat === mat)) continue;
      const own = mat as THREE.Material & Record<string, unknown>;
      this.patched.push({ mat, before: Object.prototype.hasOwnProperty.call(own, "onBeforeCompile") ? own.onBeforeCompile : undefined, key: Object.prototype.hasOwnProperty.call(own, "customProgramCacheKey") ? own.customProgramCacheKey : undefined });
      mat.onBeforeCompile = (shader) => {
        this.compiled++;
        Object.assign(shader.uniforms, u);
        shader.vertexShader = shader.vertexShader
          .replace("#include <common>", `#include <common>\n${VERTEX_HEAD}`)
          .replace("#include <begin_vertex>", `#include <begin_vertex>\n${VERTEX_BODY}`);
        shader.fragmentShader = shader.fragmentShader
          .replace("#include <common>", `#include <common>\n${FRAGMENT_HEAD}`)
          .replace("#include <aomap_fragment>", `#include <aomap_fragment>\n${FRAGMENT_BODY}`);
      };
      mat.customProgramCacheKey = () => "vr-ao-1";
      forget(mat);
    }
  }

  /** The shown triangles as one mesh (copies: the worker takes them). */
  private gather(): { pos: Float32Array; index: Uint32Array } {
    const parts = this.sources();
    let nv = 0;
    let ni = 0;
    for (const s of parts) {
      nv += s.pos.length / 3;
      ni += s.index ? s.index.length : s.pos.length / 3;
    }
    const pos = new Float32Array(nv * 3);
    const index = new Uint32Array(ni);
    const v = new THREE.Vector3();
    let ov = 0;
    let oi = 0;
    for (const s of parts) {
      const n = s.pos.length / 3;
      for (let i = 0; i < n; i++) {
        v.set(s.pos[i * 3], s.pos[i * 3 + 1], s.pos[i * 3 + 2]);
        if (s.matrix) v.applyMatrix4(s.matrix);
        pos[(ov + i) * 3] = v.x;
        pos[(ov + i) * 3 + 1] = v.y;
        pos[(ov + i) * 3 + 2] = v.z;
      }
      if (s.index) for (let k = 0; k < s.index.length; k++) index[oi + k] = s.index[k] + ov;
      else for (let k = 0; k < n; k++) index[oi + k] = ov + k;
      oi += s.index ? s.index.length : n;
      ov += n;
    }
    return { pos, index };
  }

  private build(): void {
    const id = ++this.job;
    const { pos, index } = this.gather();
    if (!index.length) return;
    this.building = true;
    const t0 = performance.now();
    const done = (f: AoField | null) => {
      if (id !== this.job) return;
      this.building = false;
      this.ms = Math.round(performance.now() - t0);
      this.builds++;
      this.show(f);
    };
    const w = this.ensureWorker();
    if (w) {
      w.onmessage = (e: MessageEvent<{ id: number; field: AoField | null }>) => {
        if (e.data.id === id) done(e.data.field);
      };
      w.onerror = () => {
        // No worker after all: here, a moment later (one frame's hitch).
        this.workerFailed = true;
        this.worker = null;
        window.setTimeout(() => done(buildAoField(pos, index)), 0);
      };
      w.postMessage({ id, pos, index }, [pos.buffer, index.buffer]);
    } else window.setTimeout(() => done(buildAoField(pos, index)), 0);
  }

  private ensureWorker(): Worker | null {
    if (this.worker || this.workerFailed) return this.worker;
    try {
      this.worker = new Worker(new URL("./ao.worker.ts", import.meta.url), { type: "module" });
    } catch {
      this.workerFailed = true;
    }
    return this.worker;
  }

  private show(f: AoField | null): void {
    this.field = f;
    const u = this.uniforms;
    u.aoField.value.dispose();
    if (!f) {
      u.aoField.value = VrAo.empty();
      u.aoOn.value = 0;
      return;
    }
    const tex = new THREE.Data3DTexture(f.data, f.dims[0], f.dims[1], f.dims[2]);
    tex.format = THREE.RedFormat;
    tex.type = THREE.UnsignedByteType;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.wrapS = tex.wrapT = tex.wrapR = THREE.ClampToEdgeWrapping;
    tex.unpackAlignment = 1;
    tex.needsUpdate = true;
    u.aoField.value = tex;
    u.aoMin.value.set(...f.min);
    u.aoSize.value.set(f.dims[0] * f.cell, f.dims[1] * f.cell, f.dims[2] * f.cell);
    u.aoRadius.value = f.radius;
    u.aoFar.value = f.far;
    u.aoOn.value = this.on ? 1 : 0;
  }
}
