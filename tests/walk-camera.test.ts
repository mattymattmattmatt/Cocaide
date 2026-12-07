// The VR camera's lens and frame arithmetic, and the phone walk's: the phone's
// orientation as a turn in the model, which way is ahead, sliding along walls,
// the walking pace; and photo file names.

import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { lensFov, lensText, shotSize, uprightShift } from "../src/ui/vr/vrCamera";
import { aheadOf, deviceQuaternion, headingOf, headingQuaternion, slide, walkSpeed, WALK_SPEED } from "../src/ui/mobile/walkMath";
import { photoFileName } from "../src/ui/photos/store";

const looks = (q: THREE.Quaternion) => new THREE.Vector3(0, 0, -1).applyQuaternion(q);

describe("the VR camera's lens", () => {
  it("gives a full-frame lens's field of view on each frame shape", () => {
    // 3:2 is the full frame: 24 mm tall. A 24 mm lens: 53.1° tall; 50 mm: 27°.
    expect(lensFov(24, "3:2")).toBeCloseTo(53.13, 1);
    expect(lensFov(50, "3:2")).toBeCloseTo(26.99, 1);
    // Portrait: the long side (36 mm) is the height.
    expect(lensFov(24, "4:5")).toBeCloseTo(73.74, 1);
    // Square: 36 by 36.
    expect(lensFov(36, "1:1")).toBeCloseTo(53.13, 1);
    expect(lensFov(16, "16:9")).toBeGreaterThan(lensFov(24, "16:9"));
  });
  it("shifts the frame instead of tilting it, upright, within one half-frame", () => {
    const fov = lensFov(24, "3:2");
    expect(uprightShift(0, fov)).toBe(0);
    expect(uprightShift(10, fov)).toBeCloseTo(Math.tan((10 * Math.PI) / 180) / Math.tan(((fov / 2) * Math.PI) / 180), 6);
    expect(uprightShift(-10, fov)).toBeLessThan(0);
    expect(uprightShift(80, fov)).toBe(1);
    expect(uprightShift(-80, fov)).toBe(-1);
  });
  it("makes the photo 2400 px on its long side, and says how it was taken", () => {
    expect(shotSize("3:2")).toEqual({ width: 2400, height: 1600 });
    expect(shotSize("16:9")).toEqual({ width: 2400, height: 1350 });
    expect(shotSize("1:1")).toEqual({ width: 2400, height: 2400 });
    expect(shotSize("4:5")).toEqual({ width: 1920, height: 2400 });
    expect(lensText(23.6, "3:2", "upright")).toBe("24 mm · 3:2 · upright");
    expect(lensText(50, "1:1", "free")).toBe("50 mm · Square");
  });
});

describe("the phone walk", () => {
  it("turns the phone's orientation into the camera's: held upright facing alpha's zero, looking along +Y, the yaw turning it", () => {
    const q = deviceQuaternion(0, 90, 0, 0);
    const f = looks(q);
    expect(f.x).toBeCloseTo(0, 6);
    expect(f.y).toBeCloseTo(1, 6);
    expect(f.z).toBeCloseTo(0, 6);
    // The screen's top points up.
    expect(new THREE.Vector3(0, 1, 0).applyQuaternion(q).z).toBeCloseTo(1, 6);
    // Turned left (alpha up) 90°: looking along -X; a yaw of -90 brings it back to +Y.
    expect(looks(deviceQuaternion(90, 90, 0, 0)).x).toBeCloseTo(-1, 6);
    expect(looks(deviceQuaternion(90, 90, 0, 0, -90)).y).toBeCloseTo(1, 6);
    // Tipped back (beta past 90): looking up.
    expect(looks(deviceQuaternion(0, 120, 0, 0)).z).toBeCloseTo(0.5, 6);
    // Flat on a table, screen up: looking down.
    expect(looks(deviceQuaternion(0, 0, 0, 0)).z).toBeCloseTo(-1, 6);
    // Held sideways (landscape, the screen turned 90°): still looking ahead with the phone upright.
    const side = deviceQuaternion(0, 0, -90, 90);
    expect(looks(side).z).toBeCloseTo(0, 6);
    expect(new THREE.Vector3(0, 1, 0).applyQuaternion(side).z).toBeCloseTo(1, 6);
  });
  it("walks the way you look, flattened, and the way the screen's top points when looking at your feet", () => {
    const q = headingQuaternion(30, 20);
    expect(headingOf(q)).toBeCloseTo(30, 6);
    expect(looks(q).z).toBeCloseTo(Math.sin((20 * Math.PI) / 180), 6);
    const a = aheadOf(q);
    expect(a.z).toBe(0);
    expect(a.length()).toBeCloseTo(1, 6);
    // Phone flat, looking straight down, its top towards +Y: ahead is +Y.
    const down = aheadOf(deviceQuaternion(0, 0, 0, 0));
    expect(down.y).toBeCloseTo(1, 6);
  });
  it("slides along a wall instead of into it, and leaves a step away from it alone", () => {
    const along = slide(new THREE.Vector3(100, -100, 0), new THREE.Vector3(0, 1, 0));
    expect(along.toArray()).toEqual([100, 0, 0]);
    const away = slide(new THREE.Vector3(0, 50, 0), new THREE.Vector3(0, 1, 0));
    expect(away.toArray()).toEqual([0, 50, 0]);
    // Straight into it: nothing left.
    expect(slide(new THREE.Vector3(0, -80, 0), new THREE.Vector3(0, 1, 0)).length()).toBeCloseTo(0, 9);
  });
  it("eases up to a walking pace over 0.6 s", () => {
    expect(walkSpeed(0)).toBe(0);
    expect(walkSpeed(0.3)).toBeCloseTo(WALK_SPEED / 2, 6);
    expect(walkSpeed(0.6)).toBe(WALK_SPEED);
    expect(walkSpeed(5)).toBe(WALK_SPEED);
  });
});

describe("photo file names", () => {
  it("names a photo for its project and when it was taken", () => {
    expect(photoFileName({ project: "Shed.cocaide.json", taken: "2026-12-07T14:05:09.123Z" })).toBe("Shed 2026-12-07 14-05-09.jpg");
    expect(photoFileName({ project: "a/b:c", taken: "2026-01-02T03:04:05Z" })).toBe("a b c 2026-01-02 03-04-05.jpg");
    expect(photoFileName({ project: "", taken: "2026-01-02T03:04:05Z" })).toBe("Cocaide 2026-01-02 03-04-05.jpg");
  });
});
