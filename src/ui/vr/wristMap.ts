// The floor plan on the left wrist: the model drawn from straight above, cut a little above the floor you stand on
// (as a plan is), with an arrow where you are and the way you face. Point the right hand at it and pull the trigger
// to stand there. Drawn into a small texture now and then (not every frame), so it costs the headset little.
// Browser only (three.js); the sums between the plan and the model are pure and exported.

import * as THREE from "three";
import type { Vec3 } from "../../doc/types";

/** The board's size on the wrist (metres) and its picture's (pixels). */
export const MAP_SIZE = 0.17;
const SIZE = MAP_SIZE;
const PIXELS = 768;

/** The square of the model a plan shows: its box in plan with a margin, as wide as it is deep (mm). */
export interface PlanRect {
  x0: number;
  y0: number;
  size: number;
}

/** The plan's square for a model's box in plan (a twentieth of it spare on each side, at least half a metre). */
export function planRect(min: [number, number], max: [number, number]): PlanRect {
  const w = max[0] - min[0];
  const d = max[1] - min[1];
  const size = Math.max(w, d) * 1.1 + 1000;
  return { x0: (min[0] + max[0]) / 2 - size / 2, y0: (min[1] + max[1]) / 2 - size / 2, size };
}

/** Where on the plan (0–1 across, 0–1 up: +Y up) a point of the model is, and back. */
export const planUv = (r: PlanRect, x: number, y: number): [number, number] => [(x - r.x0) / r.size, (y - r.y0) / r.size];
export const planPoint = (r: PlanRect, u: number, v: number): [number, number] => [r.x0 + u * r.size, r.y0 + v * r.size];

export class WristMap {
  /** Held on the left hand (added to its grip): the board above the back of the hand, tilted towards you. */
  readonly group = new THREE.Group();
  readonly board: THREE.Mesh;
  private you: THREE.Mesh;
  private dot: THREE.Mesh;
  private rt: THREE.WebGLRenderTarget;
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.001, 1000);
  private light = new THREE.AmbientLight(0xffffff, 1.6);
  rect: PlanRect | null = null;
  /** When the plan was last drawn (page clock, ms), and the floor it was cut above. */
  drawnAt = 0;
  drawnFloor = Number.NaN;

  constructor() {
    this.rt = new THREE.WebGLRenderTarget(PIXELS, PIXELS, { samples: 4 });
    const back = new THREE.Mesh(new THREE.PlaneGeometry(SIZE + 0.012, SIZE + 0.012), new THREE.MeshBasicMaterial({ color: 0x15171b, transparent: true, opacity: 0.92 }));
    back.position.z = -0.001;
    back.raycast = () => {};
    this.board = new THREE.Mesh(new THREE.PlaneGeometry(SIZE, SIZE), new THREE.MeshBasicMaterial({ map: this.rt.texture, toneMapped: false, side: THREE.DoubleSide }));
    this.board.name = "vr-wrist-map";
    const tri = new THREE.Shape([new THREE.Vector2(0, 0.009), new THREE.Vector2(-0.0055, -0.006), new THREE.Vector2(0, -0.0035), new THREE.Vector2(0.0055, -0.006)]);
    this.you = new THREE.Mesh(new THREE.ShapeGeometry(tri), new THREE.MeshBasicMaterial({ color: 0xe5484d, depthTest: false }));
    this.you.renderOrder = 41;
    this.you.raycast = () => {};
    this.dot = new THREE.Mesh(new THREE.RingGeometry(0.003, 0.0055, 20), new THREE.MeshBasicMaterial({ color: 0xffc53d, depthTest: false }));
    this.dot.renderOrder = 42;
    this.dot.raycast = () => {};
    this.dot.visible = false;
    this.group.add(back, this.board, this.you, this.dot);
    // Above the back of the hand, towards the wrist, facing up and back at you.
    this.group.position.set(0, 0.055, 0.075);
    this.group.rotation.set(-Math.PI / 2 + 0.75, 0, 0);
    this.group.visible = false;
  }

  /**
   * The plan drawn: the model from straight above (`toWorld` puts a model point, mm, in the room), everything more than
   * `cut` mm above the floor `floor` cut away, `hide` left out, lit evenly so it reads at any hour.
   */
  draw(renderer: THREE.WebGLRenderer, scene: THREE.Scene, rect: PlanRect, floor: number, cut: number, toWorld: (p: Vec3) => THREE.Vector3, hide: THREE.Object3D[]): void {
    this.rect = rect;
    const cx = rect.x0 + rect.size / 2;
    const cy = rect.y0 + rect.size / 2;
    const top = floor + cut;
    const eye = toWorld([cx, cy, top + 50]);
    const below = toWorld([cx, cy, top - 20000]);
    const north = toWorld([cx, cy + 1000, top + 50]).sub(eye).normalize();
    const half = toWorld([rect.x0 + rect.size, cy, top]).distanceTo(toWorld([cx, cy, top]));
    const cam = this.cam;
    cam.left = -half;
    cam.right = half;
    cam.top = half;
    cam.bottom = -half;
    cam.near = 0.0005;
    cam.far = eye.distanceTo(below);
    cam.position.copy(eye);
    cam.up.copy(north);
    cam.lookAt(below);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);
    // Cut: what is above `top` (in the room, above its height) not drawn.
    const cutY = toWorld([cx, cy, top]).y;
    const was = hide.map((o) => o.visible);
    const prev = renderer.getRenderTarget();
    const xr = renderer.xr.enabled;
    const clip = renderer.clippingPlanes;
    const bg = scene.background;
    try {
      for (const o of hide) o.visible = false;
      this.group.visible = false;
      renderer.xr.enabled = false;
      renderer.clippingPlanes = [new THREE.Plane(new THREE.Vector3(0, -1, 0), cutY)];
      scene.background = new THREE.Color(0xe9edf2);
      scene.add(this.light);
      renderer.setRenderTarget(this.rt);
      renderer.clear();
      renderer.render(scene, cam);
    } finally {
      scene.remove(this.light);
      scene.background = bg;
      renderer.setRenderTarget(prev);
      renderer.xr.enabled = xr;
      renderer.clippingPlanes = clip;
      hide.forEach((o, i) => (o.visible = was[i]));
    }
    this.drawnFloor = floor;
  }

  /** The arrow where you stand (mm), the way you face (degrees counter-clockwise from +X). */
  setYou(x: number, y: number, heading: number): void {
    if (!this.rect) return;
    const [u, v] = planUv(this.rect, x, y);
    this.you.visible = u >= 0 && u <= 1 && v >= 0 && v <= 1;
    this.you.position.set((u - 0.5) * SIZE, (v - 0.5) * SIZE, 0.002);
    this.you.rotation.z = ((heading - 90) * Math.PI) / 180;
  }

  /** The ring where the right hand points on the plan (null: not on it). */
  pointAt(uv: THREE.Vector2 | null): void {
    this.dot.visible = !!uv;
    if (uv) this.dot.position.set((uv.x - 0.5) * SIZE, (uv.y - 0.5) * SIZE, 0.003);
  }

  /** The model point (mm, in plan) under a spot on the board. */
  modelAt(uv: THREE.Vector2): [number, number] | null {
    return this.rect ? planPoint(this.rect, uv.x, uv.y) : null;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.rt.dispose();
    for (const o of this.group.children) {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      (m.material as THREE.Material)?.dispose();
    }
  }
}
