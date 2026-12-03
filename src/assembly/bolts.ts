// Bolts through a component's holes, worked out from the parts' holes: each
// hole of the component is followed along its axis through the holes of the
// components it lines up with (a cleat's hole, the web's hole behind it; an
// end plate's, the other plate's), and the run of holes that touch end to end
// is what the bolt clamps (its grip). Where the kernel can, the axis is then
// followed through the material too: a layer touching the stack where nothing
// has a hole (a web never drilled) joins the grip and is named, and a hole
// something already runs through (a rod) is left alone. A bolt of the size
// the hole clears (M5 to M24), long enough for the grip, a washer, the nut
// and a couple of threads past it, goes through each, head on this
// component's side (or the far side), as a fastener part: hex head, shank,
// washer and nut.

import { nextComponentId, SELF } from "../doc/assembly";
import { documentParameters } from "../doc/parameters";
import type { Assembly, AssemblyComponent, Vec3 } from "../doc/types";
import { findHoles } from "../kernel/measure";
import { partBox } from "./model";
import { expandPatterns } from "./patterns";
import type { PartTopology } from "./resolve";
import { apply, placementOf, pointTo, toEuler, type Mat3 } from "./transform";

type Raw = Record<string, unknown>;

/** ISO metric hex bolt, nut and washer: across flats, head height, nut height, washer thickness and outside diameter, pitch. */
export interface BoltSpec {
  d: number;
  af: number;
  head: number;
  nut: number;
  washer: number;
  washerOD: number;
  pitch: number;
}

export const BOLT_SPECS: BoltSpec[] = [
  { d: 5, af: 8, head: 3.5, nut: 4.7, washer: 1, washerOD: 10, pitch: 0.8 },
  { d: 6, af: 10, head: 4, nut: 5.2, washer: 1.6, washerOD: 12, pitch: 1 },
  { d: 8, af: 13, head: 5.3, nut: 6.8, washer: 1.6, washerOD: 16, pitch: 1.25 },
  { d: 10, af: 16, head: 6.4, nut: 8.4, washer: 2, washerOD: 20, pitch: 1.5 },
  {
    d: 12,
    af: 18,
    head: 7.5,
    nut: 10.8,
    washer: 2.5,
    washerOD: 24,
    pitch: 1.75,
  },
  { d: 16, af: 24, head: 10, nut: 14.8, washer: 3, washerOD: 30, pitch: 2 },
  { d: 20, af: 30, head: 12.5, nut: 18, washer: 3, washerOD: 37, pitch: 2.5 },
  { d: 24, af: 36, head: 15, nut: 21.5, washer: 4, washerOD: 44, pitch: 3 },
];

/** Stock bolt lengths (mm). */
export const BOLT_LENGTHS = [
  16, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 90, 100, 110, 120,
  130, 140, 150, 160, 180, 200, 220, 240, 260, 280, 300,
];

/** The bolt a hole of this diameter clears: the largest whose shank is 0.4 to 3 mm under it (fine to coarse clearance, ISO 273 and structural); null for none. */
export function boltFor(holeDiameter: number): BoltSpec | null {
  const fits = BOLT_SPECS.filter(
    (b) => holeDiameter >= b.d + 0.4 - 1e-6 && holeDiameter <= b.d + 3 + 1e-6,
  );
  return fits.length ? fits[fits.length - 1] : null;
}

/** The shortest stock length that clamps `grip` with a washer and nut and two threads showing past the nut; null if none is long enough. */
export function boltLength(spec: BoltSpec, grip: number): number | null {
  const need = grip + spec.washer + spec.nut + 2 * spec.pitch;
  return BOLT_LENGTHS.find((l) => l >= need - 1e-6) ?? null;
}

const r3 = (x: number) => Math.round(x * 1000) / 1000 + 0;
const r1 = (x: number) => Math.round(x * 10) / 10 + 0;

/** The part key a bolt of this size, length and grip is kept under. */
export function boltKey(spec: BoltSpec, length: number, grip: number): string {
  return `bolt-M${spec.d}x${length}-g${String(r1(grip)).replace(".", "_")}`;
}

/**
 * A bolt, washer and nut as a part: its Z along the bolt, the head's bearing face on Z = 0 (the head below it), the
 * washer and nut on the far side of `grip`. A fastener, so where it passes through other parts is expected.
 */
export function boltPart(spec: BoltSpec, length: number, grip: number): Raw {
  const hex = (af: number) => {
    const r = af / Math.sqrt(3);
    const pts = Array.from({ length: 6 }, (_, i) => [
      r3(r * Math.cos((Math.PI / 3) * i)),
      r3(r * Math.sin((Math.PI / 3) * i)),
    ]);
    return pts.map((p, i) => ({
      id: `l${i + 1}`,
      type: "line",
      start: p,
      end: pts[(i + 1) % 6],
    }));
  };
  const layers: { z0: number; h: number; hex?: number; r?: number }[] = [
    { z0: -spec.head, h: spec.head, hex: spec.af },
    { z0: -spec.head, h: spec.head + length, r: spec.d / 2 },
    { z0: grip, h: spec.washer, r: spec.washerOD / 2 },
    { z0: grip + spec.washer, h: spec.nut, hex: spec.af },
  ];
  const features: Raw[] = [];
  layers.forEach((L, i) => {
    const n = i + 1;
    features.push({
      id: `plane_${n}`,
      op: "plane",
      mode: "offset",
      refs: [{ datum: "Top" }],
      distance: r3(L.z0),
    });
    features.push({
      id: `sketch_${n}`,
      op: "sketch",
      plane: { type: "ref", ref: { datum: `plane_${n}` } },
      entities: L.hex
        ? hex(L.hex)
        : [{ id: "c1", type: "circle", center: [0, 0], radius: L.r }],
      constraints: [],
    });
    features.push({
      id: `extrude_${n}`,
      op: "extrude",
      sketch: `sketch_${n}`,
      distance: r3(L.h),
      direction: [0, 0, 1],
    });
  });
  const name = `M${spec.d} x ${length} bolt`;
  return {
    version: 1,
    units: "mm",
    name,
    parameters: {},
    properties: {
      fastener: true,
      partNumber: `M${spec.d}x${length}`,
      description: `${name}, washer and nut (grip ${r1(grip)} mm)`,
    },
    appearance: { color: "#a9aeb2", finish: "metallic" },
    features,
  };
}

/** A component placed in the assembly, its part's topology to hand. */
export interface PlacedPart {
  id: string;
  part: string;
  at?: Vec3;
  rotation?: Vec3;
  copyOf?: { component: string; pattern: string };
}

/** Where a bolt goes: its head's bearing face, the way it points (into the holes), the hole size and what it clamps. */
export interface BoltSite {
  at: Vec3;
  dir: Vec3;
  diameter: number;
  grip: number;
  /** The components it passes through, this one first. */
  through: string[];
  /** A fastener already in this hole (it is left as it is). */
  bolted?: string;
  /** Components it passes through where they have no hole (found by following the axis through the material). */
  noHole?: string[];
  /** Something in the hole already, along its axis (a rod, a pin): no bolt goes in. */
  occupied?: string;
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Holes this far apart (mm) still clamp as one stack; axes this far off one line are still the same hole. */
const GAP = 1;
const OFF_AXIS = 0.2;

/**
 * The bolts the holes of component `target` take: each of its holes followed through the holes, lined up and touching
 * end to end, of the other components, for the grip. `head` "near" puts the head on this component's side, "far" on
 * the other end of the stack.
 */
export function boltSites(
  target: string,
  components: PlacedPart[],
  topologyOf: (part: string) => PartTopology | undefined,
  isFastener: (part: string) => boolean,
  opts: { head?: "near" | "far" } = {},
): BoltSite[] {
  const holesOfPart = new Map<string, ReturnType<typeof findHoles>>();
  const partHoles = (part: string) => {
    let h = holesOfPart.get(part);
    if (!h) {
      const t = topologyOf(part);
      h = t
        ? findHoles(t.faces.flatMap((f) => (f.cylinder ? [f.cylinder] : [])))
        : [];
      holesOfPart.set(part, h);
    }
    return h;
  };
  type WorldHole = {
    comp: string;
    p: Vec3;
    d: Vec3;
    len: number;
    diameter: number;
  };
  const world: WorldHole[] = [];
  const fasteners: { id: string; o: Vec3; z: Vec3 }[] = [];
  for (const k of components) {
    const P = placementOf(k);
    if (isFastener(k.part)) {
      fasteners.push({ id: k.id, o: P.t, z: apply(P.R as Mat3, [0, 0, 1]) });
      continue;
    }
    for (const h of partHoles(k.part))
      world.push({
        comp: k.id,
        p: pointTo(P, h.axisPoint),
        d: apply(P.R as Mat3, h.axis),
        len: h.length,
        diameter: h.diameter,
      });
  }
  const sites: BoltSite[] = [];
  for (const own of world.filter((w) => w.comp === target)) {
    const d = own.d;
    const p0 = own.p;
    // The other holes on this line, as [from, to] along d from p0.
    const onLine = world.flatMap((w) => {
      const c = dot(w.d, d);
      if (Math.abs(c) < 1 - 1e-6) return [];
      const v = sub(w.p, p0);
      const s = dot(v, d);
      if (Math.hypot(...sub(v, scale(d, s))) > OFF_AXIS) return [];
      const e = s + c * w.len;
      return [
        {
          comp: w.comp,
          lo: Math.min(s, e),
          hi: Math.max(s, e),
          diameter: w.diameter,
        },
      ];
    });
    let lo = 0;
    let hi = own.len;
    const through = [target];
    let grew = true;
    const used = new Set<number>();
    while (grew) {
      grew = false;
      onLine.forEach((h, i) => {
        if (
          used.has(i) ||
          h.lo > hi + GAP ||
          h.hi < lo - GAP ||
          h.diameter < own.diameter - 3
        )
          return;
        used.add(i);
        lo = Math.min(lo, h.lo);
        hi = Math.max(hi, h.hi);
        if (!through.includes(h.comp)) through.push(h.comp);
        grew = true;
      });
    }
    // The head on this component's end of the stack (where its hole ends it), or the far end.
    const ownAtLo = Math.abs(lo) <= GAP;
    const ownAtHi = Math.abs(hi - own.len) <= GAP;
    let headAtLo = ownAtLo || !ownAtHi;
    if (opts.head === "far") headAtLo = !headAtLo;
    const at = add(p0, scale(d, headAtLo ? lo : hi));
    const dir = headAtLo ? d : scale(d, -1);
    const grip = hi - lo;
    const bolted = fasteners.find((f) => {
      if (Math.abs(dot(f.z, d)) < 1 - 1e-6) return false;
      const v = sub(f.o, p0);
      const s = dot(v, d);
      return (
        Math.hypot(...sub(v, scale(d, s))) <= OFF_AXIS + 0.5 &&
        s >= lo - 100 &&
        s <= hi + 100
      );
    });
    sites.push({
      at: at.map(r3) as Vec3,
      dir: dir.map((x) => r3(x) + 0) as Vec3,
      diameter: r3(own.diameter),
      grip: r3(grip),
      through,
      ...(bolted ? { bolted: bolted.id } : {}),
    });
  }
  return sites;
}

/** A rotation taking Z to `e` (X kept as level as it can be). */
function along(e: Vec3): Mat3 {
  const n = Math.hypot(...e);
  const z = scale(e, 1 / n);
  const cross = (a: Vec3, b: Vec3): Vec3 => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const xr = Math.abs(z[2]) > 0.9 ? cross([0, 1, 0], z) : cross(z, [0, 0, 1]);
  const x = scale(xr, 1 / Math.hypot(...xr));
  const y = cross(z, x);
  return [
    [x[0], y[0], z[0]],
    [x[1], y[1], z[1]],
    [x[2], y[2], z[2]],
  ];
}

export interface BoltPlan {
  next: Assembly;
  added: {
    id: string;
    part: string;
    size: string;
    grip: number;
    through: string[];
    noHole?: string[];
  }[];
  /** Holes left without a bolt, and why. */
  skipped: string[];
}

/**
 * The assembly with a bolt in each free hole of `target` (`sites` from boltSites): a fastener part per size, length
 * and grip (made once, then reused), one fixed component per hole, and each bolt in the target's patterns and mirrors
 * so its copies get theirs. `size` forces a bolt diameter (12 for M12) over the one the hole clears.
 */
export function planBolts(
  asm: Assembly,
  target: string,
  sites: BoltSite[],
  opts: { size?: number } = {},
): BoltPlan | string {
  const k = asm.components.find((c) => c.id === target);
  if (!k) return `no component "${target}"`;
  if (!sites.length) return `${target}'s part has no holes`;
  const parts: Record<string, unknown> = { ...(asm.parts ?? {}) };
  const components: AssemblyComponent[] = [...asm.components];
  const added: BoltPlan["added"] = [];
  const skipped: string[] = [];
  for (const site of sites) {
    const where = `the Ø${site.diameter} hole at (${site.at.map((x) => r1(x)).join(", ")})`;
    if (site.bolted || site.occupied) {
      skipped.push(
        `${where}: ${site.bolted ?? site.occupied} is in it already`,
      );
      continue;
    }
    const spec = opts.size
      ? BOLT_SPECS.find((b) => b.d === opts.size)
      : boltFor(site.diameter);
    if (!spec) {
      skipped.push(
        `${where}: ${opts.size ? `no M${opts.size} bolt (M${BOLT_SPECS.map((b) => b.d).join(", M")})` : "no bolt from M5 to M24 clears it (0.4 to 3 mm over the shank)"}`,
      );
      continue;
    }
    if (spec.d >= site.diameter) {
      skipped.push(`${where}: an M${spec.d} bolt doesn't go through it`);
      continue;
    }
    const length = boltLength(spec, site.grip);
    if (!length) {
      skipped.push(
        `${where}: the grip, ${r1(site.grip)} mm, is longer than any stock M${spec.d} bolt`,
      );
      continue;
    }
    const key = boltKey(spec, length, site.grip);
    if (!parts[key]) parts[key] = boltPart(spec, length, site.grip);
    const id = nextComponentId({ components }, `bolt-M${spec.d}`);
    components.push({
      id,
      part: key,
      at: site.at,
      rotation: toEuler(along(site.dir)).map(r3) as Vec3,
      fixed: true,
    });
    added.push({
      id,
      part: key,
      size: `M${spec.d}x${length}`,
      grip: site.grip,
      through: site.through,
      ...(site.noHole ? { noHole: site.noHole } : {}),
    });
  }
  if (!added.length)
    return skipped.length
      ? `no bolts to add: ${skipped.join("; ")}`
      : `${target} has no holes to bolt`;
  const ids = added.map((a) => a.id);
  const next: Assembly = { ...asm, parts, components };
  if (asm.patterns)
    next.patterns = asm.patterns.map((p) =>
      p.components.includes(target)
        ? { ...p, components: [...p.components, ...ids] }
        : p,
    );
  if (asm.mirrors)
    next.mirrors = asm.mirrors.map((m) =>
      m.components.includes(target)
        ? { ...m, components: [...m.components, ...ids] }
        : m,
    );
  return { next, added, skipped };
}

/** How far past each end of a stack its axis is followed for material without a hole (mm). */
export const LOOK_PAST = 60;

/** The lines to follow each site's axis along: from LOOK_PAST before its head to LOOK_PAST past its far end. */
export function siteLines(
  sites: BoltSite[],
): { at: Vec3; dir: Vec3; length: number }[] {
  return sites.map((x) => ({
    at: sub(x.at, scale(x.dir, LOOK_PAST)),
    dir: x.dir,
    length: x.grip + 2 * LOOK_PAST,
  }));
}

/**
 * The sites with the material along their axes (from siteLines: distances along each line, by component) taken in:
 * material touching either end of the stack where nothing has a hole (a web the hole was never drilled in) adds to
 * the grip and is named, and the head moves out to it.
 */
export function withMaterial(
  sites: BoltSite[],
  along: { component: string; from: number; to: number }[][],
): BoltSite[] {
  return sites.map((site, i) => {
    let lo = LOOK_PAST;
    let hi = LOOK_PAST + site.grip;
    const noHole: string[] = [];
    let grew = true;
    const used = new Set<number>();
    const runs = along[i] ?? [];
    // Material on the axis inside the holes themselves: the hole is taken (a rod through it).
    const inHole = runs.find(
      (r) => r.to > LOOK_PAST + GAP && r.from < LOOK_PAST + site.grip - GAP,
    );
    if (inHole) return { ...site, occupied: inHole.component };
    while (grew) {
      grew = false;
      runs.forEach((r, j) => {
        if (used.has(j) || r.from > hi + GAP || r.to < lo - GAP) return;
        used.add(j);
        // Material touching an end of the stack, where nothing has a hole, joins it.
        if (r.to - r.from > 1e-3) {
          lo = Math.min(lo, r.from);
          hi = Math.max(hi, r.to);
          if (!noHole.includes(r.component)) noHole.push(r.component);
          grew = true;
        }
      });
    }
    if (!noHole.length) return site;
    const shift = lo - LOOK_PAST;
    return {
      ...site,
      at: add(site.at, scale(site.dir, shift)).map(r3) as Vec3,
      grip: r3(hi - lo),
      noHole,
    };
  });
}

/** Components whose parts' boxes, where they sit, come near any of the lines: all a material check needs built. */
export function componentsNear(
  lines: { at: Vec3; dir: Vec3; length: number }[],
  components: PlacedPart[],
  topologyOf: (part: string) => PartTopology | undefined,
): PlacedPart[] {
  const spans = lines.map((L) => {
    const b = add(L.at, scale(L.dir, L.length));
    return {
      min: [0, 1, 2].map((k) => Math.min(L.at[k], b[k]) - 1),
      max: [0, 1, 2].map((k) => Math.max(L.at[k], b[k]) + 1),
    };
  });
  return components.filter((k) => {
    const t = topologyOf(k.part);
    const pb = t ? partBox(t) : null;
    if (!pb) return false;
    const P = placementOf(k);
    const pts: Vec3[] = [];
    for (let i = 0; i < 8; i++)
      pts.push(
        pointTo(P, [
          i & 1 ? pb.max[0] : pb.min[0],
          i & 2 ? pb.max[1] : pb.min[1],
          i & 4 ? pb.max[2] : pb.min[2],
        ]),
      );
    const min = [0, 1, 2].map((j) => Math.min(...pts.map((p) => p[j])));
    const max = [0, 1, 2].map((j) => Math.max(...pts.map((p) => p[j])));
    return spans.some((sp) =>
      [0, 1, 2].every((j) => sp.min[j] <= max[j] && sp.max[j] >= min[j]),
    );
  });
}

export interface BoltSetup {
  /** The component whose holes are bolted (a pattern copy picked stands for its original). */
  lead: string;
  sites: BoltSite[];
  /** Every component, the patterns' copies laid out: what the axes are followed through. */
  placed: PlacedPart[];
  isFastener: (part: string) => boolean;
}

/** The bolt sites of component `target`'s holes, from the holes alone; or why there are none. */
export function boltSetup(
  doc: Raw,
  asm: Assembly,
  target: string,
  topologyOf: (part: string) => PartTopology | undefined,
  opts: { head?: "near" | "far" } = {},
): BoltSetup | string {
  const centreOf = (part: string): Vec3 | undefined => {
    const t = topologyOf(part);
    const b = t ? partBox(t) : null;
    return b
      ? ([0, 1, 2].map((i) => (b.min[i] + b.max[i]) / 2) as Vec3)
      : undefined;
  };
  const full = expandPatterns(asm, documentParameters(doc), centreOf).assembly;
  const picked = full.components.find((k) => k.id === target);
  if (!picked) return `no component "${target}"`;
  const lead = picked.copyOf?.component ?? picked.id;
  const leadPart = asm.components.find((k) => k.id === lead)?.part;
  if (!leadPart) return `no component "${lead}"`;
  if (!topologyOf(leadPart)) return `${lead}'s part hasn't been built yet`;
  const isFastener = (part: string) => {
    const d = part === SELF ? doc : (asm.parts?.[part] as Raw | undefined);
    return (d?.properties as Raw | undefined)?.fastener === true;
  };
  if (isFastener(leadPart))
    return `${lead} is a fastener: pick the part with the holes`;
  const sites = boltSites(lead, full.components, topologyOf, isFastener, {
    head: opts.head,
  });
  if (!sites.length) return `${lead}'s part has no holes`;
  return { lead, sites, placed: full.components, isFastener };
}

/**
 * Bolts in the free holes of component `target` (a pattern copy stands for its original): the holes followed through
 * the holes they line up with, and, given `materialAlong` (the kernel's), through material without a hole too.
 */
export async function boltHoles(
  doc: Raw,
  asm: Assembly,
  target: string,
  topologyOf: (part: string) => PartTopology | undefined,
  opts: { head?: "near" | "far"; size?: number } = {},
  materialAlong?: (
    components: PlacedPart[],
    lines: { at: Vec3; dir: Vec3; length: number }[],
  ) => Promise<{ component: string; from: number; to: number }[][] | string>,
): Promise<BoltPlan | string> {
  const setup = boltSetup(doc, asm, target, topologyOf, opts);
  if (typeof setup === "string") return setup;
  let sites = setup.sites;
  if (materialAlong) {
    const free = sites.filter((x) => !x.bolted);
    const lines = siteLines(free);
    const near = componentsNear(lines, setup.placed, topologyOf).filter(
      (k) => !setup.isFastener(k.part),
    );
    const along = free.length ? await materialAlong(near, lines) : [];
    if (typeof along === "string")
      return `couldn't follow the holes' axes through the parts: ${along}`;
    const done = withMaterial(free, along);
    sites = sites.map((x) => (x.bolted ? x : done[free.indexOf(x)]));
  }
  return planBolts(asm, setup.lead, sites, { size: opts.size });
}
