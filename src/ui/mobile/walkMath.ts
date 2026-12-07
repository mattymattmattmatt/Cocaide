// The phone walkthrough's arithmetic, apart from drawing: the phone's
// orientation (the browser's deviceorientation angles) as a camera's turn in
// the model (Z up), which way is "ahead" to walk, sliding along a wall instead
// of stopping dead at it, and how fast you walk while a finger is held. Pure.

import * as THREE from "three";

const rad = Math.PI / 180;
const Q_TO_ZUP = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
const Q_BACK = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5));

/**
 * The camera's turn for a phone held this way: `alpha`, `beta`, `gamma` the deviceorientation angles (degrees), `screen`
 * the screen's turn (screen.orientation.angle, degrees), `yaw` a turn about the vertical added on top (degrees,
 * counter-clockwise seen from above). Held upright facing the alpha's zero, the camera looks along +Y.
 */
export function deviceQuaternion(alpha: number, beta: number, gamma: number, screen: number, yaw = 0): THREE.Quaternion {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(beta * rad, alpha * rad, -gamma * rad, "YXZ"));
  q.multiply(Q_BACK);
  q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -screen * rad));
  return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), yaw * rad).multiply(Q_TO_ZUP).multiply(q);
}

/** A camera's turn from a heading (degrees counter-clockwise from +X) and a pitch (degrees, up positive), Z up. */
export function headingQuaternion(heading: number, pitch: number): THREE.Quaternion {
  const h = heading * rad;
  const p = pitch * rad;
  const fwd = new THREE.Vector3(Math.cos(h) * Math.cos(p), Math.sin(h) * Math.cos(p), Math.sin(p));
  const m = new THREE.Matrix4().lookAt(new THREE.Vector3(), fwd, new THREE.Vector3(0, 0, 1));
  return new THREE.Quaternion().setFromRotationMatrix(m);
}

/**
 * Which way is ahead on the floor for a camera turned `q` (unit, level): where it looks, flattened; looking almost
 * straight down (at your feet), the way the top of the screen points.
 */
export function aheadOf(q: THREE.Quaternion): THREE.Vector3 {
  const f = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
  const flat = new THREE.Vector3(f.x, f.y, 0);
  if (flat.length() > 0.25) return flat.normalize();
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
  const u = new THREE.Vector3(up.x, up.y, 0).multiplyScalar(f.z < 0 ? 1 : -1);
  return u.length() > 1e-6 ? u.normalize() : new THREE.Vector3(1, 0, 0);
}

/** The heading (degrees counter-clockwise from +X, -180–180) a camera turned `q` faces on the floor. */
export function headingOf(q: THREE.Quaternion): number {
  const a = aheadOf(q);
  return Math.atan2(a.y, a.x) / rad;
}

/** A step `d` (level) against a wall whose face points `n`: what is left of it along the wall (none into it). */
export function slide(d: THREE.Vector3, n: THREE.Vector3): THREE.Vector3 {
  const wall = new THREE.Vector3(n.x, n.y, 0);
  if (wall.lengthSq() < 1e-9) return d.clone();
  wall.normalize();
  const into = d.dot(wall);
  return into < 0 ? d.clone().addScaledVector(wall, -into) : d.clone();
}

/** Walking speed (mm/s) a finger held `held` seconds gives: easing up to a walk over 0.6 s. */
export const WALK_SPEED = 1400;
export function walkSpeed(held: number): number {
  const k = Math.max(0, Math.min(1, held / 0.6));
  return WALK_SPEED * k * k * (3 - 2 * k);
}
