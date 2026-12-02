// The assembly in the document (src/doc/types.ts Assembly): validated
// strictly, as the drawing is, and never in the way of the part: what is
// wrong with it is listed as the assembly's errors. Pure.

import { MATE_TYPES, type Assembly, type AssemblyComponent, type ExplodeStep, type ComponentPattern, type ComponentMirror, type ExprValue, type NumberOrExpr, type Mate, type MateRef, type Vec3 } from "./types";
import { Checker, checkAppearance, validateEdgeSelector, validateFaceSelector } from "./validate";
import { evaluateWith, recordLookup } from "./expr";

const numberOrExpr = (v: unknown) => (typeof v === "number" && Number.isFinite(v)) || (typeof v === "string" && v.trim().startsWith("="));
const isExpression = (v: unknown): v is string => typeof v === "string" && v.startsWith("=");

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const describe = (v: unknown) => (v === undefined ? "nothing" : JSON.stringify(v));

/** The part key a component made from this document's own part uses. */
export const SELF = "self";
export const MATE_DATUMS = ["Top", "Front", "Right", "X", "Y", "Z", "Origin"] as const;

/**
 * The assembly as written, checked; null with the errors when it can't be read at all. A distance or angle mate's
 * value may be an =expression, worked out against `params` (the document's parameters and dimensions).
 */
export function validateAssembly(raw: unknown, c: Checker, params: Record<string, number> = {}): Assembly | null {
  if (!isObject(raw)) {
    c.fail("assembly", `must be { "components": [...], "mates"?: [...], "parts"?: {...} } (got ${describe(raw)})`);
    return null;
  }
  c.keys(raw, "assembly", ["parts", "components", "mates", "explode", "patterns", "mirrors"]);
  const parts: Record<string, unknown> = {};
  if (raw.parts !== undefined) {
    if (!isObject(raw.parts)) c.fail("assembly.parts", `must map part keys to part documents (got ${describe(raw.parts)})`);
    else
      for (const [key, doc] of Object.entries(raw.parts)) {
        if (key === SELF) c.fail(`assembly.parts.${key}`, `"${SELF}" is this document's own part: give the part another key`);
        else if (!isObject(doc) || !Array.isArray(doc.features)) c.fail(`assembly.parts.${key}`, "must be a part document (with its features)");
        else parts[key] = doc;
      }
  }
  const components: AssemblyComponent[] = [];
  if (!Array.isArray(raw.components)) c.fail("assembly.components", `must be a list of components (got ${describe(raw.components)})`);
  else
    raw.components.forEach((x, i) => {
      const at = `assembly.components[${i}]`;
      if (!isObject(x)) return c.fail(at, `must be a component { "id", "part", "at"?, "rotation"? } (got ${describe(x)})`);
      // A component read before (its expressions kept beside their values) is checked as it was written.
      if (isObject(x.exprs)) {
        const ex = x.exprs as { at?: (ExprValue | null)[]; rotation?: (ExprValue | null)[] };
        const back = (key: "at" | "rotation") => (Array.isArray(x[key]) && ex[key] ? (x[key] as unknown[]).map((v, j) => (ex[key]![j] ? ex[key]![j]!.e : v)) : x[key]);
        const { exprs: _e, ...rest } = x;
        void _e;
        x = { ...rest, at: back("at"), rotation: back("rotation") };
        if (x.at === undefined) delete x.at;
        if (x.rotation === undefined) delete x.rotation;
      }
      c.keys(x, at, ["id", "part", "at", "rotation", "fixed", "hidden", "transparent", "appearance"]);
      if (typeof x.id !== "string" || !/^[A-Za-z_][\w-]*$/.test(x.id)) return c.fail(`${at}.id`, `must be a name (letters, digits, _ and -; got ${describe(x.id)})`);
      if (components.some((k) => k.id === x.id)) return c.fail(`${at}.id`, `"${x.id}" is another component's id`);
      if (typeof x.part !== "string" || (x.part !== SELF && !(x.part in parts))) {
        return c.fail(`${at}.part`, `must be "${SELF}" (this part) or a key of assembly.parts (${Object.keys(parts).join(", ") || "none"}; got ${describe(x.part)})`);
      }
      // A coordinate or an angle may be an =expression of the part's parameters (a cleat at =eave+67.1*sin(pitch)).
      const exprs: NonNullable<AssemblyComponent["exprs"]> = {};
      const vec = (key: "at" | "rotation"): Vec3 | undefined => {
        const v = x[key];
        if (v === undefined) return undefined;
        if (Array.isArray(v) && v.length === 3 && v.some(isExpression)) {
          const out: number[] = [];
          const kept: (ExprValue | null)[] = [];
          for (const [j, item] of v.entries()) {
            if (isExpression(item)) {
              const r = evaluateWith(item, recordLookup(params));
              if (!r.ok) {
                c.fail(`${at}.${key}[${j}]`, `${item}: ${r.error}`);
                return undefined;
              }
              out.push(r.value);
              kept.push({ e: item, v: r.value });
            } else if (typeof item === "number" && Number.isFinite(item)) {
              out.push(item);
              kept.push(null);
            } else {
              c.fail(`${at}.${key}[${j}]`, `must be a number or an =expression (got ${describe(item)})`);
              return undefined;
            }
          }
          exprs[key] = kept;
          return out as Vec3;
        }
        return c.vec3(x, key, at);
      };
      const comp: AssemblyComponent = { id: x.id, part: x.part };
      const place = vec("at");
      const turn = vec("rotation");
      if (place) comp.at = place;
      if (turn) comp.rotation = turn;
      if (exprs.at || exprs.rotation) comp.exprs = exprs;
      for (const k of ["fixed", "hidden", "transparent"] as const) {
        if (x[k] === undefined) continue;
        if (typeof x[k] !== "boolean") c.fail(`${at}.${k}`, `must be true or false (got ${describe(x[k])})`);
        else if (x[k]) comp[k] = true;
      }
      if (x.appearance !== undefined) {
        const look = checkAppearance(x.appearance, `${at}.appearance`, c);
        if (look) comp.appearance = look;
      }
      components.push(comp);
    });
  const mates: Mate[] = [];
  if (raw.mates !== undefined) {
    if (!Array.isArray(raw.mates)) c.fail("assembly.mates", `must be a list of mates (got ${describe(raw.mates)})`);
    else
      raw.mates.forEach((x, i) => {
        const at = `assembly.mates[${i}]`;
        if (!isObject(x)) return c.fail(at, `must be a mate { "id", "type", "a", "b" } (got ${describe(x)})`);
        // A mate read before (its expression kept beside what it worked out to) is checked as it was written.
        if (typeof x.expr === "string") {
          const { expr: written, ...rest } = x;
          x = { ...rest, value: written };
        }
        c.keys(x, at, ["id", "type", "a", "b", "value", "aligned", "opposed", "flip", "suppressed", "min", "max", "lockRotation", "relative", "about"]);
        if (typeof x.id !== "string" || !x.id) return c.fail(`${at}.id`, `must be a name (got ${describe(x.id)})`);
        if (mates.some((m) => m.id === x.id)) return c.fail(`${at}.id`, `"${x.id}" is another mate's id`);
        if (!MATE_TYPES.includes(x.type as never)) return c.fail(`${at}.type`, `must be ${MATE_TYPES.map((t) => `"${t}"`).join(", ")} (got ${describe(x.type)})`);
        const a = mateRef(x.a, `${at}.a`, c, components);
        const b = mateRef(x.b, `${at}.b`, c, components);
        if (!a || !b) return;
        if (a.component === b.component) return c.fail(at, `mates two things of one component ("${a.component}"): a mate holds two components together`);
        const needs = x.type === "distance" || x.type === "angle";
        let expr: string | undefined;
        if (needs && isExpression(x.value)) {
          expr = x.value as string;
          const r = evaluateWith(expr, recordLookup(params));
          if (!r.ok) return c.fail(`${at}.value`, `${expr}: ${r.error}`);
          x = { ...x, value: r.value };
        }
        if (needs && typeof x.value !== "number") return c.fail(`${at}.value`, `${x.type === "distance" ? "a distance mate needs the distance (mm)" : "an angle mate needs the angle (degrees)"} (got ${describe(x.value)})`);
        if (!needs && x.value !== undefined) return c.fail(`${at}.value`, `a ${x.type} mate takes no value`);
        // A signed angle (measured about a direction) runs −360 to 360; one without a direction 0 to 180.
        const signed = x.type === "angle" && x.about !== undefined;
        if (x.about !== undefined && (x.type !== "angle" || !Array.isArray(x.about) || x.about.length !== 3 || !x.about.every((v: unknown) => typeof v === "number" && Number.isFinite(v)) || Math.hypot(...(x.about as number[])) < 1e-9))
          return c.fail(`${at}.about`, x.type !== "angle" ? "only an angle mate is measured about a direction" : `must be a direction [x, y, z] (got ${describe(x.about)})`);
        if (x.type === "angle" && !signed && ((x.value as number) < 0 || (x.value as number) > 180)) return c.fail(`${at}.value`, `must be 0 to 180 degrees (got ${x.value})`);
        if (signed && Math.abs(x.value as number) > 360) return c.fail(`${at}.value`, `must be −360 to 360 degrees (got ${x.value})`);
        const mate: Mate = { id: x.id, type: x.type as Mate["type"], a, b };
        if (needs) mate.value = x.value as number;
        if (expr) mate.expr = expr;
        if (x.aligned === true && x.opposed === true) return c.fail(at, "can't be both aligned and opposed: one way round or the other");
        // A limit: a range for a distance or an angle.
        if (x.min !== undefined || x.max !== undefined) {
          if (!needs) return c.fail(at, `a ${x.type} mate takes no limits (min and max are for distance and angle mates)`);
          if (typeof x.min !== "number" || typeof x.max !== "number" || !Number.isFinite(x.min) || !Number.isFinite(x.max)) return c.fail(at, `a limit needs both min and max as numbers (got ${describe(x.min)}, ${describe(x.max)})`);
          if (x.min > x.max) return c.fail(at, `min (${x.min}) is more than max (${x.max})`);
          if (x.type === "angle" && !signed && (x.min < 0 || x.max > 180)) return c.fail(at, `an angle's limits are 0 to 180 degrees (got ${x.min} to ${x.max})`);
          if (signed && (x.min < -360 || x.max > 360)) return c.fail(at, `a signed angle's limits are −360 to 360 degrees (got ${x.min} to ${x.max})`);
          mate.min = x.min;
          mate.max = x.max;
        }
        // Where b was locked to a (lock; concentric with its rotation locked).
        const vec = (v: unknown) => Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === "number" && Number.isFinite(n));
        if (x.relative !== undefined) {
          if (!isObject(x.relative) || !vec(x.relative.at) || !vec(x.relative.rotation)) return c.fail(`${at}.relative`, `must be { "at": [x, y, z], "rotation": [x, y, z] }: b's place from a (got ${describe(x.relative)})`);
          mate.relative = { at: x.relative.at as Vec3, rotation: x.relative.rotation as Vec3 };
        }
        if (x.lockRotation !== undefined) {
          if (x.type !== "concentric") return c.fail(`${at}.lockRotation`, "only a concentric mate locks its rotation");
          if (x.lockRotation === true) {
            if (!mate.relative) return c.fail(`${at}.relative`, "a concentric mate with its rotation locked needs the turn it keeps (relative)");
            mate.lockRotation = true;
          }
        }
        if (signed) {
          const v = x.about as number[];
          const l = Math.hypot(v[0], v[1], v[2]);
          mate.about = v.map((n) => n / l) as Vec3;
        }
        if (x.type === "lock" && !mate.relative) return c.fail(`${at}.relative`, "a lock mate needs where b is from a (relative: { at, rotation })");
        for (const k of ["aligned", "opposed", "flip", "suppressed"] as const) {
          if (x[k] === undefined) continue;
          if (typeof x[k] !== "boolean") c.fail(`${at}.${k}`, `must be true or false (got ${describe(x[k])})`);
          else if (x[k]) mate[k] = true;
        }
        mates.push(mate);
      });
  }
  const explode: ExplodeStep[] = [];
  if (raw.explode !== undefined) {
    if (!Array.isArray(raw.explode)) c.fail("assembly.explode", `must be a list of steps { "components": [...], "move": [x, y, z] } (got ${describe(raw.explode)})`);
    else
      raw.explode.forEach((x, i) => {
        const at = `assembly.explode[${i}]`;
        if (!isObject(x)) return c.fail(at, `must be a step { "components": [...], "move": [x, y, z] } (got ${describe(x)})`);
        c.keys(x, at, ["components", "move"]);
        if (!Array.isArray(x.components) || !x.components.length || !x.components.every((id) => typeof id === "string" && components.some((k) => k.id === id))) {
          return c.fail(`${at}.components`, `must list components of the assembly (${components.map((k) => k.id).join(", ") || "none"}; got ${describe(x.components)})`);
        }
        const move = c.vec3(x, "move", at);
        if (move) explode.push({ components: x.components as string[], move });
      });
  }
  const patterns: ComponentPattern[] = [];
  if (raw.patterns !== undefined) {
    if (!Array.isArray(raw.patterns)) c.fail("assembly.patterns", `must be a list of patterns { "id", "components", "direction", "spacing", "count" } (got ${describe(raw.patterns)})`);
    else
      raw.patterns.forEach((x, i) => {
        const at = `assembly.patterns[${i}]`;
        if (!isObject(x)) return c.fail(at, `must be a pattern { "id", "components", "direction", "spacing", "count" } (got ${describe(x)})`);
        c.keys(x, at, ["id", "components", "direction", "spacing", "count", "direction2", "spacing2", "count2"]);
        if (typeof x.id !== "string" || !/^[A-Za-z_][\w-]*$/.test(x.id)) return c.fail(`${at}.id`, `must be a name (got ${describe(x.id)})`);
        if (patterns.some((q) => q.id === x.id) || components.some((k) => k.id === x.id)) return c.fail(`${at}.id`, `"${x.id}" is taken`);
        if (!Array.isArray(x.components) || !x.components.length || !x.components.every((id) => typeof id === "string" && components.some((k) => k.id === id))) {
          return c.fail(`${at}.components`, `must list components of the assembly (${components.map((k) => k.id).join(", ") || "none"}; got ${describe(x.components)})`);
        }
        const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v)) || (typeof v === "string" && v.trim().startsWith("="));
        const vec = (v: unknown) => Array.isArray(v) && v.length === 3 && v.every(num);
        if (!vec(x.direction)) return c.fail(`${at}.direction`, `must be [x, y, z]: numbers or =expressions (got ${describe(x.direction)})`);
        for (const k of ["spacing", "count"] as const) if (!num(x[k])) return c.fail(`${at}.${k}`, `must be a number or an =expression (got ${describe(x[k])})`);
        const two = x.direction2 !== undefined || x.spacing2 !== undefined || x.count2 !== undefined;
        if (two) {
          if (!vec(x.direction2)) return c.fail(`${at}.direction2`, `must be [x, y, z]: numbers or =expressions (got ${describe(x.direction2)})`);
          for (const k of ["spacing2", "count2"] as const) if (!num(x[k])) return c.fail(`${at}.${k}`, `must be a number or an =expression (got ${describe(x[k])})`);
        }
        const pat: ComponentPattern = { id: x.id, components: x.components as string[], direction: x.direction as ComponentPattern["direction"], spacing: x.spacing as NumberOrExpr, count: x.count as NumberOrExpr };
        if (two) Object.assign(pat, { direction2: x.direction2, spacing2: x.spacing2, count2: x.count2 });
        patterns.push(pat);
      });
  }
  const mirrors: ComponentMirror[] = [];
  if (raw.mirrors !== undefined) {
    if (!Array.isArray(raw.mirrors)) c.fail("assembly.mirrors", `must be a list of mirrors { "id", "components", "plane", "offset"? } (got ${describe(raw.mirrors)})`);
    else
      raw.mirrors.forEach((x, i) => {
        const at = `assembly.mirrors[${i}]`;
        if (!isObject(x)) return c.fail(at, `must be a mirror { "id", "components", "plane", "offset"? } (got ${describe(x)})`);
        c.keys(x, at, ["id", "components", "plane", "offset", "hand"]);
        if (x.hand !== undefined && x.hand !== "opposite" && x.hand !== "together") return c.fail(`${at}.hand`, `must be "opposite" or "together" (got ${describe(x.hand)}); leave it out for each part turned about its middle`);
        if (typeof x.id !== "string" || !x.id) return c.fail(`${at}.id`, `must be a name (got ${describe(x.id)})`);
        if (mirrors.some((q) => q.id === x.id) || patterns.some((q) => q.id === x.id) || components.some((k) => k.id === x.id)) return c.fail(`${at}.id`, `"${x.id}" is taken`);
        if (!Array.isArray(x.components) || !x.components.length || !x.components.every((id) => typeof id === "string" && components.some((k) => k.id === id)))
          return c.fail(`${at}.components`, `must be components of the assembly (got ${describe(x.components)})`);
        if (x.plane !== "Front" && x.plane !== "Top" && x.plane !== "Right") return c.fail(`${at}.plane`, `must be "Front", "Top" or "Right" (got ${describe(x.plane)})`);
        if (x.offset !== undefined && !numberOrExpr(x.offset)) return c.fail(`${at}.offset`, `must be a number or an =expression (got ${describe(x.offset)})`);
        mirrors.push({ id: x.id, components: x.components as string[], plane: x.plane, ...(x.offset !== undefined && x.offset !== 0 ? { offset: x.offset as NumberOrExpr } : {}), ...(x.hand === "opposite" || x.hand === "together" ? { hand: x.hand } : {}) });
      });
  }
  return { ...(Object.keys(parts).length ? { parts } : {}), components, ...(mates.length ? { mates } : {}), ...(explode.length ? { explode } : {}), ...(patterns.length ? { patterns } : {}), ...(mirrors.length ? { mirrors } : {}) };
}

/** Each component's exploded offset: the sum of the explode steps it is in (none: not moved). */
export function explodeOffsets(asm: Assembly | undefined): Map<string, Vec3> {
  const out = new Map<string, Vec3>();
  for (const step of asm?.explode ?? [])
    for (const id of step.components) {
      const o = out.get(id) ?? [0, 0, 0];
      out.set(id, [o[0] + step.move[0], o[1] + step.move[1], o[2] + step.move[2]]);
    }
  return out;
}

function mateRef(raw: unknown, at: string, c: Checker, components: AssemblyComponent[]): MateRef | null {
  if (!isObject(raw)) {
    c.fail(at, `must be { "component", "face" | "edge" | "datum" } (got ${describe(raw)})`);
    return null;
  }
  c.keys(raw, at, ["component", "face", "edge", "datum", "node"]);
  if (typeof raw.component !== "string" || !components.some((k) => k.id === raw.component)) {
    c.fail(`${at}.component`, `must be a component of the assembly (${components.map((k) => k.id).join(", ") || "none"}; got ${describe(raw.component)})`);
    return null;
  }
  const given = (["face", "edge", "datum", "node"] as const).filter((k) => raw[k] !== undefined);
  if (given.length !== 1) {
    c.fail(at, 'names one thing of the component: a "face" or "edge" selector, a "datum" ("Top", "Front", "Right", "X", "Y", "Z", "Origin", or a plane, axis or point feature of its part) or a "node" of its part');
    return null;
  }
  const ref: MateRef = { component: raw.component };
  if (raw.face !== undefined) {
    const f = validateFaceSelector(raw.face, `${at}.face`, c);
    if (!f) return null;
    ref.face = f;
  } else if (raw.edge !== undefined) {
    const e = validateEdgeSelector(raw.edge, `${at}.edge`, c);
    if (!e) return null;
    ref.edge = e;
  } else if (raw.node !== undefined) {
    if (typeof raw.node !== "string" || !raw.node) {
      c.fail(`${at}.node`, `must be the name of a node of the part (got ${describe(raw.node)})`);
      return null;
    }
    ref.node = raw.node;
  } else {
    // A default plane, axis or the origin; or a datum feature of the part (found, or not, when the mate is solved).
    if (typeof raw.datum !== "string" || !/^[A-Za-z_][\w-]*$/.test(raw.datum)) {
      c.fail(`${at}.datum`, `must be ${MATE_DATUMS.map((d) => `"${d}"`).join(", ")} or a plane, axis or point feature of the part (got ${describe(raw.datum)})`);
      return null;
    }
    ref.datum = raw.datum;
  }
  return ref;
}

/** A new component's id: the part's name and the next free number ("bracket-1"). */
export function nextComponentId(assembly: Assembly | undefined, base: string): string {
  const stem = base.replace(/[^\w-]+/g, "_").replace(/^[^A-Za-z_]+/, "") || "part";
  const taken = new Set((assembly?.components ?? []).map((k) => k.id));
  for (let i = 1; ; i++) if (!taken.has(`${stem}-${i}`)) return `${stem}-${i}`;
}

/** A new mate's id. */
export function nextMateId(assembly: Assembly | undefined, type: string): string {
  const taken = new Set((assembly?.mates ?? []).map((m) => m.id));
  for (let i = 1; ; i++) if (!taken.has(`${type}${i}`)) return `${type}${i}`;
}

/** The assembly to write: a mate worked out from an =expression keeps the expression as its value. */
export function writtenAssembly(asm: Assembly): Assembly {
  const mates = asm.mates?.some((m) => m.expr !== undefined);
  const comps = asm.components.some((k) => k.exprs);
  if (!mates && !comps) return asm;
  // A coordinate keeps its expression while it is still what the expression gave; moved, it is the number it is now.
  const back = (now: Vec3 | undefined, kept: (ExprValue | null)[] | undefined): (number | string)[] | undefined =>
    now && kept ? now.map((v, j) => (kept[j] && Math.abs(kept[j]!.v - v) < 1e-6 ? kept[j]!.e : v)) : now;
  return {
    ...asm,
    components: asm.components.map(({ exprs, ...k }) => (exprs ? ({ ...k, ...(k.at ? { at: back(k.at, exprs.at) } : {}), ...(k.rotation ? { rotation: back(k.rotation, exprs.rotation) } : {}) } as unknown as AssemblyComponent) : k)),
    ...(asm.mates ? { mates: asm.mates.map(({ expr, ...m }) => (expr !== undefined ? ({ ...m, value: expr } as unknown as Mate) : m)) } : {}),
  };
}
