// The operations. Each builds its tool and applies it to one body or several
// (Phase H), or throws OpError with a message the agent can act on. Every
// result is verified (valid solid, material actually added or removed) before
// it is accepted.

import type { TopoDS_Face, TopoDS_Shape } from "replicad-opencascadejs";
import type {
  CombineFeature,
  DatumRef,
  EndCapFeature,
  EndPlateFeature,
  GussetFeature,
  MemberFeature,
  ProfileDef,
  HoleFeature,
  MoveFeature,
  Vec2,
  Vec3,
} from "../doc/types";
import { to3D, type Frame } from "../geom/frame";
import { reach, placeSection, type PlacedSection } from "../geom/member";
import { arcMid, buildProfile, type EllipseSeg, type Loop, type Region, type SplineSeg } from "../geom/profile";
import type { CutPlane, MemberEnds } from "../weldment/joints";
import { add3, cross3, dot3, len3, normalize3, roundTo, scale3, sub3 } from "../geom/vec";
import { boundingBoxOf, isValidShape, volumeOf } from "./measure";
import { type OC, type Scope } from "./oc";
import { countSubShapes } from "./topology";

export class OpError extends Error {}

/**
 * What a sketch feature leaves behind for the features that consume it: its
 * plane frame (resolved, for a sketch placed by reference) and its closed
 * regions. A sketch whose curves make no closed profile (an open chain, a
 * path, crossing lines) still builds: `regions` is empty and `open` says why,
 * for a feature that needs a closed profile to report.
 */
export interface SketchProfile {
  frame: Frame;
  regions: Region[];
  /** Total enclosed area, from exact 2D geometry. */
  area: number;
  /** Why the curves are no closed profile ("profile is open at [0, 0] (start of "l1")"), when they are not. */
  open?: string;
}

/** Volume (mm³) below which material counts as not added or removed. */
export const VOLUME_EPS = 1e-9;

// ------------------------------------------------------------ primitives

/** gp_Pnt, gp_Dir and gp_Vec from a Vec3, tracked in `s`. */
export const pnt = (oc: OC, s: Scope, v: Vec3) => s.track(new oc.gp_Pnt(v[0], v[1], v[2]));
export const dir = (oc: OC, s: Scope, v: Vec3) => s.track(new oc.gp_Dir(v[0], v[1], v[2]));
export const vec = (oc: OC, s: Scope, v: Vec3) => s.track(new oc.gp_Vec(v[0], v[1], v[2]));

/**
 * An ellipse or a spline segment as an edge maker. An ellipse is a gp_Elips
 * (OCCT wants its major radius the larger, so a drawn "major" shorter than the
 * minor swaps axes and shifts the parameter a quarter turn); a part of one is
 * trimmed by parameter, built counter-clockwise and reversed when it runs the
 * other way. A spline is the very curve the sketch shows: an open one through
 * GeomAPI_Interpolate with the sketch's chord-length parameters and end
 * derivatives (that pins the cubic down exactly), a closed one as the B-spline
 * of its cubic pieces with the inner knots reduced to simple ones (exact, as
 * the curve is twice differentiable there). Tracked in `s`.
 */
export function curveEdge(oc: OC, s: Scope, frame: Frame, seg: EllipseSeg | SplineSeg) {
  const p3 = (p: Vec2) => pnt(oc, s, to3D(frame, p));
  if (seg.kind === "ellipse") {
    const swap = seg.ry > seg.rx;
    const [R, r] = swap ? [seg.ry, seg.rx] : [seg.rx, seg.ry];
    const along: Vec2 = swap ? [-seg.u[1], seg.u[0]] : seg.u;
    const xDir = sub3(to3D(frame, [seg.c[0] + along[0], seg.c[1] + along[1]]), to3D(frame, seg.c));
    const ax2 = s.track(new oc.gp_Ax2(p3(seg.c), dir(oc, s, frame.z), dir(oc, s, xDir)));
    const elips = s.track(new oc.gp_Elips(ax2, R, r));
    // In the swapped frame the parameter is a quarter turn behind (cos t·u + sin t·v = cos(t − π/2)·v + sin(t − π/2)·(−u)).
    const shift = swap ? -Math.PI / 2 : 0;
    if (Math.abs(seg.sweep) >= 2 * Math.PI - 1e-12) {
      const mk = s.track(new oc.BRepBuilderAPI_MakeEdge(elips, seg.start + shift, seg.start + shift + 2 * Math.PI));
      if (seg.sweep < 0 && mk.IsDone()) return { mk, reversed: true };
      return { mk, reversed: false };
    }
    const lo = Math.min(seg.start, seg.start + seg.sweep) + shift;
    const mk = s.track(new oc.BRepBuilderAPI_MakeEdge(elips, lo, lo + Math.abs(seg.sweep)));
    return { mk, reversed: seg.sweep < 0 };
  }
  const c = seg.curve;
  // A spline through points; an exact one (a glyph's curves) is built from its pieces as they are, below.
  if (!c.closed && !c.exact) {
    const n = c.points.length;
    const pts = s.track(new oc.NCollection_Array1_gp_Pnt(1, n));
    c.points.forEach((p, i) => pts.SetValue(i + 1, p3(p)));
    const params = s.track(new oc.NCollection_Array1_double(1, n));
    c.knots.forEach((k, i) => params.SetValue(i + 1, k));
    const interp = s.track(new oc.GeomAPI_Interpolate(s.track(new oc.NCollection_HArray1_gp_Pnt(pts)), s.track(new oc.NCollection_HArray1_double(params)), false, 1e-9));
    const d = (v: Vec2) => vec(oc, s, sub3(to3D(frame, v), to3D(frame, [0, 0])));
    interp.Load(d(c.derivs[0]), d(c.derivs[n - 1]), false);
    interp.Perform();
    if (!interp.IsDone()) throw new OpError(`could not build spline "${seg.entity}" through its points`);
    return { mk: s.track(new oc.BRepBuilderAPI_MakeEdge(interp.Curve())), reversed: false };
  }
  const m = c.spans.length;
  const poles = s.track(new oc.NCollection_Array1_gp_Pnt(1, 3 * m + 1));
  let k = 1;
  c.spans.forEach((b, i) => (i === 0 ? b : b.slice(1)).forEach((p) => poles.SetValue(k++, p3(p))));
  const knots = s.track(new oc.NCollection_Array1_double(1, m + 1));
  const mults = s.track(new oc.NCollection_Array1_int(1, m + 1));
  c.knots.forEach((t, i) => {
    knots.SetValue(i + 1, t);
    mults.SetValue(i + 1, i === 0 || i === m ? 4 : 3);
  });
  const curve = s.track(new oc.Geom_BSplineCurve(poles, knots, mults, 3, false));
  for (let i = 2; i <= m; i++) curve.RemoveKnot(i, 1, 1e-7);
  return { mk: s.track(new oc.BRepBuilderAPI_MakeEdge(curve)), reversed: false };
}

/** One loop of a profile as a wire in the model (lines, arcs, whole circles, ellipses, splines). Tracked in `s`. */
export function loopWire(oc: OC, s: Scope, frame: Frame, loop: Loop) {
  const wire = s.track(new oc.BRepBuilderAPI_MakeWire());
  for (const seg of loop.segs) {
    let edge;
    if (seg.kind === "ellipse" || seg.kind === "spline") {
      const { mk, reversed } = curveEdge(oc, s, frame, seg);
      if (!mk.IsDone()) throw new OpError(`could not build an edge for "${seg.entity}"`);
      const e = s.track(mk.Edge());
      wire.Add(reversed ? s.track(oc.TopoDS.Edge(s.track(e.Reversed()))) : e);
      continue;
    }
    if (seg.kind === "line") {
      edge = s.track(new oc.BRepBuilderAPI_MakeEdge(pnt(oc, s, to3D(frame, seg.a)), pnt(oc, s, to3D(frame, seg.b))));
    } else if (Math.abs(seg.sweep) >= 2 * Math.PI - 1e-12) {
      const axis = seg.sweep > 0 ? frame.z : scale3(frame.z, -1);
      const ax2 = s.track(new oc.gp_Ax2(pnt(oc, s, to3D(frame, seg.c)), dir(oc, s, axis), dir(oc, s, frame.x)));
      const circ = s.track(new oc.gp_Circ(ax2, seg.r));
      edge = s.track(new oc.BRepBuilderAPI_MakeEdge(circ));
    } else {
      const arc = s.track(
        new oc.GC_MakeArcOfCircle(
          pnt(oc, s, to3D(frame, seg.a)),
          pnt(oc, s, to3D(frame, arcMid(seg))),
          pnt(oc, s, to3D(frame, seg.b)),
        ),
      );
      // Value() is a reference into the builder, not a copy: the builder owns it.
      edge = s.track(new oc.BRepBuilderAPI_MakeEdge(arc.Value()));
    }
    if (!edge.IsDone()) throw new OpError(`could not build an edge for "${seg.entity}"`);
    wire.Add(s.track(edge.Edge()));
  }
  if (!wire.IsDone()) throw new OpError(`profile loop through "${loop.segs[0].entity}" did not close into a wire`);
  return s.track(wire.Wire());
}

/** One planar face per region, holes included. The face area is checked against the 2D area. */
export function profileFaces(oc: OC, s: Scope, profile: SketchProfile): TopoDS_Face[] {
  const { frame } = profile;
  const ax3 = s.track(new oc.gp_Ax3(pnt(oc, s, frame.origin), dir(oc, s, frame.z), dir(oc, s, frame.x)));
  const plane = s.track(new oc.gp_Pln(ax3));
  return profile.regions.map((region) => {
    const mf = s.track(new oc.BRepBuilderAPI_MakeFace(plane, loopWire(oc, s, frame, region.outer), true));
    for (const hole of region.holes) mf.Add(loopWire(oc, s, frame, hole));
    if (!mf.IsDone()) throw new OpError(`could not build a face for the profile through "${region.outer.segs[0].entity}"`);
    const face = s.track(mf.Face());
    const props = s.track(new oc.GProp_GProps());
    // Bounded by an ellipse or a spline, the face's area needs the kernel's adaptive integration (the plain one
    // is exact only for lines and arcs); the sketch's area is exact either way. A spline face is allowed a
    // little more, as its integration converges more slowly.
    const curved = [region.outer, ...region.holes].flatMap((l) => l.segs).filter((g) => g.kind === "ellipse" || g.kind === "spline");
    if (curved.length) oc.BRepGProp.SurfaceProperties(face, props, 1e-10, false);
    else oc.BRepGProp.SurfaceProperties(face, props, false, false);
    const expected = region.outer.area + region.holes.reduce((t, h) => t + h.area, 0);
    const splines = curved.some((g) => g.kind === "spline");
    if (Math.abs(props.Mass() - expected) > (splines ? 1e-5 : 1e-6) * Math.max(1, expected)) {
      throw new OpError(
        `profile face area ${roundTo(props.Mass(), 6)} does not match the sketch area ${roundTo(expected, 6)}`,
      );
    }
    return face;
  });
}

/** Each face moved by `offset`, then swept along `length` (a vector), as one solid or a compound of them. */
export function prism(oc: OC, s: Scope, faces: TopoDS_Face[], offset: Vec3, length: Vec3): TopoDS_Shape {
  const solids = faces.map((face) => {
    let base: TopoDS_Shape = face;
    if (len3(offset) > 0) {
      const t = s.track(new oc.gp_Trsf());
      t.SetTranslation(vec(oc, s, offset));
      base = s.track(s.track(new oc.BRepBuilderAPI_Transform(face, t, true, false)).Shape());
    }
    const p = s.track(new oc.BRepPrimAPI_MakePrism(base, vec(oc, s, length), false, true));
    if (!p.IsDone()) throw new OpError("the extrusion failed in the kernel");
    return s.track(p.Shape());
  });
  return compoundOf(oc, s, solids);
}

/** One shape, or a compound of several (tracked in `s`). */
export function compoundOf(oc: OC, s: Scope, shapes: TopoDS_Shape[]): TopoDS_Shape {
  if (shapes.length === 1) return shapes[0];
  const builder = s.track(new oc.TopoDS_Builder());
  const compound = s.track(new oc.TopoDS_Compound());
  builder.MakeCompound(compound);
  for (const sh of shapes) builder.Add(compound, sh);
  return compound;
}

export type BooleanKind = "fuse" | "cut";

/** Boolean, then merge coplanar faces and collinear edges so selectors see whole faces. */
export function boolean(oc: OC, s: Scope, kind: BooleanKind, a: TopoDS_Shape, b: TopoDS_Shape): TopoDS_Shape {
  const progress = s.track(new oc.Message_ProgressRange());
  const op = s.track(kind === "fuse" ? new oc.BRepAlgoAPI_Fuse(a, b, progress) : new oc.BRepAlgoAPI_Cut(a, b, progress));
  if (!op.IsDone()) throw new OpError(`the ${kind} boolean failed in the kernel`);
  return unify(oc, s, s.track(op.Shape()));
}

export function unify(oc: OC, s: Scope, shape: TopoDS_Shape): TopoDS_Shape {
  const u = s.track(new oc.ShapeUpgrade_UnifySameDomain(shape, true, true, false));
  u.Build();
  return s.track(u.Shape());
}

/** Length along `d` from `from` to the far side of the shape, plus a margin. */
export function reachAlong(oc: OC, s: Scope, shape: TopoDS_Shape, from: Vec3, d: Vec3): number {
  const bb = boundingBoxOf(oc, s, shape);
  if (!bb) return 0;
  let far = -Infinity;
  for (let i = 0; i < 8; i++) {
    const corner: Vec3 = [i & 1 ? bb.max[0] : bb.min[0], i & 2 ? bb.max[1] : bb.min[1], i & 4 ? bb.max[2] : bb.min[2]];
    far = Math.max(far, dot3(sub3(corner, from), d));
  }
  const diag = len3(sub3(bb.max, bb.min));
  return far + 1 + 0.01 * diag;
}

// ------------------------------------------------------- extrude and cut

// The extrude or cut's tool (its end conditions, draft, thin walls, regions) is in extrude.ts.

/** `sketch "s1" has no closed profile to extrude: profile is open at ...` */
export function noClosedProfile(sketch: string, profile: SketchProfile, verb: string): string {
  return `sketch "${sketch}" has no closed profile to ${verb}${profile.open ? `: ${profile.open}` : ""}`;
}

/** The body with the tool added, or the tool itself as a new body. In scope `s`. */
export function fuseInto(oc: OC, s: Scope, body: TopoDS_Shape | null, tool: TopoDS_Shape, what: string): TopoDS_Shape {
  if (!body) {
    if (!isValidShape(oc, s, tool)) throw new OpError(`the ${what} produced an invalid solid`);
    return tool;
  }
  const before = volumeOf(oc, s, body);
  const result = boolean(oc, s, "fuse", body, tool);
  const after = volumeOf(oc, s, result);
  if (!isValidShape(oc, s, result)) throw new OpError(`the ${what} produced an invalid solid`);
  if (after - before <= VOLUME_EPS * Math.max(1, before)) {
    throw new OpError(`added no material: the ${what} lies entirely inside the existing solid`);
  }
  return result;
}

/**
 * Cuts the tool from each target body. A body the tool misses is left as it
 * is, unless it was listed by name: then it must lose material. At least one
 * body must. Returns the changed bodies, in scope `s`.
 */
export function removeFrom(
  oc: OC,
  s: Scope,
  targets: [string, TopoDS_Shape][],
  tool: TopoDS_Shape,
  opts: { listed: boolean; what: string; missed: string },
): Map<string, TopoDS_Shape> {
  const changed = new Map<string, TopoDS_Shape>();
  const single = targets.length === 1 && !opts.listed;
  const toolBox = boundingBoxOf(oc, s, tool);
  for (const [name, body] of targets) {
    if (!single && toolBox && !boxesMeet(toolBox, boundingBoxOf(oc, s, body))) {
      if (opts.listed) throw new OpError(`removed no material from body "${name}"${opts.missed ? `: ${opts.missed}` : ""}`);
      continue;
    }
    const before = volumeOf(oc, s, body);
    const result = boolean(oc, s, "cut", body, tool);
    const after = volumeOf(oc, s, result);
    if (!isValidShape(oc, s, result)) throw new OpError(`the ${opts.what} produced an invalid solid${single ? "" : ` in body "${name}"`}`);
    if (before - after <= VOLUME_EPS * Math.max(1, before)) {
      if (opts.listed) throw new OpError(`removed no material from body "${name}"${opts.missed ? `: ${opts.missed}` : ""}`);
      continue;
    }
    changed.set(name, result);
  }
  if (changed.size === 0) throw new OpError(opts.missed ? `removed no material: ${opts.missed}` : "removed no material");
  return changed;
}

/**
 * What the body and the tool have in common (an intersect operation). It must
 * be one valid solid with volume, smaller than the body. In scope `s`.
 */
export function commonWith(oc: OC, s: Scope, name: string, body: TopoDS_Shape, tool: TopoDS_Shape, what: string): TopoDS_Shape {
  const op = s.track(new oc.BRepAlgoAPI_Common(body, tool, s.track(new oc.Message_ProgressRange())));
  if (!op.IsDone()) throw new OpError(`the ${what}'s intersect with body "${name}" failed in the kernel`);
  const result = unify(oc, s, s.track(op.Shape()));
  const before = volumeOf(oc, s, body);
  const after = volumeOf(oc, s, result);
  if (after <= VOLUME_EPS * Math.max(1, before)) throw new OpError(`the ${what} does not overlap body "${name}": their common part is empty`);
  if (!isValidShape(oc, s, result)) throw new OpError(`the ${what}'s intersect with body "${name}" produced an invalid solid`);
  if (before - after <= VOLUME_EPS * Math.max(1, before)) throw new OpError(`the ${what} holds all of body "${name}": intersecting removes nothing`);
  return result;
}

export function boxesMeet(a: { min: Vec3; max: Vec3 }, b: { min: Vec3; max: Vec3 } | null): boolean {
  if (!b) return false;
  const tol = 1e-6;
  return [0, 1, 2].every((i) => a.min[i] <= b.max[i] + tol && b.min[i] <= a.max[i] + tol);
}

// ------------------------------------------------------------------ hole

/** Where a hole was drilled: its centre on the face, the direction into the part, and how deep. */
export interface Drilled {
  entry: Vec3;
  into: Vec3;
  length: number;
}

// Where holes go and how deep is in hole.ts.

/**
 * The hole as one solid of revolution: a closed (radius, depth) profile spun
 * about the hole axis. depth 0 is the face, positive goes into the material.
 */
export function holeTool(oc: OC, s: Scope, f: Pick<HoleFeature, "diameter" | "counterbore" | "countersink">, entry: Vec3, into: Vec3, radial: Vec3, length: number, wall = length) {
  // `wall` is where the first material along the axis ends: a counterbore or countersink must stop inside it.
  const r = f.diameter / 2;
  const profile: Vec2[] = [[0, 0]];
  if (f.counterbore) {
    if (f.counterbore.depth >= Math.min(length, wall)) throw new OpError("the counterbore reaches through the part");
    profile.push([f.counterbore.diameter / 2, 0], [f.counterbore.diameter / 2, f.counterbore.depth], [r, f.counterbore.depth]);
  } else if (f.countersink) {
    const rs = f.countersink.diameter / 2;
    const sink = (rs - r) / Math.tan(((f.countersink.angle / 2) * Math.PI) / 180);
    if (sink >= Math.min(length, wall)) throw new OpError("the countersink reaches through the part");
    profile.push([rs, 0], [r, sink]);
  } else {
    profile.push([r, 0]);
  }
  profile.push([r, length], [0, length]);

  const at = (p: Vec2): Vec3 => add3(entry, add3(scale3(radial, p[0]), scale3(into, p[1])));
  const wire = s.track(new oc.BRepBuilderAPI_MakeWire());
  profile.forEach((p, i) => {
    const q = profile[(i + 1) % profile.length];
    wire.Add(s.track(s.track(new oc.BRepBuilderAPI_MakeEdge(pnt(oc, s, at(p)), pnt(oc, s, at(q)))).Edge()));
  });
  const face = s.track(s.track(new oc.BRepBuilderAPI_MakeFace(s.track(wire.Wire()), true)).Face());
  const axis = s.track(new oc.gp_Ax1(pnt(oc, s, entry), dir(oc, s, into)));
  const revol = s.track(new oc.BRepPrimAPI_MakeRevol(face, axis, 2 * Math.PI, false));
  if (!revol.IsDone()) throw new OpError("could not build the hole tool");
  return s.track(revol.Shape());
}

// Fillet and chamfer are in edgeTreat.ts.

// -------------------------------------------------------------- patterns

// Where a pattern's copies go is in pattern.ts.

export function transformed(oc: OC, s: Scope, shape: TopoDS_Shape, trsf: ReturnType<typeof identity>): TopoDS_Shape {
  return s.track(s.track(new oc.BRepBuilderAPI_Transform(shape, trsf, true, false)).Shape());
}

// ---------------------------------------------------------------- member

/**
 * A straight member: the profile at its size, placed on the line (its anchor,
 * or its `align` point), swept from `from` to `to`. A joint's ends extend it
 * past a node and cut it on planes. In scope `s`.
 */
export function memberTool(oc: OC, s: Scope, f: MemberFeature, def: ProfileDef, ends?: MemberEnds): TopoDS_Shape {
  const r = placeSection(f, def);
  if (!r.ok) throw new OpError(r.error);
  const { placed } = r;
  const before = ends?.start.extend ?? 0;
  const after = ends?.end.extend ?? 0;
  const start = sub3(f.from, scale3(placed.dir, before));
  const tool0 = prism(oc, s, profileFaces(oc, s, sectionAt3D(placed, start)), [0, 0, 0], scale3(placed.dir, placed.length + before + after));
  let tool = tool0;
  for (const [side, plane] of [...(ends?.start.planes ?? []).map((p) => ["start", p] as const), ...(ends?.end.planes ?? []).map((p) => ["end", p] as const)]) {
    tool = cutHalfSpace(oc, s, tool, plane);
    if (countSubShapes(oc, s, tool, "solid") !== 1 || volumeOf(oc, s, tool) <= VOLUME_EPS) {
      throw new OpError(`the joint at its ${side} (${(side === "start" ? ends!.start : ends!.end).joint}) cuts it away or in two`);
    }
  }
  if (!isValidShape(oc, s, tool)) throw new OpError("the member produced an invalid solid");
  return tool;
}

/** A placed section as a sketch profile whose plane passes through `at` on the member's line. */
function sectionAt3D(placed: PlacedSection, at: Vec3, outerOnly = false): SketchProfile {
  const { frame, on, props } = placed;
  const origin = sub3(at, add3(scale3(frame.x, on[0]), scale3(frame.y, on[1])));
  const regions = outerOnly ? props.regions.map((r) => ({ ...r, holes: [] })) : props.regions;
  const area = regions.reduce((t, r) => t + r.outer.area + r.holes.reduce((h, x) => h + x.area, 0), 0);
  return { frame: { ...frame, origin }, regions, area };
}

/** The shape with everything on the normal's side of the plane cut away. */
export function cutHalfSpace(oc: OC, s: Scope, shape: TopoDS_Shape, plane: CutPlane): TopoDS_Shape {
  const pln = s.track(new oc.gp_Pln(pnt(oc, s, plane.point), dir(oc, s, plane.normal)));
  const face = s.track(s.track(new oc.BRepBuilderAPI_MakeFace(pln)).Face());
  const half = s.track(new oc.BRepPrimAPI_MakeHalfSpace(face, pnt(oc, s, add3(plane.point, plane.normal))));
  return boolean(oc, s, "cut", shape, s.track(half.Solid()));
}

/** Where a member's end is, once its joint has extended it, and the way out of the member there. */
export function memberEndAt(f: MemberFeature, placed: PlacedSection, end: "start" | "end", ends?: MemberEnds): { at: Vec3; out: Vec3 } {
  return end === "start"
    ? { at: sub3(f.from, scale3(placed.dir, ends?.start.extend ?? 0)), out: scale3(placed.dir, -1) }
    : { at: add3(f.to, scale3(placed.dir, ends?.end.extend ?? 0)), out: placed.dir };
}

/** A plate of the section's outline (holes closed) on a member's square end, `thickness` thick. In scope `s`. */
export function endCapTool(oc: OC, s: Scope, f: EndCapFeature, member: MemberFeature, placed: PlacedSection, ends?: MemberEnds): TopoDS_Shape {
  const cut = ends?.[f.end];
  if (cut && cut.planes.length) throw new OpError(`the ${f.end} of ${member.id} is cut by ${cut.joint}; an end cap goes on a square end`);
  const { at, out } = memberEndAt(member, placed, f.end, ends);
  const tool = prism(oc, s, profileFaces(oc, s, sectionAt3D(placed, at, true)), [0, 0, 0], scale3(out, f.thickness));
  if (!isValidShape(oc, s, tool)) throw new OpError("the end cap produced an invalid solid");
  return tool;
}

/**
 * A triangular plate in the inside corner of two members at a node: in the
 * plane of their lines, centred on their sections, its corner where their
 * inner faces meet, its legs `size` along each. In scope `s`.
 */
export function gussetTool(oc: OC, s: Scope, f: GussetFeature, node: Vec3, a: { f: MemberFeature; placed: PlacedSection }, b: { f: MemberFeature; placed: PlacedSection }): TopoDS_Shape {
  const way = (m: typeof a, other: Vec3 | null): Vec3 => {
    if (m.f.fromNode === f.node) return m.placed.dir;
    if (m.f.toNode === f.node) return scale3(m.placed.dir, -1);
    // It runs through the node: the way toward the other member's side.
    return other && dot3(m.placed.dir, other) < 0 ? scale3(m.placed.dir, -1) : m.placed.dir;
  };
  const da = way(a, null);
  const db = way(b, da);
  const da2 = a.f.fromNode === f.node || a.f.toNode === f.node ? da : way(a, db);
  const normal = cross3(da2, db);
  if (len3(normal) < 1e-6) throw new OpError(`${a.f.id} and ${b.f.id} are in line at ${f.node}: a gusset needs a corner`);
  const m = normalize3(normal);
  const ua = normalize3(sub3(db, scale3(da2, dot3(db, da2))));
  const ub = normalize3(sub3(da2, scale3(db, dot3(da2, db))));
  // How far each member's inner face is from the node, across the corner.
  const inner = (x: typeof a, u: Vec3) => {
    const foot = add3(x.f.from, scale3(x.placed.dir, dot3(sub3(node, x.f.from), x.placed.dir)));
    return reach(x.placed, u) + dot3(sub3(foot, node), u);
  };
  const ha = inner(a, ua);
  const hb = inner(b, ub);
  const alpha = hb / dot3(da2, ub);
  const beta = ha / dot3(db, ua);
  // Across the plane: centred on the members' sections, or flush with their undersides or tops, then offset.
  // "Up" is world +Z when the plate lies flat, else +Y, else +X.
  const sign = Math.abs(m[2]) > 0.1 ? Math.sign(m[2]) : Math.abs(m[1]) > 0.1 ? Math.sign(m[1]) : Math.sign(m[0]) || 1;
  const span = (x: typeof a) => {
    const t = x.placed.outline.map((o) => dot3(o, m) * sign);
    return { lo: Math.min(...t), hi: Math.max(...t) };
  };
  const sa = span(a);
  const sb = span(b);
  // Along "up": the plate's middle.
  let middle = ((sa.lo + sa.hi) / 2 + (sb.lo + sb.hi) / 2) / 2;
  if (f.align === "bottom") middle = Math.max(sa.lo, sb.lo) + f.thickness / 2;
  else if (f.align === "top") middle = Math.min(sa.hi, sb.hi) - f.thickness / 2;
  middle += f.offset ?? 0;
  const corner = add3(node, add3(add3(scale3(da2, alpha), scale3(db, beta)), scale3(m, middle * sign)));
  const y = normalize3(cross3(m, da2));
  const frame: Frame = { origin: sub3(corner, scale3(m, f.thickness / 2)), x: da2, y, z: m };
  const p2 = (sa: number, sb: number): Vec2 => [sa + sb * dot3(db, da2), sb * dot3(db, y)];
  const c = f.chamfer ?? 0;
  const pts = c > 0 ? [p2(c, 0), p2(f.size, 0), p2(0, f.size), p2(0, c)] : [p2(0, 0), p2(f.size, 0), p2(0, f.size)];
  const outline = buildProfile(pts.map((p, i) => ({ id: `g${i}`, type: "line" as const, start: p, end: pts[(i + 1) % pts.length] })));
  if (!outline.ok) throw new OpError(`the gusset's outline: ${outline.error}`);
  const tool = prism(oc, s, profileFaces(oc, s, { frame, regions: outline.regions, area: outline.area }), [0, 0, 0], scale3(m, f.thickness));
  if (!isValidShape(oc, s, tool)) throw new OpError("the gusset produced an invalid solid");
  return tool;
}

/**
 * A bolted end plate in a mitre joint: on the mitre plane through the node, as
 * thick as the joint's gap, the two members' sections projected onto it and
 * `margin` past them; a pair of holes `gauge` apart at each row, measured from
 * the edge furthest up. In scope `s`.
 */
export function endPlateTool(oc: OC, s: Scope, f: EndPlateFeature, gap: number, node: Vec3, a: { f: MemberFeature; placed: PlacedSection }, b: { f: MemberFeature; placed: PlacedSection }, nodeName: string): TopoDS_Shape {
  if (!(gap > 0)) throw new OpError(`${f.joint} has no gap: set its gap to the plate's thickness, so the members stop either side of it`);
  const away = (m: typeof a): Vec3 => (m.f.fromNode === nodeName ? m.placed.dir : scale3(m.placed.dir, -1));
  const da = away(a);
  const db = away(b);
  const n = normalize3(sub3(da, db));
  if (len3(sub3(da, db)) < 1e-6) throw new OpError(`${a.f.id} and ${b.f.id} are in line at ${nodeName}: there is no mitre to put a plate in`);
  // Each section carried along its member onto the mitre plane.
  const onPlane: Vec3[] = [];
  for (const [m, d] of [[a, da], [b, db]] as const) {
    const foot = add3(m.f.from, scale3(m.placed.dir, dot3(sub3(node, m.f.from), m.placed.dir)));
    for (const o of m.placed.outline) {
      const p = add3(foot, o);
      onPlane.push(sub3(p, scale3(d, dot3(sub3(p, node), n) / dot3(d, n))));
    }
  }
  // "Up" on the plate: world +Z as far as the plate allows (else +Y).
  const upWorld: Vec3 = Math.abs(n[2]) < 0.99 ? [0, 0, 1] : [0, 1, 0];
  const y = normalize3(sub3(upWorld, scale3(n, dot3(upWorld, n))));
  const x = normalize3(cross3(y, n));
  const uv = onPlane.map((p): Vec2 => [dot3(sub3(p, node), x), dot3(sub3(p, node), y)]);
  const lo: Vec2 = [Math.min(...uv.map((p) => p[0])) - f.margin, Math.min(...uv.map((p) => p[1])) - f.margin];
  const hi: Vec2 = [Math.max(...uv.map((p) => p[0])) + f.margin, Math.max(...uv.map((p) => p[1])) + (f.marginTop ?? f.margin)];
  const cx = (lo[0] + hi[0]) / 2;
  const corners: Vec2[] = [lo, [hi[0], lo[1]], hi, [lo[0], hi[1]]];
  const entities: Parameters<typeof buildProfile>[0] = corners.map((p, i) => ({ id: `e${i}`, type: "line" as const, start: p, end: corners[(i + 1) % 4] }));
  for (const [i, r] of (f.holes?.rows ?? []).entries()) {
    const yy = hi[1] - r;
    if (yy - f.holes!.diameter / 2 <= lo[1] || r - f.holes!.diameter / 2 <= 0) throw new OpError(`holes.rows[${i}] (${r}) is off the plate: it is ${roundTo(hi[1] - lo[1], 1)} mm tall`);
    for (const side of [-1, 1]) {
      const xx = cx + (side * f.holes!.gauge) / 2;
      if (xx - f.holes!.diameter / 2 <= lo[0] || xx + f.holes!.diameter / 2 >= hi[0]) throw new OpError(`holes.gauge (${f.holes!.gauge}) puts the holes off the plate: it is ${roundTo(hi[0] - lo[0], 1)} mm wide`);
      entities.push({ id: `h${i}${side > 0 ? "r" : "l"}`, type: "circle" as const, center: [xx, yy], radius: f.holes!.diameter / 2 });
    }
  }
  const outline = buildProfile(entities);
  if (!outline.ok) throw new OpError(`the end plate's outline: ${outline.error}`);
  const frame: Frame = { origin: sub3(node, scale3(n, gap / 2)), x, y, z: n };
  const faces = profileFaces(oc, s, { frame, regions: outline.regions, area: outline.area });
  // A pair: one plate welded to each member's end, half the gap each, bolted face to face.
  const tool = f.pair
    ? compoundOf(oc, s, [prism(oc, s, faces, [0, 0, 0], scale3(n, gap / 2)), prism(oc, s, faces, scale3(n, gap / 2), scale3(n, gap / 2))])
    : prism(oc, s, faces, [0, 0, 0], scale3(n, gap));
  if (!isValidShape(oc, s, tool)) throw new OpError("the end plate produced an invalid solid");
  return tool;
}

// --------------------------------------------------------------- combine

/** The target with the tools added, subtracted or intersected. In scope `s`. */
export function combineBodies(oc: OC, s: Scope, f: CombineFeature, target: TopoDS_Shape, tools: TopoDS_Shape[]): TopoDS_Shape {
  const progress = s.track(new oc.Message_ProgressRange());
  let current = target;
  f.tools.forEach((name, i) => {
    const tool = tools[i];
    const before = volumeOf(oc, s, current);
    const op = s.track(
      f.operation === "add"
        ? new oc.BRepAlgoAPI_Fuse(current, tool, progress)
        : f.operation === "subtract"
          ? new oc.BRepAlgoAPI_Cut(current, tool, progress)
          : new oc.BRepAlgoAPI_Common(current, tool, progress),
    );
    if (!op.IsDone()) throw new OpError(`the ${f.operation} of "${name}" failed in the kernel`);
    const next = unify(oc, s, s.track(op.Shape()));
    const after = volumeOf(oc, s, next);
    if (f.operation !== "subtract" && countSubShapes(oc, s, next, "solid") > 1) {
      throw new OpError(
        `"${f.target}" and "${name}" don't touch: adding them would make one body of separate solids. Leave them as separate bodies (a cut list and Export body can still take them together), or move one so they touch or overlap`,
      );
    }
    if (after <= VOLUME_EPS) {
      throw new OpError(f.operation === "common" ? `"${f.target}" and "${name}" don't overlap: their common part is empty` : `subtracting "${name}" leaves nothing of "${f.target}"`);
    }
    if (f.operation === "subtract" && before - after <= VOLUME_EPS * Math.max(1, before)) {
      throw new OpError(`"${name}" doesn't overlap "${f.target}": subtracting it removes nothing`);
    }
    current = next;
  });
  if (!isValidShape(oc, s, current)) throw new OpError("the combine produced an invalid solid");
  return current;
}

// ------------------------------------------------------- multibody tools

export type Trsf = ReturnType<typeof identity>;

/** The mirror about a plane. */
export function mirrorTrsf(oc: OC, s: Scope, plane: { normal: Vec3; origin: Vec3 }): Trsf {
  const t = identity(oc, s);
  t.SetMirror(s.track(new oc.gp_Ax2(pnt(oc, s, plane.origin), dir(oc, s, normalize3(plane.normal)))));
  return t;
}

/** A move's steps, in order: the turn, then the shift. */
export function moveTrsfs(oc: OC, s: Scope, f: MoveFeature, place?: (ref: DatumRef, path: string) => { origin: Vec3; normal: Vec3; xDir: Vec3 }): Trsf[] {
  const out: Trsf[] = [];
  if (f.fromSystem && f.toSystem) {
    // From one frame to the other: what is at the first's origin along its axes goes to the second's.
    if (!place) throw new OpError("fromSystem: can't resolve coordinate systems here");
    const ax3 = (ref: DatumRef, path: string) => {
      const p = place(ref, path);
      return s.track(new oc.gp_Ax3(pnt(oc, s, p.origin), dir(oc, s, normalize3(p.normal)), dir(oc, s, normalize3(p.xDir))));
    };
    const t = identity(oc, s);
    t.SetDisplacement(ax3(f.fromSystem, "fromSystem"), ax3(f.toSystem, "toSystem"));
    out.push(t);
  }
  if (f.rotate) {
    const t = identity(oc, s);
    t.SetRotation(s.track(new oc.gp_Ax1(pnt(oc, s, f.rotate.axis.origin), dir(oc, s, normalize3(f.rotate.axis.direction)))), (f.rotate.angle * Math.PI) / 180);
    out.push(t);
  }
  if (f.translate) {
    const t = identity(oc, s);
    t.SetTranslation(vec(oc, s, f.translate));
    out.push(t);
  }
  return out;
}

/** A point, and a direction, under transforms applied in order. */
export function transformLine(oc: OC, s: Scope, from: Vec3, d: Vec3, steps: Trsf[]): { from: Vec3; dir: Vec3 } {
  const p = pnt(oc, s, from);
  const q = dir(oc, s, d);
  for (const t of steps) {
    p.Transform(t);
    q.Transform(t);
  }
  return { from: [p.X(), p.Y(), p.Z()], dir: [q.X(), q.Y(), q.Z()] };
}

/**
 * A body's mirror image fused into it: a symmetric body from one half. The
 * image must touch the body, or the result would be one body of two solids.
 */
export function mergeMirror(oc: OC, s: Scope, name: string, body: TopoDS_Shape, image: TopoDS_Shape): TopoDS_Shape {
  const before = volumeOf(oc, s, body);
  const result = unify(oc, s, boolean(oc, s, "fuse", body, image));
  if (!isValidShape(oc, s, result)) throw new OpError(`merging the mirror of "${name}" produced an invalid solid`);
  if (countSubShapes(oc, s, result, "solid") > 1) throw new OpError(`the mirror of "${name}" doesn't touch it: merged, they would be one body of separate solids. Leave merge off to make "${name}_mirror"`);
  if (volumeOf(oc, s, result) - before <= VOLUME_EPS * Math.max(1, before)) throw new OpError(`the mirror of "${name}" adds nothing: it is already symmetric about the plane`);
  return result;
}

/** A body cut in two by a plane: [the piece behind it, the piece the normal points to]. Each must be one solid. */
export function splitBody(oc: OC, s: Scope, name: string, body: TopoDS_Shape, plane: { normal: Vec3; origin: Vec3 }): [TopoDS_Shape, TopoDS_Shape] {
  const r = splitPieces(oc, s, name, body, { plane }, "both");
  return [r.rest!, r.piece!];
}

/** What a split cuts with: a plane, or a solid (a sketch's profile run through the body) whose inside is the cut-off piece. */
export type SplitTool = { plane: { normal: Vec3; origin: Vec3 } } | { solid: TopoDS_Shape };

/**
 * A split's two pieces: the cut-off one (in front of the plane, inside the
 * tool solid) and the rest; `flip` swaps them. Both must have something in
 * them, and each piece kept must be one solid. Only the kept ones are returned.
 */
export function splitPieces(oc: OC, s: Scope, name: string, body: TopoDS_Shape, tool: SplitTool, keep: "both" | "piece" | "rest", flip = false): { piece?: TopoDS_Shape; rest?: TopoDS_Shape } {
  let inside: TopoDS_Shape;
  let outside: TopoDS_Shape;
  const words = "plane" in tool ? { inside: "in front of the plane", outside: "behind the plane", tool: "the plane" } : { inside: "inside the profile", outside: "outside the profile", tool: "the sketch's profile" };
  if ("plane" in tool) {
    const n = normalize3(tool.plane.normal);
    outside = cutHalfSpace(oc, s, body, { point: tool.plane.origin, normal: n });
    inside = cutHalfSpace(oc, s, body, { point: tool.plane.origin, normal: scale3(n, -1) });
  } else {
    const common = s.track(new oc.BRepAlgoAPI_Common(body, tool.solid, s.track(new oc.Message_ProgressRange())));
    if (!common.IsDone()) throw new OpError(`splitting body "${name}" with the sketch's profile failed in the kernel`);
    inside = s.track(common.Shape());
    outside = boolean(oc, s, "cut", body, tool.solid);
  }
  const total = volumeOf(oc, s, body);
  const empty = (x: TopoDS_Shape) => volumeOf(oc, s, x) <= VOLUME_EPS * Math.max(1, total);
  if (empty(inside) || empty(outside)) {
    throw new OpError(`${words.tool} misses body "${name}": all of it is ${empty(inside) ? words.outside : words.inside}, so there is nothing to split off`);
  }
  const [piece, rest, pieceWords, restWords] = flip ? [outside, inside, words.outside, words.inside] : [inside, outside, words.inside, words.outside];
  const out: { piece?: TopoDS_Shape; rest?: TopoDS_Shape } = {};
  for (const [which, shape, where] of [
    ["piece", piece, pieceWords],
    ["rest", rest, restWords],
  ] as const) {
    if (keep !== "both" && keep !== which) continue;
    const solids = countSubShapes(oc, s, shape, "solid");
    if (solids !== 1) {
      throw new OpError(
        `${words.tool} leaves ${solids} separate pieces of "${name}" ${where}; each piece a split keeps is one body, so cut where it leaves one piece${keep === "both" ? ' on each side, or keep only the other side ("keep")' : ""}, or split again`,
      );
    }
    out[which] = unify(oc, s, shape);
  }
  return out;
}

/** A new identity gp_Trsf, tracked in `s`: set it with SetTranslation, SetRotation, SetMirror, SetScale. */
export function identity(oc: OC, s: Scope) {
  return s.track(new oc.gp_Trsf());
}


/**
 * A second embind handle to the same C++ shape. The scope deletes its own
 * handle; the object lives until this one is deleted too.
 */
export function copyOut(shape: TopoDS_Shape): TopoDS_Shape {
  return (shape as unknown as { clone(): TopoDS_Shape }).clone();
}
