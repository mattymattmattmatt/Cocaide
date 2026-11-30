// rebuild(doc) -> { ok, solid, measurements, errors[] }
//
// Features run in order against the part's bodies: named solids (Phase H).
// A part that names no body is one body, "main", as before. A feature is
// applied whole or not at all: a failed feature contributes nothing and the
// rebuild carries on, so one bad hole does not hide the rest of the part;
// every failure is reported as "<feature id>: <reason>".

import type { TopoDS_Shape } from "replicad-opencascadejs";
import type { ThreadSpec } from "../features/hole/standards";
import { seedIds, type LinearPatternFeature, type CircularPatternFeature, DEFAULT_BODY, DERIVED_SUFFIX, type JointFeature, type Material, type MemberFeature, type PlaneSpec, type SketchEntity, type SketchFeature, type Vec3 } from "../doc/types";
import { resolveNodeLink } from "../weldment/sketchNodes";
import { expressionFields, isConstruction, isReference } from "../doc/sketch";
import { validateDocument } from "../doc/validate";
import type { Datum } from "../features/datum";
import { runKernelOp, type RebuildCtx } from "../features/kernelDefs";
import { checkConstraints } from "../geom/constraints";
import { roundTo, scale3 } from "../geom/vec";
import { to3D, type Frame } from "../geom/frame";
import { placeSection } from "../geom/member";
import { buildProfile, entityPolylines } from "../geom/profile";
import { frameEnds, withPlaneCut, type FrameMember } from "../weldment/joints";
import { bodyRanges, compound, describePart, partShape, type BodyRange } from "./bodies";
import { memberCut } from "./cutlist";
import { plateOf } from "./flat";
import { sectionSymmetry } from "../weldment/endCuts";
import { dot3 } from "../geom/vec";
import { nameOf as nameOfRef, planeSpecFrame, resolveDatum } from "./datum";
import { solvedSketch } from "./sketchRefs";
import { byBody, treatBody, treatments } from "./edgeTreat";
import { cutMissed, extrudeTool } from "./extrude";
import { interference, measure, volumeOf, type Measurements, type SectionSymmetry } from "./measure";
import { countSubShapes, describeFaces, faceSignature } from "./topology";
import { drillHoles, holeSites, type PointSketch } from "./hole";
import { patternInstances } from "./pattern";
import { getOC, type OC, type Scope, scoped } from "./oc";
import { Provenance, snapshot, withProvenance } from "./provenance";
import { listenForHealing, listenForMatches, type HealEvent } from "./selectors";
import { edgeSelectorFor, faceSelectorFor } from "./synthesize";
import type { EdgeInfo, FaceInfo } from "./topology";
import type { EdgeSelector, FaceSelector } from "../doc/types";
import {
  combineBodies,
  commonWith,
  copyOut,
  type Drilled,
  endCapTool,
  endPlateTool,
  fuseInto,
  gussetTool,
  memberTool,
  mergeMirror,
  mirrorTrsf,
  moveTrsfs,
  noClosedProfile,
  OpError,
  prism,
  profileFaces,
  reachAlong,
  removeFrom,
  splitPieces,
  type SplitTool,
  transformLine,
  transformed,
  type SketchProfile,
  type Trsf,
} from "./ops";

export interface FeatureStatus {
  id: string;
  op: string;
  ok: boolean;
  /** Skipped on purpose; `ok` stays true. */
  suppressed?: boolean;
  /** Same text as the matching entry in `errors`. */
  error?: string;
  /** It built, but something needs a look: a reference re-found after it moved ("fillet_2: an edge moved — re-found it (check)"). */
  warnings?: string[];
  /** The references it re-found, with the selector written for where each is now (Accept writes it). */
  heals?: HealNote[];
}

/** A face or edge selector that stopped matching and was found again from its hint (src/kernel/selectors.ts). */
export interface HealNote {
  kind: "face" | "edge";
  /** The selector as the document has it (expressions worked out). */
  selector: FaceSelector | EdgeSelector;
  /** A selector for the face or edge where it is now, with a fresh hint: what "Accept" writes in its place. */
  healed?: FaceSelector | EdgeSelector;
  /** Where it was when it was picked, and where it was found. */
  was: Vec3;
  now: Vec3;
  /** What the selector matched by itself (0, or several). */
  matched: number;
  /** The same text as the feature's warning. */
  message: string;
}

/** Sketch geometry in world space, for display. */
export interface SketchOverlay {
  id: string;
  ok: boolean;
  /** Each entity's outline. `reference`: it is the model's edge or axis projected into the sketch. */
  polylines: { construction: boolean; reference?: boolean; points: Vec3[] }[];
  /** The sketch's points (point entities): hole centres, pattern positions. */
  points: { at: Vec3; reference?: boolean }[];
  /**
   * The entities as the rebuild solved them: a sketch that references the
   * model has its references projected again and its geometry solved around
   * them, so these may differ from the document's numbers. The sketcher opens
   * on these.
   */
  entities: SketchEntity[];
  /** The sketch's plane frame as it resolved (a sketch on a face follows the face): its 2D x, y map to frame.x, frame.y. */
  frame: Frame;
  /** Why its curves are no closed profile, when they are not (it still builds; what needs a profile says so). */
  open?: string;
  /** A 3D sketch's lines and points, in space (its entities are empty): drawn and picked like a sketch's. */
  lines3d?: { id: string; a: Vec3; b: Vec3; construction: boolean }[];
  points3d?: { id: string; at: Vec3 }[];
}

export interface RebuildResult {
  ok: boolean;
  /** The part after the last successful feature: its one body, or a compound of its bodies. Owned by the result; call dispose(). */
  solid: TopoDS_Shape | null;
  /** The bodies, in the order they were made, with their face and edge ranges in `solid`. Owned by the result. */
  bodies: (BodyRange & { shape: TopoDS_Shape })[];
  measurements: Measurements | null;
  errors: string[];
  features: FeatureStatus[];
  sketches: SketchOverlay[];
  name: string;
  /** Each hole feature that built: where it was drilled, and how many copies its patterns made. */
  holes: HoleRecord[];
  /** With `provenance`: for each face of `solid` (FaceInfo.index order), the feature that first made it. */
  faceOrigins?: (string | null)[];
  /** The reference geometry the plane, axis and point features made, by feature id, in order. */
  datums: Record<string, Datum>;
  /** The frame's nodes where they are (sketch-linked ones followed): an assembly mates to them. */
  nodes: Record<string, Vec3>;
  /** Every warning of the features (the same text as their FeatureStatus.warnings), in order. */
  warnings: string[];
  /** By feature id: the features whose faces or edges its selectors matched (its parents through the part's geometry), in history order. */
  uses: Record<string, string[]>;
  /** Which feature made each face and edge (src/kernel/provenance.ts). */
  provenance: Provenance;
  /** Gives faces and edges described from `solid` (in place) the feature that made each and those that changed it. */
  label(topo: { faces: FaceInfo[]; edges: EdgeInfo[] }): void;
  dispose(): void;
}

/** A hole feature, where it was drilled: what a drawing's callout says and points at. */
export interface HoleRecord {
  feature: string;
  /** The centre where it enters the face. */
  entry: Vec3;
  /** Into the part, unit. */
  axis: Vec3;
  diameter: number;
  /** How deep it was drilled, mm (through: as far as the part goes). */
  depth: number;
  through: boolean;
  counterbore?: { diameter: number; depth: number };
  countersink?: { diameter: number; angle: number };
  /** The screw size the hole is for ("M6"), when it names one. */
  size?: string;
  /** A tapped hole's thread ("M6×1", 6H, its depth): a drawing calls it out "M6×1 - 6H ⌴12". `diameter` is its tap drill. */
  thread?: ThreadSpec;
  /** Copies made by patterns of it. */
  copies: number;
}

export interface RebuildOptions {
  /** Also list, in `faceOrigins`, the feature that made each face (provenance is always recorded; this only writes the list). */
  provenance?: boolean;
  /** Where sketches on faces are (set by rebuild itself: see sketchFramesFor). */
  sketchFrames?: Record<string, Frame>;
}

export function rebuild(input: unknown, oc: OC = getOC(), opts: RebuildOptions = {}): RebuildResult {
  const sketchFrames = opts.sketchFrames ?? sketchFramesFor(input, oc);
  // Who made each face and edge, recorded as the features commit; the part's descriptions carry it while the rebuild runs.
  const trace = new Provenance();
  return withProvenance(trace, () => rebuildTraced(input, oc, { ...opts, ...(sketchFrames ? { sketchFrames } : {}) }, trace));
}

/**
 * Nodes that follow a sketch on a face (or on a plane made from the part):
 * where that sketch is comes from the solid, which validation can't see. So
 * the part is built first as far as the last such sketch, and the frames the
 * sketches resolved to are kept; the real rebuild then validates with them.
 * Undefined when no node needs it (the usual case: one rebuild).
 */
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function sketchFramesFor(input: unknown, oc: OC): Record<string, Frame> | undefined {
  const needed = validateDocument(input).needsFrames;
  if (!needed?.length || !isRecord(input) || !Array.isArray(input.features)) return undefined;
  const features = input.features as unknown[];
  const last = Math.max(...needed.map((id) => features.findIndex((f) => isRecord(f) && f.id === id)));
  if (last < 0) return undefined;
  const { drawing: _drawing, rollback: _rollback, ...rest } = input;
  const first = { ...rest, features: features.slice(0, last + 1) };
  const trace = new Provenance();
  const r = withProvenance(trace, () => rebuildTraced(first, oc, { sketchFrames: {} }, trace));
  try {
    return Object.fromEntries(r.sketches.filter((k) => k.ok && needed.includes(k.id)).map((k) => [k.id, k.frame]));
  } finally {
    r.dispose();
  }
}

function rebuildTraced(input: unknown, oc: OC, opts: RebuildOptions, trace: Provenance): RebuildResult {
  const v = validateDocument(input, { sketchFrames: opts.sketchFrames });
  const errors = [...v.headerErrors];
  const features: FeatureStatus[] = [];
  const sketches: SketchOverlay[] = [];
  /** The part's bodies, in the order they were first made. */
  const bodies = new Map<string, TopoDS_Shape>();
  /** Reference geometry made by plane, axis and point features, by id. */
  const datums = new Map<string, Datum>();

  /** Whose faces and edges each feature picked, by feature. */
  const usesBy = new Map<string, string[]>();
  const result = (): RebuildResult => {
    const solid = bodies.size === 0 ? null : bodies.size === 1 ? [...bodies.values()][0] : scoped((s) => copyOut(compound(oc, s, [...bodies.values()])));
    const ranges = scoped((s) => bodyRanges(oc, s, bodies));
    const faceOrigins =
      opts.provenance && solid
        ? scoped((s) => {
            const faces = describeFaces(oc, s, solid).infos;
            trace.label({ faces, edges: [] });
            return faces.map((f) => f.createdBy ?? null);
          })
        : undefined;
    return {
      ok: errors.length === 0 && solid !== null,
      solid,
      bodies: ranges.map((r) => ({ ...r, shape: bodies.get(r.name)! })),
      measurements: solid ? scoped((s) => withMembers(s, measure(oc, s, solid, v.material, bodies, materialsWithMembers()))) : null,
      holes: drilled.filter((h) => features.find((f) => f.id === h.feature)?.ok && holeBodies.get(h)?.size !== 0),
      errors,
      features,
      sketches,
      name: v.name || "untitled",
      ...(faceOrigins ? { faceOrigins } : {}),
      datums: Object.fromEntries(datums),
      nodes: v.nodes ?? {},
      warnings: features.flatMap((f) => f.warnings ?? []),
      uses: Object.fromEntries(usesBy),
      provenance: trace,
      label: (topo) => trace.label(topo),
      dispose: () => {
        for (const b of bodies.values()) b.delete();
        if (bodies.size > 1) solid?.delete();
      },
    };
  };

  /** The bodies' own materials, and a member body of a profile with a density weighing that (catalogue steel, timber). */
  function materialsWithMembers(): Record<string, Material> {
    const out: Record<string, Material> = { ...v.bodyMaterials };
    for (const [name, mb] of memberBodies) {
      const p = v.profiles[mb.profile];
      if (!out[name] && p?.density) out[name] = { name: p.material ?? mb.profile, densityKgPerM3: p.density };
    }
    return out;
  }

  /**
   * The members: each body that is a member, or a copy or piece of one, with
   * its length and end angles read from the body along its own line, and its
   * mass.
   */
  function withMembers(s: Scope, m: Measurements): Measurements {
    for (const [name, mb] of memberBodies) {
      const body = m.bodies.find((b) => b.name === name);
      const shape = bodies.get(name);
      if (!body || !shape) continue;
      const cut = memberCut(oc, s, shape, mb.from, mb.dir);
      m.members.push({
        id: mb.id,
        body: body.name,
        profile: mb.profile,
        designation: mb.designation,
        length: r6(cut.length),
        angles: [r6(cut.angles[0]), r6(cut.angles[1])],
        perimeters: [r6(cut.perimeters[0]), r6(cut.perimeters[1])],
        ends: [cut.ends[0].map(r6) as Vec3, cut.ends[1].map(r6) as Vec3],
        massKg: body.massKg,
        normals: [cut.normals[0].map(r6) as Vec3, cut.normals[1].map(r6) as Vec3],
        ...(mb.x && mb.y ? { axes: { x: mb.x.map(r6) as Vec3, y: mb.y.map(r6) as Vec3 } } : {}),
        ...(mb.symmetry ? { symmetry: mb.symmetry } : {}),
        endFaces: cut.endFaces,
        copes: cut.copes,
        ...(body.area !== undefined ? { area: body.area } : {}),
      });
    }
    // A weldment's other bodies: flat plates (end caps, gussets, base plates) with their size for the cut list.
    if (memberBodies.size) {
      for (const b of m.bodies) {
        const shape = bodies.get(b.name);
        if (memberBodies.has(b.name) || !shape) continue;
        const plate = plateOf(oc, s, shape);
        if (typeof plate !== "string") b.plate = { thickness: plate.thickness, size: plate.size, area: plate.area, holes: plate.holes, cutLength: plate.cutLength };
      }
    }
    return m;
  }

  /** Every member that can be placed, for the joints and what comes after them. */
  const frame = new Map<string, FrameMember>();
  /**
   * The bodies that are members, by body name, with the line each is measured
   * along: a member's own, or the line carried with a mirror, pattern, move or
   * copy of it. In the order they were made: the cut list's order.
   */
  const memberBodies = new Map<string, MemberLine>();
  /** A copy of a member body, its line carried by the same transforms. */
  const copyMember = (s: Scope, from: string, to: string, steps: ReturnType<typeof mirrorTrsf>[], id = to) => {
    const mb = memberBodies.get(from);
    if (mb) memberBodies.set(to, { ...mb, id, ...carryLine(oc, s, mb, steps) });
  };
  /** Where each hole feature drilled. */
  const drilled: HoleRecord[] = [];
  /** The bodies each hole is in: it goes where they go, and is gone with them. */
  const holeBodies = new Map<HoleRecord, Set<string>>();
  const holesIn = (names: string[]) => drilled.filter((h) => names.some((n) => holeBodies.get(h)?.has(n)));
  /** The bodies were copied (as `to`): each hole in them is there twice as many times. */
  const copyHoles = (to: Map<string, string>) => {
    for (const h of holesIn([...to.keys()])) {
      h.copies = 2 * h.copies + 1;
      const set = holeBodies.get(h)!;
      for (const [from, copy] of to) if (set.has(from)) set.add(copy);
    }
  };
  if (v.headerErrors.length > 0) return result();

  // The joints shape members wherever they are in the list: a member is built with the ends its joints give it.
  for (const vf of v.features) {
    const f = vf.feature;
    if (f?.op !== "member" || f.suppressed) continue;
    const def = v.profiles[f.profile];
    const r = def ? placeSection(f, def) : null;
    if (r?.ok) frame.set(f.id, { f, placed: r.placed });
  }
  const joints = v.features.flatMap((vf) => (vf.feature?.op === "joint" && !vf.feature.suppressed ? [vf.feature as JointFeature] : []));
  const shapes = frameEnds([...frame.values()], joints, v.nodes);
  /** Joints that made their cuts, to check once every member is built. */
  const checks: string[] = [];

  const profiles = new Map<string, SketchProfile | null>();
  /** The tool of each extrude, cut and hole, and where it went, for patterns. Disposed before returning. */
  const tools = new Map<string, Seed>();
  /** A plate (end cap, gusset, end plate): its body, and a seed a pattern or mirror can repeat as new bodies. */
  const plate = (name: string, id: string, tool: TopoDS_Shape) => {
    commit(new Map([[name, tool]]));
    tools.set(id, { tool: copyOut(tool), kind: "fuse", newBody: name });
  };
  /** Features that intersect: they leave no tool, so a pattern of one says why. */
  const intersected = new Set<string>();
  /** The face signatures each feature made that a fillet or chamfer treats "the edges of" (its features field). */
  const madeFaces = new Map<string, Set<string>>();
  const watched = new Set(
    v.features.flatMap((vf) => {
      const f = vf.feature;
      if (f?.op !== "fillet" && f?.op !== "chamfer") return [];
      return [f, ...(f.op === "fillet" ? (f.sets ?? []) : [])].flatMap((ch) => ch.features ?? []);
    }),
  );
  const signatures = (): Set<string> =>
    scoped((s) => {
      const shape = partShape(oc, s, bodies);
      return new Set(shape ? describeFaces(oc, s, shape).infos.map(faceSignature) : []);
    });
  const suppressed = new Set<string>();
  const missing = (id: string, what: string) =>
    suppressed.has(id) ? `${what} "${id}" is suppressed` : `${what} "${id}" failed`;
  const need = (name: string): TopoDS_Shape => {
    const b = bodies.get(name);
    if (!b) throw new OpError(`no body "${name}" (${bodies.size ? `bodies: ${[...bodies.keys()].join(", ")}` : "no bodies yet"}); the feature that makes it failed or is suppressed`);
    return b;
  };
  /** The bodies a cut or hole works on: the ones it lists, or every body. */
  const targets = (listed: readonly string[] | undefined | null): [string, TopoDS_Shape][] => (listed ? listed.map((n) => [n, need(n)] as [string, TopoDS_Shape]) : [...bodies]);

  /**
   * Commits a feature's changes to the bodies, all or none. Each changed body
   * must still be material. The shapes in `changed` belong to scope `s`.
   */
  const commit = (changed: Map<string, TopoDS_Shape>, removed: string[] = []) => {
    const out = new Map<string, TopoDS_Shape>();
    scoped((s) => {
      for (const [name, next] of changed) {
        if (countSubShapes(oc, s, next, "solid") === 0 || volumeOf(oc, s, next) <= 1e-9) {
          throw new OpError(bodies.size <= 1 ? "removes all the material: nothing of the part would be left" : `removes all of body "${name}"`);
        }
      }
    });
    for (const [name, next] of changed) out.set(name, copyOut(next));
    for (const [name, next] of out) {
      bodies.get(name)?.delete();
      bodies.set(name, next);
    }
    for (const name of removed) {
      bodies.get(name)?.delete();
      bodies.delete(name);
    }
    // Who made each face and edge now: carried on from before this feature, or made by it.
    scoped((s) => trace.record(current, snapshot(oc, s, partShape(oc, s, bodies))));
  };
  let current = "";

  /** The validated sketches, by id, for the ops that read their curves. */
  const sketchFeatures = new Map(v.features.flatMap((vf) => (vf.feature?.op === "sketch" ? [[vf.id, vf.feature] as const] : [])));
  /** What a registry op (src/features/<op>/kernel.ts) gets: the state above and the tools that keep it whole. */
  const ctx: RebuildCtx = {
    oc,
    v,
    opts,
    bodies,
    need,
    targets,
    commit,
    part: (s, withEdges = true) => describePart(oc, s, bodies, withEdges),
    shapeOf: (s, names) => partShape(oc, s, names ? names.map(need) : bodies),
    profiles,
    profile(sketch, verb) {
      const p = profiles.get(sketch);
      if (!p) throw new OpError(`${missing(sketch, "sketch")}, so there is no profile to ${verb}`);
      if (p.regions.length === 0) throw new OpError(noClosedProfile(sketch, p, verb));
      return p;
    },
    sketch: (id) => sketchFeatures.get(id),
    missing,
    seed: (id) => tools.get(id),
    setSeed: (id, seed) => {
      tools.get(id)?.tool.delete();
      tools.set(id, { ...seed, tool: copyOut(seed.tool) });
    },
    setIntersected: (id) => intersected.add(id),
    repeat: (s, instances, seed, nameOf, what, changed) => repeat(s, instances, seed, nameOf, what, changed),
    holes: {
      record(h, names) {
        drilled.push(h);
        holeBodies.set(h, new Set(names));
      },
      inBodies: (names) => holesIn([...names]),
      bodiesOf: (h) => holeBodies.get(h) ?? new Set(),
      ofFeature: (id) => drilled.filter((h) => h.feature === id),
      copied: (map) => copyHoles(map),
      alsoIn(from, to) {
        for (const h of holesIn([...from])) holeBodies.get(h)!.add(to);
      },
      gone(names) {
        for (const h of holesIn([...names])) for (const n of names) holeBodies.get(h)!.delete(n);
      },
    },
    members: {
      get: (body) => memberBodies.get(body),
      set: (body, line) => void memberBodies.set(body, line),
      copy: (s, from, to, steps, id) => copyMember(s, from, to, steps, id),
      drop: (body) => void memberBodies.delete(body),
    },
    datums,
    showSketch: (o) => void sketches.push(o),
  };
  /** The sketch whose points place holes: as the rebuild solved it, on its frame. */
  const pointSketch = (id: string): PointSketch => {
    const profile = profiles.get(id);
    const sketch = sketchFeatures.get(id);
    if (!profile || !sketch) throw new OpError(`points: ${missing(id, "sketch")}, so there are no points to drill at`);
    return { sketch, frame: profile.frame };
  };
  /** The tool an earlier feature left for patterns and mirrors, or why there is none. */
  const seedOf = (id: string, verb: "repeat" | "mirror"): Seed => {
    const seed = tools.get(id);
    if (!seed && intersected.has(id)) throw new OpError(`"${id}" is an intersecting ${v.features.find((vf) => vf.id === id)?.op ?? "feature"}: it keeps an overlap and adds no tool to ${verb}; ${verb === "repeat" ? "pattern" : "mirror"} the bodies instead`);
    if (!seed) throw new OpError(`${missing(id, "feature")}, so there is nothing to ${verb}`);
    return seed;
  };
  /** A plane as a frame: written out, or resolved by reference on the part as it is now. */
  const planeOf = (spec: PlaneSpec, path = "plane"): Frame => planeSpecFrame(ctx, spec, path);

  /** The references the feature running now re-found from their hints (selectors.ts tells): its warnings. */
  let heals: HealNote[] = [];
  /** What the feature running now builds but warns about (a member off its sketch line). */
  let notes: string[] = [];
  const heard = (h: HealEvent) => {
    if (heals.some((x) => JSON.stringify(x.selector) === JSON.stringify(h.selector))) return;
    const healed = h.kind === "face" ? faceSelectorFor(h.faces, h.index) : edgeSelectorFor(h.edges, h.faces, h.index);
    const what = h.kind === "face" ? "a face" : "an edge";
    heals.push({
      kind: h.kind,
      selector: h.selector,
      ...(healed.ok ? { healed: healed.selector } : {}),
      was: h.selector.hint!.centroid,
      now: h.healing.found.centroid.map(r6) as Vec3,
      matched: h.healing.matched,
      message: `${current}: ${what} moved — re-found it (check)`,
    });
  };
  /** Whose faces and edges the feature running now picked. */
  let uses = new Set<string>();
  const usesOf = () => {
    uses.delete(current);
    const order = v.features.map((f) => f.id);
    if (uses.size) usesBy.set(current, [...uses].sort((a, b) => order.indexOf(a) - order.indexOf(b)));
    return {};
  };
  listenForMatches((makers) => makers.forEach((m) => m && uses.add(m)), () =>
  listenForHealing(heard, () => {
  for (const vf of v.features) {
    heals = [];
    notes = [];
    uses = new Set();
    const raw = vf.feature;
    const op = vf.op;
    if (!raw) {
      errors.push(...vf.errors);
      features.push({ id: vf.id, op, ok: false, error: vf.errors.join("\n") });
      profiles.set(vf.id, null);
      continue;
    }
    if (raw.suppressed) {
      suppressed.add(raw.id);
      profiles.set(raw.id, null);
      features.push({ id: raw.id, op, ok: true, suppressed: true });
      continue;
    }
    try {
      current = raw.id;
      const facesBefore = watched.has(raw.id) ? signatures() : null;
      switch (raw.op) {
        case "sketch": {
          profiles.set(raw.id, null);
          // On a face or a reference plane, the sketch is where that is now.
          const frame = planeOf(raw.plane);
          // A written-out plane whose own up points down (a plane facing +Y has its y along −Z): easy to sketch upside down.
          if (raw.plane.type === "datum" && !raw.plane.xDir && !raw.plane.yDir && frame.y[2] < -0.5) notes.push(`this sketch's own y (up) points down, along [${frame.y.map((v) => Math.round(v * 1000) / 1000 || 0).join(", ")}]: a sketch y of +10 is 10 lower in the model. Give the plane "yDir": [0, 0, 1] to sketch with y up`);
          const shown = overlay(raw, frame);
          sketches.push(shown);
          // Its references to the model projected as the part stands now, and its geometry solved around them.
          const rawFeature = (input as { features?: unknown[] }).features?.[vf.index] as { entities?: unknown } | undefined;
          const sketch = solvedSketch(ctx, raw, frame, expressionFields(rawFeature?.entities));
          if (sketch !== raw) {
            Object.assign(shown, overlay(sketch, frame));
            sketchFeatures.set(raw.id, sketch);
          }
          const profile = buildSketch(sketch, frame);
          profiles.set(raw.id, profile);
          shown.ok = true;
          if (profile.open) shown.open = profile.open;
          break;
        }
        case "extrude": {
          const profile = profiles.get(raw.sketch);
          if (!profile) throw new OpError(`${missing(raw.sketch, "sketch")}, so there is no profile to ${raw.op}`);
          // Naming no body, it adds to the part's only body (whatever its name), or to "main".
          const only = !raw.newBody && !raw.body && bodies.size === 1 ? [...bodies.keys()][0] : undefined;
          const name = raw.newBody ?? raw.body ?? only ?? DEFAULT_BODY;
          if (raw.newBody && bodies.has(raw.newBody)) throw new OpError(`a body "${raw.newBody}" already exists; use "body" to add to it`);
          const into = raw.newBody ? null : raw.body ? need(raw.body) : (bodies.get(name) ?? null);
          if (raw.intersect && !into) throw new OpError(`intersect keeps the overlap with body "${name}", but there is no such body before this feature`);
          const entities = sketchFeatures.get(raw.sketch)?.entities ?? [];
          scoped((s) => {
            const tool = extrudeTool(ctx, s, raw, profile, entities, partShape(oc, s, bodies));
            if (raw.intersect) {
              // Keeps what the extrusion and the body share: nothing for a pattern to repeat.
              commit(new Map([[name, commonWith(oc, s, name, into!, tool, "extrusion")]]));
              intersected.add(raw.id);
              return;
            }
            if (!raw.newBody && !raw.body && !into && bodies.size > 0) {
              // Naming no body, it starts "main" next to the bodies there are: it must not overlap them unasked.
              const hit = interference(oc, s, new Map([[name, tool], ...bodies])).find((i) => i.bodies[0] === name);
              if (hit) throw new OpError(`names no body, so it starts body "${name}", but that overlaps body "${hit.bodies[1]}" (by ${roundTo(hit.volume, 3)} mm³): add to it with "body": "${hit.bodies[1]}", or start a separate body with "newBody"`);
            }
            const fused = fuseInto(oc, s, into, tool, "extrusion");
            // Naming no body, it joins the part's only body: it must touch it, or the body would be two solids.
            if (only && only !== DEFAULT_BODY && into && countSubShapes(oc, s, fused, "solid") > countSubShapes(oc, s, into, "solid")) {
              throw new OpError(`names no body, so it adds to the part's only body "${only}", but it doesn't touch it: make it touch, or start a separate body with "newBody"`);
            }
            commit(new Map([[name, fused]]));
            tools.set(raw.id, { tool: copyOut(tool), kind: "fuse", into: raw.newBody ? undefined : name, newBody: raw.newBody });
          });
          break;
        }
        case "cut": {
          const profile = profiles.get(raw.sketch);
          if (!profile) throw new OpError(`${missing(raw.sketch, "sketch")}, so there is no profile to ${raw.op}`);
          const on = targets(raw.bodies);
          const entities = sketchFeatures.get(raw.sketch)?.entities ?? [];
          scoped((s) => {
            const tool = extrudeTool(ctx, s, raw, profile, entities, partShape(oc, s, on.map(([, b]) => b)));
            commit(removeFrom(oc, s, on, tool, { listed: !!raw.bodies, what: "cut", missed: cutMissed(raw, profile) }));
            tools.set(raw.id, { tool: copyOut(tool), kind: "cut", bodies: raw.bodies ?? null });
          });
          break;
        }
        case "hole": {
          if (bodies.size === 0) throw new OpError("nothing to drill: there is no solid before this feature");
          const on = targets(raw.bodies);
          const points = raw.points === undefined ? null : pointSketch(raw.points);
          scoped((s) => {
            const at = (d: Drilled) =>
              drilled.push({
                feature: raw.id,
                entry: d.entry.map(r6) as Vec3,
                axis: d.into.map(r6) as Vec3,
                diameter: raw.diameter,
                depth: r6(d.length),
                through: typeof raw.depth !== "number",
                ...(raw.counterbore ? { counterbore: raw.counterbore } : {}),
                ...(raw.countersink ? { countersink: raw.countersink } : {}),
                ...(raw.size ? { size: raw.size } : {}),
                // Threaded through the wall it is drilled through, up to next or through all.
                ...(raw.thread ? { thread: { ...raw.thread, depth: typeof raw.depth === "number" ? raw.thread.depth : "through" } } : {}),
                copies: 0,
              });
            const start = drilled.length;
            const sites = holeSites(oc, s, raw, describePart(oc, s, bodies, false), points);
            const tool = drillHoles(oc, s, raw, sites, partShape(oc, s, on.map(([, b]) => b))!, at);
            const cut = removeFrom(oc, s, on, tool, { listed: !!raw.bodies, what: "hole", missed: "" });
            commit(cut);
            for (const h of drilled.slice(start)) holeBodies.set(h, new Set(cut.keys()));
            tools.set(raw.id, { tool: copyOut(tool), kind: "cut", bodies: raw.bodies ?? null });
          });
          break;
        }
        case "fillet":
        case "chamfer": {
          if (bodies.size === 0) throw new OpError(`nothing to ${raw.op}: there is no solid before this feature`);
          scoped((s) => {
            const part = describePart(oc, s, bodies);
            // The faces a named feature made, as it left them: the edges of those are "the edges it made".
            const made = (id: string, path: string) => {
              const sigs = madeFaces.get(id);
              if (!sigs) throw new OpError(`${path}: ${missing(id, "feature")}, so it made no edges to ${raw.op}`);
              return sigs;
            };
            const changed = new Map<string, TopoDS_Shape>();
            for (const { name, list } of byBody(part, treatments(raw, part, made))) {
              changed.set(name, treatBody(oc, s, raw, part, bodies.get(name)!, list, bodies.size > 1 ? name : null));
            }
            commit(changed);
          });
          break;
        }
        case "linearPattern":
        case "circularPattern": {
          const seeds = seedIds(raw).map((id) => [id, seedOf(id, "repeat")] as const);
          if (bodies.size === 0) throw new OpError("nothing to pattern onto: there is no solid before this feature");
          let made = 0;
          scoped((s) => {
            const instances = patternInstances(oc, s, ctx, raw);
            made = instances.length;
            // Each seed in turn, onto the bodies as the seeds before it left them.
            const changed = new Map<string, TopoDS_Shape>();
            for (const [id, seed] of seeds) {
              const mine = seeds.length > 1 ? instances.map((i) => ({ ...i, label: `${id}: ${i.label}` })) : instances;
              repeat(s, mine, seed, (k) => `${seed.newBody}_${mine[k].n}`, "pattern", changed);
            }
            commit(changed);
          });
          // A patterned hole is one callout with a count.
          for (const [id] of seeds) for (const h of drilled.filter((x) => x.feature === id)) h.copies += made;
          break;
        }
        case "member": {
          const def = v.profiles[raw.profile];
          if (!def) throw new OpError(`no profile "${raw.profile}" in the part`);
          const name = raw.newBody ?? raw.id;
          if (bodies.has(name)) throw new OpError(`a body "${name}" already exists; a member is a body of its own`);
          const placed = frame.get(raw.id)!.placed;
          const line: MemberLine = {
            id: raw.id,
            profile: raw.profile,
            designation: raw.size,
            from: raw.from,
            dir: placed.dir,
            x: placed.frame.x,
            y: placed.frame.y,
            symmetry: sectionSymmetry(placed.outline.map((o) => [dot3(o, placed.frame.x), dot3(o, placed.frame.y)])),
          };
          // Ends cut on a plane or a face made before it (a stringer's foot level on the floor).
          let ends = shapes.ends.get(raw.id);
          for (const [side, cut, key] of [["start", raw.cutStart, "cutStart"], ["end", raw.cutEnd, "cutEnd"]] as const) {
            if (!cut) continue;
            const p = resolveDatum(ctx, cut.to, "plane", `${key}.to`);
            try {
              ends = withPlaneCut(placed, raw, ends, side, { point: p.origin, normal: p.normal }, cut.offset ?? 0, nameOfRef(cut.to));
            } catch (e) {
              throw new OpError(`${key}: ${(e as Error).message}`);
            }
            shapes.ends.set(raw.id, ends);
          }
          scoped((s) => {
            const tool = memberTool(oc, s, raw, def, ends);
            commit(new Map([[name, tool]]));
            tools.set(raw.id, { tool: copyOut(tool), kind: "fuse", newBody: name, member: line });
          });
          memberBodies.set(name, line);
          // Put on a sketch line: still on it? (Its nodes follow one sketch; a line of another sketch at a shared corner doesn't move with it.)
          if (raw.along) {
            const off = offItsLine(raw, input, v.parameters, opts.sketchFrames);
            if (off) notes.push(`${current}: ${off}`);
          }
          break;
        }
        case "joint": {
          for (const id of [...(raw.members ?? []), ...(raw.through ? [raw.through] : [])]) {
            if (suppressed.has(id) || !frame.has(id)) throw new OpError(`${missing(id, "member")}, so there is nothing to join`);
          }
          const problem = shapes.errors.get(raw.id);
          if (problem) throw new OpError(problem);
          // Its members may come after it in the list: it checks its work once they are all built.
          checks.push(raw.id);
          break;
        }
        case "endCap": {
          const m = frame.get(raw.member);
          if (!m || !bodies.has(m.f.newBody ?? m.f.id)) throw new OpError(`${missing(raw.member, "member")}, so there is no end to cap`);
          const name = raw.newBody ?? raw.id;
          if (bodies.has(name)) throw new OpError(`a body "${name}" already exists; an end cap is a body of its own`);
          scoped((s) => plate(name, raw.id, endCapTool(oc, s, raw, m.f, m.placed, shapes.ends.get(m.f.id))));
          break;
        }
        case "gusset": {
          const [a, b] = raw.members.map((id) => {
            const m = frame.get(id);
            if (!m || !bodies.has(m.f.newBody ?? m.f.id)) throw new OpError(`${missing(id, "member")}, so there is no corner for the gusset`);
            return m;
          });
          const name = raw.newBody ?? raw.id;
          if (bodies.has(name)) throw new OpError(`a body "${name}" already exists; a gusset is a body of its own`);
          scoped((s) => plate(name, raw.id, gussetTool(oc, s, raw, v.nodes[raw.node], a, b)));
          break;
        }
        case "endPlate": {
          const j = joints.find((g) => g.id === raw.joint);
          if (!j || suppressed.has(raw.joint)) throw new OpError(`${missing(raw.joint, "joint")}, so there is no corner for the end plate`);
          if (j.type !== "mitre") throw new OpError(`${raw.joint} is a ${j.type} joint: an end plate goes in a mitre`);
          const pair = (shapes.shaped.get(raw.joint) ?? []).map((id) => frame.get(id)).filter((m): m is NonNullable<typeof m> => !!m && bodies.has(m.f.newBody ?? m.f.id));
          if (pair.length < 2) throw new OpError(`${raw.joint}'s members did not build, so there is no corner for the end plate`);
          const name = raw.newBody ?? raw.id;
          if (bodies.has(name)) throw new OpError(`a body "${name}" already exists; an end plate is a body of its own`);
          const gap = typeof j.gap === "number" ? j.gap : 0;
          scoped((s) => plate(name, raw.id, endPlateTool(oc, s, raw, gap, v.nodes[j.node], pair[0], pair[1], j.node)));
          break;
        }
        case "combine": {
          const target = need(raw.target);
          const others = raw.tools.map(need);
          scoped((s) => commit(new Map([[raw.target, combineBodies(oc, s, raw, target, others)]]), raw.tools));
          // A member combined with other material is a fabrication, not a length of stock.
          for (const n of [raw.target, ...raw.tools]) memberBodies.delete(n);
          // The tools' holes are in the target now.
          for (const h of holesIn(raw.tools)) holeBodies.get(h)!.add(raw.target);
          break;
        }
        case "mirror": {
          const at = planeOf(raw.plane);
          const plane = { normal: at.z, origin: at.origin };
          if (raw.bodies) {
            const listed = raw.bodies.map((n) => [n, need(n)] as const);
            scoped((s) => {
              const t = mirrorTrsf(oc, s, plane);
              const changed = new Map<string, TopoDS_Shape>();
              const copies = new Map<string, string>();
              for (const [name, body] of listed) {
                const image = transformed(oc, s, body, t);
                if (raw.merge) changed.set(name, mergeMirror(oc, s, name, body, image));
                else {
                  const copy = raw.newBody ?? `${name}${DERIVED_SUFFIX.mirror}`;
                  changed.set(copy, image);
                  copies.set(name, copy);
                  copyMember(s, name, copy, [t]);
                }
              }
              commit(changed);
              if (raw.merge) for (const [name] of listed) memberBodies.delete(name);
              copyHoles(raw.merge ? new Map(listed.map(([n]) => [n, n])) : copies);
            });
          } else {
            // A linear or circular pattern among the seeds: its copies are mirrored (each of its seeds at each of its
            // places, then mirrored), so the far side of a symmetric part gets the pattern too.
            const patternOf = (id: string) => v.features.find((vf) => vf.feature?.id === id && (vf.feature.op === "linearPattern" || vf.feature.op === "circularPattern"))?.feature as LinearPatternFeature | CircularPatternFeature | undefined;
            const ids = seedIds(raw);
            const seeds = ids.filter((id) => !patternOf(id)).map((id) => [id, seedOf(id, "mirror")] as const);
            const patterns = ids.flatMap((id) => {
              const pf = patternOf(id);
              return pf ? [{ id, pf, seeds: seedIds(pf).map((sid) => [sid, seedOf(sid, "mirror")] as const) }] : [];
            });
            if (bodies.size === 0) throw new OpError("nothing to mirror onto: there is no solid before this feature");
            scoped((s) => {
              const t = mirrorTrsf(oc, s, plane);
              const changed = new Map<string, TopoDS_Shape>();
              for (const [id, seed] of seeds) {
                repeat(s, [{ label: ids.length > 1 ? `the mirror of ${id}` : "the mirror", trsf: t }], seed, () => (ids.length === 1 && raw.newBody) || `${seed.newBody}${DERIVED_SUFFIX.mirror}`, "mirror", changed);
              }
              for (const p of patterns) {
                const instances = patternInstances(oc, s, ctx, p.pf).map((inst) => ({ ...inst, label: `the mirror of ${p.id}'s ${inst.label}`, trsf: s.track(t.Multiplied(inst.trsf)) }));
                for (const [, seed] of p.seeds) repeat(s, instances, seed, (k) => `${seed.newBody}_${instances[k].n}${DERIVED_SUFFIX.mirror}`, "mirror", changed);
              }
              commit(changed);
            });
            // A mirrored hole is one more of it.
            for (const [id] of seeds) for (const h of drilled.filter((x) => x.feature === id)) h.copies += 1;
          }
          break;
        }
        case "split": {
          const body = need(raw.body);
          const keep = raw.keep ?? "both";
          const other = raw.newBody ?? `${raw.body}${DERIVED_SUFFIX.split}`;
          if (keep === "both" && bodies.has(other)) throw new OpError(`a body "${other}" already exists; name the new piece with newBody`);
          scoped((s) => {
            let tool: SplitTool;
            if (raw.sketch) {
              // The sketch's closed profile, run through the body both ways along the sketch's normal.
              const profile = ctx.profile(raw.sketch, "split with");
              const z = profile.frame.z;
              const reach = Math.max(reachAlong(oc, s, body, profile.frame.origin, z), reachAlong(oc, s, body, profile.frame.origin, scale3(z, -1)), 1);
              tool = { solid: prism(oc, s, profileFaces(oc, s, profile), scale3(z, -reach), scale3(z, 2 * reach)) };
            } else {
              const at = planeOf(raw.plane!);
              tool = { plane: { normal: at.z, origin: at.origin } };
            }
            const r = splitPieces(oc, s, raw.body, body, tool, keep, raw.flip === true);
            if (keep === "both") commit(new Map([[raw.body, r.rest!], [other, r.piece!]]));
            else commit(new Map([[raw.body, (keep === "piece" ? r.piece : r.rest)!]]));
          });
          if (keep === "both") {
            // Both pieces of a member are lengths of it, along its line.
            const mb = memberBodies.get(raw.body);
            if (mb) memberBodies.set(other, { ...mb, id: other });
            // A hole in the body may be in either piece.
            for (const h of holesIn([raw.body])) holeBodies.get(h)!.add(other);
          }
          break;
        }
        case "move": {
          const listed = raw.bodies.map((n) => [n, need(n)] as const);
          scoped((s) => {
            const steps = moveTrsfs(oc, s, raw, (ref, path) => resolveDatum(ctx, ref, "plane", path));
            const changed = new Map<string, TopoDS_Shape>();
            const copies = new Map<string, string>();
            for (const [name, body] of listed) {
              let moved = body;
              for (const t of steps) moved = transformed(oc, s, moved, t);
              const to = raw.copy ? (raw.newBody ?? `${name}${DERIVED_SUFFIX.move}`) : name;
              if (raw.copy && bodies.has(to)) throw new OpError(`a body "${to}" already exists; name the copy with newBody`);
              changed.set(to, moved);
              copies.set(name, to);
              copyMember(s, name, to, steps, raw.copy ? to : memberBodies.get(name)?.id);
            }
            commit(changed);
            if (raw.copy) copyHoles(copies);
            else {
              // A hole whose bodies all moved goes with them.
              const names = new Set(raw.bodies);
              for (const h of holesIn(raw.bodies)) {
                if (![...holeBodies.get(h)!].every((n) => names.has(n))) continue;
                const to = transformLine(oc, s, h.entry, h.axis, steps);
                h.entry = to.from.map(r6) as Vec3;
                h.axis = to.dir.map(r6) as Vec3;
              }
            }
          });
          break;
        }
        case "deleteBody": {
          for (const n of raw.bodies ?? raw.keep!) need(n);
          const gone = raw.bodies ?? [...bodies.keys()].filter((n) => !raw.keep!.includes(n));
          if (gone.length >= bodies.size) throw new OpError("would delete every body: nothing of the part would be left");
          commit(new Map(), gone);
          for (const n of gone) memberBodies.delete(n);
          // A hole is gone with the last body it was in.
          for (const h of holesIn(gone)) for (const n of gone) holeBodies.get(h)!.delete(n);
          break;
        }
        default:
          // An op of the registry (src/features/<op>/kernel.ts); one that validates but has no kernel fails here, never silently.
          runKernelOp(ctx, raw);
      }
      if (facesBefore) madeFaces.set(raw.id, new Set([...signatures()].filter((sig) => !facesBefore.has(sig))));
      const warned = [...heals.map((h) => h.message), ...notes];
      features.push({ id: raw.id, op, ok: true, ...(warned.length ? { warnings: warned } : {}), ...(heals.length ? { heals } : {}), ...usesOf() });
    } catch (e) {
      const messages = e instanceof OpError ? e.message.split("\n") : [`kernel error: ${kernelMessage(oc, e)}`];
      const prefixed = messages.map((m) => `${raw.id}: ${m}`);
      // A failed feature leaves no tool behind for a pattern to repeat.
      const tool = tools.get(raw.id);
      if (tool) {
        tool.tool.delete();
        tools.delete(raw.id);
      }
      errors.push(...prefixed);
      features.push({ id: raw.id, op, ok: false, error: prefixed.join("\n"), ...usesOf() });
    }
  }
  }));

  for (const t of tools.values()) t.tool.delete();
  // Each joint checks its own work: the members it shaped must not overlap.
  for (const id of checks) {
    const built = new Map<string, TopoDS_Shape>();
    for (const m of shapes.shaped.get(id) ?? []) {
      const name = frame.get(m)!.f.newBody ?? m;
      const b = bodies.get(name);
      if (b) built.set(name, b);
    }
    const clash = scoped((s) => interference(oc, s, built));
    if (!clash.length) continue;
    const messages = clash.map((c) => `${id}: ${c.bodies[0]} and ${c.bodies[1]} still overlap by ${Math.round(c.volume * 1000) / 1000} mm³`);
    errors.push(...messages);
    const status = features.find((f) => f.id === id)!;
    status.ok = false;
    status.error = messages.join("\n");
  }
  if (bodies.size === 0 && errors.length === 0) errors.push("document: no solid; add an extrude");
  return result();

  /**
   * A pattern's copies of its seed, where the seed went: added to the same
   * body, as new bodies (seed_2, seed_3, ...), or cut from the same bodies.
   * Every copy must add or remove material. With `changed`, onto the bodies
   * as an earlier seed of the same feature left them there (and into it).
   */
  function repeat(s: Scope, instances: { label: string; trsf: Trsf }[], seed: Seed, nameOf: (k: number) => string, what = "pattern", changed = new Map<string, TopoDS_Shape>()): [Map<string, TopoDS_Shape>] {
    const now = (name: string) => changed.get(name) ?? need(name);
    instances.forEach((inst, k) => {
      const copy = transformed(oc, s, seed.tool, inst.trsf);
      if (seed.kind === "fuse" && seed.newBody) {
        const name = nameOf(k);
        if (bodies.has(name) || changed.has(name)) throw new OpError(`${inst.label}: a body "${name}" already exists`);
        changed.set(name, fuseInto(oc, s, null, copy, what));
        // A copy of a member is a member, along its line as it was made (the body may have moved or been combined since).
        if (seed.member) memberBodies.set(name, { ...seed.member, id: name, ...carryLine(oc, s, seed.member, [inst.trsf]) });
      } else if (seed.kind === "fuse") {
        const name = seed.into!;
        try {
          changed.set(name, fuseInto(oc, s, now(name), copy, what));
        } catch (e) {
          throw e instanceof OpError && e.message.startsWith("added no material") ? new OpError(`${inst.label} adds no material`) : e;
        }
      } else {
        const on = (seed.bodies ?? [...bodies.keys()]).map((n) => [n, now(n)] as [string, TopoDS_Shape]);
        let cut: Map<string, TopoDS_Shape>;
        try {
          cut = removeFrom(oc, s, on, copy, { listed: false, what, missed: "" });
        } catch (e) {
          throw e instanceof OpError && e.message.startsWith("removed no material") ? new OpError(`${inst.label} removes no material`) : e;
        }
        for (const [n, b] of cut) changed.set(n, b);
      }
    });
    return [changed];
  }
}

/** What a pattern repeats: a feature's tool, and where it went. */
export interface Seed {
  tool: TopoDS_Shape;
  kind: "fuse" | "cut";
  /** fuse: the body it was added to. */
  into?: string;
  /** fuse: the body it started. */
  newBody?: string;
  /** cut: the bodies it was limited to (null: every body). */
  bodies?: string[] | null;
  /** A member's tool: its line, where it was made. */
  member?: MemberLine;
}

/** A body that is a length of stock: the member it is, and the line it is measured along. */
export interface MemberLine {
  id: string;
  profile: string;
  designation: string;
  from: Vec3;
  dir: Vec3;
  /** Phase Q: the profile's axes (x across, y up the section) and its symmetry, for the cut list's end-cut orientation. */
  x?: Vec3;
  y?: Vec3;
  symmetry?: SectionSymmetry;
}

/** A member's line carried by transforms: its point, direction and the profile's axes. */
function carryLine(oc: OC, s: Scope, mb: MemberLine, steps: ReturnType<typeof mirrorTrsf>[]): Pick<MemberLine, "from" | "dir" | "x" | "y"> {
  const line = transformLine(oc, s, mb.from, mb.dir, steps);
  if (!mb.x || !mb.y) return line;
  return { ...line, x: transformLine(oc, s, mb.from, mb.x, steps).dir, y: transformLine(oc, s, mb.from, mb.y, steps).dir };
}

/**
 * A sketch's profile on its frame. Constraints that do not hold fail the
 * sketch; curves that make no closed profile do not: the sketch keeps them
 * (a path, a rib line) with the reason, for what needs a profile to report.
 */
function buildSketch(f: SketchFeature, frame: Frame): SketchProfile {
  const problems = checkConstraints(f.entities, f.constraints ?? []);
  if (problems.length > 0) throw new OpError(problems.join("\n"));
  const profile = buildProfile(f.entities);
  if (!profile.ok) return { frame, regions: [], area: 0, open: profile.error };
  return { frame, regions: profile.regions, area: profile.area };
}

/** The sketch drawn in world space, not yet known to be good. */
function overlay(f: SketchFeature, frame: Frame): SketchOverlay {
  const mark = (e: SketchEntity) => (isReference(e) ? { reference: true } : {});
  return {
    id: f.id,
    ok: false,
    frame,
    polylines: f.entities.flatMap((e) =>
      entityPolylines(e).map((pts) => ({ construction: isConstruction(e), ...mark(e), points: pts.map((p) => to3D(frame, p)) })),
    ),
    points: f.entities.flatMap((e) => (e.type === "point" ? [{ at: to3D(frame, e.at), ...mark(e) }] : [])),
    entities: f.entities,
  };
}

function r6(x: number): number {
  return Math.round(x * 1e6) / 1e6 + 0;
}

function kernelMessage(oc: OC, e: unknown): string {
  if (e instanceof Error) return e.message;
  try {
    const [type, message] = (oc as unknown as { getExceptionMessage(e: unknown): [string, string] }).getExceptionMessage(e);
    return `${type}${message ? `: ${message}` : ""}`;
  } catch {
    return String(e);
  }
}

/**
 * How far a member put on a sketch line has left it, in words, or null when
 * it is still on it (or the line can't be found, which validation says).
 */
function offItsLine(m: MemberFeature, input: unknown, params: Record<string, number>, frames?: Record<string, Frame>): string | null {
  const features = isRecord(input) && Array.isArray(input.features) ? (input.features as unknown[]) : [];
  const { sketch, entity } = m.along!;
  const a = resolveNodeLink(features, { sketch, point: `${entity}.start` }, params, frames);
  const b = resolveNodeLink(features, { sketch, point: `${entity}.end` }, params, frames);
  if (!a.ok || !b.ok) return null;
  const d = (p: Vec3, q: Vec3) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  const off = Math.min(Math.max(d(m.from, a.at), d(m.to, b.at)), Math.max(d(m.from, b.at), d(m.to, a.at)));
  if (off <= 0.01) return null;
  return `${m.id} is ${Math.round(off * 10) / 10} mm off its sketch line (${sketch}'s ${entity}): its end follows a corner another sketch moved; move the line to match, or put the member on it again`;
}

