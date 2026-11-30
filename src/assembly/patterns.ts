// Component patterns: copies of components in a row or a grid, each placed
// where its original is and moved along the pattern's directions. Their
// numbers may be =expressions read against the document's parameters (a
// cleat every =bay along the building, =bays+1 of them). The copies are not
// written in the document: the assembly is expanded to them wherever it is
// shown, listed, measured or exported. Pure.

import { evaluateWith, recordLookup } from "../doc/expr";
import type { Assembly, AssemblyComponent, ComponentPattern, NumberOrExpr, Vec3 } from "../doc/types";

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

/**
 * The assembly with its patterns' copies among its components (after the
 * originals, pattern by pattern), each where its original is plus its offset;
 * and the patterns that couldn't be laid out, with why.
 */
export function expandPatterns(asm: Assembly, params: Record<string, number>): { assembly: Assembly; problems: Record<string, string> } {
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
