import { describe, expect, it } from "vitest";
import { aoAt, aoDistance, buildAoField } from "../src/geom/aoField";

/** Boxes as one mesh, each face wound outward. */
function boxes(list: [number[], number[]][]) {
  const pos: number[] = [];
  const idx: number[] = [];
  for (const [a, b] of list) {
    const o = pos.length / 3;
    for (let k = 0; k < 8; k++) pos.push(k & 1 ? b[0] : a[0], k & 2 ? b[1] : a[1], k & 4 ? b[2] : a[2]);
    // Corners: bit 0 x, bit 1 y, bit 2 z. Each face's quad, counter-clockwise seen from outside.
    const quads = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]];
    for (const [p, q, r, s] of quads) idx.push(o + p, o + q, o + r, o + p, o + r, o + s);
  }
  return { pos: new Float32Array(pos), idx: new Uint32Array(idx) };
}

describe("the occlusion field for VR's soft shading", () => {
  const room = boxes([
    [[0, 0, 0], [6000, 6000, 100]], // the slab
    [[0, 5850, 100], [6000, 6000, 2700]], // a wall along the back
    [[0, 0, 100], [150, 6000, 2700]], // a wall down the side: a corner with the back one
    [[2000, 2000, 100], [3000, 3000, 900]], // a block standing on the slab
  ]);
  const f = buildAoField(room.pos, room.idx, { radius: 600 })!;
  const ao = (p: number[], n: number[]) => aoAt(f, p, n, 0);

  it("reads open floor, a wall's middle and a block's top as lit", () => {
    expect(f.cell).toBeCloseTo(150);
    // Distances to the real surfaces, not to cells: 400 mm up from the slab, 300 mm out from the back wall.
    expect(aoDistance(f, [4000, 2000, 500])).toBeCloseTo(400, -1.5);
    expect(aoDistance(f, [4000, 5550, 1500])).toBeCloseTo(300, -1.5);
    expect(ao([4500, 1500, 100], [0, 0, 1])).toBeGreaterThan(0.97);
    expect(ao([3000, 5850, 1800], [0, -1, 0])).toBeGreaterThan(0.97);
    expect(ao([2500, 2500, 900], [0, 0, 1])).toBeGreaterThan(0.97);
    // The ground outside, away from the building.
    expect(ao([7500, 3000, 0], [0, 0, 1])).toBeGreaterThan(0.97);
  });

  it("darkens where the floor meets a wall, more in the corner, and round the block's foot", () => {
    const foot = ao([3000, 5800, 100], [0, 0, 1]);
    const corner = ao([200, 5800, 100], [0, 0, 1]);
    const block = ao([3050, 2500, 100], [0, 0, 1]);
    expect(foot).toBeLessThan(0.7);
    expect(corner).toBeLessThanOrEqual(foot + 0.01);
    expect(block).toBeLessThan(0.75);
    // A thin wall counts as much as a thick one; the block's side darkens a little towards the floor.
    expect(ao([2500, 2000, 500], [0, -1, 0])).toBeLessThan(0.98);
    // Fading out a reach away.
    expect(ao([3000, 4900, 100], [0, 0, 1])).toBeGreaterThan(foot);
    // Up the wall, where two walls meet.
    expect(ao([200, 5800, 1500], [1, 0, 0])).toBeLessThan(0.7);
  });

  it("sizes itself: fewer, bigger cells for a big model; a reach to fit a small part", () => {
    const big = buildAoField(room.pos, room.idx, { radius: 600, maxCells: 20_000 })!;
    expect(big.dims[0] * big.dims[1] * big.dims[2]).toBeLessThanOrEqual(20_000);
    expect(big.cell).toBeGreaterThan(200);
    const part = boxes([[[0, 0, 0], [60, 40, 30]]]);
    const pf = buildAoField(part.pos, part.idx)!;
    expect(pf.radius).toBeCloseTo(10);
    // The part's top, with nothing above it, is lit; its foot on the ground is shaded.
    expect(aoAt(pf, [30, 20, 30], [0, 0, 1], 0)).toBeGreaterThan(0.97);
    expect(aoAt(pf, [62, 20, 0], [0, 0, 1], 0)).toBeLessThan(0.75);
    expect(buildAoField(new Float32Array(9), new Uint32Array([0, 0, 0]))).toBeNull();
  });

  it("builds a house-sized field quickly", () => {
    const house = boxes(Array.from({ length: 40 }, (_, i) => [[(i % 8) * 2500, Math.floor(i / 8) * 3000, 0], [(i % 8) * 2500 + 150, Math.floor(i / 8) * 3000 + 2800, 2700]] as [number[], number[]]));
    const t = performance.now();
    const h = buildAoField(house.pos, house.idx, { radius: 600 })!;
    const ms = performance.now() - t;
    expect(h.data.length).toBeGreaterThan(100_000);
    expect(ms).toBeLessThan(3000);
    console.log(`house field ${h.dims.join("×")} in ${Math.round(ms)} ms`);
  });
});
