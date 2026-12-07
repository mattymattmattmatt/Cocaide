// Walking through the design on a phone: the view at eye height (1.6 m) where
// the document says VR starts (else in front of the model), turned by the
// phone itself (its gyro: hold it up and look around), or by dragging where
// there is no gyro. A finger held on the screen walks you the way you look,
// easing up to a walking pace; two fingers walk you backwards. You follow the
// floor up steps and stairs and down off a deck, slide along walls rather than
// through them (unless Walls is switched to walk through), and a double tap on
// a floor jumps there. The sun is where VR puts it (the site and date in
// Settings > VR) with real shadows, and the shutter keeps what the screen
// shows as a photo (src/ui/photos/store).
//
// Two touches keep it from looking flat: soft shading (screen-space ambient
// occlusion: corners, the floor under furniture and where walls meet darken a
// little, drawn at half the screen's resolution) and the model's edges in dark
// lines, as VR draws them. Both can be switched off; if the phone can't keep up
// (a frame slower than about 22 a second for a few seconds) the shading turns
// itself off once and says so.
//
// The viewport hands over its renderer, scene and model (mm, Z up). While
// walking, the rest of the scene is put away, a lawn and a sky go in, and the
// walk draws every frame itself; everything comes back as it was on exit.

import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import type { VrSite, VrStart, VrSun } from "../../doc/vr";
import { sunDirection, sunPosition, sunTimeText, type SunTime } from "../../geom/sun";
import { lightFor, siteFor, startTime } from "../vr/vrSun";
import { RayIndex } from "../vr/rayIndex";
import { defaultStart } from "../vr/xrWalk";
import { aheadOf, deviceQuaternion, headingOf, headingQuaternion, slide, walkSpeed } from "./walkMath";

export interface PhoneWalkHost {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  model: THREE.Group;
  mesh(): THREE.Mesh | null;
  /** The model's edge lines (drawn in the walk as VR draws them), if it has any. */
  edges(): THREE.Object3D | null;
  start(): VrStart | null;
  sun(): { site: VrSite | null; sun: VrSun | null };
  /** Told when the walk starts and ends (the desktop frame stops drawing while it is on). */
  onActive(on: boolean): void;
  /** The desktop frame, drawn again on the way out. */
  render(): void;
}

export type LookMode = "motion" | "drag";
const EYE = 1600;
const STEP_UP = 450;
const FALL_REACH = 8000;
/** How close (mm) you come to a wall. */
const BODY = 300;
const rad = Math.PI / 180;
/** Ambient occlusion's reach (mm): about a hand's span into a corner. */
const AO_RADIUS = 900;
/** A frame slower than this (s), on average for SLOW_FOR seconds, turns the soft shading off. */
const SLOW_FRAME = 1 / 22;
const SLOW_FOR = 3;
/** The edges' width (CSS pixels): a phone's screen is dense, and a one-pixel line all but disappears on it. */
const EDGE_WIDTH = 1.25;
const LOOK_KEY = "cocaide.walk.look";

export class PhoneWalk {
  active = false;
  mode: LookMode = "drag";
  /** Walk through walls. */
  ghost = false;
  shadows = true;
  /** Soft shading (ambient occlusion) and the model's edges. */
  ao = true;
  edges = true;
  site: VrSite = { latitude: 35, longitude: 0, utcOffset: 0, north: 90 };
  siteGuessed = true;
  when: SunTime = { year: 2026, month: 6, day: 21, minutes: 720 };
  /** Told what the walk has to say ("No motion sensor: drag to look around"). */
  onSay: ((text: string) => void) | null = null;
  /** Told when the soft shading turns itself off. */
  onLook: (() => void) | null = null;
  /** Told when the look mode changes by itself (no gyro found). */
  onMode: ((m: LookMode) => void) | null = null;

  readonly camera = new THREE.PerspectiveCamera(68, 1, 40, 2_000_000);
  /** Where your feet are (model mm). */
  private feet = new THREE.Vector3();
  private startAt: VrStart = { at: [0, 0, 0], heading: 90 };
  /** Drag looking: the heading and pitch (degrees). With the gyro: the turn added to the phone's (yaw, degrees). */
  private heading = 90;
  private pitch = 0;
  private yaw = 0;
  private device: { alpha: number; beta: number; gamma: number } | null = null;
  private gotDevice = false;
  private aligned = false;
  private smoothQ = new THREE.Quaternion();
  /** Walking: 1 ahead, -1 back, 0 standing; how long the finger has been held. */
  private dir: -1 | 0 | 1 = 0;
  private held = 0;
  private speed = 0;
  private falling = false;
  private raf = 0;
  private last = 0;
  private rays: { mesh: THREE.Mesh; version: number; index: RayIndex } | null = null;
  // The scene as it was.
  private put: { obj: THREE.Object3D; visible: boolean }[] = [];
  private modelKids: { obj: THREE.Object3D; visible: boolean }[] = [];
  private background: THREE.Scene["background"] = null;
  private shadowWas = { enabled: false, auto: true, type: THREE.PCFShadowMap as THREE.ShadowMapType };
  private clipWas: THREE.Plane[] = [];
  private marked: { mesh: THREE.Mesh; cast: boolean; receive: boolean; culled: boolean } | null = null;
  private lights = new THREE.Group();
  private sun = new THREE.DirectionalLight(0xffffff, 1.6);
  private back = new THREE.DirectionalLight(0xffffff, 0.35);
  private ambient = new THREE.AmbientLight(0xffffff, 0.6);
  private ground: THREE.Mesh;
  private box = new THREE.Box3();
  private sunKey = "";
  private composer: EffectComposer | null = null;
  private gtao: GTAOPass | null = null;
  private composerSize = "";
  /** The frame time averaged (s), how long it has been slow, and whether the shading was turned off for it. */
  private frameAvg = 0;
  private slowFor = 0;
  private aoDropped = false;
  private warm = 0;
  private edgesWas: { obj: THREE.Object3D; visible: boolean } | null = null;
  /** The model's edges again as screen-width lines, built from its edge lines. */
  private fat: { from: THREE.BufferAttribute; line: LineSegments2 } | null = null;
  private fatMaterial = new LineMaterial({ color: 0x1f2937, linewidth: EDGE_WIDTH, worldUnits: false });
  private wake: { release(): Promise<void> } | null = null;
  private onOrient = (e: DeviceOrientationEvent) => {
    if (e.alpha === null && e.beta === null && e.gamma === null) return;
    this.device = { alpha: e.alpha ?? 0, beta: e.beta ?? 0, gamma: e.gamma ?? 0 };
    this.gotDevice = true;
  };

  constructor(private host: PhoneWalkHost) {
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 25;
    this.lights.add(this.sun, this.sun.target, this.back, this.ambient);
    this.lights.name = "walk-lights";
    this.ground = new THREE.Mesh(new THREE.CircleGeometry(400_000, 64), new THREE.MeshLambertMaterial({ color: 0x8aa66a }));
    this.ground.name = "walk-ground";
    this.ground.receiveShadow = true;
    this.camera.up.set(0, 0, 1);
  }

  /** Start walking; `motion`: look with the phone's gyro (falls back to dragging if none answers). */
  enter(motion: boolean): void {
    if (this.active) return;
    const { renderer, scene, model } = this.host;
    this.active = true;
    this.host.onActive(true);
    // The scene: the model and the lights; the rest put away; the model's edges too (a walk looks at surfaces).
    this.box.setFromObject(model);
    this.put = scene.children.map((obj) => ({ obj, visible: obj.visible }));
    for (const { obj } of this.put) if (obj !== model && !(obj as THREE.Light).isLight) obj.visible = false;
    model.visible = true;
    const mesh = this.host.mesh();
    this.modelKids = model.children.map((obj) => ({ obj, visible: obj.visible }));
    for (const { obj } of this.modelKids) if (obj !== mesh) obj.visible = false;
    const edges = this.host.edges();
    this.edgesWas = edges ? { obj: edges, visible: edges.visible } : null;
    // How it looks, as last walked (soft shading and edges on the first time).
    try {
      const look = JSON.parse(localStorage.getItem(LOOK_KEY) ?? "{}") as { ao?: boolean; edges?: boolean };
      this.ao = look.ao ?? true;
      this.edges = look.edges ?? true;
    } catch {
      /* the defaults */
    }
    if (edges) edges.visible = false;
    this.setEdges(this.edges);
    this.aoDropped = false;
    this.frameAvg = 0;
    this.slowFor = 0;
    this.warm = 0;
    this.ground.position.set(0, 0, this.box.isEmpty() ? -5 : this.box.min.z - 5);
    scene.add(this.lights, this.ground);
    this.background = scene.background;
    scene.background = new THREE.Color(0xbfd9ef);
    this.clipWas = renderer.clippingPlanes;
    renderer.clippingPlanes = [];
    this.shadowWas = { enabled: renderer.shadowMap.enabled, auto: renderer.shadowMap.autoUpdate, type: renderer.shadowMap.type };
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // The sun: the document's site and date (as VR does), else a guess from the clock and now.
    const doc = this.host.sun();
    const offset = -new Date().getTimezoneOffset() / 60;
    const s = siteFor(doc.site, Intl.DateTimeFormat().resolvedOptions().timeZone ?? "", offset);
    this.site = s.site;
    this.siteGuessed = s.guessed;
    this.when = startTime(doc.sun, new Date(), this.site.utcOffset);
    this.shadows = doc.sun?.shadows ?? true;
    this.setShadows(this.shadows);
    this.sunKey = "";
    // Where you stand.
    this.startAt = this.host.start() ?? defaultStart(this.box);
    this.toStart();
    this.setMode(motion ? "motion" : "drag");
    if (motion) {
      window.addEventListener("deviceorientation", this.onOrient);
      // No answer from the gyro in a moment (a computer, a refused permission): drag to look instead.
      setTimeout(() => {
        if (this.active && this.mode === "motion" && !this.gotDevice) {
          this.setMode("drag");
          this.onMode?.("drag");
          this.onSay?.("No motion sensor answered: drag to look around");
        }
      }, 1500);
    }
    try {
      const wl = (navigator as Navigator & { wakeLock?: { request(t: "screen"): Promise<{ release(): Promise<void> }> } }).wakeLock;
      void wl
        ?.request("screen")
        .then((w) => (this.active ? (this.wake = w) : void w.release()))
        .catch(() => {});
    } catch {
      /* the screen may sleep */
    }
    this.last = performance.now();
    const loop = () => {
      if (!this.active) return;
      this.frame();
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  exit(): void {
    if (!this.active) return;
    const { renderer, scene } = this.host;
    this.active = false;
    cancelAnimationFrame(this.raf);
    window.removeEventListener("deviceorientation", this.onOrient);
    void this.wake?.release().catch(() => {});
    this.wake = null;
    this.dir = 0;
    this.unmark();
    scene.remove(this.lights, this.ground);
    for (const { obj, visible } of this.put) obj.visible = visible;
    for (const { obj, visible } of this.modelKids) obj.visible = visible;
    if (this.edgesWas) this.edgesWas.obj.visible = this.edgesWas.visible;
    this.edgesWas = null;
    this.dropFat();
    this.composer?.dispose();
    this.gtao?.dispose();
    this.composer = null;
    this.gtao = null;
    this.composerSize = "";
    this.put = [];
    this.modelKids = [];
    scene.background = this.background;
    renderer.clippingPlanes = this.clipWas;
    renderer.shadowMap.enabled = this.shadowWas.enabled;
    renderer.shadowMap.autoUpdate = this.shadowWas.auto;
    renderer.shadowMap.type = this.shadowWas.type;
    this.refreshMaterials();
    this.rays = null;
    this.host.onActive(false);
    this.host.render();
  }

  setMode(m: LookMode): void {
    if (m === "drag" && this.mode === "motion") {
      // Keep looking where the phone looked.
      this.heading = headingOf(this.camera.quaternion);
      this.pitch = 0;
    }
    if (m === "motion" && this.mode !== "motion") {
      this.aligned = false;
      window.removeEventListener("deviceorientation", this.onOrient);
      window.addEventListener("deviceorientation", this.onOrient);
    }
    this.mode = m;
  }

  /** Walk ahead (1), back (-1) or stand (0). */
  setWalk(dir: -1 | 0 | 1): void {
    if (dir !== this.dir) this.held = 0;
    this.dir = dir;
  }

  /** A drag on the screen (pixels): turns you (grabbing the world, as a photo sphere does); without the gyro, tilts too. */
  look(dx: number, dy: number): void {
    const k = (this.camera.fov / Math.max(1, this.host.renderer.domElement.clientHeight)) * 1.6;
    if (this.mode === "motion") this.yaw += dx * k;
    else {
      this.heading += dx * k;
      this.pitch = Math.max(-80, Math.min(80, this.pitch + dy * k));
    }
  }

  /** Back where the walk started, facing its way. */
  toStart(): void {
    const s = this.startAt;
    this.feet.set(s.at[0], s.at[1], s.at[2]);
    this.heading = s.heading;
    this.pitch = 0;
    this.aligned = false;
    this.falling = false;
    this.followFloor(true);
  }

  setGhost(on: boolean): void {
    this.ghost = on;
  }

  setShadows(on: boolean): void {
    this.shadows = on;
    const r = this.host.renderer;
    r.shadowMap.enabled = on;
    r.shadowMap.autoUpdate = false;
    r.shadowMap.needsUpdate = true;
    this.sun.castShadow = on;
    this.refreshMaterials();
  }

  /** Soft shading (ambient occlusion) on or off; switched on by hand, it stays on however slow the phone is. */
  setAo(on: boolean): void {
    this.ao = on;
    if (on) {
      this.aoDropped = true;
      this.slowFor = 0;
    }
    this.saveLook();
  }

  /** The model's edges drawn or not. */
  setEdges(on: boolean): void {
    this.edges = on;
    if (this.fat) this.fat.line.visible = on;
    this.saveLook();
  }

  /** The fat edges, (re)built when the model's edge lines change; sized for the screen. */
  private fatEdges(w: number, h: number): void {
    const thin = this.host.edges() as THREE.LineSegments | null;
    const from = (thin?.geometry.getAttribute("position") as THREE.BufferAttribute | undefined) ?? null;
    if (this.fat && this.fat.from !== from) this.dropFat();
    if (!this.fat && thin && from && thin.parent) {
      const g = new LineSegmentsGeometry().setPositions(from.array as Float32Array);
      const line = new LineSegments2(g, this.fatMaterial);
      // The occlusion pass leaves out lines by these flags (a fat line is a mesh of quads): it must not shade them.
      (line as unknown as { isLine2: boolean }).isLine2 = true;
      line.frustumCulled = false;
      line.raycast = () => {};
      line.name = "walk-edges";
      const c = [thin.material].flat()[0] as THREE.LineBasicMaterial | undefined;
      if (c?.color) this.fatMaterial.color.copy(c.color);
      thin.parent.add(line);
      thin.visible = false;
      this.fat = { from, line };
    }
    if (this.fat) {
      this.fat.line.visible = this.edges;
      const pr = this.host.renderer.getPixelRatio();
      this.fatMaterial.resolution.set(w * pr, h * pr);
      this.fatMaterial.linewidth = EDGE_WIDTH * pr;
    }
  }
  private dropFat(): void {
    if (!this.fat) return;
    this.fat.line.removeFromParent();
    this.fat.line.geometry.dispose();
    this.fat = null;
  }

  private saveLook(): void {
    try {
      localStorage.setItem(LOOK_KEY, JSON.stringify({ ao: this.ao, edges: this.edges }));
    } catch {
      /* not kept */
    }
  }

  setTime(t: SunTime): void {
    this.when = t;
  }

  /** A tap on the screen (client pixels) twice: stand on the floor there. */
  jumpTo(x: number, y: number): "jumped" | "not-floor" | "miss" {
    const el = this.host.renderer.domElement;
    const r = el.getBoundingClientRect();
    const ndc = new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const h = this.cast(ray.ray.origin, ray.ray.direction, 200_000);
    const groundZ = this.ground.position.z + 5;
    let at: THREE.Vector3 | null = null;
    if (h) {
      if (h.normal.z < 0.7) return "not-floor";
      at = h.point;
    } else {
      const t = ray.ray.direction.z < -1e-6 ? (groundZ - ray.ray.origin.z) / ray.ray.direction.z : -1;
      if (t <= 0) return "miss";
      at = ray.ray.origin.clone().addScaledVector(ray.ray.direction, t);
    }
    this.feet.copy(at);
    this.falling = false;
    return "jumped";
  }

  /** What the screen shows now, as a JPEG (the canvas keeps its picture). */
  async takePhoto(): Promise<{ blob: Blob; width: number; height: number; caption: string }> {
    this.frame(0);
    const c = this.host.renderer.domElement;
    const blob = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Could not make the photo"))), "image/jpeg", 0.92));
    return { blob, width: c.width, height: c.height, caption: `Phone walk · sun ${sunTimeText(this.when)}` };
  }

  // ------------------------------------------------------------------ inside

  private refreshMaterials(): void {
    const mesh = this.host.mesh();
    for (const m of [mesh?.material ?? [], this.ground.material].flat()) (m as THREE.Material).needsUpdate = true;
  }

  private mark(mesh: THREE.Mesh | null): void {
    if (this.marked?.mesh === mesh) return;
    this.unmark();
    if (!mesh) return;
    this.marked = { mesh, cast: mesh.castShadow, receive: mesh.receiveShadow, culled: mesh.frustumCulled };
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    // Inside the model its bounding sphere can miss you: draw it whole.
    mesh.frustumCulled = false;
    for (const m of [mesh.material].flat()) m.needsUpdate = true;
    this.host.renderer.shadowMap.needsUpdate = true;
  }
  private unmark(): void {
    const m = this.marked;
    if (!m) return;
    m.mesh.castShadow = m.cast;
    m.mesh.receiveShadow = m.receive;
    m.mesh.frustumCulled = m.culled;
    this.marked = null;
  }

  /** The model's triangles as drawn (hidden parts left out: their triangles are collapsed), in a tree for rays. */
  private tree(): RayIndex | null {
    const mesh = this.host.mesh();
    const idx = mesh?.geometry.index;
    const pos = mesh?.geometry.getAttribute("position");
    if (!mesh || !idx || !pos) return null;
    if (this.rays?.mesh !== mesh || this.rays.version !== idx.version) this.rays = { mesh, version: idx.version, index: new RayIndex(pos.array, idx.array) };
    return this.rays.index;
  }

  /** The nearest triangle of the model a ray (model mm) meets within `far`: where, and its face's normal (facing the ray). */
  private cast(o: THREE.Vector3, d: THREE.Vector3, far: number): { point: THREE.Vector3; normal: THREE.Vector3; distance: number } | null {
    const t = this.tree();
    if (!t) return null;
    const dir = d.clone().normalize();
    const h = t.cast([o.x, o.y, o.z], [dir.x * far, dir.y * far, dir.z * far], 1);
    if (!h) return null;
    const n = new THREE.Vector3(...h.normal);
    if (n.dot(dir) > 0) n.negate();
    return { point: o.clone().addScaledVector(dir, h.t * far), normal: n, distance: h.t * far };
  }

  /** Onto what is under your feet: up a step at once, down off something a bit at a time; the lawn if nothing. */
  private followFloor(snap = false): void {
    const from = new THREE.Vector3(this.feet.x, this.feet.y, this.feet.z + STEP_UP);
    const h = this.cast(from, new THREE.Vector3(0, 0, -1), STEP_UP + FALL_REACH);
    const groundZ = this.ground.position.z + 5;
    let z = groundZ;
    if (h && h.normal.z > 0.7) z = h.point.z;
    else if (h) return;
    if (z > this.feet.z + STEP_UP) return;
    const dz = z - this.feet.z;
    if (snap || dz >= -150) {
      this.feet.z = z;
      this.falling = false;
    } else {
      this.falling = true;
      this.feet.z += Math.max(dz, -180);
    }
  }

  /** A step `d` (mm, level) taken, along walls rather than through them. */
  private stepBy(d: THREE.Vector3): void {
    if (d.lengthSq() < 1e-6) return;
    let step = d.clone();
    if (!this.ghost) {
      for (let tries = 0; tries < 2 && step.lengthSq() > 1e-6; tries++) {
        const len = step.length();
        const dir = step.clone().normalize();
        let hit: { normal: THREE.Vector3; distance: number } | null = null;
        for (const z of [500, 1300]) {
          const h = this.cast(new THREE.Vector3(this.feet.x, this.feet.y, this.feet.z + z), dir, len + BODY);
          if (h && Math.abs(h.normal.z) < 0.7 && (!hit || h.distance < hit.distance)) hit = h;
        }
        if (!hit) break;
        step = slide(step, hit.normal);
        if (tries === 1) {
          // Still into something after sliding: stop short of it.
          const room = Math.max(0, hit.distance - BODY);
          if (step.length() > room) step.setLength(room);
        }
      }
    }
    this.feet.add(step);
    this.followFloor();
  }

  private lookQuaternion(): THREE.Quaternion {
    if (this.mode === "motion" && this.device) {
      const screenAngle = (screen.orientation?.angle ?? (window as unknown as { orientation?: number }).orientation ?? 0) as number;
      const raw = deviceQuaternion(this.device.alpha, this.device.beta, this.device.gamma, screenAngle, 0);
      if (!this.aligned) {
        // The phone's heading made the walk's: you look the way the start faces (or where you were looking).
        this.yaw = this.heading - headingOf(raw);
        this.aligned = true;
        this.smoothQ.copy(deviceQuaternion(this.device.alpha, this.device.beta, this.device.gamma, screenAngle, this.yaw));
      }
      const q = deviceQuaternion(this.device.alpha, this.device.beta, this.device.gamma, screenAngle, this.yaw);
      // A little smoothing takes the sensor's jitter out without lagging behind the hand.
      this.smoothQ.slerp(q, 0.55);
      this.heading = headingOf(this.smoothQ);
      return this.smoothQ;
    }
    return headingQuaternion(this.heading, this.pitch);
  }

  private updateSun(): void {
    const key = `${this.when.year}-${this.when.month}-${this.when.day}-${Math.round(this.when.minutes)}-${this.site.latitude}-${this.site.longitude}-${this.site.north}`;
    if (key === this.sunKey) return;
    this.sunKey = key;
    const p = sunPosition(this.site, this.when);
    const look = lightFor(p.elevation);
    const dir = new THREE.Vector3(...sunDirection(p.azimuth, Math.max(p.elevation, 2), this.site.north));
    const centre = this.box.isEmpty() ? new THREE.Vector3() : this.box.getCenter(new THREE.Vector3());
    const r = this.box.isEmpty() ? 10_000 : Math.max(2000, this.box.getSize(new THREE.Vector3()).length() / 2);
    const reach = r * (1 + Math.min(2, 1 / Math.tan(Math.max(p.elevation, 5) * rad) / 2));
    const dist = r * 2 + 1000;
    this.sun.position.copy(centre).addScaledVector(dir, dist);
    this.sun.target.position.copy(centre);
    this.sun.target.updateMatrixWorld();
    const cam = this.sun.shadow.camera;
    cam.left = -reach;
    cam.right = reach;
    cam.top = reach;
    cam.bottom = -reach;
    cam.near = Math.max(10, dist - reach);
    cam.far = dist + reach;
    cam.updateProjectionMatrix();
    this.sun.intensity = look.sun;
    this.sun.color.setHex(look.sunColor);
    this.sun.visible = look.sun > 0;
    this.ambient.intensity = look.ambient;
    this.back.intensity = look.back;
    this.back.position.copy(centre).add(new THREE.Vector3(-dir.x, -dir.y, 0.6).multiplyScalar(dist));
    if (this.host.scene.background instanceof THREE.Color) this.host.scene.background.setHex(look.sky);
    this.host.renderer.shadowMap.needsUpdate = true;
  }

  private frame(dtOverride?: number): void {
    const now = performance.now();
    const dt = dtOverride ?? Math.max(0, Math.min(0.1, (now - this.last) / 1000));
    this.last = now;
    const { renderer, scene } = this.host;
    const mesh = this.host.mesh();
    this.mark(mesh);
    this.updateSun();
    const q = this.lookQuaternion();
    // Walking: easing up while the finger is held, easing off when it lets go.
    if (this.dir) {
      this.held += dt;
      this.speed = walkSpeed(this.held) * this.dir;
    } else this.speed *= Math.max(0, 1 - dt * 8);
    if (Math.abs(this.speed) > 5) this.stepBy(aheadOf(q).multiplyScalar(this.speed * dt));
    else if (this.falling) this.followFloor();
    this.camera.position.set(this.feet.x, this.feet.y, this.feet.z + EYE);
    this.camera.quaternion.copy(q);
    const el = renderer.domElement;
    const w = el.clientWidth || 1;
    const h = el.clientHeight || 1;
    if (Math.abs(this.camera.aspect - w / h) > 1e-3) {
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }
    this.camera.updateMatrixWorld();
    this.fatEdges(w, h);
    if (this.ao && this.drawShaded(w, h)) {
      /* drawn with soft shading */
    } else renderer.render(scene, this.camera);
    if (dtOverride === undefined) this.watchSpeed(dt);
  }

  /** The frame with ambient occlusion: the scene into a multisampled target, the occlusion at half size, out to the screen. */
  private drawShaded(w: number, h: number): boolean {
    const { renderer, scene } = this.host;
    try {
      if (!this.composer) {
        const pr = Math.min(renderer.getPixelRatio(), 2);
        const target = new THREE.WebGLRenderTarget(Math.round(w * pr), Math.round(h * pr), { type: THREE.HalfFloatType, samples: 4 });
        this.composer = new EffectComposer(renderer, target);
        this.composer.setPixelRatio(pr);
        this.composer.addPass(new RenderPass(scene, this.camera));
        this.gtao = new GTAOPass(scene, this.camera, Math.round(w * pr), Math.round(h * pr));
        this.gtao.updateGtaoMaterial({ radius: AO_RADIUS, distanceExponent: 1.6, thickness: 1200, distanceFallOff: 1, scale: 1.6, samples: 16 });
        this.gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 8, rings: 2, samples: 12 });
        this.gtao.blendIntensity = 1;
        this.composer.addPass(this.gtao);
        this.composer.addPass(new OutputPass());
        this.composerSize = "";
        this.clipBox();
      }
      const key = `${w}x${h}`;
      if (key !== this.composerSize) {
        this.composerSize = key;
        this.composer.setSize(w, h);
        // The occlusion is soft: half the resolution is plenty and a quarter of the work.
        const pr = this.composer.renderTarget1.width / Math.max(1, w);
        this.gtao!.setSize(Math.max(1, Math.round((w * pr) / 2)), Math.max(1, Math.round((h * pr) / 2)));
      }
      this.composer.render();
      return true;
    } catch {
      // No float targets on this phone: plain drawing.
      this.ao = false;
      return false;
    }
  }

  /** Occlusion only around the model (and the ground just under it): none far out on the lawn. */
  private clipBox(): void {
    if (!this.gtao || this.box.isEmpty()) return;
    const b = this.box.clone().expandByScalar(AO_RADIUS * 2);
    b.min.z = Math.min(b.min.z, this.ground.position.z - AO_RADIUS);
    this.gtao.setSceneClipBox(b);
  }

  /** Slow frames for a while with the soft shading on: it goes off (once, unless switched back on by hand). */
  private watchSpeed(dt: number): void {
    this.warm += dt;
    if (this.warm < 2 || dt <= 0) return;
    this.frameAvg = this.frameAvg ? this.frameAvg * 0.9 + dt * 0.1 : dt;
    if (!this.ao || this.aoDropped) return;
    this.slowFor = this.frameAvg > SLOW_FRAME ? this.slowFor + dt : 0;
    if (this.slowFor > SLOW_FOR) {
      this.aoDropped = true;
      this.ao = false;
      this.onLook?.();
      this.onSay?.("Soft shading off to keep it smooth (Sun → Soft shading turns it back on)");
    }
  }

  /** For tests: where you stand (mm), which way you face, how you look and walk. */
  state() {
    const p = sunPosition(this.site, this.when);
    return {
      active: this.active,
      mode: this.mode,
      ghost: this.ghost,
      shadows: this.shadows,
      ao: this.ao,
      aoDrawn: this.ao && !!this.composer,
      edges: this.edges,
      edgesShown: !!this.fat?.line.visible,
      feet: this.feet.toArray().map((v) => Math.round(v)),
      eye: Math.round(this.camera.position.z - this.feet.z),
      heading: Math.round(((this.heading % 360) + 540) % 360) - 180,
      pitch: Math.round(this.pitch),
      walking: this.dir,
      speed: Math.round(this.speed),
      looks: new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).toArray().map((v) => Math.round(v * 1000) / 1000),
      sun: { when: sunTimeText(this.when), elevation: Math.round(p.elevation * 10) / 10, guessed: this.siteGuessed, sky: (this.host.scene.background as THREE.Color | null)?.getHex?.() ?? null, shadowMap: this.host.renderer.shadowMap.enabled },
      gotDevice: this.gotDevice,
    };
  }
}
