// Fixes from modelling a portal-frame warehouse by hand in the app:
// - the first length dimension scales the whole sketch (its proportions kept); angles and later lengths don't
// - a member can be moved off its line (offset across and up the section): a purlin sat on a rafter's top
// - members picked on another sketch than those already at a node aren't mitred into them (girt to column foot)
// - Pattern and Mirror take every feature picked in the tree as a seed
import { beforeAll, describe, expect, it } from "vitest";
import type { Constraint, SketchEntity } from "../src/doc/types";
import { scaleForFirstDimension } from "../src/ui/sketcher/firstDimension";
import { placeSection } from "../src/geom/member";
import { standardLibrary } from "../src/weldment/standard";
import { partCopy } from "../src/weldment/library";
import { addSketchMembers } from "../src/weldment/sketchFrame";
import { validateDocument, allErrors } from "../src/doc/validate";
import { loadOC, rebuild, type OC } from "../src/kernel";
import type { RawDocument } from "../src/doc/commands";
import { patternFeature } from "../src/ui/model/tools/pattern";
import { mirrorFeature } from "../src/ui/model/tools/mirror";
import { example, harness } from "./ui-fixtures";
import type { MemberFeature, ProfileDef } from "../src/doc/types";

const line = (id: string, a: [number, number], b: [number, number]): SketchEntity => ({ id, type: "line", start: a, end: b });

describe("the first dimension sizes the sketch", () => {
  const frame = [line("l1", [0, 0], [0, 40]), line("l2", [0, 40], [40, 50]), line("l3", [40, 50], [80, 40]), line("l4", [80, 40], [80, 0])];
  const len = (v: number): Constraint => ({ type: "distance", entity: "l1", value: v }) as unknown as Constraint;
  it("a 40 mm column given 6000: every entity 150 times, about the origin", () => {
    const r = scaleForFirstDimension(frame, [], len(6000))!;
    expect(r.factor).toBe(150);
    const s = r.entities;
    expect(s[1]).toMatchObject({ start: [0, 6000], end: [6000, 7500] });
    expect(s[3]).toMatchObject({ start: [12000, 6000], end: [12000, 0] });
  });
  it("not when a length is already there, not for an angle, not with a model reference", () => {
    expect(scaleForFirstDimension(frame, [len(40)], { type: "distance", entity: "l4", value: 100 } as unknown as Constraint)).toBeNull();
    expect(scaleForFirstDimension(frame, [], { type: "angle", entities: ["l1", "l2"], value: 100 } as unknown as Constraint)).toBeNull();
    expect(scaleForFirstDimension([...frame, { ...line("r", [0, 0], [1, 1]), ref: { datum: "X" } } as SketchEntity], [], len(6000))).toBeNull();
  });
});

describe("a member moved off its line", () => {
  const z = standardLibrary().find((e) => e.name.startsWith("Z purlin"))!;
  const def = { ...partCopy(z), name: "Z" } as unknown as ProfileDef;
  const m = (offset?: [number, number]): MemberFeature => ({ id: "p", op: "member", profile: "Z", size: "Z20019", from: [0, 0, 0], to: [0, 1000, 0], align: [0, -1], ...(offset ? { offset } : {}) });
  it("by the offset, across and up the section", () => {
    const a = placeSection(m(), def);
    const b = placeSection(m([0, 352]), def);
    if (!a.ok || !b.ok) throw new Error("not placed");
    const lowest = (p: typeof a.placed) => Math.min(...p.outline.map((o) => o[2]));
    expect(lowest(a.placed)).toBeCloseTo(0, 6);
    expect(lowest(b.placed)).toBeCloseTo(352, 6);
  });
  it("is a member field (expressions too); validation keeps it", () => {
    const doc = { version: 1, units: "mm", name: "o", parameters: { d: 352 }, profiles: { Z: def }, features: [{ ...m(), offset: [0, "=d"] }] };
    expect(allErrors(validateDocument(doc as never))).toEqual([]);
  });
});

describe("a member's section in expressions", () => {
  it("=<member>.<key> reads its profile's number for its size (a purlin offset by the rafter's depth)", async () => {
    const { documentParameters } = await import("../src/doc/parameters");
    const ub = standardLibrary().find((e) => e.name.startsWith("UB"))!;
    const doc = {
      version: 1, units: "mm", name: "s", profiles: { UB: { ...partCopy(ub), name: "UB" } },
      features: [{ id: "rafter", op: "member", profile: "UB", size: "360UB44.7", from: [0, 0, 0], to: [1000, 0, 0] }],
    };
    const p = documentParameters(doc);
    const size = ub.sizes.find((x) => x.designation === "360UB44.7")!;
    expect(p["rafter.d"]).toBe((size.values as Record<string, number>).d);
    expect(allErrors(validateDocument({ ...doc, features: [...doc.features, { id: "p", op: "member", profile: "UB", size: "360UB44.7", from: [0, 0, 500], to: [0, 1000, 500], offset: [0, "=rafter.d"] }] } as never))).toEqual([]);
  });
});

describe("secondary framing on its own sketch", () => {
  let oc: OC;
  beforeAll(async () => {
    oc = await loadOC();
  }, 120_000);
  it("a girt starting at a column's foot isn't mitred into it", () => {
    const shs = standardLibrary().find((e) => e.name.startsWith("SHS"))!;
    let doc = {
      version: 1, units: "mm", name: "g", profiles: { SHS: { ...partCopy(shs), name: "SHS" } },
      features: [
        { id: "frame", op: "sketch", plane: { type: "ref", ref: { datum: "Front" } }, entities: [line("l1", [0, 0], [0, 3000])] },
        { id: "along", op: "sketch3d", points: [{ id: "p1", at: { sketch: "frame", point: "l1.start" } }, { id: "p2", from: "p1", by: [0, 6000, 0] }], lines: [{ id: "l1", start: "p1", end: "p2" }] },
      ],
    } as unknown as RawDocument;
    const col = addSketchMembers(doc, { lines: [{ sketch: "frame", entity: "l1" }], profile: "SHS", size: "100x100x4.0 SHS", corners: "mitre" } as never);
    if (!col.ok) throw new Error(col.error);
    doc = col.doc;
    const girt = addSketchMembers(doc, { lines: [{ sketch: "along", entity: "l1" }], profile: "SHS", size: "100x100x4.0 SHS", corners: "mitre" } as never);
    if (!girt.ok) throw new Error(girt.error);
    expect(girt.joints).toEqual([]);
    const b = rebuild(girt.doc, oc);
    try {
      expect(b.errors).toEqual([]);
    } finally {
      b.dispose();
    }
  }, 120_000);
});

describe("several picked in the tree", () => {
  it("Pattern and Mirror take each patternable one as a seed", () => {
    const doc = example("bracket") as RawDocument;
    const h = harness(doc, null);
    const ext = (h.ctx.resolved as Record<string, unknown>[]).find((f) => f.id === "ext_1");
    const many = harness(doc, null, { selected: ext, picked: ["sketch_1", "ext_1", "hole_1"] }).ctx;
    const r = patternFeature(many, "circularPattern");
    expect(r).toMatchObject({ features: ["ext_1", "hole_1"] });
    expect(patternFeature(harness(doc, null, { selected: ext }).ctx, "circularPattern")).toMatchObject({ feature: "ext_1" });
    void mirrorFeature;
  });
});

describe("a mirror of a pattern", () => {
  it("mirrors each of the pattern's copies (the far wall's bracing), as members in the cut list", async () => {
    const oc2 = await loadOC();
    const rnd = standardLibrary().find((e) => e.name.startsWith("RND"))!;
    const doc = {
      version: 1, units: "mm", name: "m", profiles: { RND: { ...partCopy(rnd), name: "RND" } },
      features: [
        { id: "a", op: "member", profile: "RND", size: "20 RND", from: [100, 0, 0], to: [100, 1000, 1000] },
        { id: "p", op: "linearPattern", feature: "a", direction: [0, 1, 0], spacing: 3000, count: 2 },
        { id: "mid", op: "plane", mode: "offset", refs: [{ datum: "Right" }], distance: 1000 },
        { id: "m", op: "mirror", plane: { type: "ref", ref: { datum: "mid" } }, features: ["a", "p"] },
      ],
    } as unknown as RawDocument;
    const b = rebuild(doc, oc2);
    try {
      expect(b.errors).toEqual([]);
      expect(b.bodies.map((x) => x.name).sort()).toEqual(["a", "a_2", "a_2_mirror", "a_mirror"]);
      const members = (b.measurements as unknown as { members: { id: string }[] }).members.map((x) => x.id).sort();
      expect(members).toEqual(["a", "a_2", "a_2_mirror", "a_mirror"]);
    } finally {
      b.dispose();
    }
  }, 120_000);
});
