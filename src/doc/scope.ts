// writeScope: what one agent turn may change. Enforced by apply(), not by
// the prompt; a command outside the scope is rejected and changes nothing.
//
// Tokens:
//   "<featureId>"   change that feature; add a feature that references it
//                   (a pattern of it, an extrude of a sketch)
//   "<sketch>/*"    the entities and constraints of that sketch, nothing else
//   "<sketch>/<e>"  that entity of the sketch, and the constraints on it
//   "+"             add any new feature, or a new parameter
//   "param:<name>"  change that parameter
//   "name"          rename the document
//   "rollback"      move the rollback bar ("+" may too)
//   "photo"         move or rescale the photo's scale (never confirm it: only the user can)
//   "body:<name>"   add features that touch only that body (sketches touch none); rename it; set its material
//   "node:<name>"   move or rename that node
//   "weld:<id>"     change or remove that weld in the weld table ("+" adds one)
//   "drawing"       anything in the drawing (never the part's features), and the part's properties its title block shows
//   "properties"    the part's properties (part number, description, revision, author, finish, custom)
//   "cutList"       the cut list's text and settings (descriptions, finishes, custom properties, stock and kerf, item numbers)
//   "folder:<id>"   that folder of the tree (rename it, change what is in it; "+" adds one)
//   "view:<id>"     that view, the annotations in it, and new annotations in it
//   "annotation:<id>" that annotation, in the view it is in
//   "table:<id>"    that table on its sheet (its columns, sort, place; never the part)
//   "*"             anything (the whole part)
// A parameter change is also allowed when every feature that uses the
// parameter is in scope, and so is a node move when every feature that names
// the node is.

import type { Command, RawDocument } from "./commands";
import { nodeUsers, references } from "./commands";
import { isObject } from "./validate";
import { rawAnnotations } from "./drawing";
import { seedIds } from "./types";
import { documentParameters, parameterRefs } from "./parameters";
import { dimensionNames } from "./dimensions";
import { rawConstraintEntities } from "./sketch";
import { DEFAULT_BODY } from "./types";
import { defOf } from "../features/defs";
import { featureDatumRefs, sketchRefIds } from "../features/datum";

export type WriteScope = string[];

/** Null when the scope allows the command, else the rejection text. */
export function scopeProblem(doc: RawDocument, cmd: Command, scope: WriteScope | undefined): string | null {
  if (!scope || scope.includes("*")) return null;
  const has = (t: string) => scope.includes(t);
  let allowed: boolean;
  let what: string;
  switch (cmd.type) {
    case "addFeature": {
      const f = cmd.feature as Record<string, unknown>;
      what = `addFeature "${String(f.id)}"`;
      allowed = has("+") || references(f).some(has) || onlyBodies(doc, f, scope);
      break;
    }
    case "updateFeature":
    case "replaceFeature": {
      what = `${cmd.type} "${cmd.id}"`;
      // Sketch-content scope covers a rewrite that only touches entities and constraints.
      const before = doc.features.find((f) => isObject(f) && f.id === cmd.id);
      const after = cmd.type === "updateFeature" ? { ...before, ...cmd.patch } : (cmd.feature as Record<string, unknown>);
      allowed = has(cmd.id) || (has(`${cmd.id}/*`) && !!before && onlyContentsChanged(before, after));
      // Renamed dimensions rewrite the expressions that read them: those features must be in scope too.
      if (allowed && cmd.type === "replaceFeature" && cmd.renames) {
        const old = new Set(Object.keys(cmd.renames));
        allowed = doc.features.filter((f) => isObject(f) && f.id !== cmd.id && [...parameterRefs(f)].some((n) => old.has(n))).every((f) => has(String(f.id)));
      }
      // A renamed sketch rewrites every expression that reads its dimensions (<sketch>.<name>): those must be in scope too.
      if (allowed && isObject(before) && before.op === "sketch" && isObject(after) && after.id !== undefined && after.id !== cmd.id) {
        allowed = readersInScope(doc, (n) => n.startsWith(`${cmd.id}.`), cmd.id, has);
        // It rewrites the references to its entities ({ sketch, entity }) too.
        allowed &&= doc.features.filter((f) => isObject(f) && f.id !== cmd.id && sketchRefIds(featureDatumRefs(f, defOf(f.op)?.datumRefs)).includes(cmd.id)).every((f) => has(String((f as Record<string, unknown>).id)));
      }
      break;
    }
    case "insertFeatures":
      what = `insertFeatures ${cmd.features.map((f) => `"${String((f as { id?: unknown }).id)}"`).join(", ")}`;
      allowed = cmd.features.every((f) => has("+") || references(f as Record<string, unknown>).some(has) || onlyBodies(doc, f as Record<string, unknown>, scope));
      break;
    case "setFolder":
      // A folder groups features in the tree; it changes nothing that is built.
      what = `setFolder "${cmd.id}"`;
      allowed = has("+") || has(`folder:${cmd.id}`);
      break;
    case "suppressFolder": {
      what = `suppressFolder "${cmd.id}"`;
      const f = Array.isArray(doc.folders) ? (doc.folders as { id?: unknown; features?: unknown }[]).find((x) => x.id === cmd.id) : undefined;
      allowed = Array.isArray(f?.features) && (f.features as string[]).every(has);
      break;
    }
    case "deleteFeature":
    case "reorderFeature":
    case "suppressFeature":
      what = `${cmd.type} "${cmd.id}"`;
      allowed = has(cmd.id);
      break;
    case "setDimension":
    case "renameDimension":
    case "setDriven":
    case "deleteConstraint": {
      const list = sketchConstraints(doc, cmd.sketch);
      // A dimension may be named rather than numbered.
      const index = "name" in cmd && cmd.name !== undefined ? dimensionNames(list).indexOf(cmd.name.replace(`${cmd.sketch}.`, "")) : (cmd.index ?? -1);
      what = `${cmd.type} ${"name" in cmd && cmd.name !== undefined ? cmd.name : index} on "${cmd.sketch}"`;
      const k = list[index];
      allowed = sketchWide(cmd.sketch) || rawConstraintEntities(k).some((e) => has(`${cmd.sketch}/${e}`));
      // A new name rewrites every expression that read the old one: those features must be in scope too.
      if (allowed && cmd.type === "renameDimension") {
        const old = `${cmd.sketch}.${dimensionNames(list)[index]}`;
        allowed = readersInScope(doc, (n) => n === old, cmd.sketch, has);
      }
      break;
    }
    case "renameParameter": {
      what = `renameParameter "${cmd.from}"`;
      const users = doc.features.filter((f) => isObject(f) && parameterRefs(f).has(cmd.from)).map((f) => String(f.id));
      allowed = has(`param:${cmd.from}`) && users.every(has);
      break;
    }
    case "addConstraint":
      what = `addConstraint on "${cmd.sketch}"`;
      allowed = sketchWide(cmd.sketch) || rawConstraintEntities(cmd.constraint).some((e) => has(`${cmd.sketch}/${e}`));
      break;
    case "updateEntity":
    case "deleteEntity":
      what = `${cmd.type} "${cmd.id}" in "${cmd.sketch}"`;
      allowed = sketchWide(cmd.sketch) || has(`${cmd.sketch}/${cmd.id}`);
      break;
    case "addEntity":
      what = `addEntity in "${cmd.sketch}"`;
      allowed = sketchWide(cmd.sketch);
      break;
    case "setParameter":
    case "deleteParameter": {
      what = `${cmd.type} "${cmd.name}"`;
      // A parameter moves the features that use it, and the members on nodes that use it.
      const nodes = Object.entries(isObject(doc.nodes) ? doc.nodes : {}).filter(([, at]) => parameterRefs(at).has(cmd.name)).map(([n]) => n);
      const users = [
        ...doc.features.filter((f) => isObject(f) && parameterRefs(f).has(cmd.name)).map((f) => String(f.id)),
        ...nodes.flatMap((n) => nodeUsers(doc.features, n)),
      ];
      const isNew = cmd.type === "setParameter" && !(cmd.name in documentParameters(doc));
      allowed = has(`param:${cmd.name}`) || (users.length > 0 && users.every(has)) || (isNew && has("+"));
      break;
    }
    case "setName":
      what = "setName";
      allowed = has("name");
      break;
    case "setRollback":
      // Where the part is shown up to: a view of the history, it changes no feature.
      what = "setRollback";
      allowed = has("rollback") || has("+");
      break;
    case "setPhotoScale":
      what = "setPhotoScale";
      allowed = has("photo");
      break;
    case "renameBody":
      what = `renameBody "${cmd.from}"`;
      allowed = has(`body:${cmd.from}`);
      break;
    case "setProfile":
      // A copy of a library profile adds nothing to the part until a member uses it.
      what = `setProfile "${cmd.name}"`;
      allowed = has("+");
      break;
    case "setNode": {
      what = `setNode "${cmd.name}"`;
      const users = nodeUsers(doc.features, cmd.name);
      const isNew = !(isObject(doc.nodes) && cmd.name in doc.nodes);
      allowed = has(`node:${cmd.name}`) || (users.length > 0 && users.every(has)) || (isNew && has("+"));
      break;
    }
    case "renameNode":
      what = `renameNode "${cmd.from}"`;
      allowed = has(`node:${cmd.from}`);
      break;
    case "setWeld": {
      what = `setWeld "${cmd.id}"`;
      const exists = Array.isArray(doc.welds) && doc.welds.some((w) => isObject(w) && w.id === cmd.id);
      allowed = has(`weld:${cmd.id}`) || (!exists && has("+"));
      break;
    }
    case "setBodyMaterial":
      what = `setBodyMaterial "${cmd.body}"`;
      allowed = has(`body:${cmd.body}`);
      break;
    case "setAppearance":
      // A colour changes no geometry: whoever may change the body, the feature or the component may colour it.
      what = `setAppearance ${cmd.body ? `body "${cmd.body}"` : cmd.feature ? `feature "${cmd.feature}"` : cmd.component ? `component "${cmd.component}"` : "of the part"}`;
      allowed = cmd.body ? has(`body:${cmd.body}`) : cmd.feature ? has(cmd.feature) : cmd.component ? has("assembly") : has("appearance") || has("properties");
      break;
    case "setDrawing":
    case "setSheet":
    case "addSheet":
    case "renameSheet":
    case "deleteSheet":
    case "moveSheet":
    case "setDrawingOptions":
      what = cmd.type;
      allowed = has("drawing");
      break;
    case "setProperties":
      // The part's number, description ...: they change no feature; the drawing's title block shows them.
      what = "setProperties";
      allowed = has("properties") || has("drawing");
      break;
    case "setCutList":
      // Text and nesting settings: they change no feature; the drawing's cut list table shows them.
      what = "setCutList";
      allowed = has("cutList") || has("drawing");
      break;
    case "setTable":
      what = `setTable "${cmd.id}"`;
      allowed = has("drawing") || has("cutList") || has(`table:${cmd.id}`);
      break;
    case "setView":
    case "moveView":
      what = `${cmd.type} "${cmd.id}"`;
      allowed = has("drawing") || has(`view:${cmd.id}`);
      break;
    case "editAnnotation":
      what = `editAnnotation "${cmd.id}"`;
      {
        const before = rawAnnotations(doc).find((a) => isObject(a) && a.id === cmd.id) as Record<string, unknown> | undefined;
        allowed = has("drawing") || (before?.view !== undefined && has(`view:${String(before.view)}`)) || has(`annotation:${cmd.id}`);
      }
      break;
    case "setAnnotation": {
      what = `setAnnotation "${cmd.id}"`;
      const drawing = rawAnnotations(doc);
      const before = drawing.find((a) => isObject(a) && a.id === cmd.id) as Record<string, unknown> | undefined;
      const after = cmd.annotation as Record<string, unknown> | null;
      // The views it is in before and after: both must be in scope for a view-wide token.
      const views = [before?.view, after?.view].filter((v) => v !== undefined);
      const inViews = views.length > 0 && views.every((v) => has(`view:${String(v)}`));
      const sameView = !!before && (after === null || after.view === before.view);
      allowed = has("drawing") || inViews || (has(`annotation:${cmd.id}`) && sameView);
      break;
    }
    case "setAssembly":
    case "setComponent":
    case "setMate":
    case "setAssemblyPart":
    case "placeComponents":
      // The assembly changes no feature of the part: it is the assembly's, as the drawing is the drawing's.
      what = cmd.type;
      allowed = has("assembly");
      break;
    default:
      return "writeScope: unknown command";
  }
  return allowed ? null : `writeScope: ${what} is outside the scope [${scope.join(", ")}]`;

  function sketchWide(sketch: string) {
    return has(sketch) || has(`${sketch}/*`);
  }
}

/**
 * True when everything whose expressions read a name `reads` picks (other
 * than feature `self`) is in scope: each such feature by its id, a parameter
 * as "param:<name>", a node as "node:<name>". A rename rewrites them all.
 */
function readersInScope(doc: RawDocument, reads: (name: string) => boolean, self: string, has: (t: string) => boolean): boolean {
  const uses = (v: unknown) => [...parameterRefs(v)].some(reads);
  const features = doc.features.filter((f) => isObject(f) && f.id !== self && uses(f)).every((f) => has(String((f as Record<string, unknown>).id)));
  const params = Object.entries(isObject(doc.parameters) ? doc.parameters : {}).every(([n, v]) => !uses(v) || has(`param:${n}`));
  const nodes = Object.entries(isObject(doc.nodes) ? doc.nodes : {}).every(([n, v]) => !uses(v) || has(`node:${n}`));
  return features && params && nodes;
}

function sketchConstraints(doc: RawDocument, sketch: string): unknown[] {
  const f = doc.features.find((x) => isObject(x) && x.id === sketch);
  return f && Array.isArray(f.constraints) ? f.constraints : [];
}

/** True when two versions of a feature differ only in entities and constraints. */
function onlyContentsChanged(before: Record<string, unknown>, after: Record<string, unknown>): boolean {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const k of keys) {
    if (k === "entities" || k === "constraints") continue;
    if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) return false;
  }
  return true;
}

/**
 * True when a new feature touches only bodies the scope names ("body:base"):
 * an extrude into one of them, a cut or hole that lists only them, an edge
 * treatment whose selectors all name one, a combine of them, a pattern of
 * such a feature. A sketch touches no body. Anything that would reach every
 * body (a cut with no list) does not count.
 */
/** Every feature a pattern or mirror repeats touches only bodies in the scope. */
function seedsOnly(doc: RawDocument, f: Record<string, unknown>, scope: WriteScope, depth: number): boolean {
  const ids = seedIds(f);
  return (
    ids.length > 0 &&
    ids.every((id) => {
      const seed = doc.features.find((x) => isObject(x) && x.id === id);
      return !!seed && onlyBodies(doc, seed, scope, depth + 1);
    })
  );
}

function onlyBodies(doc: RawDocument, f: Record<string, unknown>, scope: WriteScope, depth = 0): boolean {
  const bodies = scope.filter((t) => t.startsWith("body:")).map((t) => t.slice(5));
  if (bodies.length === 0 || depth > 8) return false;
  const inScope = (n: unknown) => typeof n === "string" && bodies.includes(n);
  switch (f.op) {
    case "sketch":
      return true;
    case "extrude":
      return inScope(f.newBody ?? f.body ?? DEFAULT_BODY);
    case "cut":
    case "hole":
      return Array.isArray(f.bodies) && f.bodies.length > 0 && f.bodies.every(inScope);
    case "fillet":
    case "chamfer": {
      // Every selector of it (its edges and faces, and its other radius sets') names a body in the scope; edges made by a feature name none.
      const sets = Array.isArray(f.sets) ? f.sets.filter(isObject) : [];
      const choices = [...(f.edges !== undefined || f.faces !== undefined || f.features !== undefined ? [f] : []), ...sets];
      const selectors = choices.flatMap((ch) => [...(ch.edges === undefined ? [] : Array.isArray(ch.edges) ? ch.edges : [ch.edges]), ...(Array.isArray(ch.faces) ? ch.faces : [])]);
      if (choices.some((ch) => ch.features !== undefined)) return false;
      return selectors.length > 0 && selectors.every((e) => isObject(e) && inScope(e.body));
    }
    case "combine":
      return inScope(f.target) && Array.isArray(f.tools) && f.tools.every(inScope);
    case "member":
    case "endCap":
    case "gusset":
    case "endPlate":
      return inScope(f.newBody ?? f.id);
    case "joint": {
      // A joint trims every member at its node.
      const at = doc.features.filter((x) => isObject(x) && x.op === "member" && (x.from === f.node || x.to === f.node));
      const named = [...(Array.isArray(f.members) ? f.members : []), f.through].filter((x): x is string => typeof x === "string");
      const touched = [...at, ...doc.features.filter((x) => isObject(x) && named.includes(String(x.id)))];
      return touched.length > 0 && touched.every((x) => inScope(x.newBody ?? x.id));
    }
    case "linearPattern":
    case "circularPattern":
      return seedsOnly(doc, f, scope, depth);
    case "mirror": {
      if (Array.isArray(f.bodies)) return f.bodies.length > 0 && f.bodies.every(inScope);
      return seedsOnly(doc, f, scope, depth);
    }
    case "split":
      return inScope(f.body);
    case "move":
    case "deleteBody":
      // Keeping some bodies deletes all the others: that is never one body's to do.
      return Array.isArray(f.bodies) && f.bodies.length > 0 && f.bodies.every(inScope);
    default:
      // A registry op says for itself; one that doesn't is never one body's.
      return defOf(f.op)?.onlyBodies?.(f, inScope, doc) ?? false;
  }
}
