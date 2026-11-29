// The first dimension sizes the sketch: a shape sketched roughly (at whatever
// size the view happened to show) and then given its first length keeps its
// proportions, every entity scaled about the sketch origin so the dimensioned
// one measures what was typed, as CAD users expect. Only the first length or
// distance does this (an angle never does), and not when anything in the
// sketch is pinned to the model or fixed where it is. Pure.

import { measureConstraint } from "../../geom/constraints";
import type { Constraint, SketchEntity, Vec2 } from "../../doc/types";

const ANGULAR = new Set(["angle"]);

/** True for a driving dimension that is a length, a distance, a radius or a diameter. */
function isLength(k: Constraint): boolean {
  return "value" in k && typeof (k as { value?: unknown }).value === "number" && !ANGULAR.has(k.type) && !(k as { driven?: boolean }).driven;
}

/** The sketch scaled so `k` (about to be added, the sketch's first length) holds as it is drawn, and by how much; null when it should not scale. */
export function scaleForFirstDimension(entities: SketchEntity[], constraints: Constraint[], k: Constraint): { entities: SketchEntity[]; factor: number } | null {
  if (!isLength(k) || constraints.some(isLength) || constraints.some((c) => c.type === "fix")) return null;
  if (entities.some((e) => e.ref)) return null;
  let actual: number;
  try {
    actual = measureConstraint(entities, k).actual;
  } catch {
    return null;
  }
  const want = (k as { value: number }).value;
  if (!(actual > 1e-9) || !(want > 0) || Math.abs(want / actual - 1) < 1e-9) return null;
  return { entities: scaleEntities(entities, want / actual), factor: want / actual };
}

/** Every entity scaled by `f` about the sketch origin. */
export function scaleEntities(entities: SketchEntity[], f: number): SketchEntity[] {
  const p = (v: Vec2): Vec2 => [v[0] * f, v[1] * f];
  return entities.map((e): SketchEntity => {
    switch (e.type) {
      case "line":
        return { ...e, start: p(e.start), end: p(e.end) };
      case "circle":
        return { ...e, center: p(e.center), radius: e.radius * f };
      case "arc":
        return { ...e, center: p(e.center), start: p(e.start), end: p(e.end) };
      case "rect":
        return { ...e, center: p(e.center), w: e.w * f, h: e.h * f };
      case "slot":
        return { ...e, center1: p(e.center1), center2: p(e.center2), width: e.width * f };
      case "point":
        return { ...e, at: p(e.at) };
      case "ellipse":
        return { ...e, center: p(e.center), major: p(e.major), minor: e.minor * f };
      case "spline":
        return { ...e, points: e.points.map(p) };
      case "text":
        return { ...e, at: p(e.at), height: e.height * f };
    }
  });
}
