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
