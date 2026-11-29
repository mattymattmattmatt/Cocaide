// Pure helpers for the sketcher: handles, hit testing, snapping, constraint
// suggestions, deletion. No React, so they are unit-tested directly.

import type { Constraint, SketchEntity, Vec2 } from "../../doc/types";
import type { IconName } from "../icons";
import { constraintTargets, isAxisId } from "../../geom/axes";
import { arcLength, measureConstraint, point as pointOf } from "../../geom/constraints";
import { angleOf, dist2, sub2, wrapAngle } from "../../geom/vec";
import { closestOnEllipse, closestOnSpline, ellipseGeom, entityPoint, pointNames, splineOf } from "../../geom/curves";
import { distanceToSeg, ellipseSeg, splineSeg } from "../../geom/profile";
import { textCorners } from "../../geom/text/text";
import type { Namer } from "./names";

/** A pick: an entity (a model edge's stand-in "@e12" or a sketch axis "X" too), a point ref, or a model face (Convert Entities picks faces). */
export type SketchItem = { kind: "entity"; id: string } | { kind: "point"; ref: string } | { kind: "face"; index: number };

export interface Handle {
  ref: string;
  point: Vec2;
  /** Point refs can carry constraints; corners and edges are drag-only. */
  constraint: boolean;
}

/** Points a user can grab on an entity. */
export function handlesOf(e: SketchEntity): Handle[] {
  const h = (name: string, point: Vec2, constraint = true): Handle => ({ ref: `${e.id}.${name}`, point, constraint });
  switch (e.type) {
    case "line":
      return [h("start", e.start), h("end", e.end)];
    case "circle":
      return [h("center", e.center)];
    case "arc":
      return [h("center", e.center), h("start", e.start), h("end", e.end)];
    case "rect": {
      const [cx, cy] = e.center;
      const corners: Vec2[] = [
        [cx - e.w / 2, cy - e.h / 2],
        [cx + e.w / 2, cy - e.h / 2],
        [cx + e.w / 2, cy + e.h / 2],
        [cx - e.w / 2, cy + e.h / 2],
      ];
      return [h("center", e.center), ...corners.map((p, i) => h(`corner${i}`, p, false))];
    }
    case "slot":
      return [h("center1", e.center1), h("center2", e.center2)];
    case "point":
    case "text":
      return [h("at", e.at)];
    case "ellipse":
    case "spline":
      // Every named point: an ellipse's centre, axis ends and arc ends; each point a spline passes through.
      return pointNames(e).map((n) => h(n, entityPoint(e, n)!));
  }
}

/** Distance from p to an entity's drawn geometry. */
export function distanceTo(e: SketchEntity, p: Vec2): number {
  switch (e.type) {
    case "line":
      return segDist(p, e.start, e.end);
    case "circle":
      return Math.abs(dist2(p, e.center) - e.radius);
    case "arc": {
      const r = dist2(e.start, e.center);
      const a0 = angleOf(sub2(e.start, e.center));
      const a1 = angleOf(sub2(e.end, e.center));
      const sweep = e.clockwise ? wrapAngle(a0 - a1) : wrapAngle(a1 - a0);
      const t = e.clockwise ? wrapAngle(a0 - angleOf(sub2(p, e.center))) : wrapAngle(angleOf(sub2(p, e.center)) - a0);
      return t <= sweep ? Math.abs(dist2(p, e.center) - r) : Math.min(dist2(p, e.start), dist2(p, e.end));
    }
    case "rect": {
      const [cx, cy] = e.center;
      const c: Vec2[] = [
        [cx - e.w / 2, cy - e.h / 2],
        [cx + e.w / 2, cy - e.h / 2],
        [cx + e.w / 2, cy + e.h / 2],
        [cx - e.w / 2, cy + e.h / 2],
      ];
      return Math.min(...c.map((a, i) => segDist(p, a, c[(i + 1) % 4])));
    }
    case "slot": {
      const r = e.width / 2;
      return Math.abs(segDist(p, e.center1, e.center2) - r);
    }
    case "point":
      return dist2(p, e.at);
    case "text": {
      // Anywhere on its box (letters are small and thin to hit): 0 inside it, else the way to its edge.
      const c = textCorners(e);
      const inside = c.every((a, i) => {
        const b = c[(i + 1) % 4];
        return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) >= -1e-9;
      });
      return inside ? 0 : Math.min(...c.map((a, i) => segDist(p, a, c[(i + 1) % 4])));
    }
    case "ellipse":
      try {
        return distanceToSeg(ellipseSeg(e), p);
      } catch {
        return dist2(p, e.center);
      }
    case "spline":
      try {
        return distanceToSeg(splineSeg(e), p);
      } catch {
        return Math.min(...e.points.map((q) => dist2(p, q)));
      }
  }
}

function segDist(p: Vec2, a: Vec2, b: Vec2): number {
  const ab = sub2(b, a);
  const l2 = ab[0] * ab[0] + ab[1] * ab[1];
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1]) / l2));
  return dist2(p, [a[0] + t * ab[0], a[1] + t * ab[1]]);
}

/** The handle nearest p within tol, the origin included. */
export function hitHandle(entities: SketchEntity[], p: Vec2, tol: number, opts: { constraintOnly?: boolean; exclude?: string } = {}): Handle | null {
  let best: Handle | null = dist2(p, [0, 0]) <= tol ? { ref: "origin", point: [0, 0], constraint: true } : null;
  let bestD = best ? dist2(p, [0, 0]) : Infinity;
  for (const e of entities) {
    if (e.id === opts.exclude) continue;
    for (const h of handlesOf(e)) {
      if (opts.constraintOnly && !h.constraint) continue;
      const d = dist2(p, h.point);
      if (d <= tol && d < bestD) {
        best = h;
        bestD = d;
      }
    }
  }
  return best;
}

export function hitEntity(entities: SketchEntity[], p: Vec2, tol: number): SketchEntity | null {
  let best: SketchEntity | null = null;
  let bestD = tol;
  for (const e of entities) {
    const d = distanceTo(e, p);
    if (d <= bestD) {
      best = e;
      bestD = d;
    }
  }
  return best;
}

export { constraintEntities, nextEntityId, removeEntities, ENTITY_PREFIX as ID_PREFIX } from "../../doc/sketch";

export interface Suggestion {
  label: string;
  /** The relation's or dimension's icon, as on the Add Relations list. */
  icon: IconName;
  /** Builds the constraint; `value` comes from the input when the constraint has one. */
  make(value: number): Constraint;
  /** Current measured value, so adding the constraint moves nothing until it is edited. A relation has none. */
  value?: number;
  /** "°" for an angle; lengths are mm. */
  unit?: "mm" | "°";
  testId: string;
}

type Line = Extract<SketchEntity, { type: "line" }>;
const isRound = (e: SketchEntity) => e.type === "circle" || e.type === "arc";
const radiusOf = (e: SketchEntity) => (e.type === "circle" ? e.radius : e.type === "arc" ? dist2(e.start, e.center) : 0);
const round6 = (x: number) => Math.round(x * 1e6) / 1e6;

/** A line's unit direction. */
function unitOf(l: Line): Vec2 {
  const d = sub2(l.end, l.start);
  const n = Math.hypot(d[0], d[1]) || 1;
  return [d[0] / n, d[1] / n];
}

/** A point's distance from a line, extended. */
function offsetFrom(l: Line, p: Vec2): number {
  const u = unitOf(l);
  return Math.abs(u[0] * (p[1] - l.start[1]) - u[1] * (p[0] - l.start[0]));
}

/** The angle between two lines' directions, degrees, 0 to 180. */
export function angleBetween(a: Line, b: Line): number {
  const u = unitOf(a);
  const v = unitOf(b);
  return (Math.abs(Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1])) * 180) / Math.PI;
}

/**
 * What the current selection can be related or dimensioned by, as on
 * the Add Relations list: relations first (no value), then the
 * dimensions, each valued at what it measures now so adding it moves nothing.
 */
export function suggestions(entities: SketchEntity[], itemsIn: SketchItem[]): Suggestion[] {
  const byId = new Map(entities.map((e) => [e.id, e]));
  // A sketch point picked as an entity (a box takes entities) is related as the point it is.
  const items = asPoints(itemsIn, byId);
  const ents = items.flatMap((i) => (i.kind === "entity" && byId.has(i.id) ? [byId.get(i.id)!] : []));
  const points = items.flatMap((i) => (i.kind === "point" ? [i.ref] : []));
  const ownerOf = (ref: string) => ref.split(".")[0];
  const out: Suggestion[] = [];
  const fix = (target: { entity: string } | { point: string }): Suggestion => ({ label: "Fix", icon: "fix", make: () => ({ type: "fix", ...target }), testId: "c-fix" });

  if (ents.length === 1 && points.length === 0) {
    const e = ents[0];
    if (e.type === "line") {
      out.push(
        { label: "Horizontal", icon: "horizontal", make: () => ({ type: "horizontal", entity: e.id }), testId: "c-horizontal" },
        { label: "Vertical", icon: "vertical", make: () => ({ type: "vertical", entity: e.id }), testId: "c-vertical" },
        fix({ entity: e.id }),
        { label: "Length", icon: "smartDimension", value: round6(dist2(e.start, e.end)), make: (v) => ({ type: "distance", entity: e.id, value: v }), testId: "c-length" },
      );
    }
    if (e.type === "text") {
      out.push(
        { label: "Anchor on origin", icon: "coincident", make: () => ({ type: "coincident", points: [`${e.id}.at`, "origin"] }), testId: "c-anchor-origin" },
        { label: "Text height", icon: "smartDimension", value: round6(e.height), make: (v) => ({ type: "distance", entity: e.id, value: v }), testId: "c-text-height" },
      );
    }
    if (e.type === "rect") {
      out.push(
        { label: "Centre on origin", icon: "coincident", make: () => ({ type: "coincident", points: [`${e.id}.center`, "origin"] }), testId: "c-center-origin" },
        fix({ entity: e.id }),
        { label: "Width", icon: "smartDimension", value: round6(e.w), make: (v) => ({ type: "distanceX", entity: e.id, value: v }), testId: "c-width" },
        { label: "Height", icon: "smartDimension", value: round6(e.h), make: (v) => ({ type: "distanceY", entity: e.id, value: v }), testId: "c-height" },
      );
    }
    if (isRound(e)) {
      const r = radiusOf(e);
      const diameter: Suggestion = { label: "Diameter", icon: "diameter", value: round6(2 * r), make: (v) => ({ type: "diameter", entity: e.id, value: v }), testId: "c-diameter" };
      const radius: Suggestion = { label: "Radius", icon: "radius", value: round6(r), make: (v) => ({ type: "radius", entity: e.id, value: v }), testId: "c-radius" };
      out.push(
        { label: "Centre on origin", icon: "coincident", make: () => ({ type: "coincident", points: [`${e.id}.center`, "origin"] }), testId: "c-center-origin" },
        fix({ entity: e.id }),
        // A circle is dimensioned by its diameter and an arc by its radius.
        ...(e.type === "circle" ? [diameter, radius] : [radius, diameter]),
      );
    }
    if (e.type === "ellipse") {
      const g = ellipseGeom(e);
      out.push(
        { label: "Centre on origin", icon: "coincident", make: () => ({ type: "coincident", points: [`${e.id}.center`, "origin"] }), testId: "c-center-origin" },
        { label: "Horizontal", icon: "horizontal", make: () => ({ type: "horizontal", entity: e.id }), testId: "c-horizontal" },
        { label: "Vertical", icon: "vertical", make: () => ({ type: "vertical", entity: e.id }), testId: "c-vertical" },
        fix({ entity: e.id }),
        { label: "Major radius", icon: "radius", value: round6(g.a), make: (v) => ({ type: "distance", points: [`${e.id}.center`, `${e.id}.major`], value: v }), testId: "c-major-radius" },
        { label: "Minor radius", icon: "radius", value: round6(g.b), make: (v) => ({ type: "distance", points: [`${e.id}.center`, `${e.id}.minorEnd`], value: v }), testId: "c-minor-radius" },
      );
    }
    if (e.type === "spline") out.push(fix({ entity: e.id }));
    if (e.type === "slot") {
      out.push(
        fix({ entity: e.id }),
        { label: "Centre distance", icon: "smartDimension", value: round6(dist2(e.center1, e.center2)), make: (v) => ({ type: "distance", entity: e.id, value: v }), testId: "c-slot-length" },
      );
    }
  }

  if (ents.length === 2 && points.length === 0) {
    const [a, b] = ents;
    if (a.type === "line" && b.type === "line") {
      const pair: [string, string] = [a.id, b.id];
      const angle = angleBetween(a, b);
      const parallel = Math.min(angle, 180 - angle) < 1e-6;
      out.push(
        { label: "Parallel", icon: "parallel", make: () => ({ type: "parallel", entities: pair }), testId: "c-parallel" },
        { label: "Perpendicular", icon: "perpendicular", make: () => ({ type: "perpendicular", entities: pair }), testId: "c-perpendicular" },
        { label: "Collinear", icon: "collinear", make: () => ({ type: "collinear", entities: pair }), testId: "c-collinear" },
        { label: "Equal", icon: "equal", make: () => ({ type: "equal", entities: pair }), testId: "c-equal" },
      );
      if (parallel) {
        // The parallel distance: the second line's middle from the first, extended (a sketch axis goes first: it has no middle).
        const [from, to] = isAxisId(b.id) ? [b, a] : [a, b];
        const mid: Vec2 = [(to.start[0] + to.end[0]) / 2, (to.start[1] + to.end[1]) / 2];
        out.push({ label: "Distance between", icon: "smartDimension", value: round6(offsetFrom(from, mid)), make: (v) => ({ type: "distance", lines: [from.id, to.id], value: v }), testId: "c-line-distance" });
      } else {
        out.push({ label: "Angle", icon: "angle", unit: "°", value: round6(angle), make: (v) => ({ type: "angle", entities: pair, value: v }), testId: "c-angle" });
      }
    } else if (a.type === "ellipse" && b.type === "ellipse") {
      const pair: [string, string] = [a.id, b.id];
      out.push(
        { label: "Concentric", icon: "concentric", make: () => ({ type: "concentric", entities: pair }), testId: "c-concentric" },
        { label: "Equal", icon: "equal", make: () => ({ type: "equal", entities: pair }), testId: "c-equal" },
        { label: "Centre distance", icon: "smartDimension", value: round6(dist2(a.center, b.center)), make: (v) => ({ type: "distance", points: [`${a.id}.center`, `${b.id}.center`], value: v }), testId: "c-distance" },
      );
    } else if ((a.type === "ellipse" && isRound(b)) || (b.type === "ellipse" && isRound(a))) {
      out.push({ label: "Concentric", icon: "concentric", make: () => ({ type: "concentric", entities: [a.id, b.id] }), testId: "c-concentric" });
    } else if ((a.type === "spline" && !a.closed && (b.type === "line" || isRound(b) || (b.type === "spline" && !b.closed))) || (b.type === "spline" && !b.closed && (a.type === "line" || isRound(a)))) {
      // A spline leaves (or meets) the other along it, at the end of the spline nearer it.
      out.push({ label: "Tangent", icon: "tangent", make: () => ({ type: "tangent", entities: [a.id, b.id] }), testId: "c-tangent" });
    } else if (a.type === "line" || b.type === "line") {
      const [line, other] = (a.type === "line" ? [a, b] : [b, a]) as [Line, SketchEntity];
      if (other.type === "ellipse") {
        out.push(
          { label: "Tangent", icon: "tangent", make: () => ({ type: "tangent", entities: [a.id, b.id] }), testId: "c-tangent" },
          { label: "Centre to line", icon: "smartDimension", value: round6(offsetFrom(line, other.center)), make: (v) => ({ type: "distance", point: `${other.id}.center`, line: line.id, value: v }), testId: "c-line-distance" },
        );
      }
      if (isRound(other)) {
        const c = (other as { center: Vec2 }).center;
        out.push(
          { label: "Tangent", icon: "tangent", make: () => ({ type: "tangent", entities: [a.id, b.id] }), testId: "c-tangent" },
          { label: "Centre to line", icon: "smartDimension", value: round6(offsetFrom(line, c)), make: (v) => ({ type: "distance", point: `${other.id}.center`, line: line.id, value: v }), testId: "c-line-distance" },
        );
      }
    } else if (isRound(a) && isRound(b)) {
      const pair: [string, string] = [a.id, b.id];
      const ca = (a as { center: Vec2 }).center;
      const cb = (b as { center: Vec2 }).center;
      out.push(
        { label: "Concentric", icon: "concentric", make: () => ({ type: "concentric", entities: pair }), testId: "c-concentric" },
        { label: "Coradial", icon: "coradial", make: () => ({ type: "coradial", entities: pair }), testId: "c-coradial" },
        { label: "Tangent", icon: "tangent", make: () => ({ type: "tangent", entities: pair }), testId: "c-tangent" },
        { label: "Equal", icon: "equal", make: () => ({ type: "equal", entities: pair }), testId: "c-equal" },
        { label: "Centre distance", icon: "smartDimension", value: round6(dist2(ca, cb)), make: (v) => ({ type: "distance", points: [`${a.id}.center`, `${b.id}.center`], value: v }), testId: "c-distance" },
      );
    }
  }

  if (ents.length === 0 && (points.length === 2 || points.length === 1)) {
    const lone = points.length === 1;
    const pair: [string, string] = lone ? [points[0], "origin"] : [points[0], points[1]];
    const p = pointOf(pair[0], byId);
    const q = pointOf(pair[1], byId);
    const to = lone ? " to origin" : "";
    out.push(
      { label: lone ? "Coincident with origin" : "Coincident", icon: "coincident", make: () => ({ type: "coincident", points: pair }), testId: "c-coincident" },
      { label: `Horizontal${to}`, icon: "horizontal", make: () => ({ type: "horizontal", points: pair }), testId: "c-horizontal-points" },
      { label: `Vertical${to}`, icon: "vertical", make: () => ({ type: "vertical", points: pair }), testId: "c-vertical-points" },
    );
    if (lone && pair[0] !== "origin") out.push(fix({ point: pair[0] }));
    out.push(
      { label: `Horizontal distance${to}`, icon: "smartDimension", value: round6(Math.abs(q[0] - p[0])), make: (v) => ({ type: "distanceX", points: pair, value: v }), testId: "c-distance-x" },
      { label: `Vertical distance${to}`, icon: "smartDimension", value: round6(Math.abs(q[1] - p[1])), make: (v) => ({ type: "distanceY", points: pair, value: v }), testId: "c-distance-y" },
      { label: `Distance${to}`, icon: "smartDimension", value: round6(dist2(p, q)), make: (v) => ({ type: "distance", points: pair, value: v }), testId: "c-distance" },
    );
  }

  if (ents.length === 1 && points.length === 1 && ownerOf(points[0]) !== ents[0].id) {
    const [e] = ents;
    const ref = points[0];
    const p = pointOf(ref, byId);
    if (e.type === "line") {
      out.push(
        { label: "Coincident", icon: "pointOn", make: () => ({ type: "pointOn", point: ref, entity: e.id }), testId: "c-on" },
        { label: "Midpoint", icon: "midpoint", make: () => ({ type: "midpoint", point: ref, entity: e.id }), testId: "c-midpoint" },
        { label: "Distance to line", icon: "smartDimension", value: round6(offsetFrom(e, p)), make: (v) => ({ type: "distance", point: ref, line: e.id, value: v }), testId: "c-line-distance" },
      );
    } else if (isRound(e)) {
      out.push(
        { label: "Coincident", icon: "pointOn", make: () => ({ type: "pointOn", point: ref, entity: e.id }), testId: "c-on" },
        { label: "At its centre", icon: "concentric", make: () => ({ type: "coincident", points: [ref, `${e.id}.center`] }), testId: "c-at-center" },
        { label: "Distance to centre", icon: "smartDimension", value: round6(dist2(p, (e as { center: Vec2 }).center)), make: (v) => ({ type: "distance", points: [ref, `${e.id}.center`], value: v }), testId: "c-distance" },
      );
    } else if (e.type === "slot") {
      out.push({ label: "Midpoint", icon: "midpoint", make: () => ({ type: "midpoint", point: ref, entity: e.id }), testId: "c-midpoint" });
    } else if (e.type === "ellipse") {
      out.push(
        { label: "Coincident", icon: "pointOn", make: () => ({ type: "pointOn", point: ref, entity: e.id }), testId: "c-on" },
        { label: "At its centre", icon: "concentric", make: () => ({ type: "coincident", points: [ref, `${e.id}.center`] }), testId: "c-at-center" },
        { label: "Distance to centre", icon: "smartDimension", value: round6(dist2(p, e.center)), make: (v) => ({ type: "distance", points: [ref, `${e.id}.center`], value: v }), testId: "c-distance" },
      );
    } else if (e.type === "spline") {
      out.push({ label: "Coincident", icon: "pointOn", make: () => ({ type: "pointOn", point: ref, entity: e.id }), testId: "c-on" });
    }
  }

  // A point and two lines: the point where they cross.
  if (ents.length === 2 && ents.every((e) => e.type === "line") && points.length === 1 && ents.every((e) => ownerOf(points[0]) !== e.id)) {
    const pair: [string, string] = [ents[0].id, ents[1].id];
    const angle = angleBetween(ents[0] as Line, ents[1] as Line);
    if (Math.min(angle, 180 - angle) > 1e-6) {
      out.push({ label: "Intersection", icon: "intersection", make: () => ({ type: "intersection", point: points[0], entities: pair }), testId: "c-intersection" });
    }
  }

  if (ents.length === 1 && ents[0].type === "line" && points.length === 2 && points.every((r) => ownerOf(r) !== ents[0].id)) {
    const pair: [string, string] = [points[0], points[1]];
    out.push({ label: "Symmetric", icon: "symmetric", make: () => ({ type: "symmetric", points: pair, line: ents[0].id }), testId: "c-symmetric" });
  }
  // The sketch axes take part where a line may (DESIGN §2.4): never as an entity with a length or ends of its own.
  return out.filter((o) => axesAllowed(o.make(o.value ?? 0)));
}

/** The constraint names a sketch axis only where an axis may stand for a line. */
export function axesAllowed(k: Constraint): boolean {
  const axes = constraintTargets(k).filter(isAxisId);
  if (!axes.length) return true;
  if (axes.length > 1) return false;
  switch (k.type) {
    case "parallel":
    case "perpendicular":
    case "collinear":
    case "angle":
    case "tangent":
      return true;
    case "distance":
      if (k.lines) return isAxisId(k.lines[0]) && !isAxisId(k.lines[1]);
      return k.line !== undefined && isAxisId(k.line) && !isAxisId(k.point?.split(".")[0]);
    case "intersection":
      return k.entities.some((id) => !isAxisId(id));
    case "pointOn":
      return isAxisId(k.entity);
    case "symmetric":
      return isAxisId(k.line);
    default:
      return false;
  }
}

/** Point entities among the items, as their points ("p1" becomes "p1.at"); everything else as it is. */
export function asPoints(items: SketchItem[], byId: Map<string, SketchEntity>): SketchItem[] {
  return items.map((i) => (i.kind === "entity" && byId.get(i.id)?.type === "point" ? { kind: "point", ref: `${i.id}.at` } : i));
}

/**
 * The entities the items stand for: the entities picked, and each sketch point
 * picked by its point (a point entity is picked by its dot), as deleting or
 * changing them wants. Only the sketch's own: not a model edge, face or
 * sketch axis picked beside them.
 */
export function itemEntities(items: SketchItem[], entities: SketchEntity[]): string[] {
  const byId = new Map(entities.map((e) => [e.id, e]));
  const ids = items.flatMap((i) => {
    if (i.kind === "entity") return byId.has(i.id) ? [i.id] : [];
    if (i.kind === "face") return [];
    const [owner, name] = i.ref.split(".");
    return byId.get(owner)?.type === "point" && name === "at" ? [owner] : [];
  });
  return [...new Set(ids)];
}

/**
 * Smart Dimension: the dimension the picks call for. One line
 * is its length, a circle its diameter, an arc its radius, a rectangle its
 * width or height by the side clicked; two picks are the distance or angle
 * between them. Alternatives follow the first (two points: aligned,
 * horizontal, vertical). None when the picks can't be dimensioned.
 */
export function smartDimension(entities: SketchEntity[], picksIn: SketchItem[], at?: Vec2, opts: SmartOptions = {}): Suggestion[] {
  const byId = new Map(entities.map((e) => [e.id, e]));
  const picks = asPoints(picksIn, byId);
  const valued = suggestions(entities, picks).filter((s) => s.value !== undefined);
  const first = (testId: string, list = valued) => [...list].sort((a, b) => (a.testId === testId ? -1 : b.testId === testId ? 1 : 0));
  const withCondition = (list: Suggestion[]) => conditioned(entities, byId, list, picks, opts.arcs ?? {});
  if (picks.length === 1 && picks[0].kind === "entity") {
    const e = byId.get(picks[0].id);
    if (e?.type === "rect" && at) {
      // The nearer side: top or bottom edge reads the width, left or right the height.
      const dx = Math.abs(Math.abs(at[0] - e.center[0]) - e.w / 2);
      const dy = Math.abs(Math.abs(at[1] - e.center[1]) - e.h / 2);
      return first(dy <= dx ? "c-width" : "c-height");
    }
    if (e?.type === "line") {
      // Its length, or (the alternative) its angle to the sketch's X axis.
      const a = angleBetween(e, AXIS_X);
      const extra: Suggestion[] = a > 1e-6 && a < 180 - 1e-6 ? [{ label: "Angle to X axis", icon: "angle", unit: "°", value: round6(a), make: (v) => ({ type: "angle", entities: [e.id, "X"], value: v }), testId: "c-angle-x" }] : [];
      return [...valued.slice(0, 1), ...extra];
    }
    if (e?.type === "circle") return valued.filter((s) => s.testId === "c-diameter" || s.testId === "c-radius");
    if (e?.type === "text") return valued.filter((s) => s.testId === "c-text-height");
    if (e?.type === "arc") return [...valued.filter((s) => s.testId === "c-radius" || s.testId === "c-diameter"), arcLengthOffer(e)];
    if (e?.type === "ellipse") {
      // Its radii: the one whose axis was clicked nearer first.
      const radii = valued.filter((s) => s.testId === "c-major-radius" || s.testId === "c-minor-radius");
      if (!at) return radii;
      const g = ellipseGeom(e);
      const d = sub2(at, e.center);
      const alongMajor = Math.abs(d[0] * g.u[0] + d[1] * g.u[1]) / g.a >= Math.abs(d[0] * g.v[0] + d[1] * g.v[1]) / g.b;
      return first(alongMajor ? "c-major-radius" : "c-minor-radius", radii);
    }
    return valued.slice(0, 1);
  }
  // An arc and one of its own ends: its length along it.
  if (picks.length === 2) {
    const arc = picks.map((p) => (p.kind === "entity" ? byId.get(p.id) : undefined)).find((x) => x?.type === "arc");
    const end = picks.find((p) => p.kind === "point" && arc && (p.ref === `${arc.id}.start` || p.ref === `${arc.id}.end`));
    if (arc?.type === "arc" && end) return [arcLengthOffer(arc)];
  }
  if (picks.length === 2 && picks.every((p) => p.kind === "point")) {
    const order = ["c-distance", "c-distance-x", "c-distance-y"];
    const list = valued.filter((s) => order.includes(s.testId)).sort((a, b) => order.indexOf(a.testId) - order.indexOf(b.testId));
    // Where it is dropped says which: above or below the two points, the horizontal distance; beside them, the vertical; else aligned.
    const [p, q] = picks.map((x) => pointOf((x as { ref: string }).ref, byId));
    return withCondition(at ? first(dropKind(p, q, at), list) : list);
  }
  const lines = picks.map((p) => (p.kind === "entity" ? byId.get(p.id) : undefined));
  if (picks.length === 2 && lines.every((l) => l?.type === "line")) {
    const [a, b] = lines as Line[];
    const angle = valued.find((s) => s.testId === "c-angle");
    if (angle && at) {
      // Dropped in the angle between the lines (or the one opposite), that angle; in either other quadrant, its supplement.
      const x = meetPoint(a, b);
      if (x && !inAngle(unitOf(a), unitOf(b), sub2(at, x))) {
        const pair: [string, string] = [a.id, b.id];
        return [{ ...angle, label: "Supplementary angle", value: round6(180 - angle.value!), make: (v) => ({ type: "angle", entities: pair, value: v, supplement: true }), testId: "c-angle-supplement" }, angle];
      }
    }
    return valued.slice(0, 1);
  }
  // A point and a line: its distance; across a centreline (dropped beyond it), twice that, as a diameter.
  const line = lines.find((l) => l?.type === "line") as Line | undefined;
  const pt = picks.find((p) => p.kind === "point") as { kind: "point"; ref: string } | undefined;
  if (picks.length === 2 && line && pt && pt.ref.split(".")[0] !== line.id) {
    const p = pointOf(pt.ref, byId);
    const d = offsetFrom(line, p);
    const across: Suggestion = { label: "Diameter across", icon: "diameter", value: round6(2 * d), make: (v) => ({ type: "distance", point: pt.ref, line: line.id, value: v, doubled: true }), testId: "c-linear-diameter" };
    // Only across a centreline (construction) or a sketch axis: a revolve profile's diameter.
    const centreline = isCentreline(line);
    const base = withCondition(valued.slice(0, 1));
    if (!centreline) return base;
    const off = (q: Vec2) => unitOf(line)[0] * (q[1] - line.start[1]) - unitOf(line)[1] * (q[0] - line.start[0]);
    // Dropped clearly beyond the centreline (not on it, where the click that picked it lands): the diameter first.
    const beyond = at !== undefined && Math.abs(off(at)) > Math.max(1e-6, 0.05 * Math.abs(d)) && Math.sign(off(at)) !== Math.sign(off(p));
    return beyond ? [across, ...base] : [...base, across];
  }
  return withCondition(valued.slice(0, 1));
}

/**
 * Whether where a two-pick dimension is dropped changes what it is, so it
 * follows the pointer until a click places it: two
 * points apart in X and in Y (aligned, horizontal or vertical), two lines
 * that meet (the angle or its supplement), a point and a centreline or
 * sketch axis (its distance, or the diameter across). Any other pair opens
 * the Modify box at once.
 */
export function dropMatters(entities: SketchEntity[], picksIn: SketchItem[]): boolean {
  if (picksIn.length !== 2) return false;
  const byId = new Map(entities.map((e) => [e.id, e]));
  const picks = asPoints(picksIn, byId);
  if (picks.every((p) => p.kind === "point")) {
    try {
      const [p, q] = picks.map((x) => pointOf((x as { ref: string }).ref, byId));
      return Math.abs(p[0] - q[0]) > 1e-9 && Math.abs(p[1] - q[1]) > 1e-9;
    } catch {
      return false;
    }
  }
  const ents = picks.map((p) => (p.kind === "entity" ? byId.get(p.id) : undefined));
  if (ents.every((e) => e?.type === "line")) {
    const a = angleBetween(ents[0] as Line, ents[1] as Line);
    return Math.min(a, 180 - a) > 1e-6;
  }
  const line = ents.find((e) => e?.type === "line") as Line | undefined;
  const pt = picks.find((p) => p.kind === "point") as { kind: "point"; ref: string } | undefined;
  return !!line && !!pt && pt.ref.split(".")[0] !== line.id && isCentreline(line);
}

/** A centreline (a construction line of the sketch's own, not a model edge) or a sketch axis: what a diameter is measured across. */
function isCentreline(line: Line): boolean {
  return (line.construction === true && !line.ref) || isAxisId(line.id);
}

/** Smart Dimension's modifiers. */
export interface SmartOptions {
  /** Circles and arcs Shift-clicked, and where on them: measured to their near (min) or far (max) side, by which side was clicked. */
  arcs?: Record<string, Vec2>;
}

const AXIS_X: Line = { id: "X", type: "line", start: [0, 0], end: [1, 0] };

function arcLengthOffer(arc: Extract<SketchEntity, { type: "arc" }>): Suggestion {
  return { label: "Arc length", icon: "arcLength", value: round6(arcLength(arc)), make: (v) => ({ type: "arcLength", entity: arc.id, value: v }), testId: "c-arc-length" };
}

/** Which straight dimension a drop calls for: beside the two points (within their height), the vertical; above or below (within their width), the horizontal; else aligned. */
export function dropKind(p: Vec2, q: Vec2, at: Vec2): "c-distance" | "c-distance-x" | "c-distance-y" {
  const [x0, x1] = [Math.min(p[0], q[0]), Math.max(p[0], q[0])];
  const [y0, y1] = [Math.min(p[1], q[1]), Math.max(p[1], q[1])];
  // Two level points measure horizontally, two plumb ones vertically, wherever it goes (aligned is the same length, but
  // holds less: with one end free it leaves that end a circle to move on).
  if (y1 - y0 <= 1e-9 && x1 - x0 > 1e-9) return "c-distance-x";
  if (x1 - x0 <= 1e-9 && y1 - y0 > 1e-9) return "c-distance-y";
  const inX = at[0] >= x0 && at[0] <= x1;
  const inY = at[1] >= y0 && at[1] <= y1;
  if (inX && !inY && x1 - x0 > 1e-9) return "c-distance-x";
  if (inY && !inX && y1 - y0 > 1e-9) return "c-distance-y";
  return "c-distance";
}

/** Is direction w within the angle from u to v (the smaller one), or the one opposite it? */
function inAngle(u: Vec2, v: Vec2, w: Vec2): boolean {
  const cross = (a: Vec2, b: Vec2) => a[0] * b[1] - a[1] * b[0];
  const between = (a: Vec2, b: Vec2, c: Vec2) => {
    // c between a and b (turning the short way from a to b).
    const s = Math.sign(cross(a, b)) || 1;
    return s * cross(a, c) >= 0 && s * cross(c, b) >= 0;
  };
  return between(u, v, w) || between([-u[0], -u[1]], [-v[0], -v[1]], w);
}

/** Where two lines (extended) cross. */
function meetPoint(a: Line, b: Line): Vec2 | null {
  const r = sub2(a.end, a.start);
  const s = sub2(b.end, b.start);
  const den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-12) return null;
  const t = ((b.start[0] - a.start[0]) * s[1] - (b.start[1] - a.start[1]) * s[0]) / den;
  return [a.start[0] + t * r[0], a.start[1] + t * r[1]];
}

/**
 * The distance offers with a Shift-clicked circle or arc measured to its near
 * or far side: the side clicked (clicked nearer the
 * other pick than the centre is: min; beyond: max). That variant goes first.
 */
function conditioned(entities: SketchEntity[], byId: Map<string, SketchEntity>, list: Suggestion[], picks: SketchItem[], arcs: Record<string, Vec2>): Suggestion[] {
  const ids = Object.keys(arcs).filter((id) => picks.some((p) => p.kind === "entity" && p.id === id));
  if (!ids.length) return list;
  const out: Suggestion[] = [];
  for (const s of list) {
    const k = s.make(s.value ?? 0);
    if (k.type !== "distance" && k.type !== "distanceX" && k.type !== "distanceY") continue;
    const refs: string[] = k.points ? [...k.points] : k.point ? [k.point] : [];
    const id = ids.find((x) => refs.includes(`${x}.center`));
    if (!id) continue;
    const round = byId.get(id) as Extract<SketchEntity, { type: "circle" | "arc" }>;
    const c = round.center;
    // The other end of the dimension: the other point, or the foot on the line.
    const otherRef = refs.find((r) => r !== `${id}.center`);
    let other: Vec2 | null = otherRef ? pointOf(otherRef, byId) : null;
    if (!other && k.line) {
      const l = byId.get(k.line);
      if (l?.type === "line") {
        const u = unitOf(l);
        const t = (c[0] - l.start[0]) * u[0] + (c[1] - l.start[1]) * u[1];
        other = [l.start[0] + t * u[0], l.start[1] + t * u[1]];
      } else if (isAxisId(k.line)) other = k.line === "X" ? [c[0], 0] : [0, c[1]];
    }
    if (!other) continue;
    const condition = dist2(arcs[id], other) < dist2(c, other) ? "min" : "max";
    const made = { ...k, condition } as Constraint;
    let value: number;
    try {
      value = round6(measureConstraint(entities, made).actual);
    } catch {
      continue;
    }
    if (!(value >= 0)) continue;
    out.push({ ...s, label: `${s.label} (${condition})`, value, make: (v) => ({ ...s.make(v), condition }) as Constraint, testId: `${s.testId}-${condition}` });
  }
  return [...out, ...list];
}

/** What a point being placed snaps to, and the relation that keeps it there. */
export interface Inference {
  p: Vec2;
  /** A point it lands on: the new point is made coincident with it. */
  ref: string | null;
  /** A line's middle, or a line, circle or arc it lands on. */
  on?: { type: "midpoint" | "pointOn"; entity: string };
}

/**
 * Sketch inferencing: an end, centre or the origin first, then
 * a line's midpoint, then anywhere on a line, circle or arc. Null when the
 * point lands on nothing (the grid takes it).
 */
export function inferPoint(entities: SketchEntity[], p: Vec2, tol: number, exclude?: string): Inference | null {
  const h = hitHandle(entities, p, tol, { constraintOnly: true, exclude });
  if (h) return { p: h.point, ref: h.ref };
  let best: Inference | null = null;
  let bestD = tol;
  for (const e of entities) {
    if (e.id === exclude) continue;
    if (e.type === "line") {
      const mid: Vec2 = [(e.start[0] + e.end[0]) / 2, (e.start[1] + e.end[1]) / 2];
      const d = dist2(p, mid);
      if (d <= bestD) {
        best = { p: mid, ref: null, on: { type: "midpoint", entity: e.id } };
        bestD = d;
      }
    }
  }
  if (best) return best;
  for (const e of entities) {
    if (e.id === exclude || (e.type !== "line" && !isRound(e) && e.type !== "ellipse" && e.type !== "spline")) continue;
    const d = distanceTo(e, p);
    if (d > bestD) continue;
    let q: Vec2;
    if (e.type === "ellipse") q = closestOnEllipse(ellipseGeom(e), p).at;
    else if (e.type === "spline") {
      try {
        q = closestOnSpline(splineOf(e), p).at;
      } catch {
        continue;
      }
    } else if (e.type === "line") {
      const u = unitOf(e);
      const t = (p[0] - e.start[0]) * u[0] + (p[1] - e.start[1]) * u[1];
      q = [e.start[0] + t * u[0], e.start[1] + t * u[1]];
    } else {
      const c = (e as { center: Vec2 }).center;
      const r = radiusOf(e);
      const d0 = dist2(p, c) || 1;
      q = [c[0] + ((p[0] - c[0]) * r) / d0, c[1] + ((p[1] - c[1]) * r) / d0];
    }
    best = { p: q, ref: null, on: { type: "pointOn", entity: e.id } };
    bestD = d;
  }
  return best;
}

/** A line drawn from `a` to near-level or near-plumb `b` (within tol) is snapped to it, and gets that relation. */
export function inferOrientation(a: Vec2, b: Vec2, tol: number): { p: Vec2; type: "horizontal" | "vertical" } | null {
  const dx = Math.abs(b[0] - a[0]);
  const dy = Math.abs(b[1] - a[1]);
  if (dx < 1e-9 && dy < 1e-9) return null;
  if (dy <= tol && dx > tol) return { p: [b[0], a[1]], type: "horizontal" };
  if (dx <= tol && dy > tol) return { p: [a[0], b[1]], type: "vertical" };
  return null;
}

/** Names as they are written: entity ids and point refs ("l1", "l1.end"). */
const RAW: Namer = { entity: (id) => id, point: (ref) => ref };

/**
 * A short human label for a constraint row, naming things by `names` (the
 * sketcher's reads "c1 centre ↔ model edge (straight, 40 mm, +Y)").
 */
export function describeConstraint(k: Constraint, names: Namer = RAW): string {
  const e = names.entity;
  const p = names.point;
  switch (k.type) {
    case "coincident":
      return `${p(k.points[0])} ≡ ${p(k.points[1])}`;
    case "horizontal":
    case "vertical":
      return k.entity ? `${e(k.entity)} ${k.type}` : `${p(k.points![0])}, ${p(k.points![1])} ${k.type}`;
    case "distance": {
      const at = k.condition && k.condition !== "center" ? ` (${k.condition})` : "";
      if (k.lines) return `${e(k.lines[0])} ↔ ${e(k.lines[1])}`;
      if (k.doubled) return `Ø ${p(k.point!)} across ${e(k.line!)}`;
      return (k.entity ? `${e(k.entity)} length` : k.points ? `${p(k.points[0])} ↔ ${p(k.points[1])}` : `${p(k.point!)} ↔ ${e(k.line!)}`) + at;
    }
    case "arcLength":
      return `${e(k.entity)} arc length`;
    case "intersection":
      return `${p(k.point)} where ${e(k.entities[0])} and ${e(k.entities[1])} cross`;
    case "coradial":
      return `${e(k.entities[0])}, ${e(k.entities[1])} coradial`;
    case "distanceX":
      return `${k.entity ? `${e(k.entity)} width` : `${p(k.points![0])} ↔ ${p(k.points![1])} (x)`}`;
    case "distanceY":
      return `${k.entity ? `${e(k.entity)} height` : `${p(k.points![0])} ↔ ${p(k.points![1])} (y)`}`;
    case "radius":
      return `${e(k.entity)} radius`;
    case "diameter":
      return `${e(k.entity)} diameter`;
    case "angle":
      return `${e(k.entities[0])} ∠ ${e(k.entities[1])}${k.supplement ? " (other side)" : ""}`;
    case "equal":
      return `${e(k.entities[0])} = ${e(k.entities[1])}`;
    case "parallel":
      return `${e(k.entities[0])} ∥ ${e(k.entities[1])}`;
    case "perpendicular":
      return `${e(k.entities[0])} ⊥ ${e(k.entities[1])}`;
    case "collinear":
      return `${e(k.entities[0])}, ${e(k.entities[1])} collinear`;
    case "tangent":
      return `${e(k.entities[0])}, ${e(k.entities[1])} tangent`;
    case "concentric":
      return `${e(k.entities[0])}, ${e(k.entities[1])} concentric`;
    case "midpoint":
      return `${p(k.point)} at the middle of ${e(k.entity)}`;
    case "pointOn":
      return `${p(k.point)} on ${e(k.entity)}`;
    case "symmetric":
      return k.entities ? `${e(k.entities[0])}, ${e(k.entities[1])} symmetric about ${e(k.line)}` : `${p(k.points![0])}, ${p(k.points![1])} symmetric about ${e(k.line)}`;
    case "fix":
      return `${k.entity ? e(k.entity) : p(k.point!)} fixed`;
    case "offset": {
      const what = (x: string) => (x.includes(".") ? `round ${p(x)}` : e(x));
      const offsets = k.offsets.length > 3 ? `${k.offsets.slice(0, 3).map(e).join(", ")} … (${k.offsets.length})` : k.offsets.map(e).join(", ");
      return `${offsets} offset from ${k.entities.length > 3 ? `${k.entities.slice(0, 3).map(what).join(", ")} …` : k.entities.map(what).join(", ")}`;
    }
  }
}

/**
 * The whole sentence for a relation or dimension, as its row's tooltip and
 * the AI read it: "Distance 12 mm: c1 centre — model edge (straight, +Y)".
 */
export function constraintSentence(k: Constraint, label: string, names: Namer = RAW): string {
  const value = "value" in k ? ` ${Math.round(k.value * 1000) / 1000}${k.type === "angle" ? "°" : " mm"}` : "";
  return `${label}${value}: ${describeConstraint(k, names).replace(/ (↔|≡|∥|⊥|∠|=) /, " — ")}`;
}

/** One entity from the clicked points, as the first drawing tools placed them (the registry in tools/ builds the rest). */
export function entityFromClicks(type: SketchEntity["type"], id: string, pts: Vec2[], construction: boolean): SketchEntity | null {
  const extra = construction ? { construction: true } : {};
  const [a, b, c] = pts;
  switch (type) {
    case "line":
      return a && b && dist2(a, b) > 1e-9 ? { id, type, start: a, end: b, ...extra } : null;
    case "rect": {
      if (!a || !b) return null;
      const w = Math.abs(b[0] - a[0]);
      const h = Math.abs(b[1] - a[1]);
      return w > 1e-9 && h > 1e-9 ? { id, type, center: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], w, h, ...extra } : null;
    }
    case "circle": {
      if (!a || !b) return null;
      const r = dist2(a, b);
      return r > 1e-9 ? { id, type, center: a, radius: r, ...extra } : null;
    }
    case "arc": {
      if (!a || !b || !c) return null;
      const r = dist2(a, b);
      if (r < 1e-9) return null;
      // The end lands on the circle through the start, in the direction clicked.
      const ang = angleOf(sub2(c, a));
      const end: Vec2 = [a[0] + r * Math.cos(ang), a[1] + r * Math.sin(ang)];
      return dist2(end, b) > 1e-9 ? { id, type, center: a, start: b, end, ...extra } : null;
    }
    case "slot": {
      if (!a || !b || !c) return null;
      if (dist2(a, b) < 1e-9) return null;
      const width = 2 * segDist(c, a, b);
      return width > 1e-9 ? { id, type, center1: a, center2: b, width, ...extra } : null;
    }
    case "point":
      return a ? { id, type, at: a } : null;
    case "ellipse": {
      // Centre, major end, then a point the minor radius passes through (its distance from the major axis).
      if (!a || !b || !c || dist2(a, b) < 1e-9) return null;
      const g = ellipseGeom({ center: a, major: b, minor: 1 });
      const minor = Math.abs((c[0] - a[0]) * g.v[0] + (c[1] - a[1]) * g.v[1]);
      return minor > 1e-9 ? { id, type, center: a, major: b, minor, ...extra } : null;
    }
    case "spline":
      return pts.length >= 2 ? { id, type, points: pts, ...extra } : null;
    case "text":
      return a ? { id, type, at: a, text: "Text", height: 5, ...extra } : null;
  }
}

/** How many clicks each entity takes when placed on its own (the drawing tools are in tools/). */
export const CLICKS: Record<SketchEntity["type"], number> = { line: 2, rect: 2, circle: 2, arc: 3, slot: 3, point: 1, ellipse: 3, spline: 2, text: 1 };
