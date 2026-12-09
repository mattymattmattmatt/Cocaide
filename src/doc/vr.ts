// The VR walkthrough's part of the document: where you start when you put the
// headset on, the pins dropped in VR (notes on the design: "too tight here"),
// and the furniture moved in VR, kept as proposals until someone at a desk
// accepts one (it becomes a Move feature of the part that holds the body) or
// rejects it. Points are model mm, Z up; headings and turns degrees
// counter-clockwise in plan. Pure.

import { placementOf, pointFrom, apply, transpose, fromEuler, mul, written } from "../assembly/transform";
import { isMeshPart } from "../mesh/meshPart";
import { asAppearance } from "../appearance";
import type { Appearance, Vec3 } from "./types";

export interface VrStart {
  at: Vec3;
  /** The way you face, degrees counter-clockwise from +X. */
  heading: number;
}

export const PIN_TAGS = ["note", "tight", "move", "like", "check"] as const;
export type PinTag = (typeof PIN_TAGS)[number];
export const PIN_WORDS: Record<PinTag, string> = { note: "Note", tight: "Too tight", move: "Move this", like: "Love this", check: "Check this" };
export const PIN_COLORS: Record<PinTag, number> = { note: 0x1f6feb, tight: 0xe5484d, move: 0xf5a524, like: 0x30a46c, check: 0x8e4ec6 };

export interface VrPin {
  id: string;
  at: Vec3;
  tag: PinTag;
  text?: string;
  /** When it was dropped (ISO date). */
  made?: string;
  /** Dealt with (ticked off at the desk): kept, but drawn faded and listed last. */
  done?: boolean;
  /** A spoken note: the recording, a data URL ("data:audio/webm;base64,..."), at most about half a minute. */
  audio?: string;
}

/** The longest recording a pin keeps, as a data URL's length (about a minute of speech-quality audio). */
export const PIN_AUDIO_MAX = 600_000;

/**
 * A measure taken in VR, kept for the desk: from one point to another (model mm), and what it said when it was more
 * than a length (a Faces measure: "Hole Ø12", "Gap 245 mm"; a face on its own has a and b the same).
 */
export interface VrMeasure {
  id: string;
  a: Vec3;
  b: Vec3;
  text?: string;
  made?: string;
}

/** A place to stand in VR, by name ("Kitchen", "Deck"): picked from VR's Go to page. */
export interface VrView {
  id: string;
  name: string;
  /** Where you stand (on the floor, model mm) and the way you face (degrees counter-clockwise from +X). */
  at: Vec3;
  heading: number;
}

/**
 * A finish tried on in VR (a wall painted sage, a bench in oak), kept as a proposal: accepted at the desk it becomes
 * the body's appearance (on the part that holds it, in an assembly).
 */
export interface VrFinish {
  id: string;
  /** The body (its name on its part, in an assembly) and, in an assembly, the component it was seen in. */
  body: string;
  component?: string;
  look: Appearance;
  /** The body's middle (model mm): where the desk looks to show it. */
  centre: Vec3;
  made?: string;
}

/** What VR leaves in the document for the desk: pins, moved furniture, measures, places saved to go back to, finishes. */
export interface VrNotes {
  pins: VrPin[];
  moves: VrMove[];
  measures: VrMeasure[];
  views: VrView[];
  finishes: VrFinish[];
}

/** A body moved in VR: which one (in an assembly, the component it is in and its own name on its part), how far, how much turned about its middle. */
export interface VrMove {
  id: string;
  body: string;
  component?: string;
  move: Vec3;
  turn?: number;
  /** Its middle before the move (model mm): what it turns about. */
  centre: Vec3;
  made?: string;
}

/** A body's name as people say it: "sofa_367" → "sofa", "table_dining_57" → "table dining". */
export function niceName(body: string): string {
  return body.replace(/_\d+$/, "").replace(/[_-]+/g, " ").trim() || body;
}

/** Where the design stands on the earth, for the sun: latitude and longitude (degrees), the clock's hours ahead of UTC, and which way north is in plan (degrees counter-clockwise from +X; 90: +Y is north). */
export interface VrSite {
  latitude: number;
  longitude: number;
  utcOffset: number;
  north: number;
}

/** The sun VR starts with: a date and a time on the site's clock (minutes after midnight); without it, now. */
export interface VrSun {
  month: number;
  day: number;
  minutes: number;
  /** Shadows cast by the sun (on unless false). */
  shadows?: boolean;
}

export interface VrSettings {
  start?: VrStart;
  site?: VrSite;
  sun?: VrSun;
  pins?: VrPin[];
  moves?: VrMove[];
  measures?: VrMeasure[];
  views?: VrView[];
  finishes?: VrFinish[];
}

const num = (v: unknown) => typeof v === "number" && Number.isFinite(v);
const vec = (v: unknown) => Array.isArray(v) && v.length === 3 && v.every(num);
const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** What is wrong with a document's `vr`, as [path, message] pairs (none when it is right). */
export function vrProblems(raw: unknown): [string, string][] {
  const out: [string, string][] = [];
  const fields = ["start", "site", "sun", "pins", "moves", "measures", "views", "finishes"];
  if (!obj(raw)) return [["vr", `must be an object: { ${fields.map((f) => `${f}?`).join(", ")} }`]];
  for (const k of Object.keys(raw)) if (!fields.includes(k)) out.push(["vr", `unknown field "${k}" (allowed: ${fields.join(", ")})`]);
  const keys = (o: Record<string, unknown>, path: string, allowed: string[]) => {
    for (const k of Object.keys(o)) if (!allowed.includes(k)) out.push([path, `unknown field "${k}" (allowed: ${allowed.join(", ")})`]);
  };
  if (raw.start !== undefined) {
    const s = raw.start;
    if (!obj(s)) out.push(["vr.start", "must be { at: [x, y, z], heading }"]);
    else {
      keys(s, "vr.start", ["at", "heading"]);
      if (!vec(s.at)) out.push(["vr.start.at", "must be a point [x, y, z] (mm): where you stand, on the floor"]);
      if (!num(s.heading)) out.push(["vr.start.heading", "must be degrees counter-clockwise from +X: the way you face"]);
    }
  }
  const within = (v: unknown, lo: number, hi: number) => num(v) && (v as number) >= lo && (v as number) <= hi;
  if (raw.site !== undefined) {
    const s = raw.site;
    if (!obj(s)) out.push(["vr.site", "must be { latitude, longitude, utcOffset, north }"]);
    else {
      keys(s, "vr.site", ["latitude", "longitude", "utcOffset", "north"]);
      if (!within(s.latitude, -90, 90)) out.push(["vr.site.latitude", "must be degrees from -90 to 90 (north positive)"]);
      if (!within(s.longitude, -180, 180)) out.push(["vr.site.longitude", "must be degrees from -180 to 180 (east positive)"]);
      if (!within(s.utcOffset, -12, 14)) out.push(["vr.site.utcOffset", "must be the clock's hours ahead of UTC, -12 to 14"]);
      if (!num(s.north)) out.push(["vr.site.north", "must be degrees counter-clockwise from +X that north points (90: +Y is north)"]);
    }
  }
  if (raw.sun !== undefined) {
    const s = raw.sun;
    if (!obj(s)) out.push(["vr.sun", "must be { month, day, minutes, shadows? }"]);
    else {
      keys(s, "vr.sun", ["month", "day", "minutes", "shadows"]);
      if (!within(s.month, 1, 12) || !Number.isInteger(s.month)) out.push(["vr.sun.month", "must be a month, 1 to 12"]);
      if (!within(s.day, 1, 31) || !Number.isInteger(s.day)) out.push(["vr.sun.day", "must be a day of the month, 1 to 31"]);
      if (!within(s.minutes, 0, 1439)) out.push(["vr.sun.minutes", "must be minutes after midnight on the site's clock, 0 to 1439"]);
      if (s.shadows !== undefined && typeof s.shadows !== "boolean") out.push(["vr.sun.shadows", "must be true or false"]);
    }
  }
  const ids = new Set<string>();
  const list = (key: "pins" | "moves" | "measures" | "views" | "finishes", check: (o: Record<string, unknown>, path: string) => void) => {
    const v = raw[key];
    if (v === undefined) return;
    if (!Array.isArray(v)) return void out.push([`vr.${key}`, "must be a list"]);
    v.forEach((o, i) => {
      const path = `vr.${key}[${i}]`;
      if (!obj(o)) return void out.push([path, "must be an object"]);
      if (typeof o.id !== "string" || !o.id) out.push([`${path}.id`, "must be a name"]);
      else if (ids.has(o.id)) out.push([`${path}.id`, `"${o.id}" is used twice`]);
      else ids.add(o.id);
      if (o.made !== undefined && typeof o.made !== "string") out.push([`${path}.made`, "must be a date"]);
      check(o, path);
    });
  };
  list("pins", (o, path) => {
    keys(o, path, ["id", "at", "tag", "text", "made", "done", "audio"]);
    if (o.audio !== undefined && (typeof o.audio !== "string" || !o.audio.startsWith("data:audio/") || o.audio.length > PIN_AUDIO_MAX)) out.push([`${path}.audio`, "must be a recording: a data URL (data:audio/...), about a minute at most"]);
    if (o.done !== undefined && typeof o.done !== "boolean") out.push([`${path}.done`, "must be true or false"]);
    if (!vec(o.at)) out.push([`${path}.at`, "must be a point [x, y, z] (mm)"]);
    if (!PIN_TAGS.includes(o.tag as PinTag)) out.push([`${path}.tag`, `must be ${PIN_TAGS.map((t) => `"${t}"`).join(", ")}`]);
    if (o.text !== undefined && (typeof o.text !== "string" || o.text.length > 500)) out.push([`${path}.text`, "must be text, at most 500 characters"]);
  });
  list("moves", (o, path) => {
    keys(o, path, ["id", "body", "component", "move", "turn", "centre", "made"]);
    if (typeof o.body !== "string" || !o.body) out.push([`${path}.body`, "must name the body moved"]);
    if (o.component !== undefined && typeof o.component !== "string") out.push([`${path}.component`, "must name the component it is in"]);
    if (!vec(o.move)) out.push([`${path}.move`, "must be how far it moved [x, y, z] (mm)"]);
    if (!vec(o.centre)) out.push([`${path}.centre`, "must be its middle before the move [x, y, z] (mm)"]);
    if (o.turn !== undefined && !num(o.turn)) out.push([`${path}.turn`, "must be degrees"]);
  });
  list("measures", (o, path) => {
    keys(o, path, ["id", "a", "b", "text", "made"]);
    if (!vec(o.a)) out.push([`${path}.a`, "must be a point [x, y, z] (mm): where the measure starts"]);
    if (!vec(o.b)) out.push([`${path}.b`, "must be a point [x, y, z] (mm): where it ends"]);
    if (o.text !== undefined && (typeof o.text !== "string" || o.text.length > 200)) out.push([`${path}.text`, "must be text, at most 200 characters"]);
  });
  list("views", (o, path) => {
    keys(o, path, ["id", "name", "at", "heading", "made"]);
    if (typeof o.name !== "string" || !o.name.trim() || o.name.length > 60) out.push([`${path}.name`, "must be a name, at most 60 characters"]);
    if (!vec(o.at)) out.push([`${path}.at`, "must be a point [x, y, z] (mm): where you stand, on the floor"]);
    if (!num(o.heading)) out.push([`${path}.heading`, "must be degrees counter-clockwise from +X: the way you face"]);
  });
  list("finishes", (o, path) => {
    keys(o, path, ["id", "body", "component", "look", "centre", "made"]);
    if (typeof o.body !== "string" || !o.body) out.push([`${path}.body`, "must be the name of a body"]);
    if (o.component !== undefined && (typeof o.component !== "string" || !o.component)) out.push([`${path}.component`, "must be the id of a component"]);
    if (!asAppearance(o.look)) out.push([`${path}.look`, 'must be an appearance: { color: "#rrggbb", opacity?, finish? }']);
    if (!vec(o.centre)) out.push([`${path}.centre`, "must be a point [x, y, z] (mm): the body's middle"]);
  });
  return out;
}

const vrOf = (doc: unknown): VrSettings | null => {
  const vr = obj(doc) ? doc.vr : undefined;
  return vr === undefined || vrProblems(vr).length ? null : (vr as VrSettings);
};

/** The document's site and starting sun, when set and valid. */
export function vrSunOf(doc: unknown): { site: VrSite | null; sun: VrSun | null } {
  const vr = vrOf(doc);
  return { site: vr?.site ?? null, sun: vr?.sun ?? null };
}

/** The document's VR start, when it has a valid one. */
export function vrStartOf(doc: unknown): VrStart | null {
  return vrOf(doc)?.start ?? null;
}
/** The document's VR notes (none when it has none, or they are not valid). */
export function vrNotesOf(doc: unknown): VrNotes {
  const vr = vrOf(doc);
  return { pins: vr?.pins ?? [], moves: vr?.moves ?? [], measures: vr?.measures ?? [], views: vr?.views ?? [], finishes: vr?.finishes ?? [] };
}

/**
 * The `vr` settings with notes added: pins and measures after those there; a move of a body already moved replaces
 * that one, its moves summed.
 */
export function withNotes(vr: VrSettings | undefined, add: Partial<VrNotes>): VrSettings {
  const next: VrSettings = { ...(vr ?? {}) };
  const pins = add.pins ?? [];
  const moves = add.moves ?? [];
  if (pins.length) next.pins = [...(vr?.pins ?? []), ...pins];
  if (add.measures?.length) next.measures = [...(vr?.measures ?? []), ...add.measures];
  if (add.views?.length) next.views = [...(vr?.views ?? []), ...add.views];
  // A body finished again: the newest finish in place of the one it had.
  if (add.finishes?.length) {
    const same = (a: VrFinish, b: VrFinish) => a.body === b.body && a.component === b.component;
    next.finishes = [...(vr?.finishes ?? []).filter((f) => !add.finishes!.some((g) => same(f, g))), ...add.finishes];
  }
  if (moves.length) {
    const all = [...(vr?.moves ?? [])];
    for (const m of moves) {
      const i = all.findIndex((x) => x.body === m.body && x.component === m.component);
      if (i >= 0) {
        const was = all[i];
        all[i] = { ...was, move: [was.move[0] + m.move[0], was.move[1] + m.move[1], was.move[2] + m.move[2]], turn: (was.turn ?? 0) + (m.turn ?? 0), made: m.made ?? was.made };
        if (!all[i].turn) delete all[i].turn;
      } else all.push(m);
    }
    next.moves = all;
  }
  return next;
}

type Doc = Record<string, unknown>;
const freeId = (features: unknown[], base: string) => {
  const used = new Set(features.map((f) => (obj(f) ? String(f.id) : "")));
  let n = 1;
  while (used.has(`${base}_${n}`)) n++;
  return `${base}_${n}`;
};
const round = (v: Vec3): Vec3 => v.map((x) => Math.round(x * 100) / 100 + 0) as Vec3;

/**
 * A move accepted: the document with a Move feature for it (on the part that holds the body: this one, or the
 * component's part, in the part's own coordinates) and the proposal gone; a note when the part is used more than
 * once (every copy moves); or what is wrong.
 */
export function acceptMove(doc: Doc, id: string): { doc: Doc; note?: string } | { error: string } {
  const vr = vrOf(doc);
  const m = vr?.moves?.find((x) => x.id === id);
  if (!vr || !m) return { error: `no VR move "${id}"` };
  let move = m.move;
  let centre = m.centre;
  let axis: Vec3 = [0, 0, 1];
  let note: string | undefined;
  let target: Doc = doc;
  let partKey: string | null = null;
  if (m.component) {
    const asm = obj(doc.assembly) ? doc.assembly : null;
    const comps = asm && Array.isArray(asm.components) ? (asm.components as Doc[]) : [];
    const k = comps.find((c) => c.id === m.component);
    if (!k) return { error: `the component ${m.component} is not in the assembly any more` };
    const P = placementOf(k as { at?: Vec3; rotation?: Vec3 });
    // A mesh part (a .glb model) has no features to move: the component itself goes where it was put, turned about
    // the vertical through its middle.
    const parts0 = obj(asm!.parts) ? (asm!.parts as Record<string, Doc>) : {};
    if (k.part !== "self" && isMeshPart(parts0[String(k.part)])) {
      const R = m.turn ? fromEuler([0, 0, m.turn]) : fromEuler([0, 0, 0]);
      const c = m.centre;
      const off = apply(R, [P.t[0] - c[0], P.t[1] - c[1], P.t[2] - c[2]]);
      const w = written({ R: mul(R, P.R), t: [c[0] + off[0] + m.move[0], c[1] + off[1] + m.move[1], c[2] + off[2] + m.move[2]] });
      const placed = { ...k, at: round(w.at), rotation: w.rotation.map((v) => Math.round(v * 100) / 100) as Vec3 };
      const rest = (vr.moves ?? []).filter((x) => x.id !== id);
      const nextVr: VrSettings = { ...vr, ...(rest.length ? { moves: rest } : {}) };
      if (!rest.length) delete nextVr.moves;
      const out: Doc = { ...doc, assembly: { ...asm!, components: comps.map((x) => (x.id === k.id ? placed : x)) } };
      return { doc: Object.keys(nextVr).length ? { ...out, vr: nextVr } : (({ vr: _drop, ...r }) => r)(out) };
    }
    const back = transpose(P.R);
    move = apply(back, m.move);
    axis = apply(back, [0, 0, 1]);
    centre = pointFrom(P, m.centre);
    partKey = String(k.part);
    if (partKey !== "self") {
      const parts = obj(asm!.parts) ? (asm!.parts as Record<string, Doc>) : {};
      if (!parts[partKey]) return { error: `the part ${partKey} is not in the file` };
      target = parts[partKey];
    }
    const uses = comps.filter((c) => c.part === k.part).length;
    if (uses > 1) note = `${partKey} is used ${uses} times: every copy of ${m.body} moves`;
  }
  const features = Array.isArray(target.features) ? (target.features as unknown[]) : [];
  const feature: Doc = {
    id: freeId(features, "vr_move"),
    op: "move",
    bodies: [m.body],
    translate: round(move),
    ...(m.turn ? { rotate: { axis: { origin: round(centre), direction: round(axis) }, angle: Math.round(m.turn * 100) / 100 } } : {}),
  };
  const moved = { ...target, features: [...features, feature] };
  const rest = (vr.moves ?? []).filter((x) => x.id !== id);
  const nextVr: VrSettings = { ...vr, ...(rest.length ? { moves: rest } : {}) };
  if (!rest.length) delete nextVr.moves;
  let out: Doc;
  if (partKey && partKey !== "self") {
    const asm = doc.assembly as Doc;
    out = { ...doc, assembly: { ...asm, parts: { ...(asm.parts as Doc), [partKey]: moved } } };
  } else out = moved;
  return { doc: Object.keys(nextVr).length ? { ...out, vr: nextVr } : (({ vr: _drop, ...r }) => r)(out), ...(note ? { note } : {}) };
}

/**
 * Several moves accepted at once (Accept all): each one taken in turn on the document the last one left, so every
 * move lands (one document, one undo step); the notes of those that did, and what went wrong with any that didn't.
 */
export function acceptMoves(doc: Doc, ids: string[]): { doc: Doc; notes: string[]; errors: string[] } {
  let cur = doc;
  const notes: string[] = [];
  const errors: string[] = [];
  for (const id of ids) {
    const r = acceptMove(cur, id);
    if ("error" in r) errors.push(r.error);
    else {
      cur = r.doc;
      if (r.note && !notes.includes(r.note)) notes.push(r.note);
    }
  }
  return { doc: cur, notes, errors };
}

/** The `vr` settings with these notes in place of what it had (empty lists dropped); null when nothing is left. */
export function replaceNotes(vr: VrSettings | undefined, notes: Partial<VrNotes>): VrSettings | null {
  const next: VrSettings = { ...(vr ?? {}) };
  for (const k of ["pins", "moves", "measures", "views", "finishes"] as const) {
    if (!(k in notes)) continue;
    const list = notes[k] ?? [];
    if (list.length) (next as Record<string, unknown>)[k] = list;
    else delete next[k];
  }
  return Object.keys(next).length ? next : null;
}

/** A name for a new place that isn't taken: "Spot 1", "Spot 2"... */
export function freeViewName(views: VrView[], base = "Spot"): string {
  const used = new Set(views.map((v) => v.name));
  let n = 1;
  while (used.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

/**
 * A finish tried on in VR made real: the body's appearance (`bodyAppearances`) on the part that holds it (in an
 * assembly, its part: every copy of the part changes, said in the note; a .glb model's component takes it as its own
 * appearance), and the proposal gone.
 */
export function acceptFinish(doc: Doc, id: string): { doc: Doc; note?: string } | { error: string } {
  const vr = vrOf(doc);
  const f = vr?.finishes?.find((x) => x.id === id);
  if (!vr || !f) return { error: `no VR finish "${id}"` };
  const look = asAppearance(f.look)!;
  const rest = (vr.finishes ?? []).filter((x) => x.id !== id);
  const nextVr: VrSettings = { ...vr, ...(rest.length ? { finishes: rest } : {}) };
  if (!rest.length) delete nextVr.finishes;
  const withVr = (out: Doc): Doc => (Object.keys(nextVr).length ? { ...out, vr: nextVr } : (({ vr: _drop, ...r }) => r)(out));
  const onBody = (part: Doc): Doc => ({ ...part, bodyAppearances: { ...(obj(part.bodyAppearances) ? part.bodyAppearances : {}), [f.body]: look } });
  if (!f.component) return { doc: withVr(onBody(doc)) };
  const asm = obj(doc.assembly) ? doc.assembly : null;
  const comps = asm && Array.isArray(asm.components) ? (asm.components as Doc[]) : [];
  const k = comps.find((c) => c.id === f.component);
  if (!asm || !k) return { error: `the component ${f.component} is not in the assembly any more` };
  const parts = obj(asm.parts) ? (asm.parts as Record<string, Doc>) : {};
  const partKey = String(k.part);
  if (partKey !== "self" && isMeshPart(parts[partKey])) {
    return { doc: withVr({ ...doc, assembly: { ...asm, components: comps.map((c) => (c.id === k.id ? { ...c, appearance: look } : c)) } }) };
  }
  const uses = comps.filter((c) => c.part === k.part).length;
  const note = uses > 1 ? `${partKey} is used ${uses} times: every copy of ${niceName(f.body)} takes the finish` : undefined;
  if (partKey === "self") return { doc: withVr(onBody(doc)), ...(note ? { note } : {}) };
  if (!parts[partKey]) return { error: `the part ${partKey} is not in the file` };
  return { doc: withVr({ ...doc, assembly: { ...asm, parts: { ...parts, [partKey]: onBody(parts[partKey]) } } }), ...(note ? { note } : {}) };
}

/** Several finishes accepted at once, as acceptMoves does moves. */
export function acceptFinishes(doc: Doc, ids: string[]): { doc: Doc; notes: string[]; errors: string[] } {
  let cur = doc;
  const notes: string[] = [];
  const errors: string[] = [];
  for (const id of ids) {
    const r = acceptFinish(cur, id);
    if ("error" in r) errors.push(r.error);
    else {
      cur = r.doc;
      if (r.note && !notes.includes(r.note)) notes.push(r.note);
    }
  }
  return { doc: cur, notes, errors };
}
