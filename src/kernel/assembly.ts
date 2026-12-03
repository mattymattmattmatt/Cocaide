// An assembly in the kernel: each part its components use, rebuilt once,
// and each component's solid placed (x ↦ R·x + t) under its own name: what
// the assembly's STEP file and its interference check are made of.

import { isMeshPart } from "../mesh/meshPart";
import { isSubAssembly, MAX_DEPTH, subAssemblyParts } from "../assembly/subassembly";
import type { TopoDS_Shape } from "replicad-opencascadejs";
import { areaOf, boundingBoxOf, volumeOf } from "./measure";
import { scoped, type OC, type Scope } from "./oc";
import { roundTo } from "../geom/vec";
import { compoundOf } from "./ops";
import { materialAlong } from "./hole";
import { rebuild, type RebuildResult } from "./rebuild";
import { exportSTEP } from "./step";
import { componentLook, partLooks, type ItemLook } from "./stepColours";
import type { Appearance } from "../doc/types";

export interface PlacedComponent {
  id: string;
  part: string;
  R: number[][];
  t: number[];
  /** Its own colour, over its part's (the STEP file carries it). */
  appearance?: Appearance;
}

/** Runs `use` with each component's placed solid (components whose part didn't build are left out, and named). */
export function withAssemblyShapes<T>(oc: OC, s: Scope, parts: Record<string, unknown>, components: PlacedComponent[], use: (shapes: { name: string; shape: TopoDS_Shape }[], missing: string[], built: Map<string, RebuildResult>) => T): T {
  const built = new Map<string, RebuildResult>();
  const moved = (shape: TopoDS_Shape, R: number[][], t: number[]) => {
    const trsf = s.track(new oc.gp_Trsf());
    trsf.SetValues(R[0][0], R[0][1], R[0][2], t[0], R[1][0], R[1][1], R[1][2], t[1], R[2][0], R[2][1], R[2][2], t[2]);
    return s.track(s.track(new oc.BRepBuilderAPI_Transform(shape, trsf, true, false)).Shape());
  };
  /**
   * A part's solid in its own frame (`key` names it for reuse), or null when it has none. A sub-assembly: its
   * components' solids placed where it keeps them, one compound (a mesh part in it left out); null if none built.
   */
  const solidOf = (key: string, doc: unknown, depth: number): TopoDS_Shape | null => {
    // A mesh part (a .glb model) has no solid: left out of what needs one.
    if (isMeshPart(doc)) return null;
    if (isSubAssembly(doc) && depth <= MAX_DEPTH) {
      const shapes = subAssemblyParts(doc as Record<string, unknown>).flatMap((c) => {
        const sh = solidOf(`${key}/${c.key}`, c.part, depth + 1);
        return sh ? [moved(sh, c.R, c.t)] : [];
      });
      return shapes.length ? compoundOf(oc, s, shapes) : null;
    }
    let r = built.get(key);
    if (!r) {
      r = rebuild(doc, oc);
      built.set(key, r);
    }
    return r.solid ?? null;
  };
  try {
    const shapes: { name: string; shape: TopoDS_Shape }[] = [];
    const missing: string[] = [];
    for (const k of components) {
      if (isMeshPart(parts[k.part])) continue;
      const solid = solidOf(k.part, parts[k.part], 0);
      if (!solid) {
        missing.push(k.id);
        continue;
      }
      shapes.push({ name: k.id, shape: moved(solid, k.R, k.t) });
    }
    return use(shapes, missing, built);
  } finally {
    for (const r of built.values()) r.dispose();
  }
}

/** The assembly as a STEP file: one named solid per component, each coloured as it looks (its own colour, else its part's). */
export function assemblySTEP(oc: OC, s: Scope, name: string, parts: Record<string, unknown>, components: PlacedComponent[]): string {
  return withAssemblyShapes(oc, s, parts, components, (shapes, missing, built) => {
    if (missing.length) throw new Error(`${missing.join(", ")}: ${missing.length === 1 ? "its part doesn't" : "their parts don't"} build`);
    if (!shapes.length) throw new Error("the assembly has no components to export");
    const partLook = new Map<string, Map<string, ItemLook> | null>();
    const looks = new Map<string, ItemLook>();
    for (const k of components) {
      const r = built.get(k.part);
      if (!r) continue;
      if (!partLook.has(k.part)) partLook.set(k.part, partLooks(oc, s, r, parts[k.part]));
      const look = componentLook(k.appearance ?? null, partLook.get(k.part)!, r.bodies);
      if (look) looks.set(k.id, look);
    }
    return exportSTEP(oc, compoundOf(oc, s, shapes.map((x) => x.shape)), name, null, shapes, {}, looks.size ? looks : null);
  });
}

/**
 * Pairs of components that share volume, with how much. Solid by solid: a component made of many bodies (a frame of
 * hundreds of members) is never intersected whole, only its solids whose boxes meet another component's, each pair in
 * its own scope so a large assembly doesn't hold every intermediate shape at once.
 */
export function assemblyInterference(oc: OC, s: Scope, parts: Record<string, unknown>, components: PlacedComponent[]): { components: [string, string]; volume: number; depth?: number }[] {
  return withAssemblyShapes(oc, s, parts, components, (shapes) => {
    type Piece = { comp: number; shape: TopoDS_Shape; min: number[]; max: number[] };
    const pieces: Piece[] = [];
    shapes.forEach((x, comp) => {
      const ex = s.track(new oc.TopExp_Explorer(x.shape, oc.TopAbs_ShapeEnum.TopAbs_SOLID, oc.TopAbs_ShapeEnum.TopAbs_SHAPE));
      for (; ex.More(); ex.Next()) {
        const shape = s.track(ex.Current());
        const box = boundingBoxOf(oc, s, shape);
        if (box) pieces.push({ comp, shape, min: box.min, max: box.max });
      }
    });
    // Sweep along x: only pieces whose x ranges meet are compared further.
    pieces.sort((a, b) => a.min[0] - b.min[0]);
    const shared = new Map<string, { a: number; b: number; v: number; area: number }>();
    for (let i = 0; i < pieces.length; i++) {
      const a = pieces[i];
      for (let j = i + 1; j < pieces.length && pieces[j].min[0] < a.max[0] - TOL; j++) {
        const b = pieces[j];
        if (a.comp === b.comp || ![1, 2].every((k) => a.min[k] < b.max[k] - TOL && b.min[k] < a.max[k] - TOL)) continue;
        const got = scoped((t) => {
          const common = t.track(new oc.BRepAlgoAPI_Common(a.shape, b.shape, t.track(new oc.Message_ProgressRange())));
          if (!common.IsDone()) return null;
          const out = t.track(common.Shape());
          const v = volumeOf(oc, t, out);
          return v > 1e-6 ? { v, area: areaOf(oc, t, out) } : null;
        });
        if (!got) continue;
        const [lo, hi] = a.comp < b.comp ? [a.comp, b.comp] : [b.comp, a.comp];
        const key = `${lo} ${hi}`;
        const acc = shared.get(key) ?? { a: lo, b: hi, v: 0, area: 0 };
        acc.v += got.v;
        acc.area += got.area;
        shared.set(key, acc);
      }
    }
    return [...shared.values()]
      .sort((x, y) => x.a - y.a || x.b - y.b)
      .map((x) => ({ components: [shapes[x.a].name, shapes[x.b].name] as [string, string], volume: roundTo(x.v, 6), ...(x.area > 0 ? { depth: roundTo((2 * x.v) / x.area, 6) } : {}) }));
  });
}

const TOL = 1e-6;

/**
 * Where each line runs through material, by component: `lines` from `at` along `dir` (unit) for `length` mm, and for
 * each the stretches inside each component's solids, as distances along it. Components named in `skip` (fasteners)
 * are left out; only solids whose boxes meet a line are cut (the caller leaves out components far from every line).
 */
export function assemblyMaterialAlong(
  oc: OC,
  s: Scope,
  parts: Record<string, unknown>,
  components: PlacedComponent[],
  lines: { at: number[]; dir: number[]; length: number }[],
  skip: string[] = [],
): { component: string; from: number; to: number }[][] {
  const out: { component: string; from: number; to: number }[][] = lines.map(() => []);
  const near = (min: number[], max: number[], a: number[], b: number[]) => [0, 1, 2].every((k) => Math.min(a[k], b[k]) <= max[k] + 1e-6 && Math.max(a[k], b[k]) >= min[k] - 1e-6);
  return withAssemblyShapes(oc, s, parts, components.filter((k) => !skip.includes(k.id)), (shapes) => {
    for (const x of shapes) {
      const ex = s.track(new oc.TopExp_Explorer(x.shape, oc.TopAbs_ShapeEnum.TopAbs_SOLID, oc.TopAbs_ShapeEnum.TopAbs_SHAPE));
      for (; ex.More(); ex.Next()) {
        const solid = s.track(ex.Current());
        const box = boundingBoxOf(oc, s, solid);
        if (!box) continue;
        lines.forEach((L, i) => {
          const end = [0, 1, 2].map((k) => L.at[k] + L.dir[k] * L.length);
          if (!near(box.min, box.max, L.at, end)) return;
          scoped((t) => {
            for (const [from, to] of materialAlong(oc, t, solid, L.at as [number, number, number], L.dir as [number, number, number], L.length)) out[i].push({ component: x.name, from: roundTo(from, 6), to: roundTo(to, 6) });
          });
        });
      }
    }
    for (const o of out) o.sort((a, b) => a.from - b.from);
    return out;
  });
}
