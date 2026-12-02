// Component patterns: copies of components in a row or a grid, each placed
// where its original is and moved along the pattern's directions. Their
// numbers may be =expressions read against the document's parameters (a
// cleat every =bay along the building, =bays+1 of them). The copies are not
// written in the document: the assembly is expanded to them wherever it is
// shown, listed, measured or exported. Pure.

import { evaluateWith, recordLookup } from "../doc/expr";
import type { Assembly, AssemblyComponent, ComponentMirror, ComponentPattern, NumberOrExpr, Vec3 } from "../doc/types";
import { apply, mul, placementOf, written, type Mat3 } from "./transform";

/** A number, or an =expression worked out against `params`; NaN when it doesn't read. */
export function numberOf(v: NumberOrExpr | undefined, params: Record<string, number>): number {
  if (typeof v === "number") return v;
  if (typeof v !== "string") return NaN;
  const r = evaluateWith(v.startsWith("=") ? v : `=${v}`, recordLookup(params));
  return r.ok ? r.value : NaN;
}

/** The copies' offsets, numbered as feature patterns are (1 is the original: left out), and why a pattern can't be laid out. */
export function patternOffsets(p: ComponentPattern, params: Record<string, number>): { n: number; offset: Vec3 }[] | string {
  const unit = (d: NumberOrExpr[] | undefined, what: string): Vec3 | string => {
    const v = (d ?? []).map((x) => numberOf(x, params));
    if (v.length !== 3 || v.some((x) => !Number.isFinite(x))) return `${what}: doesn't read as three numbers`;
    const l = Math.hypot(v[0], v[1], v[2]);
    return l > 1e-12 ? ([v[0] / l, v[1] / l, v[2] / l] as Vec3) : `${what}: has no length`;
  };
  const d1 = unit(p.direction, "direction");
  if (typeof d1 === "string") return d1;
  const s1 = numberOf(p.spacing, params);
  const n1 = Math.round(numberOf(p.count, params));
  if (!Number.isFinite(s1)) return "spacing: doesn't read as a number";
  if (!(n1 >= 1) || n1 > 1000) return "count: must be 1 to 1000";
  let d2: Vec3 = [0, 0, 0];
  let s2 = 0;
  let n2 = 1;
  if (p.direction2 !== undefined) {
    const u = unit(p.direction2, "direction2");
    if (typeof u === "string") return u;
    d2 = u;
    s2 = numberOf(p.spacing2, params);
    n2 = Math.round(numberOf(p.count2, params));
    if (!Number.isFinite(s2)) return "spacing2: doesn't read as a number";
    if (!(n2 >= 1) || n1 * n2 > 1000) return "count2: must be 1 or more, the two counts 1000 at most";
  }
  const out: { n: number; offset: Vec3 }[] = [];
  for (let j = 0; j < n2; j++)
    for (let i = 0; i < n1; i++) {
      if (i === 0 && j === 0) continue;
      out.push({ n: 1 + i + j * n1, offset: [0, 1, 2].map((k) => d1[k] * s1 * i + d2[k] * s2 * j) as Vec3 });
    }
  return out;
}

/** A copy's id: its original's, then "-p" and its number. */
export const copyId = (component: string, n: number) => `${component}-p${n}`;

/** A mirror copy's id: its original's, then "-m". */
export const mirrorId = (component: string) => `${component}-m`;

/**
 * Where a mirror copy goes: the mirror image of `k` about the plane (point q, unit normal n), as a proper placement of
 * the same part: reflected about the plane and about the part's own middle plane square to the local axis nearest the
 * mirror's normal (through `centre`, its box's middle), so a part symmetric about that middle plane lands exactly on
 * its mirror image.
 */
export function mirrorPlacement(k: Pick<AssemblyComponent, "at" | "rotation">, q: Vec3, n: Vec3, centre: Vec3 = [0, 0, 0]): { at: Vec3; rotation: Vec3; axis: 0 | 1 | 2 } {
  const P = placementOf(k);
  const local = apply([[P.R[0][0], P.R[1][0], P.R[2][0]], [P.R[0][1], P.R[1][1], P.R[2][1]], [P.R[0][2], P.R[1][2], P.R[2][2]]] as Mat3, n);
  const ax = [0, 1, 2].reduce((b, i) => (Math.abs(local[i]) > Math.abs(local[b]) ? i : b), 0);
  const refl = (u: Vec3): Mat3 => [0, 1, 2].map((i) => [0, 1, 2].map((j) => (i === j ? 1 : 0) - 2 * u[i] * u[j])) as Mat3;
  const e: Vec3 = [0, 0, 0];
  e[ax] = 1;
  const M = refl(n);
  const R = mul(mul(M, P.R), refl(e));
  // S(0) = 2 (c·e) e; then the plane's reflection of R·S(0) + t.
  const s0: Vec3 = [0, 0, 0];
  s0[ax] = 2 * centre[ax];
  const y = apply(P.R, s0).map((v, i) => v + P.t[i]) as Vec3;
  const qn = q[0] * n[0] + q[1] * n[1] + q[2] * n[2];
  const t = apply(M, y).map((v, i) => v + 2 * qn * n[i]) as Vec3;
  return { ...written({ R, t }), axis: ax as 0 | 1 | 2 };
}

/** A mirror's plane in the assembly: its point and unit normal; or why it can't be found. */
export function mirrorPlane(m: ComponentMirror, params: Record<string, number>): { q: Vec3; n: Vec3 } | string {
  const n: Vec3 = m.plane === "Right" ? [1, 0, 0] : m.plane === "Front" ? [0, 1, 0] : [0, 0, 1];
  const off = m.offset === undefined ? 0 : numberOf(m.offset, params);
  if (!Number.isFinite(off)) return "offset: doesn't read as a number";
  return { q: n.map((v) => v * off) as Vec3, n };
}

/**
 * The assembly with its patterns' copies among its components (after the
 * originals, pattern by pattern), each where its original is plus its offset;
 * then its mirrors' copies (of the components named and their pattern copies);
 * and the patterns and mirrors that couldn't be laid out, with why. `centreOf`
 * gives a part's box middle in its own frame (a mirror copy is placed about it).
 */
export function expandPatterns(asm: Assembly, params: Record<string, number>, centreOf?: (part: string) => Vec3 | undefined): { assembly: Assembly; problems: Record<string, string> } {
  const expanded = expandRows(asm, params);
  if (!asm.mirrors?.length) return expanded;
  const problems = { ...expanded.problems };
  const all = expanded.assembly.components;
  const copies: AssemblyComponent[] = [];
  for (const m of asm.mirrors) {
    const pl = mirrorPlane(m, params);
    if (typeof pl === "string") {
      problems[m.id] = pl;
      continue;
    }
    if (m.hand === "together") {
      copies.push(...turnedTogether(all, m, pl.q, pl.n, centreOf));
      continue;
    }
    for (const k of all) {
      const original = k.copyOf?.component ?? k.id;
      if (!m.components.includes(original)) continue;
      const { fixed: _f, ...rest } = k;
      void _f;
      // Opposite hand: the part reflected about its own plane through its origin (exact for any part); else the part
      // turned about its middle (exact for one symmetric about that plane).
      const { axis, ...place } = mirrorPlacement(k, pl.q, pl.n, m.hand === "opposite" ? [0, 0, 0] : centreOf?.(k.part));
      copies.push({ ...rest, id: mirrorId(k.id), ...place, ...(m.hand === "opposite" ? { reflect: axis } : {}), copyOf: { component: original, pattern: m.id } });
    }
  }
  return { assembly: { ...expanded.assembly, components: [...all, ...copies] }, problems };
}

/**
 * A mirror's copies as one rigid group per pattern copy: half a turn about the line in the plane (as near upright as
 * the plane allows) under the group's first component's middle. Each component lands where its mirror image's middle
 * is and they keep their places on each other: the same parts, a cleat's bolts still in its holes.
 */
function turnedTogether(all: AssemblyComponent[], m: ComponentMirror, q: Vec3, n: Vec3, centreOf?: (part: string) => Vec3 | undefined): AssemblyComponent[] {
  const groups = new Map<string, AssemblyComponent[]>();
  for (const k of all) {
    const original = k.copyOf?.component ?? k.id;
    if (!m.components.includes(original)) continue;
    const key = `${k.copyOf?.pattern ?? ""}${k.id.slice(original.length)}`;
    groups.set(key, [...(groups.get(key) ?? []), k]);
  }
  // The turning axis: the world axis in the plane, upright first.
  const u: Vec3 = Math.abs(n[2]) < 0.5 ? [0, 0, 1] : [0, 1, 0];
  const R: Mat3 = [0, 1, 2].map((i) => [0, 1, 2].map((j) => 2 * u[i] * u[j] - (i === j ? 1 : 0))) as Mat3;
  const out: AssemblyComponent[] = [];
  for (const members of groups.values()) {
    const lead = [...members].sort((a, b) => m.components.indexOf(a.copyOf?.component ?? a.id) - m.components.indexOf(b.copyOf?.component ?? b.id))[0];
    const P = placementOf(lead);
    const c = apply(P.R, centreOf?.(lead.part) ?? [0, 0, 0]).map((v, i) => v + P.t[i]) as Vec3;
    const d = (c[0] - q[0]) * n[0] + (c[1] - q[1]) * n[1] + (c[2] - q[2]) * n[2];
    const a = c.map((v, i) => v - d * n[i]) as Vec3;
    for (const k of members) {
      const Pk = placementOf(k);
      const t = apply(R, Pk.t.map((v, i) => v - a[i]) as Vec3).map((v, i) => v + a[i]) as Vec3;
      const { fixed: _f, reflect: _r, ...rest } = k;
      void _f;
      void _r;
      out.push({ ...rest, id: mirrorId(k.id), ...written({ R: mul(R, Pk.R), t }), copyOf: { component: k.copyOf?.component ?? k.id, pattern: m.id } });
    }
  }
  return out;
}

function expandRows(asm: Assembly, params: Record<string, number>): { assembly: Assembly; problems: Record<string, string> } {
  if (!asm.patterns?.length) return { assembly: asm, problems: {} };
  const byId = new Map(asm.components.map((k) => [k.id, k]));
  const copies: AssemblyComponent[] = [];
  const problems: Record<string, string> = {};
  for (const p of asm.patterns) {
    const offs = patternOffsets(p, params);
    if (typeof offs === "string") {
      problems[p.id] = offs;
      continue;
    }
    for (const id of p.components) {
      const k = byId.get(id);
      if (!k) continue;
      for (const { n, offset } of offs) {
        const at = (k.at ?? [0, 0, 0]).map((x, i) => x + offset[i]) as Vec3;
        const { fixed: _f, ...rest } = k;
        void _f;
        copies.push({ ...rest, id: copyId(id, n), at, copyOf: { component: id, pattern: p.id } });
      }
    }
  }
  return { assembly: { ...asm, components: [...asm.components, ...copies] }, problems };
}
