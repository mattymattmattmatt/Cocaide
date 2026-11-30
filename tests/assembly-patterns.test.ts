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
