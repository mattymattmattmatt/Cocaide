// What is selected in the 3D view, and how a click changes it, the usual
// CAD way: a plain click selects that one face, edge, vertex or plane; Ctrl- or
// Shift-click adds it, or takes it out again if it was in. Faces, edges,
// vertices and reference geometry (planes, axes, points) mix freely.
//
// Pure: no three.js, so Vitest covers it in node.

import type { EdgePoint, Vec3 } from "../../doc/types";
import { DEFAULT_DATUMS, type Datum } from "../../features/datum";
import { formatDirection } from "../../geom/vec";
import type { EdgeInfo, FaceInfo } from "../../kernel/topology";

/** An end of an edge: a vertex of the part (several edges share it; one stands for it). */
export interface VertexPick {
  edge: number;
  /** An end of the edge, or (snapped to with the Vertices filter on) the middle of its length or a circle's centre. */
  at: "start" | "end" | "mid" | "center";
}

/**
 * A sketch's entity picked in the view (another sketch's line, arc, circle or point drawn there): which, the point of
 * it if near one (an end, the middle, a centre), where, and a line's direction. Plane, Axis and Point take it as a
 * reference ({ sketch, entity, at? }) that follows the sketch.
 */
export interface SketchPick {
  sketch: string;
  entity: string;
  /** line, arc, circle or point. */
  type: string;
  at?: EdgePoint;
  point: Vec3;
  /** A straight line's direction (start to end), when the pick is the line itself. */
  dir?: Vec3;
}

const sameSketchPick = (a: SketchPick, b: SketchPick) => a.sketch === b.sketch && a.entity === b.entity && (a.at ?? "") === (b.at ?? "");

/** A click on the part (a B-rep face, edge or vertex), on reference geometry (a plane, axis or point, by id) or on a sketch's entity, and where. */
export type PickTarget =
  /** `face`, on an edge: the face under the pointer beside it, when known (the loop "Select loop" means). */
  | { kind: "face" | "edge"; index: number; point: Vec3; face?: number; pixel?: number }
  | { kind: "vertex"; edge: number; at: VertexPick["at"]; point: Vec3 }
  | { kind: "datum"; id: string; point: Vec3 }
  | { kind: "sketch"; pick: SketchPick; point: Vec3 };

export interface Selection {
  faces: number[];
  edges: number[];
  /** Vertices, as an end of an edge. */
  vertices?: VertexPick[];
  /** Reference geometry by id: a default plane ("Top"), the origin, or a plane, axis or point feature. */
  datums?: string[];
  /** Sketches' entities and points (a corner of a sketch, its line). */
  sketches?: SketchPick[];
  /** Where the last face was clicked; a new hole goes here. */
  point?: Vec3;
  /** How big a screen pixel was there (mm): how precise that click could be. */
  pixel?: number;
}

export const EMPTY_SELECTION: Selection = { faces: [], edges: [] };

/** The selection holding just this one thing. */
export function only(target: PickTarget): Selection {
  switch (target.kind) {
    case "face":
      return { faces: [target.index], edges: [], point: target.point, ...(target.pixel ? { pixel: target.pixel } : {}) };
    case "edge":
      return { faces: [], edges: [target.index] };
    case "vertex":
      return { faces: [], edges: [], vertices: [{ edge: target.edge, at: target.at }] };
    case "datum":
      return { faces: [], edges: [], datums: [target.id] };
    case "sketch":
      return { faces: [], edges: [], sketches: [target.pick] };
  }
}

/** Is the target in the selection? */
export function isSelected(sel: Selection, target: PickTarget): boolean {
  switch (target.kind) {
    case "face":
      return sel.faces.includes(target.index);
    case "edge":
      return sel.edges.includes(target.index);
    case "vertex":
      return (sel.vertices ?? []).some((v) => v.edge === target.edge && v.at === target.at);
    case "datum":
      return (sel.datums ?? []).includes(target.id);
    case "sketch":
      return (sel.sketches ?? []).some((p) => sameSketchPick(p, target.pick));
  }
}

/** A list with `x` added at the end, or taken out if it was in; an empty list is left out of the selection. */
function toggle<T>(list: T[] | undefined, x: T, same: (a: T, b: T) => boolean): T[] | undefined {
  const l = list ?? [];
  const next = l.some((y) => same(x, y)) ? l.filter((y) => !same(x, y)) : [...l, x];
  return next.length ? next : undefined;
}

/** The selection without an empty optional list. */
function tidy(sel: Selection): Selection {
  const { vertices, datums, sketches, ...rest } = sel;
  return { ...rest, ...(vertices?.length ? { vertices } : {}), ...(datums?.length ? { datums } : {}), ...(sketches?.length ? { sketches } : {}) };
}

/**
 * The selection after a click on `target` (null: empty space). `additive`
 * when Ctrl, Shift or Cmd is held: the target goes in, or comes out if it
 * was in; a click on empty space then keeps what is selected.
 */
export function pickInto(sel: Selection, target: PickTarget | null, additive: boolean): Selection {
  if (!target) return additive ? sel : EMPTY_SELECTION;
  if (!additive) return only(target);
  switch (target.kind) {
    case "edge": {
      const has = sel.edges.includes(target.index);
      return { ...sel, edges: has ? sel.edges.filter((e) => e !== target.index) : [...sel.edges, target.index] };
    }
    case "vertex":
      return tidy({ ...sel, vertices: toggle(sel.vertices, { edge: target.edge, at: target.at }, (a, b) => a.edge === b.edge && a.at === b.at) });
    case "datum":
      return tidy({ ...sel, datums: toggle(sel.datums, target.id, (a, b) => a === b) });
    case "sketch":
      return tidy({ ...sel, sketches: toggle(sel.sketches, target.pick, sameSketchPick) });
    case "face":
      break;
  }
  if (sel.faces.includes(target.index)) {
    const faces = sel.faces.filter((f) => f !== target.index);
    // The click point belongs to the face clicked last: with no face left there is none.
    const { point: _point, ...rest } = sel;
    return faces.length ? { ...sel, faces } : { ...rest, faces };
  }
  return { ...sel, faces: [...sel.faces, target.index], point: target.point, ...(target.pixel ? { pixel: target.pixel } : {}) };
}

/** How many things are selected. */
export function selectionSize(sel: Selection): number {
  return sel.faces.length + sel.edges.length + (sel.vertices?.length ?? 0) + (sel.datums?.length ?? 0) + (sel.sketches?.length ?? 0);
}

/** "planar face of base · normal +Z · offset 6", for a face under the pointer or selected alone. */
export function describeFace(f: FaceInfo | undefined): string {
  if (!f) return "face";
  const of = f.body ? ` of ${f.body}` : "";
  if (f.type === "plane" && f.normal) return `planar face${of} · normal ${formatDirection(f.normal)} · offset ${fmt(f.offset ?? 0)}`;
  if (f.type === "cylinder" && f.cylinder) return `cylindrical face${of} · Ø${fmt(2 * f.cylinder.radius)} · ${f.cylinder.concave ? "hole wall" : "boss"}`;
  return (f.type === "cone" ? "conical face" : "freeform face") + of;
}

/** "straight edge · +X · length 80", for an edge under the pointer or selected alone. */
export function describeEdge(e: EdgeInfo | undefined): string {
  if (!e) return "edge";
  const of = e.body ? ` of ${e.body}` : "";
  if (e.kind === "line") return `straight edge${of} · ${formatDirection(e.direction!)} · length ${fmt(e.length)}`;
  if (e.kind === "circle") return `circular edge${of} · Ø${fmt(2 * e.radius!)}`;
  return `curved edge${of} · length ${fmt(e.length)}`;
}

/** Where a vertex is: the end of its edge. */
export function vertexPoint(v: VertexPick, edges: EdgeInfo[]): Vec3 | undefined {
  const e = edges[v.edge];
  if (!e) return undefined;
  return v.at === "start" ? e.start : v.at === "end" ? e.end : v.at === "mid" ? e.mid : e.center;
}

/** "vertex · 40, -20, 6". */
export function describeVertex(v: VertexPick, edges: EdgeInfo[]): string {
  const p = vertexPoint(v, edges);
  const what = v.at === "mid" ? "midpoint" : v.at === "center" ? "centre" : "vertex";
  return p ? `${what} · ${p.map(fmt).join(", ")}` : what;
}

/** What a default reference is called: "Top plane", "Origin". */
export const DEFAULT_DATUM_LABEL: Readonly<Record<string, string>> = {
  Front: "Front plane",
  Top: "Top plane",
  Right: "Right plane",
  Origin: "Origin",
  X: "X axis",
  Y: "Y axis",
  Z: "Z axis",
};

/** What a datum is, by id: a default one's kind, else the built feature's (from the rebuild). */
export function datumKindOf(id: string, datums: Readonly<Record<string, Datum>> = {}): Datum["kind"] | undefined {
  return (Object.hasOwn(DEFAULT_DATUMS, id) ? DEFAULT_DATUMS[id] : Object.hasOwn(datums, id) ? datums[id] : undefined)?.kind;
}

/** "Top plane", "plane_1 · plane · normal +Z", "axis_1 · axis · +X", "point_1 · point · 30, 0, 6". */
export function describeDatum(id: string, datums: Readonly<Record<string, Datum>> = {}): string {
  if (Object.hasOwn(DEFAULT_DATUM_LABEL, id)) return DEFAULT_DATUM_LABEL[id];
  const d = Object.hasOwn(datums, id) ? datums[id] : undefined;
  if (!d) return id;
  if (d.kind === "plane") return `${id} · plane · normal ${formatDirection(d.normal)}`;
  if (d.kind === "axis") return `${id} · axis · ${formatDirection(d.direction)}`;
  if (d.kind === "frame") return `${id} · coordinate system · at ${d.origin.map(fmt).join(", ")}`;
  return `${id} · point · ${d.at.map(fmt).join(", ")}`;
}

/**
 * The selection chip's text: one thing described, more counted ("3 faces",
 * "2 faces + 1 edge", "1 plane + 1 vertex"). Empty when nothing is selected.
 */
export function selectionText(sel: Selection, faces: FaceInfo[], edges: EdgeInfo[], datums: Readonly<Record<string, Datum>> = {}): string {
  const nf = sel.faces.length;
  const ne = sel.edges.length;
  const vs = sel.vertices ?? [];
  const ds = sel.datums ?? [];
  const ss = sel.sketches ?? [];
  const total = nf + ne + vs.length + ds.length + ss.length;
  if (total === 1) {
    if (nf) return describeFace(faces[sel.faces[0]]);
    if (ne) return describeEdge(edges[sel.edges[0]]);
    if (vs.length) return describeVertex(vs[0], edges);
    if (ss.length) return describeSketchPick(ss[0]);
    return describeDatum(ds[0], datums);
  }
  const sketchPoints = ss.filter((p) => p.at || p.type === "point").length;
  const count = (n: number, one: string, many = `${one}s`) => (n ? `${n} ${n === 1 ? one : many}` : "");
  const kinds = { plane: 0, axis: 0, point: 0, frame: 0 };
  for (const id of ds) kinds[datumKindOf(id, datums) ?? "plane"]++;
  return [
    count(nf, "face"),
    count(ne, "edge"),
    count(vs.length, "vertex", "vertices"),
    count(kinds.plane, "plane"),
    count(kinds.axis, "axis", "axes"),
    count(kinds.point, "point"),
    count(kinds.frame, "coordinate system", "coordinate systems"),
    count(sketchPoints, "sketch point"),
    count(ss.length - sketchPoints, "sketch entity", "sketch entities"),
  ]
    .filter(Boolean)
    .join(" + ");
}

export function fmt(x: number): string {
  return String(Math.round(x * 1000) / 1000 + 0);
}

/**
 * A click with the Bodies filter on: the whole body of the face clicked is
 * selected (its every face), or with Ctrl or Shift added, or taken out again
 * when it was all in. `bodyFaces` lists the faces of the face's body.
 */
export function pickBody(sel: Selection, target: PickTarget | null, additive: boolean, bodyFaces: number[]): Selection {
  if (!target || target.kind !== "face" || !bodyFaces.length) return pickInto(sel, target, additive);
  if (!additive) return { faces: [...bodyFaces], edges: [], point: target.point };
  const all = bodyFaces.every((f) => sel.faces.includes(f));
  const faces = all ? sel.faces.filter((f) => !bodyFaces.includes(f)) : [...sel.faces, ...bodyFaces.filter((f) => !sel.faces.includes(f))];
  return { ...sel, faces };
}

/** Every face of the body a face belongs to (a part of one body: all its faces). */
export function facesOfBody(view: { faces: { index: number; body?: string }[]; bodies: { name: string }[] }, face: number): number[] {
  const first = view.bodies[0]?.name;
  const body = view.faces[face]?.body ?? first;
  return view.faces.filter((f) => (f.body ?? first) === body).map((f) => f.index);
}

/** "the end of side's l2 · 300, 0, 500", "side's l1 (a line)". */
export function describeSketchPick(p: SketchPick): string {
  const whose = `${p.sketch}'s ${p.entity}`;
  const where = p.point.map(fmt).join(", ");
  if (p.at) return `${p.at === "start" ? "the start of" : p.at === "end" ? "the end of" : p.at === "mid" ? "the middle of" : "the centre of"} ${whose} · ${where}`;
  if (p.type === "point") return `${whose} (a sketch point) · ${where}`;
  return `${whose} (${p.type === "arc" ? "an arc" : `a ${p.type}`})`;
}
