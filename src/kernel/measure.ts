// Measurements read from the solid. The agent reads these instead of trusting
// its own prompt, so every number here comes from the B-rep.

import type { TopoDS_Shape } from "replicad-opencascadejs";
import type { Material, Vec3 } from "../doc/types";
import { add3, dot3, roundTo, scale3, sub3 } from "../geom/vec";
import { type OC, type Scope } from "./oc";
import { countSubShapes, describeFaces, type CylinderInfo } from "./topology";

export const DEFAULT_MATERIAL: Required<Omit<Material, "appearance">> = { name: "steel (default)", densityKgPerM3: 7850 };

export interface HoleMeasurement {
  /** Smallest wall diameter: the drill size. */
  diameter: number;
  /** Every coaxial wall diameter, e.g. drill and counterbore. */
  diameters: number[];
  /** A point on the hole axis and the axis direction. */
  axisPoint: Vec3;
  axis: Vec3;
  /** Length of the hole walls along the axis. */
  length: number;
}

export interface Measurements {
  units: "mm";
  boundingBox: { min: Vec3; max: Vec3; size: Vec3 } | null;
  /** mm³ */
  volume: number;
  /** mm² */
  surfaceArea: number;
  holeCount: number;
  /** One per hole (its drill diameter), ascending. */
  holeDiameters: number[];
  holes: HoleMeasurement[];
  /** kg: every body in its own material, added up. densityKgPerM3: the part's material's; a body with its own weighs what its material does. */
  mass: { kg: number; densityKgPerM3: number; material: string };
  solids: number;
  faces: number;
  /** Each body on its own, in the order they were made. A part that names no body is one body, "main". */
  bodies: BodyMeasurement[];
  /** Every pair of bodies that overlap, with the volume they share. Bodies that only touch don't. */
  interference: Interference[];
  /** Structural members, in feature order: what a cut list is made of. */
  members: MemberMeasurement[];
}

export interface MemberMeasurement {
  id: string;
  body: string;
  profile: string;
  designation: string;
  /** mm, end to end along the line, read from the trimmed body: long point to long point. */
  length: number;
  /** Each end's cut from square, degrees: [at from, at to]. */
  angles: [number, number];
  /** Round the outside of each end face, mm. */
  perimeters: [number, number];
  /** Where it starts and ends on its line, long point to long point: [at from, at to]. */
  ends: [Vec3, Vec3];
  massKg: number;
  /** Phase Q: each end's cut face's outward normal (unit), [at from, at to]; square ends point along the line. */
  normals?: [Vec3, Vec3];
  /** Phase Q: the profile's own axes on this member (x across, y up the section), carried through mirrors and patterns. */
  axes?: { x: Vec3; y: Vec3 };
  /** Phase Q: the section's symmetry, for telling alike cuts (src/weldment/endCuts.ts). */
  symmetry?: SectionSymmetry;
  /** Phase Q: flat faces across the line at each end (more than one: a notch), and curved ones (a cope). */
  endFaces?: [number, number];
  copes?: [boolean, boolean];
  /** Phase Q: the body's whole surface, mm² (what is painted). */
  area?: number;
}

/** Which ways a section maps onto itself: mirrored across its y axis (x to -x), across its x axis (y to -y), a quarter turn, any turn (round). */
export interface SectionSymmetry {
  mirrorX: boolean;
  mirrorY: boolean;
  quarter: boolean;
  round: boolean;
}

export interface BodyMeasurement {
  name: string;
  volume: number;
  massKg: number;
  /** The body's material: its own, or the part's. */
  material: string;
  boundingBox: { min: Vec3; max: Vec3; size: Vec3 } | null;
  holeCount: number;
  solids: number;
  /** Phase Q: its whole surface, mm² (what is painted). */
  area?: number;
  /** Phase Q: a flat plate (end cap, gusset, base plate): its thickness, laid-flat size and plan area (src/kernel/flat.ts). Weldments only. */
  plate?: { thickness: number; size: [number, number]; area: number; holes: number; cutLength: number };
}

export interface Interference {
  bodies: [string, string];
  /** mm³ the two share. */
  volume: number;
  /** How thick what they share is, about (mm: twice its volume over its area): a hair for faces that only touch. */
  depth?: number;
}

/** The volume properties of a shape (volume, centre, moments), integrated as exactly as its faces need. */
export function volumePropsOf(oc: OC, s: Scope, shape: TopoDS_Shape) {
  const props = s.track(new oc.GProp_GProps());
  // The plain integration is exact on planes, cylinders, cones, spheres and tori; a swept ellipse or spline
  // face (an extrusion or revolution surface) needs the adaptive one to come within 1e-9 of the truth.
  if (hasSweptFaces(oc, s, shape)) oc.BRepGProp.VolumePropertiesGK(shape, props, 1e-9, false, true, false, false, false);
  else oc.BRepGProp.VolumeProperties(shape, props, false, false, false);
  return props;
}

export function volumeOf(oc: OC, s: Scope, shape: TopoDS_Shape): number {
  return volumePropsOf(oc, s, shape).Mass();
}

const ANALYTIC_SURFACES: ReadonlySet<unknown> = new Set(["GeomAbs_Plane", "GeomAbs_Cylinder", "GeomAbs_Cone", "GeomAbs_Sphere", "GeomAbs_Torus"]);

/** Does the shape have a face on a surface other than a plane, cylinder, cone, sphere or torus? */
function hasSweptFaces(oc: OC, s: Scope, shape: TopoDS_Shape): boolean {
  const ex = s.track(new oc.TopExp_Explorer(shape, oc.TopAbs_ShapeEnum.TopAbs_FACE, oc.TopAbs_ShapeEnum.TopAbs_SHAPE));
  for (; ex.More(); ex.Next()) {
    const face = s.track(oc.TopoDS.Face(s.track(ex.Current())));
    const type: unknown = s.track(new oc.BRepAdaptor_Surface(face, true)).GetType();
    if (!ANALYTIC_SURFACES.has(type)) return true;
  }
  return false;
}

/** The centre of volume of a solid (or of the solids of a compound together). */
export function centroidOf(oc: OC, s: Scope, shape: TopoDS_Shape): Vec3 {
  const props = volumePropsOf(oc, s, shape);
  const c = s.track(props.CentreOfMass());
  return [c.X(), c.Y(), c.Z()];
}

export function areaOf(oc: OC, s: Scope, shape: TopoDS_Shape): number {
  const props = s.track(new oc.GProp_GProps());
  oc.BRepGProp.SurfaceProperties(shape, props, false, false);
  return props.Mass();
}

export function boundingBoxOf(oc: OC, s: Scope, shape: TopoDS_Shape): { min: Vec3; max: Vec3 } | null {
  const box = s.track(new oc.Bnd_Box());
  oc.BRepBndLib.AddOptimal(shape, box, false, false);
  if (box.IsVoid()) return null;
  const lo = s.track(box.CornerMin());
  const hi = s.track(box.CornerMax());
  return { min: [lo.X(), lo.Y(), lo.Z()], max: [hi.X(), hi.Y(), hi.Z()] };
}

export function isValidShape(oc: OC, s: Scope, shape: TopoDS_Shape): boolean {
  return s.track(new oc.BRepCheck_Analyzer(shape, true, false, false)).IsValid();
}

export function measure(
  oc: OC,
  s: Scope,
  shape: TopoDS_Shape,
  material: Material | undefined,
  bodies?: Map<string, TopoDS_Shape>,
  bodyMaterials: Record<string, Material> = {},
): Measurements {
  const bb = boundingBoxOf(oc, s, shape);
  const volume = volumeOf(oc, s, shape);
  const { infos } = describeFaces(oc, s, shape);
  const holes = findHoles(infos.flatMap((f) => (f.cylinder ? [f.cylinder] : [])));
  const mat = material ?? DEFAULT_MATERIAL;
  const each = bodies && bodies.size > 1 ? bodies : new Map([[bodies?.keys().next().value ?? "main", shape]]);
  // Each body in its own material, where it has one; the part's mass is theirs added up.
  const measured = [...each].map(([name, body]) => measureBody(oc, s, name, body, bodyMaterials[name] ?? mat));
  const names = [...new Set(measured.map((b) => b.material))];
  return {
    units: "mm",
    boundingBox: bb && { min: bb.min, max: bb.max, size: sub3(bb.max, bb.min) },
    volume,
    surfaceArea: areaOf(oc, s, shape),
    holeCount: holes.length,
    holeDiameters: holes.map((h) => h.diameter).sort((a, b) => a - b),
    holes,
    mass: {
      kg: measured.reduce((sum, b) => sum + b.massKg, 0),
      densityKgPerM3: mat.densityKgPerM3,
      material: names.join(", "),
    },
    solids: countSubShapes(oc, s, shape, "solid"),
    faces: infos.length,
    bodies: measured,
    interference: interference(oc, s, each, true),
    members: [],
  };
}

function measureBody(oc: OC, s: Scope, name: string, body: TopoDS_Shape, material: Material): BodyMeasurement {
  const bb = boundingBoxOf(oc, s, body);
  const volume = volumeOf(oc, s, body);
  const { infos } = describeFaces(oc, s, body);
  return {
    name,
    volume,
    massKg: volume * 1e-9 * material.densityKgPerM3,
    material: material.name ?? "unnamed",
    boundingBox: bb && { min: bb.min, max: bb.max, size: sub3(bb.max, bb.min) },
    holeCount: findHoles(infos.flatMap((f) => (f.cylinder ? [f.cylinder] : []))).length,
    solids: countSubShapes(oc, s, body, "solid"),
    area: roundTo(infos.reduce((sum, f) => sum + f.area, 0), 6),
  };
}

/** Pairs of bodies that share volume. Only pairs whose boxes meet are tested. With `depth`, how thick each overlap is. */
export function interference(oc: OC, s: Scope, bodies: Map<string, TopoDS_Shape>, depth = false): Interference[] {
  const list = [...bodies].map(([name, shape]) => ({ name, shape, box: boundingBoxOf(oc, s, shape) }));
  const out: Interference[] = [];
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i];
      const b = list[j];
      if (!a.box || !b.box || ![0, 1, 2].every((k) => a.box!.min[k] < b.box!.max[k] - TOL && b.box!.min[k] < a.box!.max[k] - TOL)) continue;
      const common = s.track(new oc.BRepAlgoAPI_Common(a.shape, b.shape, s.track(new oc.Message_ProgressRange())));
      if (!common.IsDone()) continue;
      const shared = s.track(common.Shape());
      const v = volumeOf(oc, s, shared);
      if (v <= 1e-6) continue;
      const area = depth ? areaOf(oc, s, shared) : 0;
      out.push({ bodies: [a.name, b.name], volume: roundTo(v, 6), ...(area > 0 ? { depth: roundTo((2 * v) / area, 6) } : {}) });
    }
  }
  return out;
}

const TOL = 1e-6;

/**
 * A hole is a run of full (360°) concave cylinders on one axis whose axial
 * extents touch: a plain hole is one cylinder, a counterbored hole two. Slot
 * ends and fillets are partial cylinders and are not holes.
 */
export function findHoles(cylinders: CylinderInfo[]): HoleMeasurement[] {
  // 1. Canonical axis line and axial range per concave cylinder.
  type Wall = { axis: Vec3; point: Vec3; radius: number; span: number; lo: number; hi: number };
  const walls: Wall[] = cylinders
    .filter((c) => c.concave)
    .map((c) => {
      const flip = c.axis[0] < -TOL || (Math.abs(c.axis[0]) <= TOL && (c.axis[1] < -TOL || (Math.abs(c.axis[1]) <= TOL && c.axis[2] < 0)));
      const axis = flip ? scale3(c.axis, -1) : c.axis;
      const point = sub3(c.origin, scale3(axis, dot3(c.origin, axis))); // foot of the origin on the line
      const shift = dot3(c.origin, axis);
      const [a, b] = c.axial.map((v) => shift + (flip ? -v : v));
      return { axis, point, radius: c.radius, span: c.span, lo: Math.min(a, b), hi: Math.max(a, b) };
    });
  const sameLine = (a: Wall, b: Wall) =>
    Math.abs(dot3(a.axis, b.axis)) > 1 - 1e-9 && Math.hypot(...sub3(a.point, b.point)) <= TOL;

  // 2. Merge split faces of one cylinder (same line, same radius) and keep full ones.
  const full: Wall[] = [];
  const pending = [...walls];
  while (pending.length) {
    const w = pending.shift()!;
    const group = [w, ...pending.filter((o) => sameLine(o, w) && Math.abs(o.radius - w.radius) <= TOL)];
    for (const g of group.slice(1)) pending.splice(pending.indexOf(g), 1);
    const span = group.reduce((t, g) => t + g.span, 0);
    if (span >= 2 * Math.PI - 1e-6) {
      full.push({ ...w, lo: Math.min(...group.map((g) => g.lo)), hi: Math.max(...group.map((g) => g.hi)) });
    }
  }

  // 3. Chain coaxial full cylinders whose extents touch into one hole.
  const holes: HoleMeasurement[] = [];
  const rest = [...full];
  while (rest.length) {
    const run = [rest.shift()!];
    let grew = true;
    while (grew) {
      grew = false;
      for (const o of [...rest]) {
        if (run.some((r) => sameLine(r, o) && o.lo <= r.hi + TOL && o.hi >= r.lo - TOL)) {
          run.push(o);
          rest.splice(rest.indexOf(o), 1);
          grew = true;
        }
      }
    }
    const diameters = [...new Set(run.map((r) => roundTo(2 * r.radius, 6)))].sort((a, b) => a - b);
    const lo = Math.min(...run.map((r) => r.lo));
    const hi = Math.max(...run.map((r) => r.hi));
    holes.push({
      diameter: diameters[0],
      diameters,
      axisPoint: add3(run[0].point, scale3(run[0].axis, lo)),
      axis: run[0].axis,
      length: hi - lo,
    });
  }
  return holes;
}
