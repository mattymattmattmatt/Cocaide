// Component patterns: copies of components in a row or a grid, their numbers =expressions read against the
// document's parameters; the copies follow their originals, count in the BOM, and the assembly validates.
import { describe, expect, it } from "vitest";
import { expandPatterns, patternOffsets } from "../src/assembly/patterns";
import { validateAssembly } from "../src/doc/assembly";
import { Checker } from "../src/doc/validate";
import { assemblyBom } from "../src/assembly/bom";

const block = { version: 1, units: "mm", name: "cleat", features: [] };
const asm = (patterns: unknown[]) => ({ parts: { cleat: block }, components: [{ id: "cleat-1", part: "cleat", at: [100, 0, 50], rotation: [0, 0, 90] }], patterns });

describe("component patterns", () => {
  it("lays out a row and a grid, numbered as feature patterns are, from =expressions", () => {
    const offs = patternOffsets({ id: "p", components: ["cleat-1"], direction: [0, 1, 0], spacing: "=bay", count: "=bays+1", direction2: [1, 0, 0], spacing2: "=span", count2: 2 }, { bay: 6000, bays: 6, span: 24000 });
    if (typeof offs === "string") throw new Error(offs);
    expect(offs).toHaveLength(13);
    expect(offs[0]).toEqual({ n: 2, offset: [0, 6000, 0] });
    expect(offs.at(-1)).toEqual({ n: 14, offset: [24000, 36000, 0] });
    expect(patternOffsets({ id: "p", components: ["x"], direction: [0, 0, 0], spacing: 1, count: 2 }, {})).toMatch(/no length/);
    expect(patternOffsets({ id: "p", components: ["x"], direction: [1, 0, 0], spacing: "=nope", count: 2 }, {})).toMatch(/spacing/);
  });
  it("the copies are where the original is plus their offset, turned as it is, and never fixed", () => {
    const a = validateAssembly(asm([{ id: "p", components: ["cleat-1"], direction: ["=cos(pitch)", 0, "=sin(pitch)"], spacing: 1000, count: 3 }]), new Checker("document"))!;
    const { assembly, problems } = expandPatterns(a, { pitch: 0 });
    expect(problems).toEqual({});
    expect(assembly.components.map((k) => k.id)).toEqual(["cleat-1", "cleat-1-p2", "cleat-1-p3"]);
    expect(assembly.components[2]).toMatchObject({ at: [2100, 0, 50], rotation: [0, 0, 90], copyOf: { component: "cleat-1", pattern: "p" } });
  });
  it("validation: components must exist, numbers or =expressions; the BOM counts the copies", () => {
    const c = new Checker("document");
    validateAssembly(asm([{ id: "p", components: ["nope"], direction: [1, 0, 0], spacing: 1, count: 2 }]), c);
    expect(c.errors.join(" ")).toMatch(/patterns\[0\]\.components/);
    const doc = { version: 1, units: "mm", name: "shed", parameters: { n: 4 }, features: [], assembly: asm([{ id: "p", components: ["cleat-1"], direction: [1, 0, 0], spacing: 500, count: "=n" }]) };
    expect(assemblyBom(doc)!.items[0].quantity).toBe(4);
  });
});

describe("mate values as =expressions", () => {
  const two = (value: unknown) => ({
    parts: { cleat: block },
    components: [{ id: "a", part: "cleat", fixed: true }, { id: "b", part: "cleat" }],
    mates: [{ id: "distance_1", type: "distance", a: { component: "a", datum: "Right" }, b: { component: "b", datum: "Right" }, value }],
  });
  it("works the value out from the part's parameters and keeps what was written", async () => {
    const { writtenAssembly } = await import("../src/doc/assembly");
    const c = new Checker("document");
    const a = validateAssembly(two("=d/2"), c, { d: 359 })!;
    expect(c.errors).toEqual([]);
    expect(a.mates![0]).toMatchObject({ value: 179.5, expr: "=d/2" });
    // Written back as the expression; read again (as the tools do) it is the same.
    expect(writtenAssembly(a).mates![0]).not.toHaveProperty("expr");
    expect(writtenAssembly(a).mates![0].value).toBe("=d/2");
    const again = validateAssembly(a, new Checker("document"), { d: 400 })!;
    expect(again.mates![0]).toMatchObject({ value: 200, expr: "=d/2" });
  });
  it("an expression that doesn't work out is an error on the mate", () => {
    const c = new Checker("document");
    validateAssembly(two("=nope*2"), c, {});
    expect(c.errors.join()).toMatch(/mates\[0\]\.value/);
  });
});

describe("found detailing the warehouse", () => {
  it("a distance mate from a plane starts on the side the other thing is on", async () => {
    const { startingWay } = await import("../src/assembly/flip");
    const plane = { kind: "plane", normal: [1, 0, 0] as [number, number, number], point: [0, 0, 0] as [number, number, number] };
    expect(startingWay("distance", plane, { kind: "plane", normal: [1, 0, 0], point: [-24100, 0, 0] })).toEqual({ flip: true });
    expect(startingWay("distance", plane, { kind: "plane", normal: [1, 0, 0], point: [500, 0, 0] })).toEqual({});
    // The plane second: measured from it to the first.
    expect(startingWay("distance", { kind: "point", point: [0, 0, -5] }, { kind: "plane", normal: [0, 0, 1], point: [0, 0, 0] })).toEqual({ flip: true });
  });
  it("faces lying on each other (a sliver a hair thick) are touching, not interference", async () => {
    const { sortClashes } = await import("../src/assembly/features");
    const a = { components: [] } as never;
    const out = sortClashes(a, [
      { components: ["warehouse-1", "cleat-1"], volume: 4.02, depth: 0.0002 },
      { components: ["warehouse-1", "base-plate-1"], volume: 8219, depth: 9.5 },
      { components: ["x", "y"], volume: 0.001 },
    ], () => undefined);
    expect(out).toEqual([{ components: ["warehouse-1", "base-plate-1"], volume: 8219 }]);
  });
});

describe("mates to a part's nodes and datum features", () => {
  it("a cleat's origin on the frame's node B, its Top plane on the frame's plane_1", async () => {
    const { solveAssembly } = await import("../src/assembly/model");
    const raw = {
      parts: { cleat: block },
      components: [{ id: "frame-1", part: "self", fixed: true }, { id: "cleat-1", part: "cleat", at: [100, 100, 100] }],
      mates: [
        { id: "coincident1", type: "coincident", a: { component: "cleat-1", datum: "Origin" }, b: { component: "frame-1", node: "B" } },
      ],
    };
    const c = new Checker("document");
    const a = validateAssembly(raw, c)!;
    expect(c.errors).toEqual([]);
    const views = new Map<string, unknown>([
      ["self", { faces: [], edges: [], nodes: { B: [0, 0, 6000] }, datums: { plane_1: { kind: "plane", origin: [12000, 0, 0], normal: [1, 0, 0], xDir: [0, 1, 0] } } }],
      ["cleat", { faces: [], edges: [] }],
    ]);
    const s = solveAssembly(a, views as never);
    expect(s.mates.every((m) => m.ok)).toBe(true);
    const t = s.placements.get("cleat-1")!.t;
    expect(t.map((x) => Math.round(x * 1000) / 1000)).toEqual([0, 0, 6000]);
    // A datum feature of the part, and a node it doesn't have.
    const b = validateAssembly({ ...raw, mates: [{ id: "distance1", type: "distance", value: 50, aligned: true, a: { component: "cleat-1", datum: "Right" }, b: { component: "frame-1", datum: "plane_1" } }] }, new Checker("document"))!;
    const s2 = solveAssembly(b, views as never);
    expect(s2.mates[0].ok).toBe(true);
    expect(Math.round(s2.placements.get("cleat-1")!.t[0] * 1000) / 1000).toBe(11950);
    const bad = validateAssembly({ ...raw, mates: [{ ...raw.mates[0], b: { component: "frame-1", node: "Z9" } }] }, new Checker("document"))!;
    expect(solveAssembly(bad, views as never).mates[0].problem).toMatch(/no node "Z9" \(nodes: B\)/);
  });
});

describe("component mirrors", () => {
  const corners = (min: number[], max: number[]) => [0, 1, 2, 3, 4, 5, 6, 7].map((b) => [b & 1 ? max[0] : min[0], b & 2 ? max[1] : min[1], b & 4 ? max[2] : min[2]] as [number, number, number]);
  const key = (p: number[]) => p.map((x) => Math.round(x * 1000) / 1000 + 0).join(",");
  it("a girt cleat on the left wall mirrored about the building's middle lands where its mirror image is", async () => {
    const { mirrorPlacement } = await import("../src/assembly/patterns");
    const { placementOf, pointTo } = await import("../src/assembly/transform");
    // The cleat part: 120 × 10 × 150 (x 0..120, y −10..0, z 0..150); turned to sit on a girt web on the left wall.
    const box = corners([0, -10, 0], [120, 0, 150]);
    for (const k of [{ at: [0, -60, 400] as [number, number, number], rotation: [-90, 0, 90] as [number, number, number] }, { at: [66.08, -60, 6011.65] as [number, number, number], rotation: [-10, 0, 90] as [number, number, number] }]) {
      const placed = mirrorPlacement(k, [12000, 0, 0], [1, 0, 0], [60, -5, 75]);
      const image = new Set(box.map((c) => { const p = pointTo(placementOf(k), c); return key([24000 - p[0], p[1], p[2]]); }));
      const copy = new Set(box.map((c) => key(pointTo(placementOf(placed), c))));
      expect(copy).toEqual(image);
    }
  });
  it("copies the named components and their pattern copies; validated; counted in the BOM", () => {
    const raw = {
      parts: { cleat: block },
      components: [{ id: "cleat-1", part: "cleat", at: [100, 0, 0] }],
      patterns: [{ id: "p", components: ["cleat-1"], direction: [0, 1, 0], spacing: 1000, count: 3 }],
      mirrors: [{ id: "mirror_1", components: ["cleat-1"], plane: "Right", offset: "=span/2" }],
    };
    const c = new Checker("document");
    const a = validateAssembly(raw, c)!;
    expect(c.errors).toEqual([]);
    const { assembly, problems } = expandPatterns(a, { span: 2000 });
    expect(problems).toEqual({});
    expect(assembly.components.map((k) => k.id)).toEqual(["cleat-1", "cleat-1-p2", "cleat-1-p3", "cleat-1-m", "cleat-1-p2-m", "cleat-1-p3-m"]);
    // An empty part has its middle at its origin: straight across.
    expect(assembly.components[4]).toMatchObject({ at: [1900, 1000, 0], copyOf: { component: "cleat-1", pattern: "mirror_1" } });
    const bad = new Checker("document");
    validateAssembly({ ...raw, mirrors: [{ id: "m", components: ["nope"], plane: "Sideways" }] }, bad);
    expect(bad.errors.join()).toMatch(/mirrors\[0\]\.components/);
    const doc = { version: 1, units: "mm", name: "w", parameters: { span: 2000 }, features: [], assembly: raw };
    expect(assemblyBom(doc as never)!.items[0].quantity).toBe(6);
  });
});

describe("component positions as =expressions", () => {
  it("a cleat at =eave+67.1*sin(pitch), turned =-pitch: worked out, kept in the file, a number again once moved", async () => {
    const { writtenAssembly } = await import("../src/doc/assembly");
    const raw = { parts: { cleat: block }, components: [{ id: "cleat-1", part: "cleat", at: ["=67.1*cos(pitch)", -60, "=eave+67.1*sin(pitch)"], rotation: ["=-pitch", 0, 90], fixed: true }] };
    const c = new Checker("document");
    const a = validateAssembly(raw, c, { eave: 6000, pitch: 10 })!;
    expect(c.errors).toEqual([]);
    expect(a.components[0].at!.map((v) => Math.round(v * 100) / 100)).toEqual([66.08, -60, 6011.65]);
    expect(a.components[0].rotation).toEqual([-10, 0, 90]);
    expect(writtenAssembly(a).components[0]).toMatchObject({ at: ["=67.1*cos(pitch)", -60, "=eave+67.1*sin(pitch)"], rotation: ["=-pitch", 0, 90] });
    expect(writtenAssembly(a).components[0]).not.toHaveProperty("exprs");
    // A steeper roof: the same file, the cleat follows.
    expect(validateAssembly(writtenAssembly(a), new Checker("document"), { eave: 6000, pitch: 15 })!.components[0].rotation).toEqual([-15, 0, 90]);
    // Read again as the tools do (the expressions beside the values): the same.
    expect(validateAssembly(a, new Checker("document"), { eave: 6000, pitch: 10 })!.components[0].exprs?.at?.[2]?.e).toBe("=eave+67.1*sin(pitch)");
    // Moved to a number: written as that number.
    const moved = { ...a, components: [{ ...a.components[0], at: [70, -60, 6011.65] as [number, number, number] }] };
    expect((writtenAssembly(moved).components[0].at as unknown[])[0]).toBe(70);
    const bad = new Checker("document");
    validateAssembly({ ...raw, components: [{ id: "c", part: "cleat", at: ["=nope", 0, 0] }] }, bad, {});
    expect(bad.errors.join()).toMatch(/components\[0\]\.at\[0\]/);
  });
});

describe("opposite-hand mirrors", () => {
  it("each copy is its part reflected: the exact mirror image of any (handed) part, its own line in the parts list", async () => {
    const { placementOf, pointTo } = await import("../src/assembly/transform");
    const raw = {
      parts: { cleat: block },
      components: [{ id: "bracket-1", part: "cleat", at: [100, 20, 30], rotation: [0, 30, 45] }],
      mirrors: [{ id: "mirror_1", components: ["bracket-1"], plane: "Right", offset: 500, hand: "opposite" }],
    };
    const c = new Checker("document");
    const a = validateAssembly(raw, c)!;
    expect(c.errors).toEqual([]);
    const { assembly } = expandPatterns(a, {});
    const [orig, copy] = assembly.components;
    expect(copy).toMatchObject({ id: "bracket-1-m", reflect: expect.any(Number) });
    // Every point of the part, placed: the copy's is the original's reflected across x = 500.
    for (const p of [[0, 0, 0], [37, -5, 12], [-20, 40, 3]] as [number, number, number][]) {
      const o = pointTo(placementOf(orig), p);
      const m = pointTo(placementOf(copy), p);
      expect(m.map((v) => Math.round(v * 1e6) / 1e6)).toEqual([1000 - o[0], o[1], o[2]].map((v) => Math.round(v * 1e6) / 1e6));
    }
    const doc = { version: 1, units: "mm", name: "w", features: [], assembly: raw };
    const bom = assemblyBom(doc as never)!;
    expect(bom.items.map((r) => [r.description, r.quantity])).toEqual([["cleat", 1], ["cleat (opposite hand)", 1]]);
  });
});

describe("fasteners", () => {
  it("a fastener's overlap with a member is expected; two members overlapping still clash", async () => {
    const { sortClashes } = await import("../src/assembly/features");
    const bolt = { version: 1, units: "mm", name: "M12 bolt", properties: { fastener: true }, features: [] };
    const asm = { parts: { bolt, cleat: block }, components: [{ id: "frame-1", part: "self" }, { id: "bolt-1", part: "bolt" }, { id: "cleat-1", part: "cleat" }] } as never;
    const out = sortClashes(asm, [
      { components: ["frame-1", "bolt-1"], volume: 226, depth: 1.9 },
      { components: ["frame-1", "cleat-1"], volume: 500, depth: 3 },
    ], () => undefined);
    expect(out).toEqual([
      { components: ["frame-1", "bolt-1"], volume: 226, expected: "a fastener through a member whose hole isn't modelled" },
      { components: ["frame-1", "cleat-1"], volume: 500 },
    ]);
  });
  it("a part's properties may mark it a fastener (true or false only)", async () => {
    const { validateDocument, allErrors } = await import("../src/doc/validate");
    const part = (fastener: unknown) => ({ version: 1, units: "mm", name: "bolt", properties: { description: "M12 bolt", fastener }, features: [] });
    expect(allErrors(validateDocument(part(true)))).toEqual([]);
    expect(allErrors(validateDocument(part("yes"))).join(" ")).toMatch(/properties\.fastener: must be true or false/);
  });
});

describe("mirrors that turn the group as one", () => {
  it("keeps each bolt where it was on its cleat, pattern copies too, and validates the mode", async () => {
    const { placementOf, pointTo } = await import("../src/assembly/transform");
    const plate = { version: 1, units: "mm", name: "p", features: [] };
    const asm = {
      parts: { cleat: plate, bolt: plate },
      components: [
        { id: "cleat-3", part: "cleat", at: [0, -60, 400], rotation: [-90, 0, 90] },
        { id: "bolt-1", part: "bolt", at: [-30, 0, 410], rotation: [180, 0, 0] },
      ],
      patterns: [{ id: "row", components: ["cleat-3", "bolt-1"], direction: [0, 1, 0], spacing: 6000, count: 3 }],
      mirrors: [{ id: "m", components: ["cleat-3", "bolt-1"], plane: "Right", offset: 12000, hand: "together" }],
    };
    const ck = new Checker("document");
    const v = validateAssembly(asm, ck, {})!;
    expect(ck.errors).toEqual([]);
    expect(v.mirrors![0].hand).toBe("together");
    const full = expandPatterns(v, {}, (p) => (p === "cleat" ? [60, -5, 75] : [0, 0, 20])).assembly;
    const at = (id: string) => full.components.find((k) => k.id === id)!;
    // A point of the bolt seen from its cleat, before and after.
    const rel = (c: string, b: string) => {
      const pc = placementOf(at(c)), pb = placementOf(at(b));
      const w = pointTo(pb, [1, 2, 3]).map((x, i) => x - pc.t[i]);
      return [0, 1, 2].map((j) => pc.R[0][j] * w[0] + pc.R[1][j] * w[1] + pc.R[2][j] * w[2]);
    };
    const mirrored = full.components.filter((k) => k.copyOf?.pattern === "m");
    expect(mirrored).toHaveLength(6);
    for (const [c, b] of [["cleat-3", "bolt-1"], ["cleat-3-p2", "bolt-1-p2"], ["cleat-3-p3", "bolt-1-p3"]]) {
      const cm = at(`${c}-m`), bm = at(`${b}-m`);
      rel(cm.id, bm.id).forEach((x, i) => expect(x).toBeCloseTo(rel(c, b)[i], 6));
      // The cleat's middle lands on its mirror image's: x about 12000, same y and z.
      const mid = pointTo(placementOf(at(c)), [60, -5, 75]), mm = pointTo(placementOf(cm), [60, -5, 75]);
      expect(mm[0]).toBeCloseTo(24000 - mid[0], 6);
      expect(mm[1]).toBeCloseTo(mid[1], 6);
      expect(mm[2]).toBeCloseTo(mid[2], 6);
    }
    expect(new Checker("document").errors).toEqual([]);
    const bad = new Checker("document");
    validateAssembly({ ...asm, mirrors: [{ ...asm.mirrors[0], hand: "sideways" }] }, bad, {});
    expect(bad.errors.join(" ")).toMatch(/must be "opposite" or "together"/);
  });
});
