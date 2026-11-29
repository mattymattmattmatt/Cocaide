// Members on a layout sketch's lines, the way a frame is usually modelled:
// draw the layout, pick a size, pick the lines. Each line becomes a member
// between two nodes that follow its ends (src/weldment/sketchNodes.ts), so
// editing the sketch moves the frame; ends that meet share a node, and each
// corner gets its joint: two members meeting at an angle are mitred (or
// butted), a member ending on another's side butts against it. One change,
// pure: works on the document through apply.

import { apply, type Command, type RawDocument } from "../doc/commands";
import type { MemberFeature, NodeLink, Vec2, Vec3 } from "../doc/types";
import { memberAtNode, validateDocument } from "../doc/validate";
import { documentParameters } from "../doc/parameters";
import { dot3, sub3 } from "../geom/vec";
import { outsideAlign } from "./frame";
import { isNodeLink, resolveNodeLink, type SketchFrames } from "./sketchNodes";

/** A line of a sketch, picked. */
export interface SketchLine {
  sketch: string;
  entity: string;
  /** The member's id (its body's name too); default by how it runs: post_1, rail_1, brace_1 ... */
  id?: string;
}

export interface SketchMembersSpec {
  /** A profile in the part's profiles, and one of its sizes. */
  profile: string;
  size: string;
  lines: readonly SketchLine[];
  /** "centre": the profile's anchor on each line. "outside": each member on the outside of the frame, the lines its outside edges. */
  line: "centre" | "outside";
  /** Where every line runs through the section instead (the 3 × 3 grid, as a member's align), overriding `line`. */
  align?: Vec2;
  /** Every member turned this many degrees about its line. */
  rotation?: number;
  /** What each corner gets: two members meeting at an angle mitred or butted; "none" leaves the corners to be joined by hand. */
  corners: "mitre" | "butt" | "none";
  /**
   * At a butted corner, which member runs through: the longer (default), the
   * one nearest upright ("posts"), or the one nearest level ("rails").
   */
  runThrough?: "longer" | "posts" | "rails";
  /** Where sketches on faces are (the last rebuild's frames, by sketch id). */
  frames?: SketchFrames;
  /** Put the members and joints in a folder named for their sketches (default true). */
  folder?: boolean;
}

export type SketchMembersResult =
  | {
      ok: true;
      doc: RawDocument;
      members: string[];
      joints: string[];
      nodes: string[];
      skipped: string[];
      commands: Command[];
      /** Ends that nearly meet a member or another end but don't, so get no joint: what to fix in the sketch. */
      warnings: string[];
    }
  | { ok: false; error: string };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const near = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 1e-6;
const linkKey = (l: NodeLink) => `${l.sketch}:${l.point}`;

/** A sketch's (or 3D sketch's) own lines: not construction, not references to the model. */
export function ownLines(f: Record<string, unknown>): string[] {
  const list = f.op === "sketch3d" ? f.lines : f.entities;
  return (Array.isArray(list) ? list : [])
    .filter((e) => isObject(e) && (f.op === "sketch3d" || e.type === "line") && e.construction !== true && !e.ref)
    .map((e) => String((e as { id: unknown }).id));
}

/** The next free node name: A, B, ... Z, then N1, N2, ... */
export function freeNodeName(taken: ReadonlySet<string>): string {
  for (let i = 0; i < 26; i++) {
    const n = String.fromCharCode(65 + i);
    if (!taken.has(n)) return n;
  }
  for (let k = 1; ; k++) if (!taken.has(`N${k}`)) return `N${k}`;
}

/**
 * The id itself if it is free, else id_2, id_3, ... `numbered`: the id ends
 * in _1 and the next free number replaces it (post_1, post_2, ...).
 */
function freeId(doc: RawDocument, id: string, numbered = false): string {
  const taken = new Set(doc.features.map((f) => f.id));
  if (numbered) {
    const stem = id.replace(/_1$/, "");
    for (let k = 1; ; k++) if (!taken.has(`${stem}_${k}`)) return `${stem}_${k}`;
  }
  if (!taken.has(id)) return id;
  for (let k = 2; ; k++) if (!taken.has(`${id}_${k}`)) return `${id}_${k}`;
}

/** How far a point is from a member's line, and where along it (0 its from end, 1 its to end). */
function offLine(m: MemberFeature, p: Vec3): { d: number; t: number } {
  const d = sub3(m.to, m.from);
  const l2 = dot3(d, d);
  const t = l2 ? dot3(sub3(p, m.from), d) / l2 : 0;
  const c = Math.max(0, Math.min(1, t));
  return { d: Math.hypot(p[0] - (m.from[0] + c * d[0]), p[1] - (m.from[1] + c * d[1]), p[2] - (m.from[2] + c * d[2])), t };
}

/** Whether two members already meet somewhere: an end of one on the other's line. */
function meet(a: MemberFeature, b: MemberFeature): boolean {
  return [a.from, a.to].some((p) => offLine(b, p).d <= 0.01) || [b.from, b.to].some((p) => offLine(a, p).d <= 0.01);
}

/** Whether two members run the same way (within half a degree): a trimmer beside its king stud, not across it. */
function parallel(a: MemberFeature, b: MemberFeature): boolean {
  const u = sub3(a.to, a.from);
  const v = sub3(b.to, b.from);
  const c = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  return Math.hypot(c[0], c[1], c[2]) <= Math.sin((0.5 * Math.PI) / 180) * Math.hypot(...u) * Math.hypot(...v);
}

/** How far a member's section reaches from its line: half its two largest sizes' diagonal (as validation's butt check). */
function reachOf(doc: RawDocument, m: MemberFeature): number {
  const def = (isObject(doc.profiles) ? (doc.profiles as Record<string, { sizes?: { designation: string; values: Record<string, unknown> }[]; parameters?: Record<string, unknown> }>) : {})[m.profile];
  const values = def?.sizes?.find((x) => x.designation === m.size)?.values ?? def?.parameters ?? {};
  const sizes = Object.values(values).filter((x): x is number => typeof x === "number").sort((a, b) => b - a);
  return 0.5 * Math.hypot(sizes[0] ?? 0, sizes[1] ?? 0);
}

/** What a member is, by how it runs: within `degrees` (10°) of upright a post, of level a rail, else a brace. A name
 * takes the loose 10° (a skillion's raked plate is still a rail); a filter of lines passes a tight one, so a plate
 * falling 5° across an end wall is sloped, not level. */
export function memberKind(a: Vec3, b: Vec3, degrees = 10): "post" | "rail" | "brace" {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const up = Math.abs(d[2]) / Math.hypot(d[0], d[1], d[2]);
  return up >= Math.cos((degrees * Math.PI) / 180) ? "post" : up <= Math.sin((degrees * Math.PI) / 180) ? "rail" : "brace";
}

export function addSketchMembers(doc: RawDocument, spec: SketchMembersSpec): SketchMembersResult {
  if (!spec.lines.length) return { ok: false, error: "pick one or more sketch lines" };
  const params = documentParameters(doc);
  const v = validateDocument(doc, { sketchFrames: spec.frames });
  // Each line's two ends, in 3D.
  const lines: { line: SketchLine; ends: [Vec3, Vec3]; refs: [string, string] }[] = [];
  const seen = new Set<string>();
  for (const l of spec.lines) {
    const key = `${l.sketch}:${l.entity}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const sketch = doc.features.find((f) => f.id === l.sketch);
    if (!sketch || (sketch.op !== "sketch" && sketch.op !== "sketch3d")) return { ok: false, error: `there is no sketch "${l.sketch}"` };
    const list = sketch.op === "sketch3d" ? sketch.lines : sketch.entities;
    const e = (Array.isArray(list) ? list : []).find((x) => isObject(x) && x.id === l.entity) as Record<string, unknown> | undefined;
    if (!e) return { ok: false, error: `${l.sketch} has no ${sketch.op === "sketch3d" ? "line " : ""}${l.entity}` };
    if (sketch.op === "sketch" && e.type !== "line") return { ok: false, error: `${l.sketch}'s ${l.entity} is a ${String(e.type)}: a member runs along a straight line` };
    if (e.construction === true) return { ok: false, error: `${l.sketch}'s ${l.entity} is a construction line; pick the frame's own lines` };
    // A 3D sketch's line ends are its points: the nodes follow those (p2.at), shared by every line on them.
    const refs: [string, string] = sketch.op === "sketch3d" ? [`${String(e.start)}.at`, `${String(e.end)}.at`] : [`${l.entity}.start`, `${l.entity}.end`];
    const a = resolveNodeLink(doc.features, { sketch: l.sketch, point: refs[0] }, params, spec.frames);
    const b = resolveNodeLink(doc.features, { sketch: l.sketch, point: refs[1] }, params, spec.frames);
    if (!a.ok) return { ok: false, error: `${l.entity} ${a.error}` };
    if (!b.ok) return { ok: false, error: `${l.entity} ${b.error}` };
    if (near(a.at, b.at)) return { ok: false, error: `${l.sketch}'s ${l.entity} has no length` };
    lines.push({ line: l, ends: [a.at, b.at], refs });
  }

  // A node for each end: one already following that point, else one already there, else a new one following it.
  const rawNodes = isObject(doc.nodes) ? doc.nodes : {};
  const byLink = new Map<string, string>();
  for (const [n, val] of Object.entries(rawNodes)) if (isNodeLink(val)) byLink.set(linkKey(val), n);
  const placed: { name: string; at: Vec3; linked: boolean }[] = Object.entries(v.nodes).map(([name, at]) => ({ name, at, linked: isNodeLink(rawNodes[name]) }));
  const taken = new Set(Object.keys(rawNodes));
  const made: string[] = [];
  let next = doc;
  const commands: Command[] = [];
  const run = (cmd: Command): string | null => {
    const r = apply(next, cmd, { sketchFrames: spec.frames });
    if (!r.ok) return r.error;
    next = r.doc;
    commands.push(cmd);
    return null;
  };
  const nodeFor = (link: NodeLink, at: Vec3): string | { error: string } => {
    const linked = byLink.get(linkKey(link));
    if (linked) return linked;
    // Another node at the point: the linked ones first, so the member follows a sketch where it can.
    const there = placed.filter((p) => near(p.at, at)).sort((p, q) => Number(q.linked) - Number(p.linked))[0];
    if (there) return there.name;
    const name = freeNodeName(taken);
    const problem = run({ type: "setNode", name, at: link });
    if (problem) return { error: problem };
    taken.add(name);
    byLink.set(linkKey(link), name);
    placed.push({ name, at, linked: true });
    made.push(name);
    return name;
  };

  const all = lines.flatMap((l) => l.ends);
  const middle = [0, 1, 2].map((k) => all.reduce((t, p) => t + p[k], 0) / all.length) as Vec3;
  const members: string[] = [];
  const skipped: string[] = [];
  const existing = v.features.flatMap((vf) => (vf.feature?.op === "member" ? [vf.feature as MemberFeature] : []));
  const touched = new Set<string>();
  for (const { line, ends, refs } of lines) {
    const a = nodeFor({ sketch: line.sketch, point: refs[0] }, ends[0]);
    if (typeof a !== "string") return { ok: false, error: a.error };
    const b = nodeFor({ sketch: line.sketch, point: refs[1] }, ends[1]);
    if (typeof b !== "string") return { ok: false, error: b.error };
    // A member like this one on the line already (same size, place and turn): left out. A different one (the second
    // of a doubled lintel, side by side on one centre line) goes on beside it.
    const align0 = spec.align ?? (spec.line === "outside" ? outsideAlign(ends[0], ends[1], middle) : undefined);
    const dup = existing.find(
      (m) =>
        ((m.fromNode === a && m.toNode === b) || (m.fromNode === b && m.toNode === a)) &&
        m.size === spec.size &&
        JSON.stringify(m.align ?? null) === JSON.stringify(align0 ?? null) &&
        (m.rotation ?? 0) === (spec.rotation ?? 0),
    );
    if (dup) {
      skipped.push(line.entity);
      continue;
    }
    if (line.id !== undefined && (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(line.id) || next.features.some((f) => f.id === line.id))) {
      return { ok: false, error: `${line.entity}: "${line.id}" ${next.features.some((f) => f.id === line.id) ? "is taken by another feature" : "is not an id (letters, digits, _ and -)"}` };
    }
    // Named for what it is: a purlin section is a purlin (or a girt, upright walls aside, it is the same section), else by how it runs.
    const family = String(((next.profiles as Record<string, { name?: string }> | undefined)?.[spec.profile]?.name ?? spec.profile)).toLowerCase();
    const kind = memberKind(ends[0], ends[1]);
    const role = /purlin/.test(family) && kind === "rail" ? "purlin" : kind;
    const id = line.id ?? freeId(next, `${role}_1`, true);
    const align = align0;
    const problem = run({
      type: "addFeature",
      feature: { id, op: "member", profile: spec.profile, size: spec.size, from: a, to: b, ...(align ? { align } : {}), ...(spec.rotation ? { rotation: spec.rotation } : {}), along: { sketch: line.sketch, entity: line.entity } },
    });
    if (problem) return { ok: false, error: problem };
    members.push(id);
    touched.add(a).add(b);
  }

  // The corners: each node a new member ends at that has no joint yet.
  const joints: string[] = [];
  const warnings: string[] = [];
  if (spec.corners !== "none" && members.length) {
    const after = validateDocument(next, { sketchFrames: spec.frames });
    // Members of another sketch than the new ones' are left alone: secondary framing drawn on its own sketch (purlins,
    // girts) starts at the main frame's points but is no corner of it (a girt mitred into a column's foot). Joined by
    // hand from the corner's marker when wanted. Members on nodes only (no sketch line) still count.
    const newSketches = new Set(lines.map((l) => l.line.sketch));
    const ofOther = (m: MemberFeature) => !members.includes(m.id) && !!m.along?.sketch && !newSketches.has(m.along.sketch);
    const all = after.features.flatMap((vf) => (vf.feature?.op === "member" && !ofOther(vf.feature as MemberFeature) ? [vf.feature as MemberFeature] : []));
    const jointed = new Set(next.features.filter((f) => f.op === "joint").map((f) => String(f.node)));
    const length = (m: MemberFeature) => Math.hypot(...sub3(m.to, m.from));
    /** How upright a member is: 1 straight up, 0 level. */
    const upright = (m: MemberFeature) => Math.abs(m.to[2] - m.from[2]) / length(m);
    /** The member that runs through at a butted corner, as the spec says (ties: the longer). */
    const pickThrough = (ms: MemberFeature[]): MemberFeature =>
      [...ms].sort((p, q) => {
        const by = spec.runThrough === "posts" ? upright(q) - upright(p) : spec.runThrough === "rails" ? upright(p) - upright(q) : 0;
        return Math.abs(by) > 1e-6 ? by : length(q) - length(p);
      })[0];
    const dir = (m: MemberFeature, node: string): Vec3 => {
      const d = m.fromNode === node ? sub3(m.to, m.from) : sub3(m.from, m.to);
      const l = Math.hypot(...d);
      return [d[0] / l, d[1] / l, d[2] / l];
    };
    // Also the ends of members already there that a new one passes (studs up to a lintel added after them).
    const fresh = all.filter((m) => members.includes(m.id));
    for (const [node, at] of Object.entries(after.nodes)) {
      if (touched.has(node) || jointed.has(node)) continue;
      if (!all.some((m) => !members.includes(m.id) && memberAtNode(m, node, at) === "ends")) continue;
      const ends = all.filter((m) => !members.includes(m.id) && memberAtNode(m, node, at) === "ends");
      if (fresh.some((m) => memberAtNode(m, node, at) !== "ends" && offLine(m, at).d <= Math.max(0.01, reachOf(next, m)) && offLine(m, at).t > 0 && offLine(m, at).t < 1 && (offLine(m, at).d <= 0.01 || !ends.some((q) => parallel(m, q))))) touched.add(node);
    }
    // An end on another line of its own sketch that has no member yet: the joint comes when that line gets one (a
    // nogging picked before the studs it runs between), so a near miss there is no slip of the sketch.
    const lineEnds = new Map<string, [Vec3, Vec3][]>();
    const onOpenLine = (m: MemberFeature, p: Vec3): boolean => {
      const along = m.along as { sketch?: string; entity?: string } | undefined;
      const sk = along?.sketch;
      if (!sk) return false;
      if (!lineEnds.has(sk)) {
        const f = doc.features.find((x) => x.id === sk);
        const list = f?.op === "sketch" ? f.entities : f?.op === "sketch3d" ? f.lines : [];
        const used = new Set(all.filter((q) => (q.along as { sketch?: string } | undefined)?.sketch === sk).map((q) => (q.along as { entity: string }).entity));
        const out: [Vec3, Vec3][] = [];
        for (const e of Array.isArray(list) ? list : []) {
          if (!isObject(e) || used.has(String(e.id)) || e.construction === true || (f?.op === "sketch" && e.type !== "line")) continue;
          const refs = f?.op === "sketch3d" ? [`${String(e.start)}.at`, `${String(e.end)}.at`] : [`${String(e.id)}.start`, `${String(e.id)}.end`];
          const a = resolveNodeLink(doc.features, { sketch: sk, point: refs[0] }, params, spec.frames);
          const b = resolveNodeLink(doc.features, { sketch: sk, point: refs[1] }, params, spec.frames);
          if (a.ok && b.ok) out.push([a.at, b.at]);
        }
        lineEnds.set(sk, out);
      }
      return lineEnds.get(sk)!.some(([a, b]) => { const x = offLine({ from: a, to: b } as MemberFeature, p); return x.d <= 0.01; });
    };
    for (const node of touched) {
      if (jointed.has(node)) continue;
      const at = after.nodes[node];
      if (!at) continue;
      const ending = all.filter((m) => memberAtNode(m, node, at) === "ends");
      let lCorner = false; // an offset L whose joint is at the other member's end
      // Through the node, or near enough that the node is inside its section (a post stopped at a rail's underside).
      const passing = all
        .filter((m) => !ending.includes(m))
        .map((m) => ({ m, ...offLine(m, at) }))
        // On its line anywhere along it; near it (inside its section) only partway along and only when the two don't
        // meet somewhere else already (a post's foot under the end of a rail that ends on the post is no joint of theirs).
        .filter((x) => {
          if (x.d <= 0.01) return x.t >= -1e-9 && x.t <= 1 + 1e-9;
          if (!(x.d <= reachOf(next, x.m) && x.t > 0 && x.t < 1 && !ending.some((q) => meet(x.m, q) || parallel(x.m, q)))) return false;
          // An offset L, not a T: it ends here too, its end within the other's section (an end wall's raked plate
          // over the front wall's top plate end). Each end is near the other member, so only the one the spec runs
          // through is passed; at the other end the same choice trims the other way, never both.
          const len = length(x.m);
          const fromEnd = Math.min(x.t, 1 - x.t) * len;
          const end = x.t < 0.5 ? x.m.from : x.m.to;
          const offsetL = ending.find((q) => {
            if (fromEnd > reachOf(next, q) + 1) return false;
            const back = offLine(q, end); // and its end near this one's line: both ways, an L
            return back.d <= reachOf(next, q) && back.t >= -1e-9 && back.t <= 1 + 1e-9;
          });
          if (offsetL && pickThrough([x.m, offsetL]) !== x.m) {
            lCorner = true;
            return false;
          }
          return true;
        })
        .sort((p, q) => p.d - q.d)
        .map((x) => x.m);
      if (ending.length === 1 && !passing.length && !lCorner && !onOpenLine(ending[0], at)) {
        // A lone end: if it nearly meets a member, say so (it gets no joint as it is).
        const near = all
          .filter((m) => m !== ending[0] && !meet(m, ending[0]) && !parallel(m, ending[0]))
          .map((m) => ({ m, ...offLine(m, at) }))
          // Beside it (its foot on the member, within a millimetre), not past its end: two members whose ends sit
          // corner to corner (wall panels side by side) are laid out that way, not a slip of the sketch.
          .filter((x) => { const len = Math.hypot(...sub3(x.m.to, x.m.from)); return x.t * len >= -1 && (x.t - 1) * len <= 1 && x.d <= 4 * reachOf(next, x.m) + 5; })
          .sort((p, q) => p.d - q.d)[0];
        if (near) warnings.push(`${ending[0].id} ends ${Math.round(near.d * 10) / 10} mm from ${near.m.id}, so it isn't joined to it: take its sketch line onto ${near.m.id}'s`);
        // Or nearly meets another end.
        const other = Object.entries(after.nodes).find(([n, p]) => n !== node && Math.hypot(p[0] - at[0], p[1] - at[1], p[2] - at[2]) <= 2 && all.some((m) => memberAtNode(m, n, p) === "ends"));
        if (!near && other) warnings.push(`${ending[0].id}'s end is ${Math.round(Math.hypot(...sub3(other[1], at)) * 100) / 100} mm from another end, so they aren't joined: make the two ends one point in the sketch`);
      }
      let feature: Record<string, unknown> | null = null;
      if (passing.length && ending.length) {
        // A member ending on another's side: it butts against it.
        feature = { op: "joint", node, type: "butt", through: passing[0].id };
      } else if (ending.length === 2) {
        const [m1, m2] = ending;
        // Two in line, or two the same way side by side (a doubled lintel on one line): nothing to cut.
        if (parallel(m1, m2)) continue;
        feature =
          spec.corners === "mitre"
            ? { op: "joint", node, type: "mitre", members: [m1.id, m2.id] }
            : { op: "joint", node, type: "butt", through: pickThrough([m1, m2]).id };
      } else if (ending.length > 2) {
        // Three or more: one of two in line runs through (a run split at the node), else the longest; the others butt against it.
        const inLine = ending.filter((m) => ending.some((o) => o !== m && dot3(dir(m, node), dir(o, node)) < -1 + 1e-6));
        feature = { op: "joint", node, type: "butt", through: (spec.runThrough && spec.runThrough !== "longer" ? pickThrough(ending) : [...(inLine.length ? inLine : ending)].sort((p, q) => length(q) - length(p))[0]).id };
      }
      if (!feature) continue;
      const id = freeId(next, `corner_${node}`);
      const problem = run({ type: "addFeature", feature: { id, ...feature } });
      if (problem) return { ok: false, error: problem };
      jointed.add(node);
      joints.push(id);
    }
  }
  if (!members.length) return { ok: false, error: skipped.length ? `every line picked has a member on it already` : "no members to add" };
  // Together in the tree: a folder named for the sketches they are on.
  if (members.length > 1 && spec.folder !== false) {
    const taken = new Set([...next.features.map((f) => String(f.id)), ...(Array.isArray(next.folders) ? (next.folders as { id: string }[]).map((f) => f.id) : [])]);
    let k = 1;
    while (taken.has(`frame_${k}`)) k++;
    const sketches = [...new Set(lines.map((l) => l.line.sketch))];
    const long = `Frame on ${sketches.join(", ")}`;
    const name = long.length <= 60 ? long : `Frame on ${sketches.length} sketches`;
    const problem = run({ type: "setFolder", id: `frame_${k}`, folder: { name, features: [...members, ...joints] } });
    if (problem) return { ok: false, error: problem };
  }
  return { ok: true, doc: next, members, joints, nodes: made, skipped, commands, warnings };
}

/**
 * The tool form (the agent's membersFromSketch): { size, profile?, sketch? |
 * lines?: [{ sketch, entity }], line?, corners? }. The profile may be left out
 * when one profile of the part has the size; "sketch" takes all its own lines.
 */
export function membersFromSketch(doc: RawDocument, a: Record<string, unknown>, frames?: SketchFrames): SketchMembersResult {
  const profiles = isObject(doc.profiles) ? (doc.profiles as Record<string, { sizes?: { designation: string }[] }>) : {};
  const size = typeof a.size === "string" ? a.size : "";
  if (!size) return { ok: false, error: "size: name one of the part's profile sizes (addLibraryProfile adds a catalogue section)" };
  let profile = typeof a.profile === "string" ? a.profile : "";
  if (!profile) {
    const having = Object.entries(profiles).filter(([, p]) => p.sizes?.some((s) => s.designation === size)).map(([n]) => n);
    if (having.length !== 1) return { ok: false, error: having.length ? `size ${size} is in ${having.join(" and ")}: name the profile` : `no profile of the part has size "${size}" (add one with addLibraryProfile)` };
    profile = having[0];
  }
  let lines: SketchLine[] = [];
  if (Array.isArray(a.lines)) {
    lines = a.lines.flatMap((l) => (isObject(l) && typeof l.sketch === "string" && typeof l.entity === "string" && (l.id === undefined || typeof l.id === "string") ? [{ sketch: l.sketch, entity: l.entity, ...(typeof l.id === "string" ? { id: l.id } : {}) }] : []));
    if (lines.length !== a.lines.length) return { ok: false, error: 'lines: each is { "sketch": <sketch id>, "entity": <line id>, "id"?: <member id> }' };
  } else if (typeof a.sketch === "string") {
    const f = doc.features.find((x) => x.id === a.sketch);
    if (!f || (f.op !== "sketch" && f.op !== "sketch3d")) return { ok: false, error: `there is no sketch "${String(a.sketch)}"` };
    lines = ownLines(f).map((entity) => ({ sketch: String(a.sketch), entity }));
    if (!lines.length) return { ok: false, error: `${String(a.sketch)} has no lines of its own (construction and reference lines aren't taken)` };
  } else return { ok: false, error: 'name a "sketch" (all its lines) or "lines": [{ "sketch", "entity" }]' };
  const line = a.line === "centre" || a.line === "center" ? "centre" : "outside";
  const corners = a.corners === "butt" || a.corners === "none" ? a.corners : "mitre";
  const runThrough = a.runThrough === "posts" || a.runThrough === "rails" ? a.runThrough : "longer";
  return addSketchMembers(doc, { profile, size, lines, line, corners, runThrough, frames });
}

/** Each sketch's (and 3D sketch's) own lines, in the order they are listed: what the Member command can take all of. */
export function sketchLines(doc: RawDocument | null): { sketch: string; lines: string[] }[] {
  if (!doc) return [];
  return doc.features.flatMap((f) => {
    if ((f.op !== "sketch" && f.op !== "sketch3d") || f.suppressed === true) return [];
    const lines = ownLines(f);
    return lines.length ? [{ sketch: String(f.id), lines }] : [];
  });
}

