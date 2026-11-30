// A bolted end plate in a mitre joint (a portal frame's knee): on the mitre plane, as thick as the joint's gap, the
// sections projected onto it plus a margin, with bolt holes; built through the real kernel, touching but not
// overlapping the members.
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { allErrors, validateDocument } from "../src/doc/validate";
import { loadOC, rebuild, type OC } from "../src/kernel";

const table = JSON.parse(readFileSync(new URL("../examples/table-frame.cocaide.json", import.meta.url), "utf8"));
let oc: OC;
beforeAll(async () => {
  oc = await loadOC();
});

/** A post up to K and a rafter from K at 10°, 50 × 50 SHS, mitred at K with a gap; an end plate in it. */
function knee(plate: Record<string, unknown>, gap = 12) {
  return {
    version: 1,
    units: "mm",
    name: "knee",
    profiles: structuredClone(table.profiles),
    nodes: { A: [0, 0, 0], K: [0, 0, 1000], E: [1000, 0, 1176.327] },
    features: [
      { id: "post", op: "member", profile: "SHS", size: "SHS 50x50x3", from: "A", to: "K" },
      { id: "rafter", op: "member", profile: "SHS", size: "SHS 50x50x3", from: "K", to: "E" },
      { id: "knee", op: "joint", node: "K", type: "mitre", members: ["post", "rafter"], gap },
      { id: "plate", op: "endPlate", joint: "knee", ...plate },
    ],
  };
}

function built(doc: unknown) {
  const b = rebuild(doc, oc);
  try {
    return { errors: b.errors, bodies: b.measurements?.bodies.map((x) => ({ name: x.name, volume: x.volume, holes: x.holeCount, solids: x.solids })) ?? [], interference: b.measurements?.interference ?? [] };
  } finally {
    b.dispose();
  }
}

describe("an end plate in a mitre joint", () => {
  it("is a plate as thick as the gap, past the sections by the margin, with its holes, touching the members", () => {
    const r = built(knee({ margin: 30, holes: { diameter: 14, gauge: 70, rows: [20, 90] } }));
    expect(r.errors).toEqual([]);
    const plate = r.bodies.find((b) => b.name === "plate")!;
    expect(plate.holes).toBe(4);
    // About (50 + 60) wide by (the 85° cut through 50 deep, ~70, + 60) tall, 12 thick, less four Ø14 holes.
    expect(plate.volume).toBeGreaterThan(110 * 120 * 12 - 4 * Math.PI * 49 * 12 - 4000);
    expect(plate.volume).toBeLessThan(110 * 140 * 12);
    expect(r.interference.filter((i) => (i.depth ?? 1) >= 0.01)).toEqual([]);
  });

  it("is repeated by a pattern with its frame, flush at the top with marginTop 0", () => {
    const d = knee({ margin: 20, marginTop: 0 });
    d.features[0] = { ...d.features[0] };
    d.features.push({ id: "frames", op: "linearPattern", features: ["post", "rafter", "plate"], direction: [0, 1, 0], spacing: 500, count: 3 } as never);
    const r = built(d);
    expect(r.errors).toEqual([]);
    expect(r.bodies.map((b) => b.name).filter((n) => n.startsWith("plate"))).toEqual(["plate", "plate_2", "plate_3"]);
    const flush = built(knee({ margin: 20, marginTop: 0 })).bodies.find((b) => b.name === "plate")!.volume;
    expect(flush).toBeLessThan(built(knee({ margin: 20 })).bodies.find((b) => b.name === "plate")!.volume);
  });

  it("as a pair: two plates half the gap each, same outline and holes, the same steel in all", () => {
    const one = built(knee({ margin: 30, holes: { diameter: 14, gauge: 70, rows: [20, 90] } }, 24)).bodies.find((b) => b.name === "plate")!;
    const r = built(knee({ margin: 30, pair: true, holes: { diameter: 14, gauge: 70, rows: [20, 90] } }, 24));
    expect(r.errors).toEqual([]);
    const pair = r.bodies.find((b) => b.name === "plate")!;
    expect(pair.volume).toBeCloseTo(one.volume, 0);
    expect(pair.holes).toBe(4);
    expect(pair.solids).toBe(2);
    expect(r.interference.filter((i) => (i.depth ?? 1) >= 0.01)).toEqual([]);
    expect(allErrors(validateDocument(knee({ margin: 10, pair: "yes" }))).join()).toMatch(/pair: must be true or false/);
  });

  it("asks for the joint's gap, a mitre, and holes on the plate", () => {
    expect(built(knee({ margin: 30 }, 0)).errors.join()).toMatch(/knee has no gap: set its gap to the plate's thickness/);
    expect(built(knee({ margin: 10, holes: { diameter: 14, gauge: 200, rows: [20] } })).errors.join()).toMatch(/holes\.gauge \(200\) puts the holes off the plate/);
    expect(allErrors(validateDocument({ ...knee({ margin: 10 }), features: [knee({}).features[0], { id: "plate", op: "endPlate", joint: "post", margin: 10 }] })).join()).toMatch(/joint: must be a mitre joint made before it/);
  });
});
