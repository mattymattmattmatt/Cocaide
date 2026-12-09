// Hand tracking: VR with bare hands instead of controllers (a Quest with the
// controllers put down). The rest of VR reads controller buttons; this maps a
// hand onto them, and draws the hand as its joints.
//
//   pinch (thumb and index together)  the trigger: teleport (left), the tool or a click (right)
//   a fist                            the grip: carry furniture, hold a part or the dollhouse
//   palm up, pinch (left hand)        X: the menu
//   thumb swipe left/right (right)    a stick flick: snap turn
//
// The browser reports the pinch, the palm-up pinch and the thumb swipes on the
// hand's gamepad (as the Quest browser does); a fist is read from the joints,
// and so is the pinch when a browser gives a hand no gamepad.

import * as THREE from "three";
import { XRHandModelFactory } from "three/addons/webxr/XRHandModelFactory.js";

/** Where the hand models are served (bundled with the app, so VR needs no other site): the WebXR generic hands, MIT. */
export const HAND_MODEL_PATH = `${import.meta.env?.BASE_URL ?? "/"}vr/hands/`;

/**
 * The look of a hand, as the headset draws its own: pale and a little see-through, its edges lit (a soft rim, brighter
 * where the surface turns away from you), so it reads as your hand without hiding what it points at. It is drawn
 * first-depth (it hides its own far side), and casts no shadow.
 */
export function handMaterial(): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ color: 0xc9ced6, emissive: 0x1a1d22, transparent: true, opacity: 0.72 });
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      `float handRim = pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 2.2);
outgoingLight = mix(outgoingLight, vec3(0.93, 0.96, 1.0), handRim * 0.85);
diffuseColor.a = clamp(diffuseColor.a + handRim * 0.3, 0.0, 1.0);
#include <opaque_fragment>`,
    );
  };
  m.customProgramCacheKey = () => "cocaide-hand";
  return m;
}

let factory: XRHandModelFactory | null = null;
let material: THREE.MeshLambertMaterial | null = null;

/**
 * Gives an XR hand space its skinned hand mesh (once: the model follows the hand's joints from then on, and comes and
 * goes as the hand is tracked). `onReady` is called when a model has loaded; until then (or if it can't load) the
 * joints are drawn as balls instead.
 */
export function addHandMesh(space: THREE.Group, onReady: () => void): void {
  if (space.userData.cocaideHandMesh) return;
  space.userData.cocaideHandMesh = true;
  if (!factory) {
    factory = new XRHandModelFactory(null, (object: THREE.Object3D) => {
      material ??= handMaterial();
      object.traverse((o) => {
        if ((o as THREE.SkinnedMesh).isSkinnedMesh) {
          const mesh = o as THREE.SkinnedMesh;
          mesh.material = material!;
          mesh.castShadow = false;
          mesh.receiveShadow = false;
          mesh.renderOrder = 5;
          // Each space's own model says it is ready.
          let p: THREE.Object3D | null = mesh;
          while (p && !p.userData.cocaideHandReady) p = p.parent;
          (p?.userData.cocaideHandReady as (() => void) | undefined)?.();
        }
      });
    });
    factory.setPath(HAND_MODEL_PATH);
  }
  const model = factory.createHandModel(space, "mesh");
  model.userData.cocaideHandReady = onReady;
  space.add(model);
}

/** Whether a hand space shows a loaded hand mesh now. */
export function handMeshShown(space: THREE.Group | undefined): boolean {
  if (!space?.visible) return false;
  let found = false;
  space.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) found = true;
  });
  return found;
}

/** The hand gamepad as the Quest browser reports it: the pinch on 0, the palm-up pinch on 4, then thumb swipes and a tap. */
export const HAND_BUTTONS = { pinch: 0, menu: 4, swipeLeft: 5, swipeRight: 6, swipeForward: 7, swipeBack: 8, tap: 9 } as const;

/** Index, middle and ring fingertips this close to the wrist on average (metres) make a fist; it lets go once they open past the second. */
export const FIST_CLOSE = 0.09;
export const FIST_OPEN = 0.115;
/** Thumb and index tips this close (metres) pinch, when the browser reports no pinch of its own; apart past the second, it lets go. */
export const PINCH_CLOSE = 0.015;
export const PINCH_OPEN = 0.03;

const FIST_TIPS = ["index-finger-tip", "middle-finger-tip", "ring-finger-tip"] as const;

/** Whether the hand is a fist now, from how far its fingertips are from the wrist (with hysteresis: `was` is the last answer). */
export function fistNow(was: boolean, tipsToWrist: number[]): boolean {
  if (!tipsToWrist.length) return false;
  const mean = tipsToWrist.reduce((a, b) => a + b, 0) / tipsToWrist.length;
  return mean < (was ? FIST_OPEN : FIST_CLOSE);
}

/** Whether thumb and index pinch now, from the gap between their tips (with hysteresis). */
export function pinchNow(was: boolean, gap: number | null): boolean {
  if (gap === null) return false;
  return gap < (was ? PINCH_OPEN : PINCH_CLOSE);
}

/** A hand as the controller it stands in for: buttons pressed and the stick. */
export interface HandAsController {
  trigger: boolean;
  squeeze: boolean;
  /** X on the left (the menu), A on the right (never: undo is in the menu). */
  a: boolean;
  b: boolean;
  sx: number;
  sy: number;
}

/**
 * A hand's input as controller buttons. `pressed(i)` reads the hand's gamepad
 * button i; `pinch` is the pinch read from the joints (for a hand with no
 * gamepad); `fist` from the joints too. The palm-up pinch is the menu, not a
 * trigger, so the left hand doesn't also start a teleport.
 */
export function handAsController(hand: "left" | "right", pressed: (i: number) => boolean, pinch: boolean, fist: boolean): HandAsController {
  const menu = pressed(HAND_BUTTONS.menu);
  const swipe = hand === "right" ? (pressed(HAND_BUTTONS.swipeRight) ? 1 : pressed(HAND_BUTTONS.swipeLeft) ? -1 : 0) : 0;
  return {
    trigger: (pressed(HAND_BUTTONS.pinch) || pinch) && !menu,
    // A fist is the grip, but not while pinching: a pinch curls the index towards the palm too.
    squeeze: fist && !pressed(HAND_BUTTONS.pinch),
    a: hand === "left" && menu,
    b: false,
    sx: swipe,
    sy: 0,
  };
}

type Joints = Record<string, THREE.Object3D & { jointRadius?: number }>;

/** A tracked hand drawn as its joints, small soft balls, and read for a fist and a pinch. */
export class HandView {
  readonly mesh: THREE.InstancedMesh;
  fist = false;
  pinch = false;
  /** Joints tracked now. */
  joints = 0;
  /** Draw the joints as balls (until the hand's mesh has loaded, or if it can't). */
  balls = true;
  private readonly m = new THREE.Matrix4();
  private readonly p = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();

  constructor() {
    this.mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshLambertMaterial({ color: 0xe8c4a8 }), 25);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.count = 0;
  }

  /** Updates the balls from the hand's joints (as three.js keeps them for an XR hand); hides them with no joints. */
  update(space: THREE.Group | null): void {
    const joints = (space as (THREE.Group & { joints?: Joints }) | null)?.joints;
    const names = joints ? Object.keys(joints) : [];
    let n = 0;
    for (const name of names) {
      const j = joints![name];
      if (!j.visible || n >= 25) continue;
      j.matrix.decompose(this.p, this.q, this.s);
      this.s.setScalar(Math.max(0.004, (j.jointRadius ?? 0.008) * 0.9));
      this.mesh.setMatrixAt(n++, this.m.compose(this.p, this.q, this.s));
    }
    this.mesh.count = n;
    const tracked = !!space?.visible && n > 0;
    this.joints = tracked ? n : 0;
    this.mesh.visible = tracked && this.balls;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (!joints || !tracked) {
      this.fist = this.pinch = false;
      return;
    }
    const at = (name: string) => (joints[name]?.visible ? new THREE.Vector3().setFromMatrixPosition(joints[name].matrix) : null);
    const wrist = at("wrist");
    const tips = FIST_TIPS.map(at).filter((v): v is THREE.Vector3 => !!v);
    this.fist = fistNow(this.fist, wrist && tips.length === 3 ? tips.map((t) => t.distanceTo(wrist)) : []);
    const thumb = at("thumb-tip");
    const index = at("index-finger-tip");
    this.pinch = pinchNow(this.pinch, thumb && index ? thumb.distanceTo(index) : null);
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
