// Bolts through a component's holes: the hole followed through the holes it
// lines up with for the grip, a bolt that clears it, long enough, placed head
// first into the stack, its part made once, and the bolts carried by the
// component's patterns.

import { beforeAll, describe, expect, it } from "vitest";
import { runAssemblyTool } from "../src/assembly/tools";
import {
  boltFor,
  boltHoles,
  boltLength,
  boltPart,
  BOLT_SPECS,
} from "../src/assembly/bolts";
import type { PartTopology } from "../src/assembly/resolve";
import {
  placementOf,
  pointTo,
  apply,
  type Mat3,
} from "../src/assembly/transform";
import { validateAssembly } from "../src/doc/assembly";
import type { Assembly } from "../src/doc/types";
import { Checker } from "../src/doc/validate";
import { getOC, loadOC, rebuild } from "../src/kernel";
import { assemblyMaterialAlong } from "../src/kernel/assembly";
import { scoped } from "../src/kernel/oc";
import { describeEdges, describeFaces } from "../src/kernel/topology";

/** A 100 × 60 plate `t` thick (Z = 0 up to t) with two Ø22 holes 50 apart. */
const plate = (t: number) => ({
  version: 1,
  units: "mm",
  name: `plate ${t}`,
  parameters: {},
  features: [
    {
      id: "sketch_1",
      op: "sketch",
      plane: "Top",
      entities: [
        { id: "l1", type: "line", start: [-50, -30], end: [50, -30] },
        { id: "l2", type: "line", start: [50, -30], end: [50, 30] },
        { id: "l3", type: "line", start: [50, 30], end: [-50, 30] },
        { id: "l4", type: "line", start: [-50, 30], end: [-50, -30] },
        { id: "c1", type: "circle", center: [-25, 0], radius: 11 },
        { id: "c2", type: "circle", center: [25, 0], radius: 11 },
      ],
      constraints: [],
    },
    {
      id: "extrude_1",
      op: "extrude",
      sketch: "sketch_1",
      distance: t,
      direction: [0, 0, 1],
    },
  ],
});

/** The same plate, 6 thick, with no holes: a web nobody drilled. */
const blank = {
  ...plate(6),
  name: "blank",
  features: [
    {
      ...plate(6).features[0],
      entities: plate(6).features[0].entities!.slice(0, 4),
    },
    plate(6).features[1],
  ],
};

/** A Ø20 rod 40 long up through the left hole. */
const rod = {
  version: 1,
  units: "mm",
  name: "rod",
  parameters: {},
  features: [
    {
      id: "sketch_1",
      op: "sketch",
      plane: "Top",
      entities: [{ id: "c1", type: "circle", center: [-25, 0], radius: 10 }],
      constraints: [],
    },
    {
      id: "extrude_1",
      op: "extrude",
      sketch: "sketch_1",
      distance: 40,
      direction: [0, 0, 1],
    },
  ],
};

const topo = new Map<string, PartTopology>();
function build(key: string, part: Record<string, unknown>) {
  const r = rebuild(part, getOC());
  try {
    expect(r.errors).toEqual([]);
    const solid = r.solid!;
    topo.set(
      key,
      scoped((s) => {
        const f = describeFaces(getOC(), s, solid);
        return {
          faces: f.infos,
          edges: describeEdges(getOC(), s, solid, f.faces).infos,
        };
      }),
    );
  } finally {
    r.dispose();
  }
}

beforeAll(async () => {
  await loadOC();
  build("self", plate(12));
  build("thin", plate(8));
  build("blank", blank);
  build("rod", rod);
}, 60_000);

const doc = (asm: Assembly) => ({ ...plate(12), assembly: asm });

describe("bolt sizes", () => {
  it("picks the bolt a hole clears and a stock length for the grip", () => {
    expect(boltFor(22)?.d).toBe(20);
    expect(boltFor(18)?.d).toBe(16);
    expect(boltFor(13)?.d).toBe(12);
    expect(boltFor(14)?.d).toBe(12);
    expect(boltFor(6.6)?.d).toBe(6);
    expect(boltFor(4)).toBeNull();
    const m20 = BOLT_SPECS.find((b) => b.d === 20)!;
    expect(boltLength(m20, 20)).toBe(50); // 20 + 3 + 18 + 5 = 46
    expect(boltLength(m20, 40)).toBe(70);
    expect(boltLength(m20, 400)).toBeNull();
  });

  it("makes a fastener part that builds: head, shank, washer and nut", () => {
    const m12 = BOLT_SPECS.find((b) => b.d === 12)!;
    const part = boltPart(m12, 40, 20);
    expect((part.properties as Record<string, unknown>).fastener).toBe(true);
    const r = rebuild(part, getOC());
    try {
      expect(r.errors).toEqual([]);
      expect(r.solid).toBeTruthy();
    } finally {
      r.dispose();
    }
  });
});

describe("bolting a component's holes", () => {
  // A 12 plate on the XY plane, an 8 plate on top of it (Z 12 to 20), holes lined up.
  const asm: Assembly = {
    components: [
      { id: "base", part: "self", fixed: true },
      { id: "cover", part: "thin", at: [0, 0, 12] },
    ],
    parts: { thin: plate(8) },
  };

  it("puts a bolt through both plates, head on the picked one", async () => {
    const plan = await boltHoles(doc(asm), asm, "cover", (p) => topo.get(p));
    if (typeof plan === "string") throw new Error(plan);
    expect(plan.added).toHaveLength(2);
    expect(plan.added[0].size).toBe("M20x50");
    expect(plan.added[0].grip).toBeCloseTo(20, 6);
    expect(plan.added[0].through).toEqual(["cover", "base"]);
    // One part for both, a fastener.
    expect(new Set(plan.added.map((a) => a.part)).size).toBe(1);
    const bolts = plan.next.components.filter(
      (k) => k.part === plan.added[0].part,
    );
    for (const b of bolts) {
      const P = placementOf(b);
      // Head on the cover's top face, pointing down into the stack.
      expect(P.t[2]).toBeCloseTo(20, 6);
      expect(Math.abs(P.t[0])).toBeCloseTo(25, 6);
      const z = apply(P.R as Mat3, [0, 0, 1]);
      expect(z[2]).toBeCloseTo(-1, 6);
      // The nut ends up under the base.
      expect(pointTo(P, [0, 0, 20])[2]).toBeCloseTo(0, 6);
    }
    const c = new Checker("assembly");
    validateAssembly(plan.next, c, {});
    expect(c.errors).toEqual([]);
  });

  it("puts the head on the far side when asked", async () => {
    const plan = await boltHoles(doc(asm), asm, "cover", (p) => topo.get(p), {
      head: "far",
    });
    if (typeof plan === "string") throw new Error(plan);
    const b = plan.next.components.find((k) => k.id === plan.added[0].id)!;
    expect(placementOf(b).t[2]).toBeCloseTo(0, 6);
    expect(apply(placementOf(b).R as Mat3, [0, 0, 1])[2]).toBeCloseTo(1, 6);
  });

  it("leaves holes that have a bolt alone, and a forced size that won't fit", async () => {
    const plan = await boltHoles(doc(asm), asm, "cover", (p) => topo.get(p));
    if (typeof plan === "string") throw new Error(plan);
    const again = await boltHoles(
      doc(plan.next),
      plan.next,
      "base",
      (p) =>
        topo.get(p) ??
        (p.startsWith("bolt-") ? { faces: [], edges: [] } : undefined),
    );
    expect(typeof again).toBe("string");
    expect(again).toMatch(/is in it already/);
    expect(
      await boltHoles(doc(asm), asm, "cover", (p) => topo.get(p), { size: 24 }),
    ).toMatch(/doesn't go through/);
  });

  it("adds the bolts to the component's patterns (a pattern copy stands for its original)", async () => {
    const withPattern: Assembly = {
      ...asm,
      patterns: [
        {
          id: "pattern_1",
          components: ["cover"],
          direction: [0, 1, 0],
          spacing: 100,
          count: 3,
        },
      ],
    };
    const plan = await boltHoles(
      doc(withPattern),
      withPattern,
      "cover-p2",
      (p) => topo.get(p),
    );
    if (typeof plan === "string") throw new Error(plan);
    expect(plan.added[0].grip).toBeCloseTo(20, 6);
    expect(plan.next.patterns![0].components).toEqual([
      "cover",
      ...plan.added.map((a) => a.id),
    ]);
  });

  it("follows the axis through material with no hole: the grip takes it in and names it", async () => {
    const withWeb: Assembly = {
      ...asm,
      components: [
        ...asm.components,
        { id: "web", part: "blank", at: [0, 0, -6] },
      ],
      parts: { thin: plate(8), blank },
    };
    const parts = { self: plate(12), thin: plate(8), blank };
    const plan = await boltHoles(
      doc(withWeb),
      withWeb,
      "cover",
      (p) => topo.get(p),
      {},
      async (components, lines) =>
        scoped((s) =>
          assemblyMaterialAlong(
            getOC(),
            s,
            parts,
            components.map((k) => ({
              id: k.id,
              part: k.part,
              ...placementOf(k),
            })),
            lines,
          ),
        ),
    );
    if (typeof plan === "string") throw new Error(plan);
    expect(plan.added[0].grip).toBeCloseTo(26, 6);
    expect(plan.added[0].noHole).toEqual(["web"]);
    expect(plan.added[0].size).toBe("M20x55"); // 26 + 3 + 18 + 5 = 52
    const b = plan.next.components.find((k) => k.id === plan.added[0].id)!;
    expect(placementOf(b).t[2]).toBeCloseTo(20, 6);
  });

  it("leaves a hole something already runs through (a rod)", async () => {
    const withRod: Assembly = {
      ...asm,
      components: [
        ...asm.components,
        { id: "rod", part: "rod", at: [0, 0, -10] },
      ],
      parts: { thin: plate(8), rod },
    };
    const parts = { self: plate(12), thin: plate(8), rod };
    const plan = await boltHoles(
      doc(withRod),
      withRod,
      "cover",
      (p) => topo.get(p),
      {},
      async (components, lines) =>
        scoped((s) =>
          assemblyMaterialAlong(
            getOC(),
            s,
            parts,
            components.map((k) => ({
              id: k.id,
              part: k.part,
              ...placementOf(k),
            })),
            lines,
          ),
        ),
    );
    if (typeof plan === "string") throw new Error(plan);
    expect(plan.added).toHaveLength(1);
    expect(plan.skipped).toHaveLength(1);
    expect(plan.skipped[0]).toMatch(/rod is in it already/);
  });
});

describe("the boltHoles tool", () => {
  it("bolts a component's holes and says the grip came from the holes alone where the host can't follow the axes", async () => {
    const asm: Assembly = {
      components: [
        { id: "base", part: "self", fixed: true },
        { id: "cover", part: "thin", at: [0, 0, 12] },
      ],
      parts: { thin: plate(8) },
    };
    const env = {
      doc: doc(asm) as never,
      examples: {},
      topology: async (part: Record<string, unknown>) => topo.get(part.name === "plate 8" ? "thin" : "self") ?? "not built",
    };
    const out = await runAssemblyTool("boltHoles", { id: "cover", head: "far" }, env);
    if (!out.ok) throw new Error(out.error);
    expect(out.command?.type).toBe("setAssembly");
    expect((out.result.bolts as { size: string }[]).map((b) => b.size)).toEqual(["M20x50", "M20x50"]);
    expect(out.result.note).toMatch(/holes alone/);
  });
});

